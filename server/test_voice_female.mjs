import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { DEFAULT_SETTINGS, DEFAULT_VOICE_CONFIG } from '../client/src/services/assistantConfig.js';
import {
  cleanTextForSpeech,
  isLikelyFemaleVoice,
  resolveVoiceSelection,
  selectPreferredVoice,
} from '../client/src/services/voiceService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 5088;
const APP_URL = `http://127.0.0.1:${PORT}`;
const DIST = path.resolve(__dirname, '../client/dist');

async function launchBrowser() {
  for (const options of [
    { headless: true },
    { headless: true, channel: 'msedge' },
    { headless: true, channel: 'chrome' },
  ]) {
    try {
      return await chromium.launch(options);
    } catch {
      // Try next channel
    }
  }
  throw new Error('No Chromium, Edge, or Chrome binary available for Playwright.');
}

function runVoiceSelectionUnitTests(pass) {
  assert.equal(DEFAULT_VOICE_CONFIG.lang, 'en-IN');
  assert.equal(DEFAULT_VOICE_CONFIG.rate, 0.95);
  assert.equal(DEFAULT_VOICE_CONFIG.pitch, 1.05);
  assert.equal(DEFAULT_SETTINGS.voiceRate, 0.95);
  assert.equal(DEFAULT_SETTINGS.voicePitch, 1.05);

  const fullIndianSet = [
    { name: 'Microsoft David - English (United States)', lang: 'en-US', localService: true, default: true, voiceURI: 'david' },
    { name: 'Microsoft Ravi - English (India)', lang: 'en-IN', localService: true, default: false, voiceURI: 'ravi' },
    { name: 'Microsoft Heera - English (India)', lang: 'en-IN', localService: true, default: false, voiceURI: 'heera' },
    { name: 'Microsoft Neerja Online (Natural) - English (India)', lang: 'en-IN', localService: false, default: false, voiceURI: 'neerja' },
  ];

  // Test 2: Prefer natural en-IN female voice over male/default voices
  const preferredRes = resolveVoiceSelection(fullIndianSet, '', 'en-IN');
  assert.equal(preferredRes.voice.voiceURI, 'neerja');
  assert.equal(preferredRes.mode, 'AUTO_FEMALE_EN_IN');
  assert.equal(preferredRes.isFemaleLikely, true);

  // If Neerja fails or is excluded, fallback still selects en-IN female Heera over Ravi/David
  const nextIndianRes = resolveVoiceSelection(fullIndianSet, '', 'en-IN', { excludeURIs: ['neerja'] });
  assert.equal(nextIndianRes.voice.voiceURI, 'heera');
  assert.equal(nextIndianRes.mode, 'AUTO_FEMALE_EN_IN');

  // Test 3a: Real Windows host scenario ([David, Mark, Zira] without en-IN voices installed)
  const windowsInstalledSet = [
    { name: 'Microsoft David - English (United States)', lang: 'en-US', localService: true, default: true, voiceURI: 'david' },
    { name: 'Microsoft Mark - English (United States)', lang: 'en-US', localService: true, default: false, voiceURI: 'mark' },
    { name: 'Microsoft Zira - English (United States)', lang: 'en-US', localService: true, default: false, voiceURI: 'zira' },
  ];
  const fallbackFemale = resolveVoiceSelection(windowsInstalledSet, '', 'en-IN');
  assert.equal(fallbackFemale.voice.voiceURI, 'zira');
  assert.equal(fallbackFemale.mode, 'AUTO_FEMALE_EN');
  assert.equal(isLikelyFemaleVoice(fallbackFemale.voice), true);

  // Test 3b: No female voices installed -> gracefully selects best English fallback without error
  const maleOnlySet = [
    { name: 'Microsoft David - English (United States)', lang: 'en-US', localService: true, default: true, voiceURI: 'david' },
    { name: 'Microsoft Ravi - English (India)', lang: 'en-IN', localService: true, default: false, voiceURI: 'ravi' },
  ];
  const fallbackAny = resolveVoiceSelection(maleOnlySet, '', 'en-IN');
  assert.equal(fallbackAny.voice.voiceURI, 'ravi');
  assert.equal(fallbackAny.mode, 'AUTO_FALLBACK');

  // Test 3c: Empty voice list -> returns null safely
  const emptyRes = resolveVoiceSelection([], '', 'en-IN');
  assert.equal(emptyRes.voice, null);
  assert.equal(emptyRes.mode, 'BROWSER_DEFAULT');

  // Explicit custom selection overrides Auto
  assert.equal(selectPreferredVoice(windowsInstalledSet, 'mark', 'en-IN')?.voiceURI, 'mark');

  // J.A.R.V.I.S. speech normalization still produces natural "Jarvis"
  assert.equal(cleanTextForSpeech('**J.A.R.V.I.S.** systems online.'), 'Jarvis systems online.');

  pass('Unit: Voice defaults (en-IN, 0.95x, 1.05), female preference (Neerja/Heera), Windows Zira fallback, and empty-list safety verified');
}

