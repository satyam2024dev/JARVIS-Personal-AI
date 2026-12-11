import mongoose from 'mongoose';
import { getGeminiClient, getGeminiModel, isGeminiConfigured } from '../config/gemini.js';
import DailyPlan, { PLAN_ITEM_PRIORITIES } from '../models/DailyPlan.js';
import Reminder from '../models/Reminder.js';
import Task from '../models/Task.js';
import { retrieveRelevantMemories } from './memoryRetrievalService.js';
import {
  getDateKeyInTimezone,
  getZonedParts,
  resolveTimezone,
  zonedWallTimeToUtc,
} from '../utils/timezoneUtils.js';

function parseDateWindowInTimezone(dateKey, timezone) {
  const match = String(dateKey || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const startUtc = zonedWallTimeToUtc({ year, month, day, hour: 0, minute: 0, second: 0 }, timezone);
  const endUtc = zonedWallTimeToUtc({ year, month, day, hour: 23, minute: 59, second: 59 }, timezone);
  return { startUtc, endUtc };
}

function parseAiJson(rawText = '') {
  const clean = String(rawText || '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const tryParse = (s) => {
    try {
      return JSON.parse(s);
    } catch {
      return null;
    }
  };

  let parsed = tryParse(clean);
  if (!parsed) {
    const start = clean.indexOf('{');
    const end = clean.lastIndexOf('}');
    if (start !== -1 && end > start) {
      parsed = tryParse(clean.slice(start, end + 1));
    }
  }
  return parsed && typeof parsed === 'object' ? parsed : null;
}

export async function getOrCreateDailyPlanContext({
  userId,
  dateKey = null,
  timezone = null,
} = {}) {
  const safeTz = resolveTimezone(timezone);
  const resolvedDateKey =
    dateKey && /^\d{4}-\d{2}-\d{2}$/.test(dateKey)
      ? dateKey
      : getDateKeyInTimezone(new Date(), safeTz);

  const window = parseDateWindowInTimezone(resolvedDateKey, safeTz);
  const now = new Date();
  const todayParts = getZonedParts(now, safeTz);
  const todayStartUtc = zonedWallTimeToUtc(
    { year: todayParts.year, month: todayParts.month, day: todayParts.day, hour: 0, minute: 0, second: 0 },
    safeTz
  );

  let plan = await DailyPlan.findOne({ user: userId, dateKey: resolvedDateKey });
  if (!plan) {
    plan = await DailyPlan.create({
      user: userId,
      dateKey: resolvedDateKey,
      timezone: safeTz,
      items: [],
    });
  }

  const [overdueTasks, openTasks, dayReminders] = await Promise.all([
    Task.find({
      user: userId,
      status: { $ne: 'COMPLETED' },
      dueDate: { $ne: null, $lt: todayStartUtc },
    })
      .sort({ dueDate: 1 })
      .limit(20),
    Task.find({
      user: userId,
      status: { $ne: 'COMPLETED' },
    })
      .sort({ dueDate: 1, createdAt: -1 })
      .limit(30),
    window
      ? Reminder.find({
          user: userId,
          status: 'ACTIVE',
          dueAt: { $gte: window.startUtc, $lte: window.endUtc },
        })
          .sort({ dueAt: 1 })
          .limit(20)
      : Promise.resolve([]),
  ]);

  return {
    plan,
    dateKey: resolvedDateKey,
    timezone: safeTz,
    overdueTasks: overdueTasks.map((t) => t.toSafeJSON()),
    openTasks: openTasks.map((t) => t.toSafeJSON()),
    dayReminders: dayReminders.map((r) => r.toSafeJSON()),
  };
}

/**
 * Uses Gemini + Phase 4 memory + existing user tasks/reminders to generate personalized
 * non-destructive schedule and priority suggestions.
 */
export async function generatePersonalizedDailyPlan({
  userId,
  dateKey = null,
  timezone = null,
  goalPrompt = '',
  mode = 'PLAN',
} = {}) {
  const ctx = await getOrCreateDailyPlanContext({ userId, dateKey, timezone });

  const memories = await retrieveRelevantMemories({
    userId,
    query: `daily schedule routine study work goals preferences ${goalPrompt}`,
    limit: 6,
  }).catch(() => []);

  const ownedTaskIds = new Set(ctx.openTasks.map((t) => t.id));

  let aiOutput = null;

  if (isGeminiConfigured()) {
    const ai = getGeminiClient();
    const model = getGeminiModel();

    const modeInstruction =
      mode === 'RESCHEDULE'
        ? 'Focus specifically on rescheduling unfinished and overdue tasks cleanly into realistic upcoming time blocks without overwhelming the user.'
        : 'Create a balanced, realistic daily schedule covering the user’s tasks, deadlines, reminders, and study/work goals.';

    const systemInstruction = `You are J.A.R.V.I.S. AI Daily Planner.
${modeInstruction}
Target date: ${ctx.dateKey} (${ctx.timezone})

RULES:
1. Output SUGGESTIONS ONLY. Never claim to have deleted, overwritten, or completed existing tasks.
2. Output STRICT VALID JSON ONLY (no markdown outside JSON):
{
  "focusTheme": "Short motivational focus phrase",
  "summary": "2-sentence personalized plan summary",
  "suggestedSchedule": [
    {
      "title": "Actionable block title",
      "startTime": "HH:MM",
      "endTime": "HH:MM",
      "estimatedMinutes": 45,
      "priority": "LOW"|"MEDIUM"|"HIGH"|"URGENT",
      "notes": "Brief context or memory reason",
      "linkedTaskId": null | string
    }
  ],
  "suggestedPriorities": [
    {
      "taskId": null | string,
      "title": "Task title",
      "suggestedPriority": "LOW"|"MEDIUM"|"HIGH"|"URGENT",
      "reason": "Why this priority fits"
    }
  ]
}
3. Provide 3 to 7 schedule blocks and up to 5 priority suggestions when relevant tasks exist.`;

    const payload = JSON.stringify({
      goalPrompt: String(goalPrompt || '').slice(0, 400),
      userMemories: memories.map((m) => `[${m.category}] ${m.content}`),
      overdueTasks: ctx.overdueTasks.slice(0, 10).map((t) => ({
        id: t.id,
        title: t.title,
        priority: t.priority,
        dueDate: t.dueDate,
      })),
      pendingTasks: ctx.openTasks.slice(0, 15).map((t) => ({
        id: t.id,
        title: t.title,
        priority: t.priority,
        status: t.status,
        dueDate: t.dueDate,
      })),
      remindersForDate: ctx.dayReminders.slice(0, 10).map((r) => ({
        title: r.title,
        dueAt: r.dueAt,
        priority: r.priority,
      })),
    });

    const interaction = await ai.interactions.create(
      {
        model,
        system_instruction: systemInstruction,
        input: payload,
        stream: false,
      },
      { timeout_ms: 15000 }
    );

    const rawText =
      interaction?.output_text ||
      (Array.isArray(interaction?.outputs)
        ? interaction.outputs.map((o) => o?.text || '').join('')
        : '');

    aiOutput = parseAiJson(rawText);
  }

  // Deterministic safe fallback if Gemini returns invalid JSON
  if (!aiOutput) {
    const fallbackTasks = [...ctx.overdueTasks, ...ctx.openTasks].slice(0, 5);
    aiOutput = {
      focusTheme: mode === 'RESCHEDULE' ? 'Recover & Rebalance Priorities' : 'Focused Execution',
      summary: `Organized ${fallbackTasks.length} priority item(s) for ${ctx.dateKey}.`,
      suggestedSchedule: fallbackTasks.map((t, idx) => {
        const startHour = 9 + idx;
        return {
          title: t.title,
          startTime: `${String(startHour).padStart(2, '0')}:00`,
          endTime: `${String(startHour).padStart(2, '0')}:45`,
          estimatedMinutes: 45,
          priority: t.priority === 'HIGH' ? 'HIGH' : 'MEDIUM',
          notes: t.dueDate ? `Deadline: ${t.dueDate.slice(0, 10)}` : 'Scheduled focus block',
          linkedTaskId: t.id,
        };
      }),
      suggestedPriorities: fallbackTasks.map((t) => ({
        taskId: t.id,
        title: t.title,
        suggestedPriority: ctx.overdueTasks.some((o) => o.id === t.id) ? 'URGENT' : t.priority || 'MEDIUM',
        reason: ctx.overdueTasks.some((o) => o.id === t.id) ? 'Currently overdue' : 'Active task',
      })),
    };
  }

  const sanitizedSchedule = (Array.isArray(aiOutput.suggestedSchedule) ? aiOutput.suggestedSchedule : [])
    .slice(0, 10)
    .filter((entry) => entry && typeof entry.title === 'string' && entry.title.trim())
    .map((entry) => {
      const prio = PLAN_ITEM_PRIORITIES.includes(String(entry.priority || '').toUpperCase())
        ? String(entry.priority).toUpperCase()
        : 'MEDIUM';
      const est = Number(entry.estimatedMinutes);
      const validLink =
        typeof entry.linkedTaskId === 'string' &&
        mongoose.Types.ObjectId.isValid(entry.linkedTaskId) &&
        ownedTaskIds.has(entry.linkedTaskId)
          ? entry.linkedTaskId
          : null;

      return {
        title: entry.title.trim().slice(0, 200),
        startTime: typeof entry.startTime === 'string' ? entry.startTime.trim().slice(0, 16) : '',
        endTime: typeof entry.endTime === 'string' ? entry.endTime.trim().slice(0, 16) : '',
        estimatedMinutes: Number.isFinite(est) ? Math.min(720, Math.max(5, Math.round(est))) : 30,
        priority: prio,
        notes: typeof entry.notes === 'string' ? entry.notes.trim().slice(0, 400) : '',
        linkedTaskId: validLink,
      };
    });

  const sanitizedPriorities = (
    Array.isArray(aiOutput.suggestedPriorities) ? aiOutput.suggestedPriorities : []
  )
    .slice(0, 8)
    .filter((p) => p && typeof p.title === 'string' && p.title.trim())
    .map((p) => ({
      taskId:
        typeof p.taskId === 'string' && ownedTaskIds.has(p.taskId) ? p.taskId : null,
      title: p.title.trim().slice(0, 180),
      suggestedPriority: PLAN_ITEM_PRIORITIES.includes(
        String(p.suggestedPriority || '').toUpperCase()
      )
        ? String(p.suggestedPriority).toUpperCase()
        : 'MEDIUM',
      reason: typeof p.reason === 'string' ? p.reason.trim().slice(0, 250) : '',
    }));

  ctx.plan.summary =
    typeof aiOutput.summary === 'string' && aiOutput.summary.trim()
      ? aiOutput.summary.trim().slice(0, 1500)
      : ctx.plan.summary;

  ctx.plan.aiRecommendations = {
    focusTheme:
      typeof aiOutput.focusTheme === 'string' ? aiOutput.focusTheme.trim().slice(0, 200) : '',
    suggestedSchedule: sanitizedSchedule,
    suggestedPriorities: sanitizedPriorities,
    generatedAt: new Date(),
  };

  await ctx.plan.save();

  return {
    plan: ctx.plan.toSafeJSON(),
    overdueTasks: ctx.overdueTasks,
    openTasks: ctx.openTasks,
    dayReminders: ctx.dayReminders,
    memoriesUsedCount: memories.length,
  };
}
