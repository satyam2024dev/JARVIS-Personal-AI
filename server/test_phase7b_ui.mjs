import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chromium } from 'playwright';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CLIENT_DIR = path.resolve(__dirname, '../client');
const PREVIEW_PORT = 4179;
const PREVIEW_URL = `http://127.0.0.1:${PREVIEW_PORT}`;

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {
      // Wait for boot
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Timed out waiting for vite preview');
}

async function runUiTests() {
  const previewProc = spawn(
    process.env.ComSpec || 'cmd.exe',
    ['/d', '/c', 'npm.cmd', 'run', 'preview', '--', '--port', String(PREVIEW_PORT), '--host', '127.0.0.1'],
    { cwd: CLIENT_DIR, stdio: 'pipe', windowsHide: true }
  );

  let browser;
  try {
    await waitForServer(PREVIEW_URL);
    browser = await chromium.launch({ headless: true, channel: 'msedge' });

    // Scenario A: Mock authenticated session + supported getDisplayMedia lifecycle
    const context = await browser.newContext({ viewport: { width: 1280, height: 850 } });
    const page = await context.newPage();

    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // Stub backend API endpoints for deterministic isolated UI component tests
    await page.route('**/api/auth/me', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          user: { id: 'ui-test-user', name: 'Test Operator', email: 'test@jarvis.local', role: 'USER' },
        }),
      })
    );
    await page.route('**/api/chat/conversations', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, conversations: [] }) })
    );
    await page.route('**/api/notifications**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, notifications: [], unreadCount: 0 }) })
    );
    await page.route('**/api/vision/history**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, count: 0, history: [] }) })
    );

    let uploadCalledBeforeConfirm = false;
    await page.route('**/api/vision/screen/analyze', (route) => {
      uploadCalledBeforeConfirm = true;
      route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          analysisId: 'mock-screen-1',
          record: {
            id: 'mock-screen-1',
            sourceType: 'SCREEN',
            fileName: 'screen.png',
            mimeType: 'image/png',
            fileSizeBytes: 1200,
            prompt: 'Analyze screen',
            analysis: {
              category: 'SCREENSHOT',
              summary: 'Mocked Playwright screen capture analyzed.',
              detectedApplication: 'Test Canvas',
              confidence: 'HIGH',
              answer: 'Analysis ready.',
            },
            exchanges: [],
            model: 'gemini-3.5-flash-lite',
            createdAt: new Date().toISOString(),
          },
        }),
      });
    });

    // Inject deterministic browser getDisplayMedia mock supporting Denial -> Success + track.stop() tracking
    await page.addInitScript(() => {
      window.__screenMockMode = 'DENY';
      window.__stoppedTrackCount = 0;

      if (!navigator.mediaDevices) {
        Object.defineProperty(navigator, 'mediaDevices', { value: {}, configurable: true });
      }

      navigator.mediaDevices.getDisplayMedia = async () => {
        if (window.__screenMockMode === 'DENY') {
          const err = new Error('Permission denied');
          err.name = 'NotAllowedError';
          throw err;
        }

        const canvas = document.createElement('canvas');
        canvas.width = 320;
        canvas.height = 180;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#061224';
        ctx.fillRect(0, 0, 320, 180);
        ctx.fillStyle = '#00e5ff';
        ctx.fillRect(40, 40, 240, 90);

        const stream = canvas.captureStream(5);
        for (const track of stream.getTracks()) {
          const origStop = track.stop.bind(track);
          track.stop = () => {
            window.__stoppedTrackCount += 1;
            return origStop();
          };
          track.getSettings = () => ({ displaySurface: 'monitor' });
        }
        return stream;
      };
    });

    await page.goto(`${PREVIEW_URL}/vision`, { waitUntil: 'networkidle' });

    // 1. Switch to Screen Intelligence tab & verify rendering
    await page.getByRole('button', { name: /Screen Intelligence/i }).click();
    await page.getByText(/Screen Capture Control/i).waitFor();
    console.log('PASS: 1. Screen capture component rendering — Screen Intelligence panel rendered');

    // 2. Test permission denial handling
    await page.getByRole('button', { name: /Start Screen Capture/i }).click();
    await page.getByText(/Screen capture permission was denied/i).waitFor();
    console.log('PASS: 2. Capture permission denial — Displayed explicit permission error');

    // 4 & 6. Start capture -> Stop capture cleans up tracks
    await page.evaluate(() => {
      window.__screenMockMode = 'ALLOW';
    });
    await page.getByRole('button', { name: /Start Screen Capture/i }).click();
    await page.getByText(/LIVE LOCAL PREVIEW/i).waitFor();

    await page.getByRole('button', { name: /Stop Capture/i }).click();
    const stoppedAfterStopBtn = await page.evaluate(() => window.__stoppedTrackCount);
    assert.ok(stoppedAfterStopBtn >= 1, 'Expected Stop Capture to call track.stop()');

    // 4, 5 & 7. Capture screenshot preview -> confirmation gate blocks upload -> Retake -> Confirm -> Upload
    await page.getByRole('button', { name: /Start Screen Capture/i }).click();
    await page.getByRole('button', { name: /Capture Screenshot/i }).click();
    await page.getByAltText('Captured screen preview').waitFor();

    const stoppedAfterSnapshot = await page.evaluate(() => window.__stoppedTrackCount);
    assert.ok(stoppedAfterSnapshot >= 2, 'Expected capturing still frame to stop live media tracks');

    const analyzeBtn = page.getByRole('button', { name: /^Analyze Screenshot$/i });
    assert.equal(await analyzeBtn.isDisabled(), true, 'Analyze Screenshot must remain disabled without confirmation');
    assert.equal(uploadCalledBeforeConfirm, false, 'Screenshot must NEVER auto-upload without confirmation');

    // Test Retake Screenshot
    await page.getByRole('button', { name: /Retake Screenshot/i }).click();
    await page.getByRole('button', { name: /Capture Screenshot/i }).click();
    await page.getByAltText('Captured screen preview').waitFor();

    // Check confirmation checkbox -> Analyze becomes enabled & submits
    await page.getByRole('checkbox').check();
    assert.equal(await analyzeBtn.isDisabled(), false);
    await analyzeBtn.click();
    await page.getByText('Mocked Playwright screen capture analyzed.').waitFor();
    console.log('PASS: 4, 5, 6 & 7. Preview, Retake, Track cleanup & Confirmation gate — All UI flows verified');

    assert.equal(pageErrors.length, 0, `Unexpected page errors: ${pageErrors.join('; ')}`);

    // Scenario B: Unsupported browser check (no getDisplayMedia)
    const unsupContext = await browser.newContext({ viewport: { width: 1280, height: 850 } });
    const unsupPage = await unsupContext.newPage();
    await unsupPage.route('**/api/auth/me', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          user: { id: 'ui-test-user', name: 'Test Operator', email: 'test@jarvis.local', role: 'USER' },
        }),
      })
    );
    await unsupPage.route('**/api/chat/conversations', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, conversations: [] }) })
    );
    await unsupPage.route('**/api/notifications**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, notifications: [], unreadCount: 0 }) })
    );
    await unsupPage.route('**/api/vision/history**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, count: 0, history: [] }) })
    );
    await unsupPage.addInitScript(() => {
      Object.defineProperty(navigator, 'mediaDevices', {
        value: { getUserMedia: undefined },
        configurable: true,
      });
    });

    await unsupPage.goto(`${PREVIEW_URL}/vision`, { waitUntil: 'networkidle' });
    await unsupPage.getByRole('button', { name: /Screen Intelligence/i }).click();
    await unsupPage.getByText(/Screen Capture Unavailable/i).waitFor();
    console.log('PASS: 3. Unsupported browser behavior — Rendered graceful fallback notice');

    console.log('\nALL PHASE 7B UI COMPONENT TESTS PASSED.');
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (previewProc.pid) {
      spawnSync('taskkill', ['/PID', String(previewProc.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    }
  }
}

runUiTests().catch((err) => {
  console.error('UI TEST FAILURE:', err);
  process.exit(1);
});
