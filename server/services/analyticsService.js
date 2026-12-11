import DailyPlan from '../models/DailyPlan.js';
import Reminder from '../models/Reminder.js';
import Task from '../models/Task.js';
import {
  addCalendarDaysInTimezone,
  getDateKeyInTimezone,
  getZonedParts,
  resolveTimezone,
  zonedWallTimeToUtc,
} from '../utils/timezoneUtils.js';

export async function getProductivityOverview({ userId, timezone } = {}) {
  const safeTz = resolveTimezone(timezone);
  const now = new Date();
  const todayParts = getZonedParts(now, safeTz);
  const todayStartUtc = zonedWallTimeToUtc(
    { year: todayParts.year, month: todayParts.month, day: todayParts.day, hour: 0, minute: 0, second: 0 },
    safeTz
  );
  const todayKey = getDateKeyInTimezone(now, safeTz);

  const [taskAgg, reminderAgg, todayPlan] = await Promise.all([
    Task.aggregate([
      { $match: { user: userId } },
      {
        $facet: {
          totals: [
            {
              $group: {
                _id: null,
                totalTasks: { $sum: 1 },
                completedTasks: {
                  $sum: { $cond: [{ $eq: ['$status', 'COMPLETED'] }, 1, 0] },
                },
                pendingTasks: {
                  $sum: { $cond: [{ $ne: ['$status', 'COMPLETED'] }, 1, 0] },
                },
                inProgressTasks: {
                  $sum: { $cond: [{ $eq: ['$status', 'IN_PROGRESS'] }, 1, 0] },
                },
                overdueTasks: {
                  $sum: {
                    $cond: [
                      {
                        $and: [
                          { $ne: ['$status', 'COMPLETED'] },
                          { $ne: ['$dueDate', null] },
                          { $lt: ['$dueDate', todayStartUtc] },
                        ],
                      },
                      1,
                      0,
                    ],
                  },
                },
              },
            },
          ],
          byPriority: [
            {
              $group: {
                _id: '$priority',
                total: { $sum: 1 },
                completed: {
                  $sum: { $cond: [{ $eq: ['$status', 'COMPLETED'] }, 1, 0] },
                },
                pending: {
                  $sum: { $cond: [{ $ne: ['$status', 'COMPLETED'] }, 1, 0] },
                },
              },
            },
          ],
        },
      },
    ]),
    Reminder.aggregate([
      { $match: { user: userId } },
      {
        $group: {
          _id: null,
          totalReminders: { $sum: 1 },
          activeReminders: { $sum: { $cond: [{ $eq: ['$status', 'ACTIVE'] }, 1, 0] } },
          completedReminders: { $sum: { $cond: [{ $eq: ['$status', 'COMPLETED'] }, 1, 0] } },
          overdueReminders: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ['$status', 'ACTIVE'] },
                    { $lt: ['$dueAt', now] },
                    { $eq: ['$lastTriggeredAt', null] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          recurringReminders: {
            $sum: { $cond: [{ $ne: ['$recurrence', 'NONE'] }, 1, 0] },
          },
        },
      },
    ]),
    DailyPlan.findOne({ user: userId, dateKey: todayKey }).select('items'),
  ]);

  const rawTotals = taskAgg[0]?.totals?.[0] || {
    totalTasks: 0,
    completedTasks: 0,
    pendingTasks: 0,
    inProgressTasks: 0,
    overdueTasks: 0,
  };

  const completionPercentage =
    rawTotals.totalTasks > 0
      ? Math.round((rawTotals.completedTasks / rawTotals.totalTasks) * 100)
      : 0;

  const priorityMap = {
    HIGH: { priority: 'HIGH', total: 0, completed: 0, pending: 0 },
    MEDIUM: { priority: 'MEDIUM', total: 0, completed: 0, pending: 0 },
    LOW: { priority: 'LOW', total: 0, completed: 0, pending: 0 },
  };
  for (const row of taskAgg[0]?.byPriority || []) {
    if (priorityMap[row._id]) {
      priorityMap[row._id] = {
        priority: row._id,
        total: row.total,
        completed: row.completed,
        pending: row.pending,
      };
    }
  }

  const reminderStats = reminderAgg[0] || {
    totalReminders: 0,
    activeReminders: 0,
    completedReminders: 0,
    overdueReminders: 0,
    recurringReminders: 0,
  };

  const planItems = todayPlan?.items || [];
  const plannerCompleted = planItems.filter((i) => i.status === 'COMPLETED').length;

  return {
    timezone: safeTz,
    dateKey: todayKey,
    totalTasks: rawTotals.totalTasks,
    completedTasks: rawTotals.completedTasks,
    pendingTasks: rawTotals.pendingTasks,
    inProgressTasks: rawTotals.inProgressTasks,
    overdueTasks: rawTotals.overdueTasks,
    completionPercentage,
    priorityDistribution: [priorityMap.HIGH, priorityMap.MEDIUM, priorityMap.LOW],
    reminders: {
      total: reminderStats.totalReminders,
      active: reminderStats.activeReminders,
      completed: reminderStats.completedReminders,
      overdue: reminderStats.overdueReminders,
      recurring: reminderStats.recurringReminders,
    },
    todayPlanner: {
      totalItems: planItems.length,
      completedItems: plannerCompleted,
      completionPercentage:
        planItems.length > 0 ? Math.round((plannerCompleted / planItems.length) * 100) : 0,
    },
  };
}

