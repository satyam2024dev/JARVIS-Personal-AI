import mongoose from 'mongoose';
import Task, { TASK_PRIORITIES, TASK_STATUSES } from '../models/Task.js';

function parseOptionalDueDate(rawDueDate) {
  if (rawDueDate === undefined || rawDueDate === null || rawDueDate === '') {
    return { valid: true, value: null };
  }
  const parsed = new Date(rawDueDate);
  if (Number.isNaN(parsed.getTime())) {
    return { valid: false, value: null };
  }
  return { valid: true, value: parsed };
}

/**
 * GET /api/tasks
 * Supports ?status=PENDING|IN_PROGRESS|COMPLETED, ?priority=LOW|MEDIUM|HIGH,
 * ?sortBy=dueDate|createdAt|priority, ?sortOrder=asc|desc
 */
export async function getTasks(req, res, next) {
  try {
    const { status, priority, sortBy = 'dueDate', sortOrder = 'asc' } = req.query || {};
    const filter = { user: req.user._id };

    if (status) {
      const normalizedStatus = String(status).trim().toUpperCase();
      if (!TASK_STATUSES.includes(normalizedStatus)) {
        return res.status(400).json({
          success: false,
          message: `Invalid status filter. Allowed: ${TASK_STATUSES.join(', ')}`,
        });
      }
      filter.status = normalizedStatus;
    }

    if (priority) {
      const normalizedPriority = String(priority).trim().toUpperCase();
      if (!TASK_PRIORITIES.includes(normalizedPriority)) {
        return res.status(400).json({
          success: false,
          message: `Invalid priority filter. Allowed: ${TASK_PRIORITIES.join(', ')}`,
        });
      }
      filter.priority = normalizedPriority;
    }

    const dir = String(sortOrder).toLowerCase() === 'desc' ? -1 : 1;
    const sortSpec =
      sortBy === 'createdAt'
        ? { createdAt: dir }
        : sortBy === 'priority'
          ? { priority: dir, dueDate: 1 }
          : { dueDate: dir, createdAt: -1 };

    const tasks = await Task.find(filter).sort(sortSpec).limit(200);

    // Keep tasks without dueDate after dated tasks when sorting ascending by dueDate
    if (sortBy === 'dueDate' && dir === 1) {
      tasks.sort((a, b) => {
        if (a.dueDate && b.dueDate) return a.dueDate - b.dueDate;
        if (a.dueDate) return -1;
        if (b.dueDate) return 1;
        return b.createdAt - a.createdAt;
      });
    }

    const allUserTasks = await Task.find({ user: req.user._id }).select('status');
    const summary = {
      total: allUserTasks.length,
      pending: allUserTasks.filter((t) => t.status === 'PENDING').length,
      inProgress: allUserTasks.filter((t) => t.status === 'IN_PROGRESS').length,
      completed: allUserTasks.filter((t) => t.status === 'COMPLETED').length,
    };

    return res.status(200).json({
      success: true,
      summary,
      tasks: tasks.map((t) => t.toSafeJSON()),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/tasks
 */
export async function createTask(req, res, next) {
  try {
    const { title, description = '', dueDate, priority = 'MEDIUM', status = 'PENDING' } =
      req.body || {};

    if (typeof title !== 'string' || !title.trim() || title.trim().length > 160) {
      return res.status(400).json({
        success: false,
        message: 'Task title is required and must be 1 to 160 characters',
      });
    }

    if (typeof description !== 'string' || description.trim().length > 1000) {
      return res.status(400).json({
        success: false,
        message: 'Description must not exceed 1000 characters',
      });
    }

    const normalizedPriority = String(priority).trim().toUpperCase();
    if (!TASK_PRIORITIES.includes(normalizedPriority)) {
      return res.status(400).json({
        success: false,
        message: `Invalid priority. Allowed: ${TASK_PRIORITIES.join(', ')}`,
      });
    }

    const normalizedStatus = String(status).trim().toUpperCase();
    if (!TASK_STATUSES.includes(normalizedStatus)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status. Allowed: ${TASK_STATUSES.join(', ')}`,
      });
    }

    const parsedDate = parseOptionalDueDate(dueDate);
    if (!parsedDate.valid) {
      return res.status(400).json({
        success: false,
        message: 'Invalid dueDate format',
      });
    }

    const task = await Task.create({
      user: req.user._id,
      title: title.trim(),
      description: description.trim(),
      dueDate: parsedDate.value,
      priority: normalizedPriority,
      status: normalizedStatus,
    });

    return res.status(201).json({
      success: true,
      task: task.toSafeJSON(),
    });
  } catch (err) {
    if (err?.name === 'ValidationError') {
      const msg = Object.values(err.errors)[0]?.message || 'Invalid task data';
      return res.status(400).json({ success: false, message: msg });
    }
    return next(err);
  }
}

/**
 * GET /api/tasks/:id
 */
export async function getTaskById(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid task ID' });
    }

    const task = await Task.findOne({ _id: id, user: req.user._id });
    if (!task) {
      return res.status(404).json({ success: false, message: 'Task not found' });
    }

    return res.status(200).json({
      success: true,
      task: task.toSafeJSON(),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * PATCH /api/tasks/:id
 */
export async function updateTask(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid task ID' });
    }

    const { title, description, dueDate, priority, status } = req.body || {};
    const updates = {};

    if (title !== undefined) {
      if (typeof title !== 'string' || !title.trim() || title.trim().length > 160) {
        return res.status(400).json({
          success: false,
          message: 'Task title must be 1 to 160 characters',
        });
      }
      updates.title = title.trim();
    }

    if (description !== undefined) {
      if (typeof description !== 'string' || description.trim().length > 1000) {
        return res.status(400).json({
          success: false,
          message: 'Description must not exceed 1000 characters',
        });
      }
      updates.description = description.trim();
    }

    if (priority !== undefined) {
      const normalizedPriority = String(priority).trim().toUpperCase();
      if (!TASK_PRIORITIES.includes(normalizedPriority)) {
        return res.status(400).json({
          success: false,
          message: `Invalid priority. Allowed: ${TASK_PRIORITIES.join(', ')}`,
        });
      }
      updates.priority = normalizedPriority;
    }

    if (status !== undefined) {
      const normalizedStatus = String(status).trim().toUpperCase();
      if (!TASK_STATUSES.includes(normalizedStatus)) {
        return res.status(400).json({
          success: false,
          message: `Invalid status. Allowed: ${TASK_STATUSES.join(', ')}`,
        });
      }
      updates.status = normalizedStatus;
      updates.completedAt = normalizedStatus === 'COMPLETED' ? new Date() : null;
    }

    if (dueDate !== undefined) {
      const parsedDate = parseOptionalDueDate(dueDate);
      if (!parsedDate.valid) {
        return res.status(400).json({
          success: false,
          message: 'Invalid dueDate format',
        });
      }
      updates.dueDate = parsedDate.value;
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No valid fields provided for update',
      });
    }

    const task = await Task.findOneAndUpdate(
      { _id: id, user: req.user._id },
      { $set: updates },
      { new: true, runValidators: true }
    );

    if (!task) {
      return res.status(404).json({ success: false, message: 'Task not found' });
    }

    return res.status(200).json({
      success: true,
      task: task.toSafeJSON(),
    });
  } catch (err) {
    if (err?.name === 'ValidationError') {
      const msg = Object.values(err.errors)[0]?.message || 'Invalid task data';
      return res.status(400).json({ success: false, message: msg });
    }
    return next(err);
  }
}

/**
 * DELETE /api/tasks/:id
 */
export async function deleteTask(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid task ID' });
    }

    const deleted = await Task.findOneAndDelete({ _id: id, user: req.user._id });
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Task not found' });
    }

    return res.status(200).json({
      success: true,
      message: 'Task deleted successfully',
    });
  } catch (err) {
    return next(err);
  }
}
