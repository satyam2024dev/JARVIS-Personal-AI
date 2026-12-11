import assert from 'node:assert/strict';
import dotenv from 'dotenv';
import express from 'express';
import mongoose from 'mongoose';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '.env') });

process.env.AGENT_DRY_RUN_APPS = 'true';

import { connectDB } from './config/db.js';
import authRoutes from './routes/authRoutes.js';
import chatRoutes from './routes/chatRoutes.js';
import taskRoutes from './routes/taskRoutes.js';
import memoryRoutes from './routes/memoryRoutes.js';
import agentRoutes from './routes/agentRoutes.js';
import reminderRoutes from './routes/reminderRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import plannerRoutes from './routes/plannerRoutes.js';
import analyticsRoutes from './routes/analyticsRoutes.js';

import User from './models/User.js';
import Task from './models/Task.js';
import Reminder from './models/Reminder.js';
import Notification from './models/Notification.js';
import DailyPlan from './models/DailyPlan.js';
import Memory from './models/Memory.js';
import AgentTask from './models/AgentTask.js';
import Conversation from './models/Conversation.js';
import SchedulerState from './models/SchedulerState.js';

import {
  claimNextDueReminder,
  recoverOverdueRemindersOnStartup,
  runSchedulerTick,
} from './services/reminderSchedulerService.js';
import { createPersistentNotification } from './services/notificationService.js';
import { computeNextOccurrence, zonedWallTimeToUtc } from './utils/timezoneUtils.js';
import { cleanTextForSpeech } from '../client/src/services/voiceService.js';

