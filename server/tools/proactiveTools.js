import Reminder, { REMINDER_CATEGORIES, REMINDER_PRIORITIES, REMINDER_RECURRENCES } from '../models/Reminder.js';
import Task from '../models/Task.js';
import { getDailyProductivity, getProductivityOverview, getWeeklyProductivity } from '../services/analyticsService.js';
import {
  generatePersonalizedDailyPlan,
  getOrCreateDailyPlanContext,
} from '../services/dailyPlannerService.js';
import {
  addCalendarDaysInTimezone,
  getDateKeyInTimezone,
  getZonedParts,
  parseNaturalReminderDeterministic,
  resolveTimezone,
  zonedWallTimeToUtc,
} from '../utils/timezoneUtils.js';

export const createReminderToolDefinition = {
  name: 'create_reminder',
  description:
    'Create a smart one-time or recurring reminder from natural language schedule or explicit ISO date/time.',
  parameters: {
    type: 'object',
    properties: {
      naturalText: {
        type: 'string',
        description:
          'Natural language reminder schedule and task (e.g. "Remind me tomorrow at 9 AM to study Java", "Every Monday at 8 AM to review my projects").',
      },
      title: {
        type: 'string',
        description: 'Optional short reminder title.',
      },
      dueAtIso: {
        type: 'string',
        description: 'Optional explicit ISO 8601 date-time string.',
      },
      priority: {
        type: 'string',
        enum: REMINDER_PRIORITIES,
      },
      category: {
        type: 'string',
        enum: REMINDER_CATEGORIES,
      },
      recurrence: {
        type: 'string',
        enum: REMINDER_RECURRENCES,
      },
      timezone: {
        type: 'string',
        description: 'IANA timezone (defaults to Asia/Kolkata).',
      },
    },
    additionalProperties: false,
  },
  getStatusText: () => 'Scheduling smart reminder...',
  timeoutMs: 8000,
  async execute(args = {}, context = {}) {
    if (!context.userId) {
      return { success: false, error: 'Authenticated user context required.' };
    }

    const safeTz = resolveTimezone(args.timezone);
    let parsed = null;
    if (args.naturalText && !args.dueAtIso) {
      parsed = parseNaturalReminderDeterministic(args.naturalText, { timezone: safeTz });
    }

    let dueAt = parsed?.dueAt || null;
    if (args.dueAtIso) {
      const explicit = new Date(args.dueAtIso);
      if (Number.isNaN(explicit.getTime())) {
        return { success: false, error: `Invalid dueAtIso "${args.dueAtIso}".` };
      }
      dueAt = explicit;
    }

    if (!dueAt) {
      return {
        success: false,
        error:
          'Could not determine reminder date/time. Provide dueAtIso or clearer timing (e.g. "tomorrow at 9 AM" or "in 30 minutes").',
      };
    }

    const title =
      (typeof args.title === 'string' && args.title.trim()) ||
      parsed?.title ||
      (typeof args.naturalText === 'string' ? args.naturalText.trim().slice(0, 160) : '');

    if (!title) {
      return { success: false, error: 'Reminder title is required.' };
    }

    const zonedParts = getZonedParts(dueAt, safeTz);
    const recurrence = args.recurrence || parsed?.recurrence || 'NONE';

    const reminder = await Reminder.create({
      user: context.userId,
      title,
      category: args.category || parsed?.category || 'GENERAL',
      priority: args.priority || parsed?.priority || 'MEDIUM',
      dueAt,
      nextTriggerAt: dueAt,
      timezone: safeTz,
      recurrence,
      recurrenceConfig: parsed?.recurrenceConfig || {
        hour: zonedParts.hour,
        minute: zonedParts.minute,
        dayOfWeek: zonedParts.dayOfWeek,
        dayOfMonth: zonedParts.day,
      },
      status: 'ACTIVE',
      sourceText: typeof args.naturalText === 'string' ? args.naturalText.slice(0, 500) : '',
    });

    return {
      success: true,
      reminder: reminder.toSafeJSON(),
    };
  },
};

export const listRemindersToolDefinition = {
  name: 'list_reminders',
  description:
    'Retrieve reminders for the authenticated user, optionally filtered for today, tomorrow, overdue, or completed.',
  parameters: {
    type: 'object',
    properties: {
      scope: {
        type: 'string',
        enum: ['upcoming', 'today', 'tomorrow', 'overdue', 'completed', 'all'],
        description: 'Time or status window to filter reminders.',
      },
      timezone: {
        type: 'string',
      },
    },
    additionalProperties: false,
  },
  getStatusText: () => 'Checking your reminders...',
  timeoutMs: 6000,
  async execute(args = {}, context = {}) {
    if (!context.userId) {
      return { success: false, error: 'Authenticated user context required.' };
    }

    const safeTz = resolveTimezone(args.timezone);
    const scope = args.scope || 'upcoming';
    const now = new Date();
    const filter = { user: context.userId };

    if (scope === 'completed') {
      filter.status = 'COMPLETED';
    } else if (scope === 'overdue') {
      filter.status = 'ACTIVE';
      filter.dueAt = { $lt: now };
    } else if (scope === 'today' || scope === 'tomorrow') {
      const targetDate = scope === 'tomorrow'
        ? addCalendarDaysInTimezone(now, 1, { hour: 12, minute: 0, timeZone: safeTz })
        : now;
      const parts = getZonedParts(targetDate, safeTz);
      const start = zonedWallTimeToUtc(
        { year: parts.year, month: parts.month, day: parts.day, hour: 0, minute: 0, second: 0 },
        safeTz
      );
      const end = zonedWallTimeToUtc(
        { year: parts.year, month: parts.month, day: parts.day, hour: 23, minute: 59, second: 59 },
        safeTz
      );
      filter.status = 'ACTIVE';
      filter.dueAt = { $gte: start, $lte: end };
    } else if (scope === 'upcoming') {
      filter.status = 'ACTIVE';
      filter.dueAt = { $gte: now };
    }

    const reminders = await Reminder.find(filter).sort({ dueAt: 1 }).limit(25);
    return {
      success: true,
      scope,
      timezone: safeTz,
      count: reminders.length,
      reminders: reminders.map((r) => r.toSafeJSON()),
    };
  },
};

