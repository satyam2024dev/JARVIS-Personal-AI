import mongoose from 'mongoose';
import Task, { TASK_PRIORITIES, TASK_STATUSES } from '../models/Task.js';

async function findOwnedTask({ userId, taskId, query }) {
  if (taskId) {
    if (!mongoose.Types.ObjectId.isValid(taskId)) {
      return { error: 'Invalid taskId format.' };
    }
    const task = await Task.findOne({ _id: taskId, user: userId });
    if (!task) {
      return { error: 'Task not found for this user.' };
    }
    return { task };
  }

  if (typeof query === 'string' && query.trim()) {
    const escaped = query.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const matches = await Task.find({
      user: userId,
      title: { $regex: escaped, $options: 'i' },
    })
      .sort({ updatedAt: -1 })
      .limit(5);

    if (matches.length === 0) {
      return { error: `No task found matching "${query.trim()}".` };
    }
    if (matches.length > 1) {
      return {
        error: `Multiple tasks match "${query.trim()}". Please specify which one: ${matches
          .map((m) => `"${m.title}" (id: ${m._id})`)
          .join(', ')}.`,
      };
    }
    return { task: matches[0] };
  }

  return { error: 'Please specify either taskId or a title query.' };
}

export const createTaskToolDefinition = {
  name: 'create_task',
  description: 'Create a new personal task for the authenticated user in MongoDB.',
  parameters: {
    type: 'object',
    properties: {
      title: {
        type: 'string',
        description: 'Short clear title of the task (1-160 characters).',
      },
      description: {
        type: 'string',
        description: 'Optional detailed notes for the task.',
      },
      dueDate: {
        type: 'string',
        description:
          'Optional ISO 8601 date or date-time string (e.g. "2026-12-11" or "2026-12-11T18:00:00+05:30").',
      },
      priority: {
        type: 'string',
        enum: TASK_PRIORITIES,
        description: 'Task priority: LOW, MEDIUM, or HIGH (default MEDIUM).',
      },
      status: {
        type: 'string',
        enum: TASK_STATUSES,
        description: 'Task status: PENDING, IN_PROGRESS, or COMPLETED (default PENDING).',
      },
    },
    required: ['title'],
    additionalProperties: false,
  },
  getStatusText: () => 'Creating your task...',
  timeoutMs: 5000,
  async execute(args = {}, context = {}) {
    if (!context.userId) {
      return { success: false, error: 'Authenticated user context required.' };
    }

    let dueDateVal = null;
    if (args.dueDate) {
      const parsed = new Date(args.dueDate);
      if (Number.isNaN(parsed.getTime())) {
        return { success: false, error: `Invalid dueDate "${args.dueDate}".` };
      }
      dueDateVal = parsed;
    }

    const task = await Task.create({
      user: context.userId,
      title: args.title.trim(),
      description: typeof args.description === 'string' ? args.description.trim() : '',
      dueDate: dueDateVal,
      priority: args.priority || 'MEDIUM',
      status: args.status || 'PENDING',
    });

    return {
      success: true,
      task: task.toSafeJSON(),
    };
  },
};

export const listTasksToolDefinition = {
  name: 'list_tasks',
  description:
    'Retrieve tasks belonging to the authenticated user, optionally filtered by status or priority.',
  parameters: {
    type: 'object',
    properties: {
      status: {
        type: 'string',
        enum: TASK_STATUSES,
        description: 'Optional status filter: PENDING, IN_PROGRESS, or COMPLETED.',
      },
      priority: {
        type: 'string',
        enum: TASK_PRIORITIES,
        description: 'Optional priority filter: LOW, MEDIUM, or HIGH.',
      },
    },
    additionalProperties: false,
  },
  getStatusText: () => 'Checking your tasks...',
  timeoutMs: 5000,
  async execute(args = {}, context = {}) {
    if (!context.userId) {
      return { success: false, error: 'Authenticated user context required.' };
    }

    const filter = { user: context.userId };
    if (args.status) filter.status = args.status;
    if (args.priority) filter.priority = args.priority;

    const tasks = await Task.find(filter).sort({ dueDate: 1, createdAt: -1 }).limit(50);

    return {
      success: true,
      count: tasks.length,
      tasks: tasks.map((t) => t.toSafeJSON()),
    };
  },
};

