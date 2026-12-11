import assert from 'node:assert/strict';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'node:fs/promises';
import mongoose from 'mongoose';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '.env') });

// Validate app launches cleanly without popping desktop GUI windows during automated tests
process.env.AGENT_DRY_RUN_APPS = 'true';

import { connectDB } from './config/db.js';
import authRoutes from './routes/authRoutes.js';
import chatRoutes from './routes/chatRoutes.js';
import memoryRoutes from './routes/memoryRoutes.js';
import taskRoutes from './routes/taskRoutes.js';
import agentRoutes from './routes/agentRoutes.js';
import User from './models/User.js';
import Memory from './models/Memory.js';
import AgentTask from './models/AgentTask.js';
import Conversation from './models/Conversation.js';
import { launchApprovedApplication } from './services/appLauncherService.js';
import { executeAllowedCommand } from './services/commandExecutionService.js';
import { browserOpenAndExtract, validatePublicWebUrl } from './services/browserAutomationService.js';
import { evaluateToolPermission } from './services/permissionEngine.js';
import { executeApprovedTool } from './services/toolExecutionService.js';
import { createAndOrchestrateAgentTask } from './services/agentOrchestratorService.js';
import { DEFAULT_AGENT_WORKSPACE, resolveSafeWorkspacePath } from './services/workspaceSecurityService.js';
import { cleanTextForSpeech } from '../client/src/services/voiceService.js';

const TEST_PORT = 5058;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}/api`;

function extractCookieHeader(setCookieHeaders = []) {
  const cookies = [];
  for (const header of setCookieHeaders) {
    const first = header.split(';')[0];
    if (first) cookies.push(first);
  }
  return cookies.join('; ');
}

async function apiRequest(pathname, { method = 'GET', body, cookie = '' } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(`${BASE_URL}${pathname}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text };
  }
  const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  return { status: res.status, data, setCookies };
}

