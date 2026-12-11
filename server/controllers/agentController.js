import mongoose from 'mongoose';
import { isGeminiConfigured } from '../config/gemini.js';
import AgentTask, { AGENT_TASK_STATUSES } from '../models/AgentTask.js';
import {
  agentTaskEvents,
  approveAgentTaskStep,
  cancelAgentTask,
  createAndOrchestrateAgentTask,
  rejectAgentTaskStep,
} from '../services/agentOrchestratorService.js';
import { listConfiguredApplications } from '../services/appLauncherService.js';
import { listAllowedCommands } from '../services/commandExecutionService.js';
import { getPermissionCatalogSummary } from '../services/permissionEngine.js';
import { getApprovedWorkspaceRoots } from '../services/workspaceSecurityService.js';

function writeSSE(res, eventName, payload) {
  if (res.writableEnded || res.destroyed) return;
  res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
}

/**
 * GET /api/agent/capabilities
 * Returns approved apps, commands, workspaces, and permission tiers for the UI.
 */
export function getAgentCapabilities(req, res) {
  return res.status(200).json({
    success: true,
    workspaces: getApprovedWorkspaceRoots(),
    applications: listConfiguredApplications(),
    commands: listAllowedCommands(),
    permissions: getPermissionCatalogSummary(),
  });
}

/**
 * POST /api/agent/tasks
 * Creates, plans, and runs an autonomous AgentTask.
 */
export async function createAgentTask(req, res, next) {
  try {
    const { description, source = 'TEXT', waitForRun = false } = req.body || {};

    if (typeof description !== 'string' || description.trim().length < 2) {
      return res.status(400).json({
        success: false,
        message: 'Task description must be at least 2 characters.',
      });
    }

    if (description.trim().length > 1000) {
      return res.status(400).json({
        success: false,
        message: 'Task description must not exceed 1000 characters.',
      });
    }

    if (!isGeminiConfigured()) {
      return res.status(503).json({
        success: false,
        code: 'GEMINI_NOT_CONFIGURED',
        message: 'Gemini AI is not configured on the server. Set GEMINI_API_KEY in server/.env.',
      });
    }

    const task = await createAndOrchestrateAgentTask({
      userId: req.user._id,
      description: description.trim(),
      source: source === 'VOICE' ? 'VOICE' : 'TEXT',
      waitForRun: Boolean(waitForRun),
    });

    return res.status(201).json({
      success: true,
      task,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/agent/tasks
 * Lists the authenticated user's agent task history.
 */
export async function listAgentTasks(req, res, next) {
  try {
    const { status } = req.query || {};
    const filter = { user: req.user._id };

    if (status && String(status).trim().toUpperCase() !== 'ALL') {
      const normalized = String(status).trim().toUpperCase();
      if (!AGENT_TASK_STATUSES.includes(normalized)) {
        return res.status(400).json({
          success: false,
          message: `Invalid status filter. Allowed: ${AGENT_TASK_STATUSES.join(', ')}`,
        });
      }
      filter.status = normalized;
    }

    const tasks = await AgentTask.find(filter).sort({ updatedAt: -1 }).limit(50);

    return res.status(200).json({
      success: true,
      count: tasks.length,
      tasks: tasks.map((t) => t.toSafeJSON()),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/agent/tasks/:id
 */
export async function getAgentTaskById(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid agent task ID',
      });
    }

    const task = await AgentTask.findOne({ _id: id, user: req.user._id });
    if (!task) {
      return res.status(404).json({
        success: false,
        message: 'Agent task not found',
      });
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
 * GET /api/agent/tasks/:id/stream
 * Streams real-time AgentTask execution events via Server-Sent Events (SSE).
 */
export async function streamAgentTaskProgress(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid agent task ID',
      });
    }

    const task = await AgentTask.findOne({ _id: id, user: req.user._id });
    if (!task) {
      return res.status(404).json({
        success: false,
        message: 'Agent task not found',
      });
    }

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    const initialPayload = task.toSafeJSON();
    writeSSE(res, 'task_update', initialPayload);

    if (['COMPLETED', 'FAILED', 'CANCELLED'].includes(initialPayload.status)) {
      res.end();
      return;
    }

    const channel = `task:${id}`;
    const listener = (evt) => {
      writeSSE(res, evt.event, evt.data);
      const status = evt.data?.status || evt.data?.task?.status;
      if (['COMPLETED', 'FAILED', 'CANCELLED'].includes(status)) {
        agentTaskEvents.removeListener(channel, listener);
        if (!res.writableEnded) res.end();
      }
    };

    agentTaskEvents.on(channel, listener);

    const keepAlive = setInterval(() => {
      if (!res.writableEnded) {
        res.write(': keepalive\n\n');
      }
    }, 15000);

    req.on('close', () => {
      clearInterval(keepAlive);
      agentTaskEvents.removeListener(channel, listener);
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/agent/tasks/:id/approve
 */
export async function approveAgentTask(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid agent task ID',
      });
    }

    const { stepIndex = null, waitForRun = false } = req.body || {};
    const result = await approveAgentTaskStep({
      taskId: id,
      userId: req.user._id,
      stepIndex: typeof stepIndex === 'number' ? stepIndex : null,
      waitForRun: Boolean(waitForRun),
    });

    if (!result.found) {
      return res.status(404).json({
        success: false,
        message: 'Agent task not found',
      });
    }

    if (result.invalidState) {
      return res.status(400).json({
        success: false,
        message: result.invalidState,
        task: result.task,
      });
    }

    return res.status(200).json({
      success: true,
      task: result.task,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/agent/tasks/:id/reject
 */
export async function rejectAgentTask(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid agent task ID',
      });
    }

    const { stepIndex = null, reason = '' } = req.body || {};
    const result = await rejectAgentTaskStep({
      taskId: id,
      userId: req.user._id,
      stepIndex: typeof stepIndex === 'number' ? stepIndex : null,
      reason,
    });

    if (!result.found) {
      return res.status(404).json({
        success: false,
        message: 'Agent task not found',
      });
    }

    if (result.invalidState) {
      return res.status(400).json({
        success: false,
        message: result.invalidState,
        task: result.task,
      });
    }

    return res.status(200).json({
      success: true,
      task: result.task,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/agent/tasks/:id/cancel
 */
export async function cancelAgentTaskController(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid agent task ID',
      });
    }

    const result = await cancelAgentTask({
      taskId: id,
      userId: req.user._id,
    });

    if (!result.found) {
      return res.status(404).json({
        success: false,
        message: 'Agent task not found',
      });
    }

    return res.status(200).json({
      success: true,
      task: result.task,
    });
  } catch (err) {
    return next(err);
  }
}
