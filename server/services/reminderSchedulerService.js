import crypto from 'node:crypto';
import Reminder from '../models/Reminder.js';
import SchedulerState from '../models/SchedulerState.js';
import { computeNextOccurrence } from '../utils/timezoneUtils.js';
import { createPersistentNotification } from './notificationService.js';

const SCHEDULER_KEY = 'reminder_scheduler';
const INSTANCE_ID = `sched-${process.pid}-${crypto.randomUUID().slice(0, 8)}`;
const DEFAULT_POLL_INTERVAL_MS = 15000;
const LOCK_DURATION_MS = 45000;
const MAX_BATCH_PER_TICK = 20;

let pollTimer = null;
let isTickRunning = false;

export async function getOrCreateSchedulerState() {
  let state = await SchedulerState.findOne({ key: SCHEDULER_KEY });
  if (!state) {
    state = await SchedulerState.create({ key: SCHEDULER_KEY });
  }
  return state;
}

/**
 * Atomically claims one due reminder so concurrent scheduler instances never double-fire.
 */
export async function claimNextDueReminder(now = new Date(), ownerId = INSTANCE_ID) {
  const lockUntil = new Date(now.getTime() + LOCK_DURATION_MS);

  return Reminder.findOneAndUpdate(
    {
      status: 'ACTIVE',
      nextTriggerAt: { $ne: null, $lte: now },
      $or: [{ lockedUntil: null }, { lockedUntil: { $lt: now } }],
    },
    {
      $set: {
        lockedUntil: lockUntil,
        lockOwner: ownerId,
      },
    },
    {
      sort: { nextTriggerAt: 1 },
      returnDocument: 'after',
    }
  );
}

/**
 * Executes a claimed reminder by sending its idempotent notification and updating schedule state.
 * Never executes arbitrary shell or agent system actions automatically.
 */
export async function processClaimedReminder(reminder, { now = new Date(), isRecovery = false } = {}) {
  const scheduledFor = reminder.nextTriggerAt ? new Date(reminder.nextTriggerAt) : new Date(reminder.dueAt);
  const wasSignificantlyOverdue = isRecovery || now.getTime() - scheduledFor.getTime() > 2 * 60 * 1000;
  const dedupeKey = `reminder:${reminder._id.toString()}:${scheduledFor.toISOString()}`;

  let historyStatus = wasSignificantlyOverdue ? 'RECOVERED' : 'SENT';
  let historyError = null;
  let createdNotificationId = null;

  try {
    const bodySuffix = wasSignificantlyOverdue
      ? ' (Recovered overdue reminder)'
      : '';

    const { notification } = await createPersistentNotification({
      userId: reminder.user,
      title: `Reminder: ${reminder.title}`,
      message:
        (reminder.description && reminder.description.trim()
          ? reminder.description.trim()
          : `Scheduled reminder "${reminder.title}" is due now.`) + bodySuffix,
      category: 'REMINDER',
      priority: reminder.priority || 'MEDIUM',
      dedupeKey,
      relatedReminderId: reminder._id,
      metadata: {
        reminderId: reminder._id.toString(),
        scheduledFor: scheduledFor.toISOString(),
        recurrence: reminder.recurrence,
        timezone: reminder.timezone,
        recovered: wasSignificantlyOverdue,
      },
    });

    createdNotificationId = notification?._id || null;
  } catch (err) {
    historyStatus = 'FAILED';
    historyError = err?.message || 'Failed to dispatch reminder notification';
  }

  let nextTrigger = null;
  let updatedDueAt = reminder.dueAt;

  if (reminder.recurrence && reminder.recurrence !== 'NONE') {
    nextTrigger = computeNextOccurrence({
      fromDate: scheduledFor,
      recurrence: reminder.recurrence,
      recurrenceConfig: reminder.recurrenceConfig,
      timezone: reminder.timezone,
      now,
    });
    if (nextTrigger) {
      updatedDueAt = nextTrigger;
    }
  }

  const historyEntry = {
    triggeredAt: now,
    scheduledFor,
    status: historyStatus,
    error: historyError,
    notificationId: createdNotificationId,
  };

  await Reminder.updateOne(
    { _id: reminder._id },
    {
      $set: {
        dueAt: updatedDueAt,
        nextTriggerAt: nextTrigger,
        lastTriggeredAt: now,
        lockedUntil: null,
        lockOwner: null,
      },
      $inc: { triggerCount: 1 },
      $push: {
        executionHistory: {
          $each: [historyEntry],
          $slice: -25,
        },
      },
    }
  );

  return {
    reminderId: reminder._id.toString(),
    status: historyStatus,
    scheduledFor: scheduledFor.toISOString(),
    nextTriggerAt: nextTrigger ? nextTrigger.toISOString() : null,
    error: historyError,
  };
}