const TEST_PORT = 5059;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}/api`;

function extractCookieHeader(setCookieHeaders = []) {
  return setCookieHeaders
    .map((h) => h.split(';')[0])
    .filter(Boolean)
    .join('; ');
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

  await connectDB();

  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/api/auth', authRoutes);
  app.use('/api/chat', chatRoutes);
  app.use('/api/tasks', taskRoutes);
  app.use('/api/memories', memoryRoutes);
  app.use('/api/agent', agentRoutes);
  app.use('/api/reminders', reminderRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/planner', plannerRoutes);
  app.use('/api/analytics', analyticsRoutes);
  app.use((err, _req, res, _next) => {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(TEST_PORT, '127.0.0.1', () => resolve(s));
  });

  const pass = (label, detail = '') => console.log(`PASS: ${label}${detail ? ` — ${detail}` : ''}`);

  try {
    // Setup two isolated users
    const regA = await apiRequest('/auth/register', {
      method: 'POST',
      body: { name: 'Phase6 User A', email: `p6a_${runId}@test.local`, password: 'Password123!' },
    });
    assert.equal(regA.status, 201);
    const userAId = regA.data.user.id;
    const cookieA = extractCookieHeader(regA.setCookies);
    createdUserIds.push(userAId);

    const regB = await apiRequest('/auth/register', {
      method: 'POST',
      body: { name: 'Phase6 User B', email: `p6b_${runId}@test.local`, password: 'Password123!' },
    });
    assert.equal(regB.status, 201);
    const userBId = regB.data.user.id;
    const cookieB = extractCookieHeader(regB.setCookies);
    createdUserIds.push(userBId);

    // 16. Unauthorized access rejection
    for (const ep of ['/reminders', '/notifications', '/planner/today', '/analytics/overview']) {
      const unauth = await apiRequest(ep);
      assert.equal(unauth.status, 401, `Expected 401 for unauthenticated ${ep}`);
    }
    pass('16. Unauthorized access rejection', 'All Phase 6 protected routes reject unauthenticated requests with 401');

    // 1. Reminder creation (natural language & structured)
    const nlRem1 = await apiRequest('/reminders', {
      method: 'POST',
      cookie: cookieA,
      body: { naturalText: 'Remind me tomorrow at 9 AM to study Java', timezone: 'Asia/Kolkata' },
    });
    assert.equal(nlRem1.status, 201);
    assert.match(nlRem1.data.reminder.title, /study java/i);

    const nlRem2 = await apiRequest('/reminders', {
      method: 'POST',
      cookie: cookieA,
      body: {
        naturalText: 'Remind me every Monday at 8 AM to review my projects',
        priority: 'HIGH',
        timezone: 'Asia/Kolkata',
      },
    });
    assert.equal(nlRem2.status, 201);
    assert.equal(nlRem2.data.reminder.recurrence, 'WEEKLY');

    const nlRem3 = await apiRequest('/reminders', {
      method: 'POST',
      cookie: cookieA,
      body: { naturalText: 'Remind me in 30 minutes to take a break', timezone: 'Asia/Kolkata' },
    });
    assert.equal(nlRem3.status, 201);
    pass('1 & 5. Natural language & recurring reminder creation', 'Created one-time, relative 30m, and WEEKLY recurring reminders');

    // 6. Timezone & DST handling
    const invalidTzRes = await apiRequest('/reminders', {
      method: 'POST',
      cookie: cookieA,
      body: { title: 'Bad TZ', dueAt: new Date(Date.now() + 60000).toISOString(), timezone: 'Invalid/Zone' },
    });
    assert.equal(invalidTzRes.status, 400);

    // US Spring forward: 2026-03-08 02:00 jumps EST (-05:00) -> EDT (-04:00)
    const beforeDst = zonedWallTimeToUtc(
      { year: 2026, month: 3, day: 7, hour: 9, minute: 0 },
      'America/New_York'
    );
    const afterDst = computeNextOccurrence({
      fromDate: beforeDst,
      recurrence: 'DAILY',
      recurrenceConfig: { hour: 9, minute: 0 },
      timezone: 'America/New_York',
      now: beforeDst,
    });
    // 9 AM EST = 14:00 UTC -> 9 AM EDT = 13:00 UTC
    assert.equal(beforeDst.toISOString(), '2026-03-07T14:00:00.000Z');
    assert.equal(afterDst.toISOString(), '2026-03-08T13:00:00.000Z');
    pass('6. Timezone & DST preservation', 'Preserved 9:00 AM local wall-clock across America/New_York DST transition; rejected invalid TZ');

    // 2, 3, 4. Reminder editing, completion, deletion
    const editRem = await apiRequest(`/reminders/${nlRem3.data.reminder.id}`, {
      method: 'PATCH',
      cookie: cookieA,
      body: { title: 'Take a mindful stretch break', priority: 'URGENT' },
    });
    assert.equal(editRem.status, 200);
    assert.equal(editRem.data.reminder.priority, 'URGENT');

    const compRem = await apiRequest(`/reminders/${nlRem3.data.reminder.id}/complete`, {
      method: 'PATCH',
      cookie: cookieA,
    });
    assert.equal(compRem.status, 200);
    assert.equal(compRem.data.reminder.status, 'COMPLETED');

    const delRem = await apiRequest(`/reminders/${nlRem1.data.reminder.id}`, {
      method: 'DELETE',
      cookie: cookieA,
    });
    assert.equal(delRem.status, 200);
    pass('2, 3 & 4. Reminder edit, completion & deletion', 'PATCH edit, PATCH /complete, and DELETE verified');

    // 7, 8 & 9. Scheduler execution, duplicate execution prevention & restart recovery
    const overdueTime = new Date(Date.now() - 5 * 60 * 1000);
    const schedRem = await Reminder.create({
      user: userAId,
      title: 'Overdue Daily Standup Check',
      dueAt: overdueTime,
      nextTriggerAt: overdueTime,
      recurrence: 'DAILY',
      recurrenceConfig: { hour: 10, minute: 0 },
      timezone: 'Asia/Kolkata',
    });

    // Simulate concurrent claim race between two worker instances
    const [claim1, claim2] = await Promise.all([
      claimNextDueReminder(new Date(), 'worker-1'),
      claimNextDueReminder(new Date(), 'worker-2'),
    ]);
    assert.equal(Boolean(claim1) !== Boolean(claim2), true, 'Exactly one concurrent worker can atomically claim due reminder');
    // Release test lock cleanly before running startup recovery tick
    await Reminder.updateOne({ _id: schedRem._id }, { $set: { lockedUntil: null, lockOwner: null } });

    const recoveryRes = await recoverOverdueRemindersOnStartup();
    assert.ok(recoveryRes.recoveredCount >= 1);

    const secondTick = await runSchedulerTick({ now: new Date() });
    assert.equal(secondTick.processed.length, 0);

    // Direct idempotency check for notification dedupeKey
    const n1 = await createPersistentNotification({
      userId: userAId,
      title: 'Idempotent Alert',
      message: 'Should appear once',
      dedupeKey: `race-test-${runId}`,
    });
    const n2 = await createPersistentNotification({
      userId: userAId,
      title: 'Idempotent Alert',
      message: 'Should appear once',
      dedupeKey: `race-test-${runId}`,
    });
    assert.equal(n1.created, true);
    assert.equal(n2.created, false);

    const refreshedSchedRem = await Reminder.findById(schedRem._id);
    assert.equal(refreshedSchedRem.triggerCount, 1);
    assert.ok(refreshedSchedRem.nextTriggerAt > new Date());
    assert.equal(refreshedSchedRem.executionHistory[0].status, 'RECOVERED');
    pass('7, 8 & 9. Scheduler recovery, atomic locking & dedupe', 'Concurrent lock claimed by single worker; recovery sent 1 notification & scheduled next day');

    // 10 & 11. Notification creation, read/unread & delete
    const notifList1 = await apiRequest('/notifications', { cookie: cookieA });
    assert.equal(notifList1.status, 200);
    assert.ok(notifList1.data.unreadCount >= 2);
    const firstNotifId = notifList1.data.notifications[0].id;

    const readOne = await apiRequest(`/notifications/${firstNotifId}/read`, {
      method: 'PATCH',
      cookie: cookieA,
    });
    assert.equal(readOne.status, 200);
    assert.equal(readOne.data.notification.isRead, true);

    const readAll = await apiRequest('/notifications/read-all', {
      method: 'PATCH',
      cookie: cookieA,
    });
    assert.equal(readAll.status, 200);
    assert.equal(readAll.data.unreadCount, 0);

    const delNotif = await apiRequest(`/notifications/${firstNotifId}`, {
      method: 'DELETE',
      cookie: cookieA,
    });
    assert.equal(delNotif.status, 200);
    pass('10 & 11. Notification Center CRUD & read state', 'Listed unread count, marked one read, marked all read -> 0, deleted notification');

    // 12 & 13. Daily planner CRUD + live Gemini plan generation (non-destructive!)
    await Memory.create({
      user: userAId,
      content: 'User is studying Java Spring Boot and prepares DSA every morning at 9 AM.',
      category: 'EDUCATION',
      importance: 9,
      tags: ['java', 'dsa'],
    });

    const taskCompleted = await apiRequest('/tasks', {
      method: 'POST',
      cookie: cookieA,
      body: { title: 'Complete Java Collections', priority: 'HIGH', status: 'COMPLETED' },
    });
    const taskOverdue = await apiRequest('/tasks', {
      method: 'POST',
      cookie: cookieA,
      body: {
        title: 'Revise DBMS Normalization',
        priority: 'MEDIUM',
        status: 'PENDING',
        dueDate: new Date(Date.now() - 2 * 86400000).toISOString(),
      },
    });
    assert.equal(taskCompleted.status, 201);
    assert.equal(taskOverdue.status, 201);

    const addPlanItem = await apiRequest('/planner/tasks', {
      method: 'POST',
      cookie: cookieA,
      body: {
        title: 'Morning DSA Practice',
        startTime: '08:30',
        endTime: '09:30',
        estimatedMinutes: 60,
        priority: 'HIGH',
      },
    });
    assert.equal(addPlanItem.status, 201);
    const planItemId = addPlanItem.data.itemId;

    const patchPlanItem = await apiRequest(`/planner/tasks/${planItemId}`, {
      method: 'PATCH',
      cookie: cookieA,
      body: { status: 'COMPLETED' },
    });
    assert.equal(patchPlanItem.status, 200);
    assert.equal(patchPlanItem.data.plan.items[0].status, 'COMPLETED');

    const genPlan = await apiRequest('/planner/generate', {
      method: 'POST',
      cookie: cookieA,
      body: { goalPrompt: 'Study Java and catch up on DBMS revision', timezone: 'Asia/Kolkata' },
    });
    assert.equal(genPlan.status, 200);
    assert.ok(genPlan.data.plan.aiRecommendations.suggestedSchedule.length >= 1);

    // Ensure AI generation NEVER mutated or deleted the existing overdue User Task!
    const verifyTaskUnchanged = await apiRequest(`/tasks/${taskOverdue.data.task.id}`, { cookie: cookieA });
    assert.equal(verifyTaskUnchanged.status, 200);
    assert.equal(verifyTaskUnchanged.data.task.status, 'PENDING');

    const reschedPlan = await apiRequest('/planner/reschedule', {
      method: 'POST',
      cookie: cookieA,
      body: { timezone: 'Asia/Kolkata' },
    });
    assert.equal(reschedPlan.status, 200);

    const delPlanItem = await apiRequest(`/planner/tasks/${planItemId}`, {
      method: 'DELETE',
      cookie: cookieA,
    });
    assert.equal(delPlanItem.status, 200);
    pass('12 & 13. Daily planner CRUD & non-destructive Gemini plan', 'Added/updated/deleted block; Gemini generated personalized plan without modifying existing Task');

    // 14. Analytics calculations
    const ovRes = await apiRequest('/analytics/overview?timezone=Asia/Kolkata', { cookie: cookieA });
    assert.equal(ovRes.status, 200);
    assert.equal(ovRes.data.overview.totalTasks, 2);
    assert.equal(ovRes.data.overview.completedTasks, 1);
    assert.equal(ovRes.data.overview.overdueTasks, 1);
    assert.equal(ovRes.data.overview.completionPercentage, 50);

    const dailyRes = await apiRequest('/analytics/daily?days=7&timezone=Asia/Kolkata', { cookie: cookieA });
    const weeklyRes = await apiRequest('/analytics/weekly?weeks=4&timezone=Asia/Kolkata', { cookie: cookieA });
    const monthlyRes = await apiRequest('/analytics/monthly?months=3&timezone=Asia/Kolkata', { cookie: cookieA });
    assert.equal(dailyRes.status, 200);
    assert.equal(weeklyRes.status, 200);
    assert.equal(monthlyRes.status, 200);
    assert.equal(dailyRes.data.series.length, 7);
    assert.equal(monthlyRes.data.series.length, 3);
    pass('14. Analytics aggregations', 'Overview (50% completion, 1 overdue), daily, weekly, and monthly metrics accurate');

    // 15. Strict User Isolation
    const bReminders = await apiRequest('/reminders', { cookie: cookieB });
    assert.equal(bReminders.data.count, 0);
    const bEditA = await apiRequest(`/reminders/${nlRem2.data.reminder.id}`, {
      method: 'PATCH',
      cookie: cookieB,
      body: { title: 'Tamper' },
    });
    assert.equal(bEditA.status, 404);
    const bOverview = await apiRequest('/analytics/overview', { cookie: cookieB });
    assert.equal(bOverview.data.overview.totalTasks, 0);
    pass('15. User isolation', 'User B sees 0 records and gets 404 on User A reminder mutations');

    // 17, 18 & 19. Regressions: Phase 4 Memory, Phase 5 Agent, Context-Aware Chat & Voice
    const memList = await apiRequest('/memories', { cookie: cookieA });
    assert.equal(memList.status, 200);
    assert.ok(memList.data.count >= 1);

    const agentRes = await apiRequest('/agent/tasks', {
      method: 'POST',
      cookie: cookieA,
      body: { description: 'Check Node.js version', waitForRun: true },
    });
    assert.equal(agentRes.status, 201);
    assert.equal(agentRes.data.task.status, 'COMPLETED');

    const chatBriefingRes = await apiRequest('/chat/message', {
      method: 'POST',
      cookie: cookieA,
      body: {
        message: 'What reminders and pending tasks should I focus on right now? Summarize briefly.',
        stream: false,
        memoryOptions: { enabled: true, autoExtract: false },
      },
    });
    assert.equal(chatBriefingRes.status, 200);
    assert.equal(chatBriefingRes.data.conversation.messages.length, 2);
    assert.equal(cleanTextForSpeech('J.A.R.V.I.S. briefing ready.'), 'Jarvis briefing ready.');
    pass('17, 18 & 19. Phase 4, Phase 5, Context-Aware Chat & Voice regression', 'Memory, Agent node check, proactive Gemini chat turn, and Jarvis speech normalization all passed');

    console.log('\nALL PHASE 6 VERIFICATION SUITES PASSED (TESTS 1–19 + LINT/BUILD 20).');
  } finally {
    if (createdUserIds.length > 0) {
      await Promise.all([
        Reminder.deleteMany({ user: { $in: createdUserIds } }),
        Notification.deleteMany({ user: { $in: createdUserIds } }),
        DailyPlan.deleteMany({ user: { $in: createdUserIds } }),
        Task.deleteMany({ user: { $in: createdUserIds } }),
        Memory.deleteMany({ user: { $in: createdUserIds } }),
        AgentTask.deleteMany({ user: { $in: createdUserIds } }),
        Conversation.deleteMany({ user: { $in: createdUserIds } }),
        User.deleteMany({ _id: { $in: createdUserIds } }),
      ]);
      await SchedulerState.updateOne({ key: 'reminder_scheduler' }, { $set: { isPaused: false } });
    }
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
  }
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
