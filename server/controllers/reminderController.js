import mongoose from 'mongoose';
import { getGeminiClient, getGeminiModel, isGeminiConfigured } from '../config/gemini.js';
import Reminder, {
  REMINDER_CATEGORIES,
  REMINDER_PRIORITIES,
  REMINDER_RECURRENCES,
  REMINDER_STATUSES,
} from '../models/Reminder.js';
import {
  computeNextOccurrence,
  getZonedParts,
  isValidTimezone,
  parseNaturalReminderDeterministic,
  resolveTimezone,
} from '../utils/timezoneUtils.js';
import {
  getSchedulerStatus,
  pauseScheduler,
  resumeScheduler,
} from '../services/reminderSchedulerService.js';

async function parseNaturalReminderWithAI(text, timezone) {
  if (!isGeminiConfigured()) return null;
  try {
    const ai = getGeminiClient();
    const model = getGeminiModel();
    const nowIso = new Date().toISOString();
    const safeTz = resolveTimezone(timezone);

    const prompt = `Extract structured reminder details from the user's text.
Current UTC time: ${nowIso}
User timezone: ${safeTz}
Output STRICT JSON ONLY (no markdown):
{"title":string,"dueAtIso":string,"recurrence":"NONE"|"DAILY"|"WEEKLY"|"MONTHLY","priority":"LOW"|"MEDIUM"|"HIGH"|"URGENT","category":"GENERAL"|"WORK"|"STUDY"|"HEALTH"|"PERSONAL"|"PROJECT"|"FINANCE","description":string}`;

    const interaction = await ai.interactions.create(
      {
        model,
        system_instruction: prompt,
        input: String(text || '').slice(0, 500),
        stream: false,
      },
      { timeout_ms: 8000 }
    );

    const raw =
      interaction?.output_text ||
      (Array.isArray(interaction?.outputs)
        ? interaction.outputs.map((o) => o?.text || '').join('')
        : '');
    const clean = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    const parsed = JSON.parse(clean);
    if (!parsed?.title || !parsed?.dueAtIso) return null;

    const dueAt = new Date(parsed.dueAtIso);
    if (Number.isNaN(dueAt.getTime())) return null;

    const parts = getZonedParts(dueAt, safeTz);
    return {
      title: String(parsed.title).trim().slice(0, 180),
      description: typeof parsed.description === 'string' ? parsed.description.trim().slice(0, 1000) : '',
      dueAt,
      timezone: safeTz,
      recurrence: REMINDER_RECURRENCES.includes(String(parsed.recurrence).toUpperCase())
        ? String(parsed.recurrence).toUpperCase()
        : 'NONE',
      recurrenceConfig: {
        hour: parts.hour,
        minute: parts.minute,
        dayOfWeek: parts.dayOfWeek,
        dayOfMonth: parts.day,
      },
      priority: REMINDER_PRIORITIES.includes(String(parsed.priority).toUpperCase())
        ? String(parsed.priority).toUpperCase()
        : 'MEDIUM',
      category: REMINDER_CATEGORIES.includes(String(parsed.category).toUpperCase())
        ? String(parsed.category).toUpperCase()
        : 'GENERAL',
    };
  } catch {
    return null;
  }
}

/**
 * GET /api/reminders
 * Query params: ?filter=upcoming|completed|overdue|paused|all, ?category=, ?priority=
 */