export const generateDailyPlanToolDefinition = {
  name: 'generate_daily_plan',
  description:
    'Generate non-destructive personalized AI schedule suggestions or reschedule suggestions for today or tomorrow using tasks, reminders, and Phase 4 memory.',
  parameters: {
    type: 'object',
    properties: {
      dayTarget: {
        type: 'string',
        enum: ['today', 'tomorrow'],
        description: 'Plan for today or tomorrow.',
      },
      mode: {
        type: 'string',
        enum: ['PLAN', 'RESCHEDULE'],
        description: 'PLAN for a fresh schedule suggestion, RESCHEDULE for unfinished/overdue tasks.',
      },
      goalPrompt: {
        type: 'string',
        description: 'Optional focus topic or study/work goal.',
      },
      timezone: {
        type: 'string',
      },
    },
    additionalProperties: false,
  },
  getStatusText: () => 'Generating personalized daily plan suggestions...',
  timeoutMs: 18000,
  async execute(args = {}, context = {}) {
    if (!context.userId) {
      return { success: false, error: 'Authenticated user context required.' };
    }

    const safeTz = resolveTimezone(args.timezone);
    const targetDate =
      args.dayTarget === 'tomorrow'
        ? addCalendarDaysInTimezone(new Date(), 1, { hour: 12, minute: 0, timeZone: safeTz })
        : new Date();
    const dateKey = getDateKeyInTimezone(targetDate, safeTz);

    const result = await generatePersonalizedDailyPlan({
      userId: context.userId,
      dateKey,
      timezone: safeTz,
      goalPrompt: args.goalPrompt || '',
      mode: args.mode === 'RESCHEDULE' ? 'RESCHEDULE' : 'PLAN',
    });

    return {
      success: true,
      dateKey,
      focusTheme: result.plan.aiRecommendations.focusTheme,
      summary: result.plan.summary,
      suggestedSchedule: result.plan.aiRecommendations.suggestedSchedule,
      suggestedPriorities: result.plan.aiRecommendations.suggestedPriorities,
      overdueTasksCount: result.overdueTasks.length,
      note: 'Suggestions generated without overwriting or completing existing tasks.',
    };
  },
};

export const getProactiveBriefingToolDefinition = {
  name: 'get_proactive_briefing',
  description:
    'Retrieve today focus context: pending/overdue tasks, approaching deadlines (next 7 days), today planner items, and active reminders.',
  parameters: {
    type: 'object',
    properties: {
      timezone: { type: 'string' },
    },
    additionalProperties: false,
  },
  getStatusText: () => 'Compiling focus briefing and approaching deadlines...',
  timeoutMs: 8000,
  async execute(args = {}, context = {}) {
    if (!context.userId) {
      return { success: false, error: 'Authenticated user context required.' };
    }

    const safeTz = resolveTimezone(args.timezone);
    const now = new Date();
    const sevenDaysAhead = addCalendarDaysInTimezone(now, 7, {
      hour: 23,
      minute: 59,
      timeZone: safeTz,
    });

    const [plannerCtx, approachingTasks] = await Promise.all([
      getOrCreateDailyPlanContext({ userId: context.userId, timezone: safeTz }),
      Task.find({
        user: context.userId,
        status: { $ne: 'COMPLETED' },
        dueDate: { $gte: now, $lte: sevenDaysAhead },
      })
        .sort({ dueDate: 1 })
        .limit(15),
    ]);

    return {
      success: true,
      dateKey: plannerCtx.dateKey,
      timezone: safeTz,
      overdueTasks: plannerCtx.overdueTasks.slice(0, 10),
      approachingDeadlines: approachingTasks.map((t) => t.toSafeJSON()),
      todayReminders: plannerCtx.dayReminders.slice(0, 10),
      todayPlannerItems: plannerCtx.plan.items.slice(0, 15),
    };
  },
};

export const getProductivityInsightsToolDefinition = {
  name: 'get_productivity_insights',
  description:
    'Retrieve real MongoDB productivity analytics including completion rates, overdue counts, daily trend, weekly productivity, and priority distribution.',
  parameters: {
    type: 'object',
    properties: {
      timezone: { type: 'string' },
    },
    additionalProperties: false,
  },
  getStatusText: () => 'Analyzing productivity metrics...',
  timeoutMs: 8000,
  async execute(args = {}, context = {}) {
    if (!context.userId) {
      return { success: false, error: 'Authenticated user context required.' };
    }

    const safeTz = resolveTimezone(args.timezone);
    const [overview, daily, weekly] = await Promise.all([
      getProductivityOverview({ userId: context.userId, timezone: safeTz }),
      getDailyProductivity({ userId: context.userId, days: 7, timezone: safeTz }),
      getWeeklyProductivity({ userId: context.userId, weeks: 4, timezone: safeTz }),
    ]);

    return {
      success: true,
      overview,
      last7Days: daily.series,
      recentWeeks: weekly.series,
    };
  },
};

export const PHASE6_PROACTIVE_TOOLS = [
  createReminderToolDefinition,
  listRemindersToolDefinition,
  generateDailyPlanToolDefinition,
  getProactiveBriefingToolDefinition,
  getProductivityInsightsToolDefinition,
];
