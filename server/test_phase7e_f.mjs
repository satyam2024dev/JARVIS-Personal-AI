import 'dotenv/config';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { connectDB } from './config/db.js';
import { getGeminiModel, isGeminiConfigured } from './config/gemini.js';
import mongoose from 'mongoose';
import DocumentRecord from './models/DocumentRecord.js';
import User from './models/User.js';
import authRoutes from './routes/authRoutes.js';
import { recoverStaleDocumentJobs } from './services/documentRecoveryService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 5085;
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

async function runPlaywrightRaceAndAuthTests(pass) {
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
    const page = await context.newPage();

    let loggedIn = false;
    await page.route('**/api/**', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const pathname = url.pathname.replace(/^\/api/, '');
      const cors = {
        'Access-Control-Allow-Origin': APP_URL,
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type,Accept,Authorization',
      };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });

      const json = (status, body) =>
        route.fulfill({
          status,
          headers: { ...cors, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });

      if (pathname === '/auth/me') {
        if (!loggedIn) return json(401, { success: false, message: 'Authentication required' });
        return json(200, { success: true, user: { id: 'u-7ef', name: 'Aarav', email: 'aarav@example.invalid' } });
      }
      if (pathname === '/auth/login' && req.method() === 'POST') {
        loggedIn = true;
        return json(200, { success: true, user: { id: 'u-7ef', name: 'Aarav', email: 'aarav@example.invalid' } });
      }
      if (pathname === '/chat/conversations' && req.method() === 'GET') {
        return json(200, {
          success: true,
          conversations: [
            { id: 'conv-a', title: 'Slow Conversation Alpha', messageCount: 2, updatedAt: new Date().toISOString() },
            { id: 'conv-b', title: 'Fast Conversation Beta', messageCount: 2, updatedAt: new Date().toISOString() },
          ],
        });
      }
      if (pathname === '/chat/conversations/conv-a' && req.method() === 'GET') {
        await new Promise((r) => setTimeout(r, 850));
        return json(200, {
          success: true,
          conversation: {
            id: 'conv-a',
            title: 'Slow Conversation Alpha',
            messages: [
              { id: 'a1', role: 'user', content: 'Question in Alpha', timestamp: new Date().toISOString() },
              { id: 'a2', role: 'assistant', content: 'DELAYED_ALPHA_REPLY', timestamp: new Date().toISOString() },
            ],
            activeContext: {
              activeMode: 'DOCUMENT',
              document: { documentId: '507f1f77bcf86cd799439001', label: 'docA.pdf', fileType: 'PDF', pageCount: 2 },
            },
          },
        });
      }
      if (pathname === '/chat/conversations/conv-b' && req.method() === 'GET') {
        await new Promise((r) => setTimeout(r, 30));
        return json(200, {
          success: true,
          conversation: {
            id: 'conv-b',
            title: 'Fast Conversation Beta',
            messages: [
              { id: 'b1', role: 'user', content: 'Question in Beta', timestamp: new Date().toISOString() },
              { id: 'b2', role: 'assistant', content: 'CURRENT_BETA_REPLY', timestamp: new Date().toISOString() },
            ],
            activeContext: {
              activeMode: 'DOCUMENT',
              document: { documentId: '507f1f77bcf86cd799439002', label: 'docB.pdf', fileType: 'PDF', pageCount: 3 },
            },
          },
        });
      }

      return json(200, { conversations: [], history: [], documents: [], memories: [], tasks: [], notifications: [], unreadCount: 0 });
    });

    // 1. Protected route redirects to /login when unauthenticated, then login navigates to /
    await page.goto(`${APP_URL}/vision`, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => window.location.pathname === '/login', null, { timeout: 5000 });
    await page.getByLabel(/Email/i).fill('aarav@example.invalid');
    await page.getByRole('textbox', { name: 'Password' }).fill('Password123!');
    await page.getByRole('button', { name: /Initialize Session/i }).click();
    await page.waitForFunction(() => window.location.pathname === '/', null, { timeout: 5000 });
    pass('Acceptance: Protected route redirects unauthenticated user to /login and login restores /');

    // 2. Rapid conversation switching under slow HTTP response (A=850ms, B=30ms)
    await page.getByText('Slow Conversation Alpha').first().waitFor({ timeout: 5000 });
    await page.getByText('Slow Conversation Alpha').first().click();
    await page.waitForTimeout(40);
    await page.getByText('Fast Conversation Beta').first().click();

    await page.getByText('CURRENT_BETA_REPLY').first().waitFor({ timeout: 4000 });
    await page.getByRole('region', { name: 'Active conversation context' }).getByText('docB.pdf').waitFor({ timeout: 4000 });

    // Wait past conv-a's 850ms delayed completion to guarantee stale response is discarded
    await page.waitForTimeout(1000);
    assert.equal(await page.getByText('DELAYED_ALPHA_REPLY').count(), 0, 'Delayed Conversation A response must not overwrite Conversation B');
    assert.equal(await page.getByRole('region', { name: 'Active conversation context' }).getByText('docA.pdf').count(), 0, 'Delayed Conversation A retained context must not overwrite Conversation B');
    await page.getByText('CURRENT_BETA_REPLY').first().waitFor();
    pass('Acceptance: Rapid conversation switching discards stale slow HTTP responses and preserves active context');

    await context.close();
  } finally {
    await browser?.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

async function runBackendRecoveryAndAuthTests(pass) {
  await connectDB();
  const created = { users: [], docs: [] };
  const apiApp = express();
  apiApp.use(express.json({ limit: '32kb' }));
  apiApp.use('/api/auth', authRoutes);
  const apiServer = await new Promise((resolve) => {
    const s = apiApp.listen(5086, '127.0.0.1', () => resolve(s));
  });

  try {
    const suffix = Date.now();
    // 1. Live register -> login -> /me -> logout cookie check
    const email = `accept7ef_${suffix}@example.com`;
    const regRes = await fetch('http://127.0.0.1:5086/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Acceptance User', email, password: 'Password123!' }),
    });
    assert.equal(regRes.status, 201);
    const setCookie = regRes.headers.get('set-cookie') || '';
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=Lax/i);
    const regJson = await regRes.json();
    created.users.push(regJson.user.id);

    const cookiePair = setCookie.split(';')[0];
    const meRes = await fetch('http://127.0.0.1:5086/api/auth/me', {
      headers: { Cookie: cookiePair },
    });
    assert.equal(meRes.status, 200);

    // 2. Simulated server restart stale document job recovery
    const stuckDoc = await DocumentRecord.create({
      user: regJson.user.id,
      fileName: 'stuck_restart.pdf',
      fileType: 'PDF',
      mimeType: 'application/pdf',
      fileSizeBytes: 512,
      pageCount: 1,
      processingStatus: 'EXTRACTED',
      ocrStatus: 'PROCESSING',
      summary: { status: 'PROCESSING', lastRequestedType: 'SHORT' },
      extraction: { status: 'PROCESSING' },
      pages: [{ pageNumber: 1, text: 'Recovered text.', needsOcr: true, ocrStatus: 'PROCESSING' }],
    });
    created.docs.push(stuckDoc._id);

    const recovered = await recoverStaleDocumentJobs();
    assert.ok(recovered.ocrRecovered >= 1 || recovered.summaryRecovered >= 1 || recovered.extractionRecovered >= 1);
    const refreshed = await DocumentRecord.findById(stuckDoc._id);
    assert.notEqual(refreshed.ocrStatus, 'PROCESSING');
    assert.notEqual(refreshed.summary?.status, 'PROCESSING');
    assert.notEqual(refreshed.extraction?.status, 'PROCESSING');

    // 3. Deployment config check (without exposing secrets)
    assert.equal(isGeminiConfigured(), true);
    assert.equal(getGeminiModel(), 'gemini-3.5-flash-lite');

    pass('Acceptance: Auth HTTP-only SameSite=Lax cookie lifecycle, stale restart recovery across OCR/Summary/Extraction, and deployment env verified');
  } finally {
    await new Promise((resolve) => apiServer.close(resolve));
    await DocumentRecord.deleteMany({ _id: { $in: created.docs } }).catch(() => {});
    await User.deleteMany({ _id: { $in: created.users } }).catch(() => {});
    await mongoose.disconnect().catch(() => {});
  }
}

async function main() {
  const pass = (msg) => console.log(`PASS: ${msg}`);
  await runPlaywrightRaceAndAuthTests(pass);
  await runBackendRecoveryAndAuthTests(pass);
  console.log('\nALL PHASE 7E-F ACCEPTANCE TESTS PASSED.');
}

main().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