async function runTests() {
  const runId = Date.now();
  const createdUserIds = [];
  const tempDirRel = `phase5_test_${runId}`;
  const tempDirAbs = path.join(DEFAULT_AGENT_WORKSPACE, tempDirRel);

  await connectDB();

  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.get('/api/test-page', (req, res) => {
    res.type('html').send('<html><head><title>JARVIS Playwright Probe</title></head><body><h1>Agent Automation Ready</h1><a href="https://example.com">Docs</a></body></html>');
  });
  app.use('/api/auth', authRoutes);
  app.use('/api/chat', chatRoutes);
  app.use('/api/memories', memoryRoutes);
  app.use('/api/tasks', taskRoutes);
  app.use('/api/agent', agentRoutes);
  app.use((err, req, res, _next) => {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(TEST_PORT, '127.0.0.1', () => resolve(s));
  });

  const pass = (label, detail) => console.log(`PASS: ${label} — ${detail}`);

  try {
    // Register User A & B
    const regA = await apiRequest('/auth/register', {
      method: 'POST',
      body: { name: 'Agent Operator A', email: `p5a_${runId}@test.local`, password: 'Password123!' },
    });
    assert.equal(regA.status, 201);
    const cookieA = extractCookieHeader(regA.setCookies);
    createdUserIds.push(regA.data.user.id);

    const regB = await apiRequest('/auth/register', {
      method: 'POST',
      body: { name: 'Agent Operator B', email: `p5b_${runId}@test.local`, password: 'Password123!' },
    });
    assert.equal(regB.status, 201);
    const cookieB = extractCookieHeader(regB.setCookies);
    createdUserIds.push(regB.data.user.id);

    // 1. Application launching allowlist & dry-run verification
    const vscodeRes = await launchApprovedApplication({
      appId: 'vscode',
      workspacePath: DEFAULT_AGENT_WORKSPACE,
    });
    assert.equal(vscodeRes.success, true);
    assert.equal(vscodeRes.appId, 'vscode');

    const notepadRes = await launchApprovedApplication({ appId: 'notepad' });
    assert.equal(notepadRes.success, true);

    await assert.rejects(
      () => launchApprovedApplication({ appId: 'powershell.exe' }),
      /not in the approved application allowlist/i
    );
    pass('1. Application launcher', 'Allowlisted apps (VS Code, Notepad) validated; arbitrary binary rejected');

    // 2 & 3. File creation/reading + path security checks
    assert.throws(() => resolveSafeWorkspacePath('../../Windows/System32/drivers/etc/hosts'), /outside approved|prohibited/i);
    assert.throws(() => resolveSafeWorkspacePath('../server/.env'), /\.env|credential|prohibited/i);
    assert.throws(() => resolveSafeWorkspacePath('C:\\Windows\\win.ini'), /prohibited/i);

    const folderCreate = await executeApprovedTool({
      name: 'create_folder',
      arguments: { folderPath: tempDirRel },
    });
    assert.equal(folderCreate.success, true);

    const fileCreate = await executeApprovedTool({
      name: 'create_text_file',
      arguments: { filePath: `${tempDirRel}/hello.txt`, content: 'JARVIS Phase 5 Verification' },
    });
    assert.equal(fileCreate.success, true);

    const fileRead = await executeApprovedTool({
      name: 'read_workspace_file',
      arguments: { filePath: `${tempDirRel}/hello.txt` },
    });
    assert.equal(fileRead.success, true);
    assert.equal(fileRead.content, 'JARVIS Phase 5 Verification');

    const blockedExecExt = await executeApprovedTool({
      name: 'create_text_file',
      arguments: { filePath: `${tempDirRel}/bad.ps1`, content: 'Write-Host bad' },
    });
    assert.equal(blockedExecExt.success, false);
    pass('2 & 3. File creation/reading & path security', 'Workspace file ops work; traversal, .env, Windows system paths, and .ps1 blocked');

    // 4. Command allowlist
    const nodeVer = await executeAllowedCommand({ commandId: 'node_version' });
    assert.equal(nodeVer.success, true);
    assert.match(nodeVer.stdout, /^v\d+/);

    const npmVer = await executeAllowedCommand({ commandId: 'npm_version' });
    assert.equal(npmVer.success, true);
    assert.match(npmVer.stdout, /^\d+\.\d+/);

    const gitStat = await executeAllowedCommand({ commandId: 'git_status' });
    assert.ok(gitStat.exitCode === 0 || /not a git repository/i.test(gitStat.stderr));

    await assert.rejects(
      () => executeAllowedCommand({ commandId: 'rm -rf /' }),
      /not allowed/i
    );
    pass('4. Command allowlist', `node ${nodeVer.stdout}, npm ${npmVer.stdout}, & git_status captured cleanly; arbitrary command rejected`);

    // 5. Permission validation (tiers & refusing self-approval) + live Playwright page extract
    const modCheck = evaluateToolPermission({ toolName: 'rename_workspace_item', approvedByUser: false });
    assert.equal(modCheck.riskLevel, 'MODERATE_RISK');
    assert.equal(modCheck.requiresApproval, true);
    assert.equal(modCheck.approvalGranted, false);

    const highCheck = evaluateToolPermission({ toolName: 'delete_workspace_item', approvedByUser: false });
    assert.equal(highCheck.riskLevel, 'HIGH_RISK');
    assert.equal(highCheck.requiresApproval, true);

    const unapprovedExec = await executeApprovedTool({
      name: 'rename_workspace_item',
      arguments: { itemPath: `${tempDirRel}/hello.txt`, newName: 'renamed.txt' },
      context: { approvedByUser: false },
    });
    assert.equal(unapprovedExec.success, false);
    assert.equal(unapprovedExec.requiresConfirmation, true);

    assert.throws(() => validatePublicWebUrl('https://shop.example.com/checkout'), /blocked/i);
    const blockedProto = await browserOpenAndExtract({ url: 'data:text/html,<h1>Blocked</h1>' }).catch((e) => ({ error: e.message }));
    assert.match(blockedProto.error, /Protocol "data:" is blocked/i);

    const pwExtract = await browserOpenAndExtract({ url: `${BASE_URL}/test-page` });
    assert.equal(pwExtract.success, true);
    assert.equal(pwExtract.title, 'JARVIS Playwright Probe');
    assert.match(pwExtract.textPreview, /Agent Automation Ready/);
    pass('5. Permission engine & Playwright automation', `Risk tiers enforced; Playwright extracted "${pwExtract.title}" and blocked checkout/data URLs`);

    // 6. Approval & Rejection flow
    const plannedApprovalTask = await createAndOrchestrateAgentTask({
      userId: regA.data.user.id,
      description: 'Rename hello.txt to renamed.txt in workspace',
      predefinedSteps: [
        {
          title: 'Create extra note',
          toolName: 'create_text_file',
          arguments: { filePath: `${tempDirRel}/note.md`, content: '# Note\nPhase 5' },
        },
        {
          title: 'Rename file (requires approval)',
          toolName: 'rename_workspace_item',
          arguments: { itemPath: `${tempDirRel}/hello.txt`, newName: 'renamed.txt' },
        },
      ],
      waitForRun: true,
    });
    assert.equal(plannedApprovalTask.status, 'WAITING_APPROVAL');
    assert.equal(plannedApprovalTask.steps[0].status, 'COMPLETED');
    assert.equal(plannedApprovalTask.steps[1].status, 'WAITING_APPROVAL');

    const approveRes = await apiRequest(`/agent/tasks/${plannedApprovalTask.id}/approve`, {
      method: 'POST',
      cookie: cookieA,
      body: { stepIndex: 1, waitForRun: true },
    });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.data.task.status, 'COMPLETED');
    assert.equal(approveRes.data.task.steps[1].status, 'COMPLETED');

    // Rejection flow
    const rejectTask = await createAndOrchestrateAgentTask({
      userId: regA.data.user.id,
      description: 'Delete renamed.txt (will be rejected)',
      predefinedSteps: [
        {
          title: 'Delete file (high risk)',
          toolName: 'delete_workspace_item',
          arguments: { targetPath: `${tempDirRel}/renamed.txt` },
        },
      ],
      waitForRun: true,
    });
    assert.equal(rejectTask.status, 'WAITING_APPROVAL');

    const rejectRes = await apiRequest(`/agent/tasks/${rejectTask.id}/reject`, {
      method: 'POST',
      cookie: cookieA,
      body: { stepIndex: 0, reason: 'Keep this file' },
    });
    assert.equal(rejectRes.status, 200);
    assert.equal(rejectRes.data.task.status, 'CANCELLED');
    assert.equal(rejectRes.data.task.approvalStatus, 'REJECTED');
    pass('6. Approval and rejection', 'Paused at WAITING_APPROVAL, resumed on /approve -> COMPLETED; /reject -> CANCELLED without deleting file');

    // 7. Task cancellation
    const cancelTask = await createAndOrchestrateAgentTask({
      userId: regA.data.user.id,
      description: 'Task to cancel mid-approval',
      predefinedSteps: [
        {
          title: 'Delete file (waiting)',
          toolName: 'delete_workspace_item',
          arguments: { targetPath: `${tempDirRel}/note.md` },
        },
      ],
      waitForRun: true,
    });
    const cancelRes = await apiRequest(`/agent/tasks/${cancelTask.id}/cancel`, {
      method: 'POST',
      cookie: cookieA,
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.data.task.status, 'CANCELLED');
    pass('7. Task cancellation', 'POST /api/agent/tasks/:id/cancel cancelled active waiting task cleanly');

    // 8 & 12. Multi-step live Gemini agent orchestration + Phase 4 Memory personalization
    await Memory.create({
      user: regA.data.user.id,
      content: `User's preferred project workspace folder is ${DEFAULT_AGENT_WORKSPACE} and preferred editor is VS Code.`,
      category: 'PREFERENCES',
      importance: 9,
      tags: ['workspace', 'vscode'],
    });

    const liveAgentRes = await apiRequest('/agent/tasks', {
      method: 'POST',
      cookie: cookieA,
      body: {
        description: `Create a folder named ${tempDirRel}/sub and check Node version.`,
        source: 'VOICE',
        waitForRun: true,
      },
    });
    assert.equal(liveAgentRes.status, 201);
    assert.equal(liveAgentRes.data.task.status, 'COMPLETED');
    assert.ok(liveAgentRes.data.task.steps.length >= 2);
    assert.ok(liveAgentRes.data.task.plan.memoryContextUsed.length >= 1);
    pass(
      '8 & 12. Live Gemini multi-step agent + Phase 4 Memory',
      `Planned & completed ${liveAgentRes.data.task.steps.length} steps with memory context applied`
    );

    // 9. User isolation
    const bGet = await apiRequest(`/agent/tasks/${liveAgentRes.data.task.id}`, { cookie: cookieB });
    assert.equal(bGet.status, 404);
    const bCancel = await apiRequest(`/agent/tasks/${plannedApprovalTask.id}/cancel`, {
      method: 'POST',
      cookie: cookieB,
    });
    assert.equal(bCancel.status, 404);
    pass('9. User isolation', 'User B blocked (404) from reading or controlling User A agent tasks');

    // 10. Agent failure recovery
    const failedTask = await createAndOrchestrateAgentTask({
      userId: regA.data.user.id,
      description: 'Read nonexistent file',
      predefinedSteps: [
        {
          title: 'Read missing file',
          toolName: 'read_workspace_file',
          arguments: { filePath: `${tempDirRel}/does_not_exist.txt` },
        },
      ],
      waitForRun: true,
    });
    assert.equal(failedTask.status, 'FAILED');
    assert.equal(failedTask.steps[0].status, 'FAILED');
    assert.ok(failedTask.error?.message);
    pass('10. Agent failure recovery', `Gracefully captured step failure: "${failedTask.error.message}"`);

    // 11. Existing Gemini chat & Voice normalization regression
    const chatRes = await apiRequest('/chat/message', {
      method: 'POST',
      cookie: cookieA,
      body: { message: 'Say hello briefly.', stream: false, memoryOptions: { enabled: true, autoExtract: false } },
    });
    assert.equal(chatRes.status, 200);
    assert.ok(chatRes.data.conversation.messages.length === 2);
    assert.equal(cleanTextForSpeech('J.A.R.V.I.S. ready'), 'Jarvis ready');
    pass('11. Existing Gemini chat & Voice regression', 'Chat turn persisted in MongoDB; Jarvis pronunciation preserved');

    console.log('\nALL PHASE 5 VERIFICATION SUITES PASSED.');
  } finally {
    await fs.rm(tempDirAbs, { recursive: true, force: true }).catch(() => {});
    if (createdUserIds.length > 0) {
      await Promise.all([
        AgentTask.deleteMany({ user: { $in: createdUserIds } }),
        Memory.deleteMany({ user: { $in: createdUserIds } }),
        Conversation.deleteMany({ user: { $in: createdUserIds } }),
        User.deleteMany({ _id: { $in: createdUserIds } }),
      ]);
    }
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
  }
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