export const updateTaskToolDefinition = {
  name: 'update_task',
  description:
    'Update an existing task owned by the authenticated user (such as marking it COMPLETED or changing priority/due date).',
  parameters: {
    type: 'object',
    properties: {
      taskId: {
        type: 'string',
        description: 'MongoDB task ID if known.',
      },
      query: {
        type: 'string',
        description: 'Task title substring to find the task when taskId is not known.',
      },
      title: {
        type: 'string',
        description: 'Updated task title.',
      },
      description: {
        type: 'string',
        description: 'Updated task description.',
      },
      dueDate: {
        type: 'string',
        description: 'Updated ISO 8601 due date string, or empty string to clear.',
      },
      priority: {
        type: 'string',
        enum: TASK_PRIORITIES,
      },
      status: {
        type: 'string',
        enum: TASK_STATUSES,
      },
    },
    additionalProperties: false,
  },
  getStatusText: () => 'Updating your task...',
  timeoutMs: 5000,
  async execute(args = {}, context = {}) {
    if (!context.userId) {
      return { success: false, error: 'Authenticated user context required.' };
    }

    const lookup = await findOwnedTask({
      userId: context.userId,
      taskId: args.taskId,
      query: args.query,
    });
    if (lookup.error) {
      return { success: false, error: lookup.error };
    }

    const updates = {};
    if (typeof args.title === 'string' && args.title.trim()) updates.title = args.title.trim();
    if (typeof args.description === 'string') updates.description = args.description.trim();
    if (args.priority) updates.priority = args.priority;
    if (args.status) {
      updates.status = args.status;
      updates.completedAt = args.status === 'COMPLETED' ? new Date() : null;
    }
    if (args.dueDate !== undefined) {
      if (args.dueDate === '' || args.dueDate === null) {
        updates.dueDate = null;
      } else {
        const d = new Date(args.dueDate);
        if (Number.isNaN(d.getTime())) {
          return { success: false, error: `Invalid dueDate "${args.dueDate}".` };
        }
        updates.dueDate = d;
      }
    }

    if (Object.keys(updates).length === 0) {
      return { success: false, error: 'No task fields were specified to update.' };
    }

    const updated = await Task.findOneAndUpdate(
      { _id: lookup.task._id, user: context.userId },
      { $set: updates },
      { new: true, runValidators: true }
    );

    return {
      success: true,
      task: updated.toSafeJSON(),
    };
  },
};

export const deleteTaskToolDefinition = {
  name: 'delete_task',
  description:
    'Request deletion of an existing user task. Does NOT immediately delete; prepares a frontend confirmation prompt so the user must explicitly confirm before deletion.',
  parameters: {
    type: 'object',
    properties: {
      taskId: {
        type: 'string',
        description: 'MongoDB task ID if known.',
      },
      query: {
        type: 'string',
        description: 'Task title substring to locate the task to delete.',
      },
    },
    additionalProperties: false,
  },
  getStatusText: () => 'Preparing task deletion confirmation...',
  timeoutMs: 5000,
  async execute(args = {}, context = {}) {
    if (!context.userId) {
      return { success: false, error: 'Authenticated user context required.' };
    }

    const lookup = await findOwnedTask({
      userId: context.userId,
      taskId: args.taskId,
      query: args.query,
    });
    if (lookup.error) {
      return { success: false, error: lookup.error };
    }

    const safeTask = lookup.task.toSafeJSON();

    return {
      success: true,
      requiresConfirmation: true,
      deleted: false,
      task: safeTask,
      pendingAction: {
        type: 'confirm_delete_task',
        taskId: safeTask.id,
        title: safeTask.title,
        priority: safeTask.priority,
        status: safeTask.status,
        dueDate: safeTask.dueDate,
      },
      message:
        'Task located. Explicit confirmation from the user in the frontend interface is required before this task is deleted. Inform the user to click Confirm Delete below.',
    };
  },
};