export async function getDailyProductivity({ userId, days = 14, timezone } = {}) {
  const safeTz = resolveTimezone(timezone);
  const safeDays = Math.min(31, Math.max(3, Number(days) || 14));
  const now = new Date();
  const startDate = addCalendarDaysInTimezone(now, -(safeDays - 1), {
    hour: 0,
    minute: 0,
    timeZone: safeTz,
  });

  const [createdRows, completedRows, plannerRows] = await Promise.all([
    Task.aggregate([
      { $match: { user: userId, createdAt: { $gte: startDate } } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: safeTz } },
          count: { $sum: 1 },
        },
      },
    ]),
    Task.aggregate([
      {
        $match: {
          user: userId,
          status: 'COMPLETED',
          $or: [
            { completedAt: { $gte: startDate } },
            { completedAt: null, updatedAt: { $gte: startDate } },
          ],
        },
      },
      {
        $project: {
          effectiveCompletedAt: { $ifNull: ['$completedAt', '$updatedAt'] },
        },
      },
      {
        $group: {
          _id: {
            $dateToString: { format: '%Y-%m-%d', date: '$effectiveCompletedAt', timezone: safeTz },
          },
          count: { $sum: 1 },
        },
      },
    ]),
    DailyPlan.aggregate([
      {
        $match: {
          user: userId,
          dateKey: { $gte: getDateKeyInTimezone(startDate, safeTz) },
        },
      },
      {
        $project: {
          dateKey: 1,
          completedItems: {
            $size: {
              $filter: {
                input: '$items',
                as: 'it',
                cond: { $eq: ['$$it.status', 'COMPLETED'] },
              },
            },
          },
          totalItems: { $size: '$items' },
        },
      },
    ]),
  ]);

  const createdMap = new Map(createdRows.map((r) => [r._id, r.count]));
  const completedMap = new Map(completedRows.map((r) => [r._id, r.count]));
  const plannerMap = new Map(plannerRows.map((r) => [r.dateKey, r]));

  const series = [];
  for (let offset = safeDays - 1; offset >= 0; offset -= 1) {
    const dayDate = addCalendarDaysInTimezone(now, -offset, {
      hour: 12,
      minute: 0,
      timeZone: safeTz,
    });
    const key = getDateKeyInTimezone(dayDate, safeTz);
    const label = new Intl.DateTimeFormat('en-US', {
      timeZone: safeTz,
      month: 'short',
      day: 'numeric',
    }).format(dayDate);

    const p = plannerMap.get(key);
    series.push({
      dateKey: key,
      label,
      createdCount: createdMap.get(key) || 0,
      completedCount: completedMap.get(key) || 0,
      plannerCompleted: p?.completedItems || 0,
      plannerTotal: p?.totalItems || 0,
    });
  }

  return {
    timezone: safeTz,
    days: safeDays,
    series,
  };
}