/**
 * Runs one bounded scheduler poll pass atomically claiming due reminders.
 */
export async function runSchedulerTick({
  now = new Date(),
  isRecovery = false,
  ownerId = INSTANCE_ID,
} = {}) {
  if (isTickRunning) {
    return { skipped: true, reason: 'already_running', processed: [] };
  }

  isTickRunning = true;
  const startedMs = Date.now();
  const processed = [];

  try {
    const state = await getOrCreateSchedulerState();
    if (state.isPaused) {
      return { skipped: true, reason: 'paused', processed: [] };
    }

    let executedCount = 0;
    let recoveredCount = 0;
    let failedCount = 0;
    const failureEntries = [];

    for (let i = 0; i < MAX_BATCH_PER_TICK; i += 1) {
      const claimed = await claimNextDueReminder(now, ownerId);
      if (!claimed) break;

      const outcome = await processClaimedReminder(claimed, { now, isRecovery });
      processed.push(outcome);

      if (outcome.status === 'FAILED') {
        failedCount += 1;
        failureEntries.push({
          reminderId: outcome.reminderId,
          message: outcome.error || 'Unknown error',
          occurredAt: now,
        });
      } else if (outcome.status === 'RECOVERED') {
        recoveredCount += 1;
        executedCount += 1;
      } else {
        executedCount += 1;
      }
    }

    const durationMs = Date.now() - startedMs;
    const updateDoc = {
      $set: {
        lastPollAt: now,
        lastRunDurationMs: durationMs,
      },
      $inc: {
        totalExecutedCount: executedCount,
        totalRecoveredCount: recoveredCount,
        totalFailedCount: failedCount,
      },
    };

    if (failureEntries.length > 0) {
      updateDoc.$push = {
        recentFailures: {
          $each: failureEntries,
          $slice: -20,
        },
      };
    }

    await SchedulerState.updateOne({ key: SCHEDULER_KEY }, updateDoc);

    return {
      skipped: false,
      durationMs,
      processed,
      executedCount,
      recoveredCount,
      failedCount,
    };
  } finally {
    isTickRunning = false;
  }
}

export async function recoverOverdueRemindersOnStartup() {
  return runSchedulerTick({ now: new Date(), isRecovery: true });
}

export async function pauseScheduler() {
  const state = await SchedulerState.findOneAndUpdate(
    { key: SCHEDULER_KEY },
    { $set: { isPaused: true } },
    { upsert: true, returnDocument: 'after' }
  );
  return state;
}

export async function resumeScheduler() {
  const state = await SchedulerState.findOneAndUpdate(
    { key: SCHEDULER_KEY },
    { $set: { isPaused: false } },
    { upsert: true, returnDocument: 'after' }
  );
  // Immediately recover any due items upon resume
  await runSchedulerTick({ now: new Date(), isRecovery: true }).catch(() => {});
  return state;
}

export async function getSchedulerStatus() {
  const state = await getOrCreateSchedulerState();
  return {
    key: state.key,
    isPaused: Boolean(state.isPaused),
    isPollingActive: Boolean(pollTimer),
    lastPollAt: state.lastPollAt,
    lastRunDurationMs: state.lastRunDurationMs || 0,
    totalExecutedCount: state.totalExecutedCount || 0,
    totalRecoveredCount: state.totalRecoveredCount || 0,
    totalFailedCount: state.totalFailedCount || 0,
    recentFailures: state.recentFailures || [],
  };
}

export function startReminderScheduler(intervalMs = DEFAULT_POLL_INTERVAL_MS) {
  if (pollTimer) return;

  recoverOverdueRemindersOnStartup()
    .then((res) => {
      if (res.recoveredCount > 0) {
        console.log(`[ReminderScheduler] Recovered ${res.recoveredCount} overdue reminder(s).`);
      }
    })
    .catch((err) => {
      console.error('[ReminderScheduler] Startup recovery error:', err.message);
    });

  pollTimer = setInterval(() => {
    runSchedulerTick().catch((err) => {
      console.error('[ReminderScheduler] Tick error:', err.message);
    });
  }, intervalMs);

  if (typeof pollTimer.unref === 'function') {
    pollTimer.unref();
  }
}

export function stopReminderScheduler() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}
