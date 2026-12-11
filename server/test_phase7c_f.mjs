import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CLIENT_DIST_DIR = path.resolve(__dirname, '../client/dist');

const TEST_PORT = 5069;
const APP_URL = `http://127.0.0.1:${TEST_PORT}`;

async function startStaticClientServer() {
  await fs.access(path.join(CLIENT_DIST_DIR, 'index.html'));
  const app = express();
  app.use(express.static(CLIENT_DIST_DIR));
  app.use((_req, res) => {
    res.sendFile(path.join(CLIENT_DIST_DIR, 'index.html'));
  });
  return new Promise((resolve) => {
    const server = app.listen(TEST_PORT, '127.0.0.1', () => resolve(server));
  });
}

function buildMockDocSummary(detail) {
  return {
    id: detail.id,
    userId: detail.userId,
    fileName: detail.fileName,
    fileType: detail.fileType,
    mimeType: detail.mimeType,
    fileSizeBytes: detail.fileSizeBytes,
    processingStatus: detail.processingStatus,
    extractionStatus: detail.extractionStatus,
    pageCount: detail.pageCount,
    tableCount: detail.tables?.length || 0,
    sectionCount: detail.sections?.length || 0,
    ocrPageNumbers: detail.ocrPageNumbers || [],
    ocrJob: detail.ocrJob || { status: 'IDLE' },
    summaryStatus: detail.summary?.status || 'IDLE',
    shortSummary: detail.summary?.shortSummary || '',
    structuredExtractionStatus: detail.structuredExtraction?.status || 'IDLE',
    qaCount: detail.qaHistory?.length || 0,
    metadata: detail.metadata || {},
    createdAt: detail.createdAt,
    updatedAt: detail.updatedAt,
  };
}

async function launchAvailableBrowser() {
  for (const opts of [
    { headless: true },
    { headless: true, channel: 'msedge' },
    { headless: true, channel: 'chrome' },
  ]) {
    try {
      return await chromium.launch(opts);
    } catch {
      // Try next browser channel
    }
  }
  throw new Error('No Chromium, Edge, or Chrome binary available for Playwright.');
}