export async function getReminders(req, res, next) {
  try {
    const { filter = 'all', category, priority } = req.query || {};
    const query = { user: req.user._id };
    const now = new Date();

    const normalizedFilter = String(filter || 'all').trim().toLowerCase();
    if (normalizedFilter === 'upcoming') {
      query.status = 'ACTIVE';
      query.dueAt = { $gte: now };
    } else if (normalizedFilter === 'overdue') {
      query.status = 'ACTIVE';
      query.dueAt = { $lt: now };
    } else if (normalizedFilter === 'completed') {
      query.status = 'COMPLETED';
    } else if (normalizedFilter === 'paused') {
      query.status = 'PAUSED';
    }

    if (category && String(category).trim().toUpperCase() !== 'ALL') {
      const cat = String(category).trim().toUpperCase();
      if (!REMINDER_CATEGORIES.includes(cat)) {
        return res.status(400).json({
          success: false,
          message: `Invalid category. Allowed: ${REMINDER_CATEGORIES.join(', ')}`,
        });
      }
      query.category = cat;
    }

    if (priority && String(priority).trim().toUpperCase() !== 'ALL') {
      const prio = String(priority).trim().toUpperCase();
      if (!REMINDER_PRIORITIES.includes(prio)) {
        return res.status(400).json({
          success: false,
          message: `Invalid priority. Allowed: ${REMINDER_PRIORITIES.join(', ')}`,
        });
      }
      query.priority = prio;
    }

    const [reminders, allUserReminders] = await Promise.all([
      Reminder.find(query).sort({ dueAt: 1, createdAt: -1 }).limit(100),
      Reminder.find({ user: req.user._id }).select('status dueAt lastTriggeredAt'),
    ]);

    const counts = { total: allUserReminders.length, upcoming: 0, overdue: 0, completed: 0, paused: 0 };
    const nowMs = now.getTime();
    for (const r of allUserReminders) {
      if (r.status === 'COMPLETED') counts.completed += 1;
      else if (r.status === 'PAUSED') counts.paused += 1;
      else if (r.status === 'ACTIVE') {
        if (r.dueAt && r.dueAt.getTime() < nowMs && r.lastTriggeredAt === null) {
          counts.overdue += 1;
        } else {
          counts.upcoming += 1;
        }
      }
    }

    return res.status(200).json({
      success: true,
      count: reminders.length,
      counts,
      reminders: reminders.map((r) => r.toSafeJSON()),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/reminders
 * Accepts structured fields OR `naturalText` / `prompt`.
 */
export async function createReminder(req, res, next) {
  try {
    const {
      naturalText,
      prompt,
      title,
      description = '',
      category,
      priority,
      dueAt,
      timezone,
      recurrence,
    } = req.body || {};

    if (timezone !== undefined && timezone !== '' && !isValidTimezone(timezone)) {
      return res.status(400).json({
        success: false,
        message: `Invalid IANA timezone "${timezone}".`,
      });
    }

    const safeTz = resolveTimezone(timezone);
    const nlInput = typeof naturalText === 'string' && naturalText.trim()
      ? naturalText.trim()
      : typeof prompt === 'string' && prompt.trim()
        ? prompt.trim()
        : '';

    let resolvedFields = null;

    if (nlInput && !dueAt) {
      resolvedFields = parseNaturalReminderDeterministic(nlInput, { timezone: safeTz });
      if (!resolvedFields) {
        resolvedFields = await parseNaturalReminderWithAI(nlInput, safeTz);
      }
      if (!resolvedFields) {
        return res.status(400).json({
          success: false,
          message:
            'Could not parse date/time from natural language reminder. Try e.g. "Tomorrow at 9 AM to study Java" or provide an explicit date & time.',
        });
      }
    }

    const finalTitle =
      typeof title === 'string' && title.trim()
        ? title.trim()
        : resolvedFields?.title || '';

    if (!finalTitle || finalTitle.length > 180) {
      return res.status(400).json({
        success: false,
        message: 'Reminder title must be between 1 and 180 characters.',
      });
    }

    let finalDueAt = resolvedFields?.dueAt || null;
    if (dueAt !== undefined && dueAt !== null && dueAt !== '') {
      const parsedDate = new Date(dueAt);
      if (Number.isNaN(parsedDate.getTime())) {
        return res.status(400).json({
          success: false,
          message: 'Invalid dueAt date/time format.',
        });
      }
      finalDueAt = parsedDate;
    }

    if (!finalDueAt) {
      return res.status(400).json({
        success: false,
        message: 'A valid dueAt date/time or naturalText schedule is required.',
      });
    }

    const finalRecurrence = recurrence
      ? String(recurrence).trim().toUpperCase()
      : resolvedFields?.recurrence || 'NONE';

    if (!REMINDER_RECURRENCES.includes(finalRecurrence)) {
      return res.status(400).json({
        success: false,
        message: `Invalid recurrence. Allowed: ${REMINDER_RECURRENCES.join(', ')}`,
      });
    }

    const finalPriority = priority
      ? String(priority).trim().toUpperCase()
      : resolvedFields?.priority || 'MEDIUM';

    if (!REMINDER_PRIORITIES.includes(finalPriority)) {
      return res.status(400).json({
        success: false,
        message: `Invalid priority. Allowed: ${REMINDER_PRIORITIES.join(', ')}`,
      });
    }

    const finalCategory = category
      ? String(category).trim().toUpperCase()
      : resolvedFields?.category || 'GENERAL';

    if (!REMINDER_CATEGORIES.includes(finalCategory)) {
      return res.status(400).json({
        success: false,
        message: `Invalid category. Allowed: ${REMINDER_CATEGORIES.join(', ')}`,
      });
    }

    const zonedParts = getZonedParts(finalDueAt, safeTz);
    const recurrenceConfig = resolvedFields?.recurrenceConfig || {
      hour: zonedParts.hour,
      minute: zonedParts.minute,
      dayOfWeek: zonedParts.dayOfWeek,
      dayOfMonth: zonedParts.day,
    };

    const reminder = await Reminder.create({
      user: req.user._id,
      title: finalTitle,
      description:
        typeof description === 'string' && description.trim()
          ? description.trim().slice(0, 1000)
          : resolvedFields?.description || '',
      category: finalCategory,
      priority: finalPriority,
      dueAt: finalDueAt,
      nextTriggerAt: finalDueAt,
      timezone: safeTz,
      recurrence: finalRecurrence,
      recurrenceConfig,
      status: 'ACTIVE',
      sourceText: nlInput.slice(0, 500),
    });

    return res.status(201).json({
      success: true,
      reminder: reminder.toSafeJSON(),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/reminders/:id
 */
export async function getReminderById(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid reminder ID' });
    }

    const reminder = await Reminder.findOne({ _id: id, user: req.user._id });
    if (!reminder) {
      return res.status(404).json({ success: false, message: 'Reminder not found' });
    }

    return res.status(200).json({
      success: true,
      reminder: reminder.toSafeJSON(),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * PATCH /api/reminders/:id
 * Edits reminder properties or pauses/resumes/cancels scheduling.
 */
export async function updateReminder(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid reminder ID' });
    }

    const reminder = await Reminder.findOne({ _id: id, user: req.user._id });
    if (!reminder) {
      return res.status(404).json({ success: false, message: 'Reminder not found' });
    }

    const { title, description, category, priority, dueAt, timezone, recurrence, status } =
      req.body || {};

    if (title !== undefined) {
      if (typeof title !== 'string' || !title.trim() || title.trim().length > 180) {
        return res.status(400).json({
          success: false,
          message: 'Title must be 1 to 180 characters.',
        });
      }
      reminder.title = title.trim();
    }

    if (description !== undefined) {
      if (typeof description !== 'string' || description.trim().length > 1000) {
        return res.status(400).json({
          success: false,
          message: 'Description must not exceed 1000 characters.',
        });
      }
      reminder.description = description.trim();
    }

    if (category !== undefined) {
      const cat = String(category).trim().toUpperCase();
      if (!REMINDER_CATEGORIES.includes(cat)) {
        return res.status(400).json({
          success: false,
          message: `Invalid category. Allowed: ${REMINDER_CATEGORIES.join(', ')}`,
        });
      }
      reminder.category = cat;
    }

    if (priority !== undefined) {
      const prio = String(priority).trim().toUpperCase();
      if (!REMINDER_PRIORITIES.includes(prio)) {
        return res.status(400).json({
          success: false,
          message: `Invalid priority. Allowed: ${REMINDER_PRIORITIES.join(', ')}`,
        });
      }
      reminder.priority = prio;
    }

    if (timezone !== undefined) {
      if (!isValidTimezone(timezone)) {
        return res.status(400).json({
          success: false,
          message: `Invalid IANA timezone "${timezone}".`,
        });
      }
      reminder.timezone = timezone.trim();
    }

    if (recurrence !== undefined) {
      const rec = String(recurrence).trim().toUpperCase();
      if (!REMINDER_RECURRENCES.includes(rec)) {
        return res.status(400).json({
          success: false,
          message: `Invalid recurrence. Allowed: ${REMINDER_RECURRENCES.join(', ')}`,
        });
      }
      reminder.recurrence = rec;
    }

    if (dueAt !== undefined) {
      const parsed = new Date(dueAt);
      if (Number.isNaN(parsed.getTime())) {
        return res.status(400).json({
          success: false,
          message: 'Invalid dueAt date format.',
        });
      }
      reminder.dueAt = parsed;
      if (reminder.status === 'ACTIVE') {
        reminder.nextTriggerAt = parsed;
      }
      const parts = getZonedParts(parsed, reminder.timezone);
      reminder.recurrenceConfig = {
        hour: parts.hour,
        minute: parts.minute,
        dayOfWeek: parts.dayOfWeek,
        dayOfMonth: parts.day,
      };
    }

    if (status !== undefined) {
      const st = String(status).trim().toUpperCase();
      if (!REMINDER_STATUSES.includes(st)) {
        return res.status(400).json({
          success: false,
          message: `Invalid status. Allowed: ${REMINDER_STATUSES.join(', ')}`,
        });
      }
      reminder.status = st;
      if (st === 'COMPLETED') {
        reminder.completedAt = new Date();
        reminder.nextTriggerAt = null;
        reminder.lockedUntil = null;
      } else if (st === 'PAUSED' || st === 'CANCELLED') {
        reminder.nextTriggerAt = null;
        reminder.lockedUntil = null;
      } else if (st === 'ACTIVE') {
        reminder.completedAt = null;
        // On resume, ensure nextTriggerAt is set cleanly
        if (reminder.recurrence !== 'NONE' && reminder.dueAt.getTime() <= Date.now()) {
          const next = computeNextOccurrence({
            fromDate: reminder.dueAt,
            recurrence: reminder.recurrence,
            recurrenceConfig: reminder.recurrenceConfig,
            timezone: reminder.timezone,
          });
          reminder.dueAt = next;
          reminder.nextTriggerAt = next;
        } else {
          reminder.nextTriggerAt = reminder.dueAt;
        }
      }
    }

    await reminder.save();

    return res.status(200).json({
      success: true,
      reminder: reminder.toSafeJSON(),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * PATCH /api/reminders/:id/complete
 */
export async function completeReminder(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid reminder ID' });
    }

    const reminder = await Reminder.findOne({ _id: id, user: req.user._id });
    if (!reminder) {
      return res.status(404).json({ success: false, message: 'Reminder not found' });
    }

    reminder.status = 'COMPLETED';
    reminder.completedAt = new Date();
    reminder.nextTriggerAt = null;
    reminder.lockedUntil = null;
    reminder.lockOwner = null;
    await reminder.save();

    return res.status(200).json({
      success: true,
      reminder: reminder.toSafeJSON(),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * DELETE /api/reminders/:id
 */
export async function deleteReminder(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid reminder ID' });
    }

    const deleted = await Reminder.findOneAndDelete({ _id: id, user: req.user._id });
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Reminder not found' });
    }

    return res.status(200).json({
      success: true,
      message: 'Reminder deleted',
      id: deleted._id.toString(),
    });
  } catch (err) {
    return next(err);
  }
}

export async function getReminderSchedulerStatus(req, res, next) {
  try {
    const status = await getSchedulerStatus();
    return res.status(200).json({ success: true, scheduler: status });
  } catch (err) {
    return next(err);
  }
}

export async function pauseReminderScheduler(req, res, next) {
  try {
    await pauseScheduler();
    const status = await getSchedulerStatus();
    return res.status(200).json({ success: true, scheduler: status });
  } catch (err) {
    return next(err);
  }
}

export async function resumeReminderScheduler(req, res, next) {
  try {
    await resumeScheduler();
    const status = await getSchedulerStatus();
    return res.status(200).json({ success: true, scheduler: status });
  } catch (err) {
    return next(err);
  }
}
