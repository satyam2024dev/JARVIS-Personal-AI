import mongoose from 'mongoose';
import DailyPlan, { PLAN_ITEM_PRIORITIES, PLAN_ITEM_STATUSES } from '../models/DailyPlan.js';
import Task from '../models/Task.js';
import {
  generatePersonalizedDailyPlan,
  getOrCreateDailyPlanContext,
} from '../services/dailyPlannerService.js';
import { getDateKeyInTimezone, isValidTimezone, resolveTimezone } from '../utils/timezoneUtils.js';

/**
 * GET /api/planner/today?dateKey=&timezone=
 */
export async function getTodayPlan(req, res, next) {
  try {
    const { dateKey, timezone } = req.query || {};
    if (timezone && !isValidTimezone(timezone)) {
      return res.status(400).json({ success: false, message: `Invalid timezone "${timezone}"` });
    }
    if (dateKey && !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      return res.status(400).json({ success: false, message: 'dateKey must match YYYY-MM-DD' });
    }

    const ctx = await getOrCreateDailyPlanContext({
      userId: req.user._id,
      dateKey,
      timezone,
    });

    return res.status(200).json({
      success: true,
      plan: ctx.plan.toSafeJSON(),
      overdueTasks: ctx.overdueTasks,
      openTasks: ctx.openTasks,
      dayReminders: ctx.dayReminders,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/planner/tasks
 * Adds a scheduled item to the user's daily plan.
 */
export async function addPlannerTask(req, res, next) {
  try {
    const {
      dateKey,
      timezone,
      title,
      notes = '',
      startTime = '',
      endTime = '',
      estimatedMinutes = 30,
      priority = 'MEDIUM',
      deadline = null,
      linkedTaskId = null,
      isAiSuggested = false,
    } = req.body || {};

    if (typeof title !== 'string' || !title.trim() || title.trim().length > 200) {
      return res.status(400).json({
        success: false,
        message: 'Plan item title must be 1 to 200 characters.',
      });
    }

    if (timezone && !isValidTimezone(timezone)) {
      return res.status(400).json({ success: false, message: `Invalid timezone "${timezone}"` });
    }

    const safeTz = resolveTimezone(timezone);
    const resolvedDateKey =
      dateKey && /^\d{4}-\d{2}-\d{2}$/.test(dateKey)
        ? dateKey
        : getDateKeyInTimezone(new Date(), safeTz);

    const normalizedPriority = String(priority || 'MEDIUM').trim().toUpperCase();
    if (!PLAN_ITEM_PRIORITIES.includes(normalizedPriority)) {
      return res.status(400).json({
        success: false,
        message: `Invalid priority. Allowed: ${PLAN_ITEM_PRIORITIES.join(', ')}`,
      });
    }

    const est = Number(estimatedMinutes);
    const safeMinutes = Number.isFinite(est) ? Math.min(720, Math.max(5, Math.round(est))) : 30;

    let parsedDeadline = null;
    if (deadline !== null && deadline !== undefined && deadline !== '') {
      parsedDeadline = new Date(deadline);
      if (Number.isNaN(parsedDeadline.getTime())) {
        return res.status(400).json({ success: false, message: 'Invalid deadline format.' });
      }
    }

    let validLinkedTask = null;
    if (linkedTaskId) {
      if (!mongoose.Types.ObjectId.isValid(linkedTaskId)) {
        return res.status(400).json({ success: false, message: 'Invalid linkedTaskId.' });
      }
      const owned = await Task.findOne({ _id: linkedTaskId, user: req.user._id }).select('_id');
      if (!owned) {
        return res.status(404).json({ success: false, message: 'Linked task not found.' });
      }
      validLinkedTask = owned._id;
    }

    let plan = await DailyPlan.findOne({ user: req.user._id, dateKey: resolvedDateKey });
    if (!plan) {
      plan = new DailyPlan({
        user: req.user._id,
        dateKey: resolvedDateKey,
        timezone: safeTz,
        items: [],
      });
    }

    plan.items.push({
      title: title.trim(),
      notes: typeof notes === 'string' ? notes.trim().slice(0, 800) : '',
      startTime: typeof startTime === 'string' ? startTime.trim().slice(0, 16) : '',
      endTime: typeof endTime === 'string' ? endTime.trim().slice(0, 16) : '',
      estimatedMinutes: safeMinutes,
      priority: normalizedPriority,
      status: 'PENDING',
      deadline: parsedDeadline,
      linkedTaskId: validLinkedTask,
      isAiSuggested: Boolean(isAiSuggested),
    });

    await plan.save();
    const addedItem = plan.items[plan.items.length - 1];

    return res.status(201).json({
      success: true,
      itemId: addedItem._id.toString(),
      plan: plan.toSafeJSON(),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * PATCH /api/planner/tasks/:id
 * Updates a planner item owned by the authenticated user.
 */
export async function updatePlannerTask(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid plan item ID.' });
    }

    const plan = await DailyPlan.findOne({ user: req.user._id, 'items._id': id });
    if (!plan) {
      return res.status(404).json({ success: false, message: 'Planner item not found.' });
    }

    const item = plan.items.id(id);
    if (!item) {
      return res.status(404).json({ success: false, message: 'Planner item not found.' });
    }

    const { title, notes, startTime, endTime, estimatedMinutes, priority, status, deadline } =
      req.body || {};

    if (title !== undefined) {
      if (typeof title !== 'string' || !title.trim() || title.trim().length > 200) {
        return res.status(400).json({
          success: false,
          message: 'Title must be 1 to 200 characters.',
        });
      }
      item.title = title.trim();
    }

    if (notes !== undefined) {
      item.notes = typeof notes === 'string' ? notes.trim().slice(0, 800) : '';
    }
    if (startTime !== undefined) {
      item.startTime = typeof startTime === 'string' ? startTime.trim().slice(0, 16) : '';
    }
    if (endTime !== undefined) {
      item.endTime = typeof endTime === 'string' ? endTime.trim().slice(0, 16) : '';
    }
    if (estimatedMinutes !== undefined && Number.isFinite(Number(estimatedMinutes))) {
      item.estimatedMinutes = Math.min(720, Math.max(5, Math.round(Number(estimatedMinutes))));
    }

    if (priority !== undefined) {
      const p = String(priority).trim().toUpperCase();
      if (!PLAN_ITEM_PRIORITIES.includes(p)) {
        return res.status(400).json({
          success: false,
          message: `Invalid priority. Allowed: ${PLAN_ITEM_PRIORITIES.join(', ')}`,
        });
      }
      item.priority = p;
    }

    if (status !== undefined) {
      const s = String(status).trim().toUpperCase();
      if (!PLAN_ITEM_STATUSES.includes(s)) {
        return res.status(400).json({
          success: false,
          message: `Invalid status. Allowed: ${PLAN_ITEM_STATUSES.join(', ')}`,
        });
      }
      item.status = s;
      item.completedAt = s === 'COMPLETED' ? new Date() : null;
    }

    if (deadline !== undefined) {
      if (deadline === null || deadline === '') {
        item.deadline = null;
      } else {
        const parsed = new Date(deadline);
        if (Number.isNaN(parsed.getTime())) {
          return res.status(400).json({ success: false, message: 'Invalid deadline format.' });
        }
        item.deadline = parsed;
      }
    }

    await plan.save();

    return res.status(200).json({
      success: true,
      plan: plan.toSafeJSON(),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * DELETE /api/planner/tasks/:id
 */
export async function deletePlannerTask(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid plan item ID.' });
    }

    const plan = await DailyPlan.findOne({ user: req.user._id, 'items._id': id });
    if (!plan) {
      return res.status(404).json({ success: false, message: 'Planner item not found.' });
    }

    plan.items.pull({ _id: id });
    await plan.save();

    return res.status(200).json({
      success: true,
      deletedItemId: id,
      plan: plan.toSafeJSON(),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/planner/generate
 */
export async function generatePlan(req, res, next) {
  try {
    const { dateKey, timezone, goalPrompt = '' } = req.body || {};
    if (timezone && !isValidTimezone(timezone)) {
      return res.status(400).json({ success: false, message: `Invalid timezone "${timezone}"` });
    }
    if (dateKey && !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      return res.status(400).json({ success: false, message: 'dateKey must match YYYY-MM-DD' });
    }

    const result = await generatePersonalizedDailyPlan({
      userId: req.user._id,
      dateKey,
      timezone,
      goalPrompt,
      mode: 'PLAN',
    });

    return res.status(200).json({
      success: true,
      ...result,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/planner/reschedule
 */
export async function rescheduleUnfinished(req, res, next) {
  try {
    const { dateKey, timezone, goalPrompt = '' } = req.body || {};
    if (timezone && !isValidTimezone(timezone)) {
      return res.status(400).json({ success: false, message: `Invalid timezone "${timezone}"` });
    }
    if (dateKey && !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      return res.status(400).json({ success: false, message: 'dateKey must match YYYY-MM-DD' });
    }

    const result = await generatePersonalizedDailyPlan({
      userId: req.user._id,
      dateKey,
      timezone,
      goalPrompt,
      mode: 'RESCHEDULE',
    });

    return res.status(200).json({
      success: true,
      ...result,
    });
  } catch (err) {
    return next(err);
  }
}