async function runVoicePlaywrightE2E(pass) {
  await fs.access(path.join(DIST, 'index.html'));
  const app = express();
  app.use(express.static(DIST));
  app.use((_req, res) => res.sendFile(path.join(DIST, 'index.html')));

  const server = await new Promise((resolve) => {
    const s = app.listen(PORT, '127.0.0.1', () => resolve(s));
  });

  let browser;
  try {
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 850 } });

    await context.addInitScript(() => {
      window.__voiceUpgrade = {
        voices: [],
        utterances: [],
        cancelCalls: 0,
        voiceChangedListeners: [],
        emitVoicesChanged(newVoices) {
          window.__voiceUpgrade.voices = newVoices;
          for (const fn of window.__voiceUpgrade.voiceChangedListeners) {
            try { fn(); } catch { /* ignore */ }
          }
        },
      };

      class FakeRecognition {
        start() {
          window.__fakeVoiceRec = this;
          this.onstart?.();
        }
        abort() {
          this.onend?.();
        }
        emit(transcript) {
          const result = [{ transcript }];
          result.isFinal = true;
          this.onresult?.({ results: [result] });
          this.onend?.();
        }
      }
      window.SpeechRecognition = FakeRecognition;
      window.webkitSpeechRecognition = FakeRecognition;

      class FakeUtterance {
        constructor(text) {
          this.text = text;
          this.voice = null;
          this.lang = '';
          this.rate = 1;
          this.pitch = 1;
        }
      }
      window.SpeechSynthesisUtterance = FakeUtterance;

      let speaking = false;
      Object.defineProperty(window, 'speechSynthesis', {
        configurable: true,
        value: {
          paused: false,
          get speaking() { return speaking; },
          pending: false,
          getVoices: () => window.__voiceUpgrade.voices,
          addEventListener(evt, cb) {
            if (evt === 'voiceschanged') window.__voiceUpgrade.voiceChangedListeners.push(cb);
          },
          removeEventListener(evt, cb) {
            if (evt === 'voiceschanged') {
              window.__voiceUpgrade.voiceChangedListeners =
                window.__voiceUpgrade.voiceChangedListeners.filter((f) => f !== cb);
            }
          },
          cancel() {
            speaking = false;
            window.__voiceUpgrade.cancelCalls += 1;
          },
          resume() {},
          speak(utterance) {
            speaking = true;
            window.__voiceUpgrade.utterances.push({
              text: utterance.text,
              voiceName: utterance.voice?.name || null,
              voiceURI: utterance.voice?.voiceURI || null,
              lang: utterance.lang,
              rate: utterance.rate,
              pitch: utterance.pitch,
            });
            setTimeout(() => {
              utterance.onstart?.();
              setTimeout(() => {
                if (speaking) {
                  speaking = false;
                  utterance.onend?.();
                }
              }, 1200);
            }, 0);
          },
        },
      });

      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          getUserMedia: async () => {
            const canvas = document.createElement('canvas');
            canvas.width = 320;
            canvas.height = 240;
            canvas.getContext('2d').fillRect(0, 0, 320, 240);
            return canvas.captureStream(5);
          },
        },
      });
    });

    const page = await context.newPage();
    await page.route('**/api/**', async (route) => {
      const req = route.request();
      const pathname = new URL(req.url()).pathname.replace(/^\/api/, '');
      const cors = {
        'Access-Control-Allow-Origin': APP_URL,
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type,Accept,Authorization',
      };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });

      const json = (status, body) =>
        route.fulfill({ status, headers: { ...cors, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

      if (pathname === '/auth/me') {
        return json(200, { user: { id: 'u-voice', name: 'Aarav', email: 'aarav@example.invalid' } });
      }
      if (pathname === '/vision/camera/monitor/frame' && req.method() === 'POST') {
        const ts = new Date().toISOString();
        return json(200, {
          success: true,
          observation: {
            timestamp: ts,
            status: 'COMPLETED',
            summary: 'Desk scene',
            description: 'Desk scene',
            objects: ['Desk'],
            limitations: [],
          },
          events: [
            {
              eventId: 'OBJECT_ENTERED:Notebook@1',
              eventType: 'OBJECT_ENTERED',
              targetObject: 'Notebook',
              description: 'Notebook observed entering the desk scene.',
              confidence: 'HIGH',
              firstObservedAt: ts,
              lastObservedAt: ts,
              limitations: [],
              isContinuing: false,
            },
          ],
          triggeredAlerts: [],
        });
      }
      if (pathname === '/chat/message' && req.method() === 'POST') {
        const body = JSON.parse(req.postData() || '{}');
        const reply = 'Hello, I am Jarvis. Your systems are operating smoothly.';
        const conv = {
          id: '660000000000000000000055',
          title: 'Voice Upgrade Check',
          messages: [
            { id: 'v1', role: 'user', content: body.message, timestamp: new Date().toISOString() },
            { id: 'v2', role: 'assistant', content: reply, timestamp: new Date().toISOString() },
          ],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        const sse =
          `event: chunk\ndata: ${JSON.stringify({ text: reply })}\n\n` +
          `event: done\ndata: ${JSON.stringify({ conversation: conv, memoryResult: { saved: [], updated: [], pendingSuggestions: [] } })}\n\n`;
        return route.fulfill({ status: 200, headers: { ...cors, 'Content-Type': 'text/event-stream; charset=utf-8' }, body: sse });
      }
      return json(200, { conversations: [], history: [], documents: [], memories: [], tasks: [], notifications: [], unreadCount: 0 });
    });

    // 1. Settings page loads voices dynamically via voiceschanged and selects en-IN female Neerja automatically
    await page.goto(`${APP_URL}/settings`, { waitUntil: 'networkidle' });
    await page.getByText('Active Speech Voice').waitFor();
    await page.evaluate(() => {
      window.__voiceUpgrade.emitVoicesChanged([
        { name: 'Microsoft David - English (United States)', lang: 'en-US', localService: true, default: true, voiceURI: 'david' },
        { name: 'Microsoft Neerja Online (Natural) - English (India)', lang: 'en-IN', localService: false, default: false, voiceURI: 'neerja' },
        { name: 'Microsoft Zira - English (United States)', lang: 'en-US', localService: true, default: false, voiceURI: 'zira' },
      ]);
    });
    await page.getByText(/Microsoft Neerja Online \(Natural\) - English \(India\)/).first().waitFor({ timeout: 4000 });
    await page.getByText('en-IN Female').first().waitFor();
    await page.getByText('0.95x').waitFor();
    await page.getByText('1.05').waitFor();
    pass('E2E 1 & 2: Async voiceschanged loaded and automatically chose en-IN female voice with 0.95x rate and 1.05 pitch');

    // 4. Test Voice Output preview uses active female voice & normalized Jarvis name
    await page.getByRole('button', { name: 'Test Voice Output' }).click();
    await page.waitForFunction(() => window.__voiceUpgrade.utterances.length >= 1, null, { timeout: 3000 });
    const previewU = await page.evaluate(() => window.__voiceUpgrade.utterances[0]);
    assert.equal(previewU.voiceURI, 'neerja');
    assert.equal(previewU.rate, 0.95);
    assert.equal(previewU.pitch, 1.05);
    assert.match(previewU.text, /Jarvis/);
    pass('E2E 4: Settings voice preview uses Neerja with 0.95x rate, 1.05 pitch, and single-word Jarvis pronunciation');

    // 5. Select custom voice + adjust sliders -> reload page -> verify persisted -> Restore Voice Defaults
    await page.locator('#speech-voice').selectOption('zira');
    await page.getByText(/Microsoft Zira - English \(United States\)/).first().waitFor();
    await page.reload({ waitUntil: 'networkidle' });
    await page.evaluate(() => {
      window.__voiceUpgrade.emitVoicesChanged([
        { name: 'Microsoft David - English (United States)', lang: 'en-US', localService: true, default: true, voiceURI: 'david' },
        { name: 'Microsoft Neerja Online (Natural) - English (India)', lang: 'en-IN', localService: false, default: false, voiceURI: 'neerja' },
        { name: 'Microsoft Zira - English (United States)', lang: 'en-US', localService: true, default: false, voiceURI: 'zira' },
      ]);
    });
    assert.equal(await page.locator('#speech-voice').inputValue(), 'zira');
    await page.getByRole('button', { name: 'Restore Voice Defaults' }).click();
    assert.equal(await page.locator('#speech-voice').inputValue(), '');
    await page.getByText('en-IN Female').first().waitFor();
    pass('E2E 5: Voice settings persist across reload and Restore Voice Defaults reverts to Auto en-IN female (0.95x / 1.05)');

    // 6, 8 & 9. Navigate to Home -> STT SpeechRecognition submits -> Gemini reply speaks with selected female voice -> interrupt with Stop/Mic
    await page.getByRole('link', { name: /Home/i }).click();
    await page.waitForFunction(() => window.location.pathname === '/');
    await page.evaluate(() => {
      window.__voiceUpgrade.emitVoicesChanged([
        { name: 'Microsoft David - English (United States)', lang: 'en-US', localService: true, default: true, voiceURI: 'david' },
        { name: 'Microsoft Neerja Online (Natural) - English (India)', lang: 'en-IN', localService: false, default: false, voiceURI: 'neerja' },
      ]);
      window.__voiceUpgrade.utterances.length = 0;
    });
    await page.getByRole('button', { name: 'Start voice listening' }).click();
    await page.evaluate(() => window.__fakeVoiceRec.emit('Hello Jarvis, how are you?'));
    await page.waitForFunction(() => window.__voiceUpgrade.utterances.length >= 1, null, { timeout: 5000 });
    const chatU = await page.evaluate(() => window.__voiceUpgrade.utterances[0]);
    assert.equal(chatU.voiceURI, 'neerja');
    assert.equal(chatU.rate, 0.95);
    assert.equal(chatU.pitch, 1.05);

    // Interrupt active speech via microphone activation
    const cancelBeforeInterrupt = await page.evaluate(() => window.__voiceUpgrade.cancelCalls);
    await page.getByRole('button', { name: 'Start voice listening' }).click();
    assert.ok((await page.evaluate(() => window.__voiceUpgrade.cancelCalls)) > cancelBeforeInterrupt);
    await page.getByRole('button', { name: 'Stop voice listening' }).click();
    pass('E2E 6, 8 & 9: SpeechRecognition submits query, Gemini response uses female voice config, and interruption cancels active speech');

    // 7. Camera visual alert uses same centralized female voice
    await page.goto(`${APP_URL}/vision?tab=camera&monitor=true`, { waitUntil: 'networkidle' });
    await page.evaluate(() => {
      window.__voiceUpgrade.emitVoicesChanged([
        { name: 'Microsoft Neerja Online (Natural) - English (India)', lang: 'en-IN', localService: false, default: false, voiceURI: 'neerja' },
      ]);
      window.__voiceUpgrade.utterances.length = 0;
    });
    await page.getByRole('button', { name: 'Enable voice alerts' }).click();
    await page.getByRole('button', { name: 'Start Monitoring' }).click();
    await page.waitForFunction(() => window.__voiceUpgrade.utterances.length >= 1, null, { timeout: 10000 });
    const camAlertU = await page.evaluate(() => window.__voiceUpgrade.utterances[0]);
    assert.equal(camAlertU.voiceURI, 'neerja');
    assert.equal(camAlertU.rate, 0.95);
    assert.equal(camAlertU.pitch, 1.05);
    await page.getByRole('button', { name: 'Stop Monitoring' }).click();
    pass('E2E 7: Camera spoken alerts use the exact same centralized female voice configuration');

    await context.close();
  } finally {
    await browser?.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

async function main() {
  const pass = (msg) => console.log(`PASS: ${msg}`);
  runVoiceSelectionUnitTests(pass);
  await runVoicePlaywrightE2E(pass);
  console.log('\nALL FEMALE VOICE UPGRADE TESTS PASSED.');
}

main().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