export async function getWeeklyProductivity({ userId, weeks = 8, timezone } = {}) {
  const safeTz = resolveTimezone(timezone);
  const safeWeeks = Math.min(24, Math.max(2, Number(weeks) || 8));
  const now = new Date();
  const startDate = addCalendarDaysInTimezone(now, -(safeWeeks * 7), {
    hour: 0,
    minute: 0,
    timeZone: safeTz,
  });

  const [createdRows, completedRows] = await Promise.all([
    Task.aggregate([
      { $match: { user: userId, createdAt: { $gte: startDate } } },
      {
        $group: {
          _id: {
            year: { $isoWeekYear: { date: '$createdAt', timezone: safeTz } },
            week: { $isoWeek: { date: '$createdAt', timezone: safeTz } },
          },
          count: { $sum: 1 },
        },
      },
    ]),
    Task.aggregate([
      {
        $match: {
          user: userId,
          status: 'COMPLETED',
          $or: [
            { completedAt: { $gte: startDate } },
            { completedAt: null, updatedAt: { $gte: startDate } },
          ],
        },
      },
      {
        $project: {
          effectiveCompletedAt: { $ifNull: ['$completedAt', '$updatedAt'] },
        },
      },
      {
        $group: {
          _id: {
            year: { $isoWeekYear: { date: '$effectiveCompletedAt', timezone: safeTz } },
            week: { $isoWeek: { date: '$effectiveCompletedAt', timezone: safeTz } },
          },
          count: { $sum: 1 },
        },
      },
    ]),
  ]);

  const toWeekKey = (id) => `${id.year}-W${String(id.week).padStart(2, '0')}`;
  const createdMap = new Map(createdRows.map((r) => [toWeekKey(r._id), r.count]));
  const completedMap = new Map(completedRows.map((r) => [toWeekKey(r._id), r.count]));

  const mergedKeys = Array.from(new Set([...createdMap.keys(), ...completedMap.keys()])).sort();

  const series = mergedKeys.slice(-safeWeeks).map((wk) => {
    const created = createdMap.get(wk) || 0;
    const completed = completedMap.get(wk) || 0;
    return {
      weekKey: wk,
      createdCount: created,
      completedCount: completed,
      completionRate: created > 0 ? Math.min(100, Math.round((completed / created) * 100)) : completed > 0 ? 100 : 0,
    };
  });

  return {
    timezone: safeTz,
    weeks: safeWeeks,
    series,
  };
}

export async function getMonthlyProductivity({ userId, months = 6, timezone } = {}) {
  const safeTz = resolveTimezone(timezone);
  const safeMonths = Math.min(12, Math.max(2, Number(months) || 6));
  const now = new Date();
  const startParts = getZonedParts(now, safeTz);

  // Build ordered list of last `safeMonths` YYYY-MM buckets
  const monthBuckets = [];
  for (let i = safeMonths - 1; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(startParts.year, startParts.month - 1 - i, 15, 12, 0, 0));
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    const label = new Intl.DateTimeFormat('en-US', {
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(d);
    monthBuckets.push({ monthKey: key, label });
  }

  const oldestParts = monthBuckets[0].monthKey.split('-').map(Number);
  const rangeStartUtc = zonedWallTimeToUtc(
    { year: oldestParts[0], month: oldestParts[1], day: 1, hour: 0, minute: 0, second: 0 },
    safeTz
  );

  const [createdRows, completedRows] = await Promise.all([
    Task.aggregate([
      { $match: { user: userId, createdAt: { $gte: rangeStartUtc } } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m', date: '$createdAt', timezone: safeTz } },
          count: { $sum: 1 },
        },
      },
    ]),
    Task.aggregate([
      {
        $match: {
          user: userId,
          status: 'COMPLETED',
          $or: [
            { completedAt: { $gte: rangeStartUtc } },
            { completedAt: null, updatedAt: { $gte: rangeStartUtc } },
          ],
        },
      },
      {
        $project: {
          effectiveCompletedAt: { $ifNull: ['$completedAt', '$updatedAt'] },
        },
      },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m', date: '$effectiveCompletedAt', timezone: safeTz } },
          count: { $sum: 1 },
        },
      },
    ]),
  ]);

  const createdMap = new Map(createdRows.map((r) => [r._id, r.count]));
  const completedMap = new Map(completedRows.map((r) => [r._id, r.count]));

  const series = monthBuckets.map((b) => {
    const created = createdMap.get(b.monthKey) || 0;
    const completed = completedMap.get(b.monthKey) || 0;
    return {
      monthKey: b.monthKey,
      label: b.label,
      createdCount: created,
      completedCount: completed,
    };
  });

  return {
    timezone: safeTz,
    months: safeMonths,
    series,
  };
}