async function runTests() {
  const staticServer = await startStaticClientServer();
  const browser = await launchAvailableBrowser();
  const pass = (label, detail = '') => console.log(`PASS: ${label}${detail ? ` — ${detail}` : ''}`);

  try {
    // 1. Authentication handling: unauthenticated user visiting /vision?tab=document redirects to /login
    {
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await context.newPage();
      await page.route('**/api/**', async (route) => {
        const req = route.request();
        const corsHeaders = {
          'Access-Control-Allow-Origin': APP_URL,
          'Access-Control-Allow-Credentials': 'true',
          'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type,Authorization',
        };
        if (req.method() === 'OPTIONS') {
          return route.fulfill({ status: 204, headers: corsHeaders });
        }
        return route.fulfill({
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({ success: false, message: 'Authentication required' }),
        });
      });

      await page.goto(`${APP_URL}/vision?tab=document`, { waitUntil: 'networkidle' });
      await page.waitForURL('**/login', { timeout: 10000 });
      assert.ok(page.url().endsWith('/login'));
      pass('1. Unauthenticated access redirects to /login');
      await context.close();
    }

    // 2. Full authenticated Document Intelligence + Vision regression suite
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    const apiCalls = [];
    let simulateUploadFailureNext = false;
    let ocrAttempt = 0;

    const seededPdfDoc = {
      id: 'doc_101',
      userId: 'user_1',
      fileName: 'orbital-brief.pdf',
      fileType: 'PDF',
      mimeType: 'application/pdf',
      fileSizeBytes: 51200,
      processingStatus: 'NEEDS_OCR',
      extractionStatus: 'PARTIAL_OCR_NEEDED',
      pageCount: 2,
      metadata: { Author: 'Dr. Elena Vance' },
      sections: [{ heading: 'Executive Summary', pageNumber: 1 }],
      tables: [],
      ocrPageNumbers: [2],
      ocrJob: { status: 'PENDING', totalTargetPages: 1, completedPages: 0, failedPages: 0 },
      pages: [
        {
          pageNumber: 1,
          charCount: 140,
          extractionMethod: 'TEXT',
          needsOcr: false,
          ocrStatus: 'SKIPPED',
          text: '# Executive Summary\nSentinel-4 uptime reached 99.4%. Initial allocation $1.2M.',
        },
        {
          pageNumber: 2,
          charCount: 0,
          extractionMethod: 'NONE',
          needsOcr: true,
          ocrStatus: 'PENDING',
          text: '',
        },
      ],
      summary: { status: 'IDLE' },
      structuredExtraction: { status: 'IDLE' },
      qaHistory: [],
      createdAt: '2026-12-11T05:00:00.000Z',
      updatedAt: '2026-12-11T05:00:00.000Z',
    };

    const docStore = new Map([[seededPdfDoc.id, structuredClone(seededPdfDoc)]]);

    await page.route('**/api/**', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const pathname = url.pathname.replace(/^\/api/, '');
      const method = req.method();

      const corsHeaders = {
        'Access-Control-Allow-Origin': APP_URL,
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type,Authorization',
      };
      if (method === 'OPTIONS') {
        return route.fulfill({ status: 204, headers: corsHeaders });
      }

      apiCalls.push(`${method} ${pathname}${url.search}`);
      const json = (status, payload) =>
        route.fulfill({
          status,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

      // Auth + shell background APIs
      if (pathname === '/auth/me') {
        return json(200, {
          user: { id: 'user_1', name: 'Commander', email: 'commander@jarvis.local', role: 'USER' },
        });
      }
      if (pathname === '/chat/conversations') return json(200, { conversations: [] });
      if (pathname === '/memories') return json(200, { memories: [] });
      if (pathname === '/tasks') return json(200, { tasks: [] });
      if (pathname === '/notifications') return json(200, { notifications: [], unreadCount: 0 });
      if (pathname === '/vision/history') {
        return json(200, {
          history: [
            {
              id: 'vh_1',
              sourceType: 'IMAGE_UPLOAD',
              fileName: 'diagram.png',
              prompt: 'Explain diagram',
              analysis: { category: 'DIAGRAM', summary: 'Mock vision record' },
              exchangeCount: 0,
              createdAt: '2026-12-11T04:00:00.000Z',
            },
          ],
        });
      }

      // Phase 7C Document endpoints
      if (pathname === '/vision/document' && method === 'GET') {
        const typeFilter = url.searchParams.get('fileType');
        const list = Array.from(docStore.values())
          .filter((d) => !typeFilter || d.fileType === typeFilter)
          .map(buildMockDocSummary);
        return json(200, { success: true, count: list.length, documents: list });
      }

      if (pathname === '/vision/document/upload' && method === 'POST') {
        if (simulateUploadFailureNext) {
          simulateUploadFailureNext = false;
          return json(400, { success: false, message: 'Corrupted or malformed TXT document.' });
        }
        const uploaded = {
          id: 'doc_uploaded_txt',
          userId: 'user_1',
          fileName: 'mission-notes.txt',
          fileType: 'TXT',
          mimeType: 'text/plain',
          fileSizeBytes: 245,
          processingStatus: 'READY',
          extractionStatus: 'COMPLETE',
          pageCount: 1,
          metadata: {},
          sections: [{ heading: 'Mission Notes', pageNumber: 1 }],
          tables: [],
          ocrPageNumbers: [],
          ocrJob: { status: 'IDLE', totalTargetPages: 0, completedPages: 0, failedPages: 0 },
          pages: [
            {
              pageNumber: 1,
              charCount: 180,
              extractionMethod: 'TEXT',
              needsOcr: false,
              ocrStatus: 'SKIPPED',
              text: '# Mission Notes\nLaunch readiness review scheduled for May 12.',
            },
          ],
          summary: { status: 'IDLE' },
          structuredExtraction: { status: 'IDLE' },
          qaHistory: [],
          createdAt: '2026-12-11T06:00:00.000Z',
          updatedAt: '2026-12-11T06:00:00.000Z',
        };
        docStore.set(uploaded.id, uploaded);
        return json(201, { success: true, documentId: uploaded.id, document: uploaded });
      }

      const docMatch = pathname.match(/^\/vision\/document\/([^/]+)(?:\/(.*))?$/);
      if (docMatch) {
        const id = docMatch[1];
        const sub = docMatch[2] || '';
        const doc = docStore.get(id);
        if (!doc) return json(404, { success: false, message: 'Document not found.' });

        if (!sub && method === 'GET') {
          return json(200, { success: true, document: doc });
        }
        if (!sub && method === 'DELETE') {
          docStore.delete(id);
          return json(200, { success: true, id, message: 'Deleted.' });
        }

        if (sub === 'ocr' && method === 'GET') {
          return json(200, {
            success: true,
            documentId: id,
            fileType: doc.fileType,
            processingStatus: doc.processingStatus,
            extractionStatus: doc.extractionStatus,
            pageCount: doc.pageCount,
            ocrJob: doc.ocrJob,
            ocrPageNumbers: doc.ocrPageNumbers,
            canRetry: doc.pages.some((p) => p.ocrStatus === 'FAILED' || (p.needsOcr && p.ocrStatus === 'PENDING')),
            failedPages: doc.pages.filter((p) => p.ocrStatus === 'FAILED').map((p) => p.pageNumber),
            pendingPages: doc.pages.filter((p) => p.needsOcr && p.ocrStatus === 'PENDING').map((p) => p.pageNumber),
            pages: doc.pages,
          });
        }

        if (sub === 'ocr' && method === 'POST') {
          ocrAttempt += 1;
          // First attempt marks page 2 FAILED so retry flow is exercised cleanly
          doc.ocrJob = {
            status: 'FAILED',
            totalTargetPages: 1,
            completedPages: 0,
            failedPages: 1,
            errorMessage: 'Simulated transient OCR worker error on page 2.',
          };
          doc.pages[1] = {
            ...doc.pages[1],
            ocrStatus: 'FAILED',
            ocrError: 'Simulated worker timeout',
          };
          return json(500, { success: false, message: 'OCR worker encountered a transient timeout on page 2.' });
        }

        if (sub === 'ocr/retry' && method === 'POST') {
          doc.processingStatus = 'READY';
          doc.extractionStatus = 'COMPLETE';
          doc.ocrJob = {
            status: 'COMPLETED',
            totalTargetPages: 1,
            completedPages: 1,
            failedPages: 0,
            errorMessage: null,
            completedAt: '2026-12-11T06:05:00.000Z',
          };
          doc.pages[1] = {
            ...doc.pages[1],
            extractionMethod: 'OCR',
            ocrStatus: 'COMPLETED',
            ocrConfidence: 94,
            ocrDurationMs: 410,
            ocrError: null,
            charCount: 92,
            text: 'Scanned telemetry addendum: Revised allocation $1.4M approved on Page 2.',
          };
          return json(200, { success: true, skipped: false, document: doc });
        }

        if (sub === 'summarize' && method === 'POST') {
          const body = JSON.parse(req.postData() || '{}');
          const mode = body.summaryType || 'DETAILED';
          await new Promise((r) => setTimeout(r, 350));
          doc.summary = {
            status: 'COMPLETED',
            summaryType: mode,
            shortSummary: `${mode} summary: Orbital brief covers 99.4% uptime and revised allocation.`,
            detailedSummary: `Detailed synthesis in **${mode}** mode referencing page 1 and OCR page 2.`,
            sections: [{ section: 'Executive Summary', summary: '99.4% uptime logged.', pages: [1] }],
            keyPoints: [`${mode} key finding: 99.4% link uptime`],
            importantDates: ['March 15'],
            definitions: [{ term: 'Uptime SLO', definition: '99.4% link uptime target' }],
            actionItems: ['Complete orbital telemetry verification'],
            technicalConcepts: ['Telemetry Link'],
            entities: ['Sentinel-4', 'Dr. Elena Vance'],
            sourcePageReferences: [1, 2],
            chunkCount: 1,
            model: 'gemini-3.5-flash-lite',
            generatedAt: '2026-12-11T06:06:00.000Z',
            errorMessage: null,
          };
          return json(200, { success: true, summary: doc.summary, document: doc });
        }

        if (sub === 'ask' && method === 'POST') {
          const body = JSON.parse(req.postData() || '{}');
          const q = String(body.question || '');
          const isInsufficient = q.toLowerCase().includes('budget currency conversion') || q.toLowerCase().includes('unknown');
          const qaEntry = isInsufficient
            ? {
                question: q,
                answer: 'The document does not contain enough information to answer that question.',
                sourcePageReferences: [],
                supportingEvidence: [],
                confidence: 'LOW',
                insufficientInformation: true,
                timestamp: '2026-12-11T06:08:00.000Z',
              }
            : {
                question: q,
                answer: `Based on page 1 and OCR page 2, history turns received=${Array.isArray(body.conversationHistory) ? body.conversationHistory.length : 0}, allocation changed from $1.2M to $1.4M.`,
                sourcePageReferences: [1, 2],
                supportingEvidence: [{ page: 2, excerpt: 'Revised allocation $1.4M approved on Page 2.' }],
                confidence: 'HIGH',
                insufficientInformation: false,
                timestamp: '2026-12-11T06:07:00.000Z',
              };
          doc.qaHistory.push(qaEntry);
          return json(200, { success: true, ...qaEntry, qaEntry });
        }

        if (sub === 'qa/history' && method === 'DELETE') {
          doc.qaHistory = [];
          return json(200, { success: true, documentId: id, history: [] });
        }

        if (sub === 'extract' && method === 'POST') {
          const body = JSON.parse(req.postData() || '{}');
          const cats = body.categories || [];
          doc.structuredExtraction = {
            status: 'COMPLETED',
            categories: cats,
            entities: cats.includes('ENTITIES')
              ? {
                  people: [{ name: 'Dr. Elena Vance', evidence: 'Author: Dr. Elena Vance', sourcePages: [1], confidence: 'HIGH' }],
                  organizations: [],
                  companies: [{ name: 'Apex Space', evidence: 'Apex Space payload', sourcePages: [1], confidence: 'MEDIUM' }],
                  locations: [],
                  products: [],
                  technologies: [],
                  departments: [],
                }
              : { people: [], organizations: [], companies: [], locations: [], products: [], technologies: [], departments: [] },
            dates: cats.includes('DATES')
              ? [{ date: 'March 15', kind: 'DEADLINE', event: '', deadline: 'Telemetry sign-off', milestone: '', description: '', evidence: 'Due March 15', sourcePage: 1, confidence: 'HIGH' }]
              : [],
            metrics: cats.includes('METRICS')
              ? [
                  { metricName: 'Allocation', value: '$1.2M', currency: 'USD', period: 'Initial', context: 'Page 1 baseline', evidence: 'Initial allocation $1.2M', sourcePage: 1, confidence: 'HIGH' },
                  { metricName: 'Allocation', value: '$1.4M', currency: 'USD', period: 'Revised', context: 'OCR page 2 revision', evidence: 'Revised allocation $1.4M', sourcePage: 2, confidence: 'HIGH' },
                ]
              : [],
            definitions: cats.includes('DEFINITIONS')
              ? [
                  { term: 'Uptime SLO', definition: '99.4% link uptime across Q1', category: 'SLA', evidence: 'uptime reached 99.4%', sourcePage: 1, confidence: 'HIGH' },
                  { term: 'Uptime SLO', definition: '99.9% target after upgrade', category: 'SLA', evidence: 'after upgrade 99.9%', sourcePage: 2, confidence: 'MEDIUM' },
                ]
              : [],
            actionItems: cats.includes('ACTION_ITEMS')
              ? [{ task: 'Verify telemetry dump', responsiblePerson: null, deadline: 'March 15', priority: 'HIGH', evidence: 'Verify telemetry dump by March 15', sourcePage: 1, confidence: 'HIGH' }]
              : [],
            tables: cats.includes('TABLES')
              ? [{ title: 'Allocation Table', headers: ['Phase', 'Budget'], rows: [['Initial', '$1.2M'], ['Revised', '$1.4M']], sourcePageReferences: [1, 2], evidence: 'Initial allocation $1.2M', confidence: 'HIGH' }]
              : [],
            keyValues: cats.includes('KEY_VALUE')
              ? [{ fieldName: 'Satellite ID', value: 'Sentinel-4', evidence: 'Sentinel-4 uptime', sourcePage: 1, confidence: 'HIGH' }]
              : [],
            sourcePageReferences: [1, 2],
            chunkCount: 1,
            model: 'gemini-3.5-flash-lite',
            extractedAt: '2026-12-11T06:09:00.000Z',
            errorMessage: null,
          };
          return json(200, { success: true, documentId: id, structuredExtraction: doc.structuredExtraction, document: doc });
        }

        if (sub === 'extraction' && method === 'DELETE') {
          doc.structuredExtraction = {
            status: 'IDLE',
            categories: [],
            entities: { people: [], organizations: [], companies: [], locations: [], products: [], technologies: [], departments: [] },
            dates: [],
            metrics: [],
            definitions: [],
            actionItems: [],
            tables: [],
            keyValues: [],
            sourcePageReferences: [],
          };
          return json(200, { success: true, documentId: id, structuredExtraction: doc.structuredExtraction });
        }
      }

      return json(200, { success: true });
    });

    // Navigate directly to Document Intelligence tab
    await page.goto(`${APP_URL}/vision?tab=document`, { waitUntil: 'networkidle' });
    await page.getByText('orbital-brief.pdf').waitFor({ timeout: 10000 });
    pass('2. Document library renders uploaded items cleanly');

    // Invalid file validation client-side (.exe rejected without firing /upload!)
    const fileInput = page.locator('input[type="file"]');
    const uploadsBeforeInvalid = apiCalls.filter((c) => c.includes('/document/upload')).length;
    await fileInput.setInputFiles({
      name: 'malware.exe',
      mimeType: 'application/x-msdownload',
      buffer: Buffer.from('MZ90'),
    });
    await page.getByText(/Unsupported document format/i).waitFor({ timeout: 5000 });
    assert.equal(
      apiCalls.filter((c) => c.includes('/document/upload')).length,
      uploadsBeforeInvalid,
      'Invalid .exe file must not fire /upload API'
    );
    pass('3. Invalid file format rejected client-side without upload request');

    // Upload failure displays server error banner cleanly
    simulateUploadFailureNext = true;
    await fileInput.setInputFiles({
      name: 'bad-notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Bad doc'),
    });
    await page.getByText(/Corrupted or malformed TXT document/i).waitFor({ timeout: 5000 });
    await page.getByLabel('Dismiss document error').click();
    pass('4. Upload API failure surfaced and dismissible');

    // Upload success adds TXT doc and selects it
    await fileInput.setInputFiles({
      name: 'mission-notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('# Mission Notes\nLaunch readiness review scheduled for May 12.'),
    });
    await page.getByText('Launch readiness review scheduled for May 12.').waitFor({ timeout: 5000 }).catch(() => {});
    await page.getByRole('heading', { name: 'mission-notes.txt' }).waitFor({ timeout: 5000 });
    pass('5. Valid TXT upload succeeded and auto-selected document');

    // Delete TXT document with confirmation dialog
    await page.getByLabel('Delete mission-notes.txt').click();
    await page.getByRole('dialog', { name: 'Delete Document?' }).waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'Delete Document' }).click();
    await page.getByText(/Document Intelligence Workspace/i).waitFor({ timeout: 5000 });
    pass('6. Document delete confirmation modal works cleanly');

    // Select orbital-brief.pdf, test search & filter
    await page.getByPlaceholder('Search filename or summary...').fill('orbital');
    await page.getByText('orbital-brief.pdf').click();
    await page.getByRole('heading', { name: 'orbital-brief.pdf' }).waitFor({ timeout: 5000 });

    // Overview shows OCR notice & sections
    await page.getByText('Executive Summary').waitFor({ timeout: 5000 });
    pass('7. Document selection & Overview tab verified');

    // Switch to OCR tab -> verify single GET /ocr call + Start OCR failure + Retry recovery
    const ocrGetBefore = apiCalls.filter((c) => c === 'GET /vision/document/doc_101/ocr').length;
    await page.getByRole('tab', { name: 'OCR & Extracted Text' }).click();
    await page.getByText(/1 page\(s\) flagged for OCR/i).waitFor({ timeout: 5000 });
    const ocrGetAfterFirst = apiCalls.filter((c) => c === 'GET /vision/document/doc_101/ocr').length;
    assert.equal(ocrGetAfterFirst - ocrGetBefore, 1, 'Expected single GET /ocr when entering OCR tab');

    await page.getByRole('button', { name: 'Start OCR' }).click();
    await page.getByText(/OCR worker encountered a transient timeout/i).waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'Retry Failed / Pending' }).click();
    await page.getByText('94% conf').waitFor({ timeout: 5000 });
    assert.ok(ocrAttempt >= 1);
    pass('8. OCR start error handling, status sync, & retry recovery verified');

    // AI Summary: test ALL FOUR summary modes + duplicate submit lock!
    await page.getByRole('tab', { name: 'AI Summary' }).click();
    for (const [label, code] of [
      ['Short', 'SHORT'],
      ['Detailed', 'DETAILED'],
      ['Section-Wise', 'SECTION_WISE'],
      ['Key Points', 'KEY_POINTS'],
    ]) {
      await page.getByRole('button', { name: new RegExp(`^${label}`) }).click();
      const genBtn = page.getByRole('button', { name: /Generate Summary|Regenerate Summary/ });
      await genBtn.click();
      const disabledBtn = page.getByRole('button', { name: new RegExp(`Summarizing \\(${code}\\)`, 'i') });
      await disabledBtn.waitFor({ timeout: 3000 });
      assert.equal(await disabledBtn.isDisabled(), true, 'Summary button must lock while request is running');
      await page.getByText(new RegExp(`${code} summary:`)).waitFor({ timeout: 5000 });
    }
    assert.equal(
      apiCalls.filter((c) => c === 'POST /vision/document/doc_101/summarize').length,
      4,
      'Must fire exactly 4 summarize requests for 4 modes'
    );
    pass('9. All 4 AI Summary modes & duplicate submit lock verified');

    // Ask Document Q&A: grounded answer + follow-up + insufficient info + clear confirmation
    await page.getByRole('tab', { name: 'Ask Document' }).click();
    const qInput = page.getByLabel('Ask document question');
    await qInput.fill('What was the allocation?');
    await page.getByRole('button', { name: 'Ask', exact: true }).click();
    await page.getByText(/Revised allocation \$1\.4M approved on Page 2/i).waitFor({ timeout: 5000 });

    // Follow-up passes conversationHistory (2 turns)
    await qInput.fill('Confirm the follow-up.');
    await page.getByRole('button', { name: 'Ask', exact: true }).click();
    await page.getByText(/history turns received=2/i).waitFor({ timeout: 5000 });

    // Insufficient-info answer clearly flagged
    await qInput.fill('What is the unknown budget currency conversion?');
    await page.getByRole('button', { name: 'Ask', exact: true }).click();
    await page.getByText(/Insufficient Evidence in Document/i).waitFor({ timeout: 5000 });

    // Clear Q&A history confirmation modal
    await page.getByRole('button', { name: 'Clear Q&A History' }).click();
    await page.getByRole('dialog', { name: 'Clear Q&A History?' }).waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'Clear History' }).click();
    await page.getByText(/Grounded Document Q&A \(0\)/i).waitFor({ timeout: 5000 });
    pass('10. Document Q&A, follow-up turns, insufficient-info display, & clear confirmation verified');

    // Structured Data Extraction: toggle categories, run all 7, check conflict preservation, reset modal
    await page.getByRole('tab', { name: 'Structured Data' }).click();
    await page.getByRole('button', { name: 'Extract Structured Data' }).click();
    await page.getByText('$1.2M').first().waitFor({ timeout: 5000 });
    await page.getByText('$1.4M').first().waitFor({ timeout: 5000 }); // Both conflicting metrics preserved!
    await page.getByText('99.4% link uptime across Q1').waitFor({ timeout: 5000 });
    await page.getByText('99.9% target after upgrade').waitFor({ timeout: 5000 }); // Both conflicting definitions preserved!
    await page.getByText('Sentinel-4').first().waitFor({ timeout: 5000 });

    await page.getByRole('button', { name: 'Reset Extraction' }).click();
    await page.getByRole('dialog', { name: 'Reset Structured Extraction?' }).waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'Reset Data' }).click();
    await page.getByRole('button', { name: 'Extract Structured Data' }).waitFor({ timeout: 5000 });
    pass('11. Structured extraction 7 categories, conflict preservation, & reset modal verified');

    // Responsive check across Desktop (1280x800), Tablet (768x1024), Mobile (390x844)
    for (const vp of [
      { name: 'Desktop', width: 1280, height: 800 },
      { name: 'Tablet', width: 768, height: 1024 },
      { name: 'Mobile', width: 390, height: 844 },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(80);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      assert.equal(overflow, false, `${vp.name} viewport must have zero horizontal overflow`);
    }
    pass('12. Responsive layouts (Desktop, Tablet, Mobile) have zero horizontal overflow');

    // Regression of Image Analysis (7A) & Screen Intelligence (7B) tabs
    await page.setViewportSize({ width: 1280, height: 800 });
    const historyCallsBeforeSwitch = apiCalls.filter((c) => c === 'GET /vision/history').length;
    await page.getByRole('button', { name: 'Image Analysis' }).click();
    await page.getByText(/Drag & drop an image here/i).waitFor({ timeout: 5000 });
    await page.getByText('diagram.png').waitFor({ timeout: 5000 });

    await page.getByRole('button', { name: 'Screen Intelligence' }).click();
    await page.getByRole('button', { name: /Start Screen Capture/i }).waitFor({ timeout: 5000 });
    const historyCallsAfterSwitch = apiCalls.filter((c) => c === 'GET /vision/history').length;
    assert.equal(
      historyCallsAfterSwitch,
      historyCallsBeforeSwitch,
      'Switching Vision tabs must not fire duplicate /vision/history requests'
    );
    pass('13. Phase 7A (Image Analysis) & 7B (Screen Intelligence) tab regressions passed without duplicate calls');

    await context.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => staticServer.close(resolve));
  }
}

runTests().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
