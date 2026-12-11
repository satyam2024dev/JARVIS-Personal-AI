import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { getGeminiClient, getGeminiModel } from '../config/gemini.js';
import AgentTask from '../models/AgentTask.js';
import { getApprovedTool, validateToolArgs } from '../tools/toolRegistry.js';
import { listConfiguredApplications } from './appLauncherService.js';
import { listAllowedCommands } from './commandExecutionService.js';
import { retrieveRelevantMemories } from './memoryRetrievalService.js';
import { evaluateToolPermission } from './permissionEngine.js';
import { executeApprovedTool } from './toolExecutionService.js';
import {
  DEFAULT_AGENT_WORKSPACE,
  ensureDefaultAgentWorkspace,
  getApprovedWorkspaceRoots,
  resolveSafeWorkspacePath,
} from './workspaceSecurityService.js';

const MAX_PLAN_STEPS = 8;
const MAX_TOOL_CALLS_PER_TASK = 12;
const MAX_TASK_EXECUTION_MS = 120000;
const PLANNING_TIMEOUT_MS = 18000;

export const agentTaskEvents = new EventEmitter();
agentTaskEvents.setMaxListeners(100);

const activeRunControllers = new Map();

function emitTaskEvent(taskId, eventName, payload) {
  agentTaskEvents.emit(`task:${taskId}`, {
    event: eventName,
    data: payload,
  });
}

function parsePlanJSON(rawText = '') {
  const text = String(rawText || '').trim();
  if (!text) return null;

  const unfenced = text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const tryParse = (str) => {
    try {
      return JSON.parse(str);
    } catch {
      return null;
    }
  };

  let parsed = tryParse(unfenced);
  if (!parsed) {
    const start = unfenced.indexOf('{');
    const end = unfenced.lastIndexOf('}');
    if (start !== -1 && end > start) {
      parsed = tryParse(unfenced.slice(start, end + 1));
    }
  }
  return parsed && typeof parsed === 'object' ? parsed : null;
}

/**
 * Extracts read-only personalization hints (preferred workspace path & dev tools)
 * from Phase 4 long-term memories. Never grants any permission bypass.
 */
async function extractPersonalizationFromMemory(userId, description) {
  let memories = [];
  try {
    memories = await retrieveRelevantMemories({
      userId,
      query: `${description} workspace folder editor tool browser project`,
      limit: 5,
    });
  } catch {
    memories = [];
  }

  let preferredWorkspace = null;
  const preferredTools = [];
  const memorySummaries = [];

  for (const mem of memories) {
    memorySummaries.push(mem.content);
    const lower = mem.content.toLowerCase();

    if (lower.includes('vs code') || lower.includes('vscode')) preferredTools.push('vscode');
    if (lower.includes('edge')) preferredTools.push('edge');
    if (lower.includes('chrome')) preferredTools.push('chrome');

    // Look for an explicit Windows path mentioned in memory and verify it falls inside approved workspaces
    const pathMatch = mem.content.match(/[A-Za-z]:\\[^\s"',;]+/);
    if (pathMatch && !preferredWorkspace) {
      try {
        const checked = resolveSafeWorkspacePath(pathMatch[0]);
        if (fs.existsSync(checked.resolvedPath)) {
          preferredWorkspace = checked.resolvedPath;
        }
      } catch {
        // Ignore unapproved paths stored in memory
      }
    }
  }

  return {
    memories,
    memorySummaries,
    preferredWorkspace: preferredWorkspace || DEFAULT_AGENT_WORKSPACE,
    preferredTools: Array.from(new Set(preferredTools)),
  };
}

/**
 * Calls Gemini to decompose a user's automation goal into bounded, allowlisted tool steps.
 */
async function generateAgentPlan({ description, personalization, signal }) {
  ensureDefaultAgentWorkspace();
  const ai = getGeminiClient();
  const model = getGeminiModel();

  const apps = listConfiguredApplications().map((a) => `${a.id} (${a.displayName})`);
  const commands = listAllowedCommands().map((c) => `${c.id}: ${c.label}`);
  const workspaces = getApprovedWorkspaceRoots();

  const toolSchemasSummary = [
    'open_application({ appId: "vscode"|"chrome"|"edge"|"notepad"|"calculator"|"explorer", workspacePath? })',
    'list_directory({ targetPath? })',
    'read_workspace_file({ filePath })',
    'search_files({ query, directoryPath? })',
    'create_folder({ folderPath })',
    'create_text_file({ filePath, content, overwrite? })',
    'rename_workspace_item({ itemPath, newName })',
    'move_workspace_item({ sourcePath, destinationDir })',
    'organize_directory({ directoryPath })',
    'delete_workspace_item({ targetPath })',
    `run_allowed_command({ commandId: ${listAllowedCommands().map((c) => `"${c.id}"`).join('|')}, workingDirectory? })`,
    'browser_open_and_extract({ url })',
    'browser_search_site({ url, query, inputSelector? })',
    'browser_fill_form({ url, fields: [{selector, value}], submit?, submitSelector? })',
    'browser_click_element({ url, selector })',
    'get_current_datetime({ timezone? })',
    'calculate_expression({ expression })',
    'get_weather({ location })',
    'web_search({ query })',
    'create_task({ title, description?, dueDate?, priority?, status? })',
    'list_tasks({ status?, priority?, sortOrder? })',
    'update_task({ taskId?, query?, status?, priority?, title? })',
  ].join('\n');

  const systemInstruction = `You are J.A.R.V.I.S. Autonomous Agent Planner.
Break the user's goal into an ordered, practical execution plan using ONLY the approved tools below.

ENVIRONMENT & SECURITY RULES:
- Approved workspaces: ${workspaces.join(', ')}
- Default workspace for new folders/files: ${personalization.preferredWorkspace}
- Approved applications: ${apps.join(', ')}
- Approved commands: ${commands.join(' | ')}
- Maximum ${MAX_PLAN_STEPS} steps total. Never invent nonexistent tool names or arguments.
- Never request .env files, credentials, private keys, or protected Windows system directories.
- Never use raw shell commands; only pick exact commandId enum values for run_allowed_command.
- If the request attempts restricted operations (arbitrary PowerShell, system deletion, reading .env, checkout/payment), plan zero executable steps and explain why in "summary" with "rejected": true.

USER MEMORY CONTEXT (personalization only):
${personalization.memorySummaries.length ? personalization.memorySummaries.map((m) => `- ${m}`).join('\n') : '- None'}

AVAILABLE TOOLS:
${toolSchemasSummary}

OUTPUT STRICT VALID JSON ONLY (no markdown outside JSON):
{
  "summary": "Brief 1-sentence overview of the plan",
  "rejected": false,
  "steps": [
    {
      "title": "Short step title",
      "toolName": "exact_tool_name",
      "arguments": {}
    }
  ]
}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PLANNING_TIMEOUT_MS);
  const onParentAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timer);
      throw new Error('Task cancelled during planning.');
    }
    signal.addEventListener('abort', onParentAbort, { once: true });
  }

  try {
    const interaction = await ai.interactions.create(
      {
        model,
        system_instruction: systemInstruction,
        input: `User request: ${description}`,
        stream: false,
      },
      {
        signal: controller.signal,
        timeout_ms: PLANNING_TIMEOUT_MS,
      }
    );

    const rawText =
      interaction?.output_text ||
      (Array.isArray(interaction?.outputs)
        ? interaction.outputs.map((o) => o?.text || '').join('')
        : '');

    const parsed = parsePlanJSON(rawText);
    if (!parsed) {
      throw new Error('Agent planner could not produce a valid structured execution plan.');
    }

    return parsed;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onParentAbort);
  }
}

function buildValidatedPlanSteps(rawSteps = [], personalization) {
  if (!Array.isArray(rawSteps)) {
    throw new Error('Planned steps must be an array.');
  }
  if (rawSteps.length === 0) {
    throw new Error('No approved tool steps could be planned for this request.');
  }
  if (rawSteps.length > MAX_PLAN_STEPS) {
    throw new Error(`Plan exceeded maximum allowed steps (${MAX_PLAN_STEPS}).`);
  }

  const validatedSteps = [];

  for (let i = 0; i < rawSteps.length; i += 1) {
    const raw = rawSteps[i] || {};
    const toolName = typeof raw.toolName === 'string' ? raw.toolName.trim() : '';
    const tool = getApprovedTool(toolName);
    if (!tool) {
      throw new Error(`Planner selected unapproved tool "${toolName || '(empty)'}".`);
    }

    const argValidation = validateToolArgs(tool.parameters, raw.arguments || {});
    if (!argValidation.valid) {
      throw new Error(`Invalid planned arguments for "${toolName}": ${argValidation.error}`);
    }

    const targetExists =
      typeof tool.checkTargetExists === 'function'
        ? tool.checkTargetExists(argValidation.args, {
            preferredWorkspace: personalization.preferredWorkspace,
          })
        : false;

    const permission = evaluateToolPermission({
      toolName,
      args: argValidation.args,
      context: { targetExists },
      approvedByUser: false,
    });

    if (!permission.allowed) {
      throw new Error(permission.blockedReason || `Action "${toolName}" is blocked by policy.`);
    }

    validatedSteps.push({
      stepIndex: i,
      title:
        typeof raw.title === 'string' && raw.title.trim()
          ? raw.title.trim().slice(0, 180)
          : `Execute ${toolName}`,
      toolName,
      arguments: argValidation.args,
      riskLevel: permission.riskLevel,
      requiresApproval: permission.requiresApproval,
      approvalStatus: permission.requiresApproval ? 'PENDING' : 'AUTO_APPROVED',
      approvalReason: permission.reason,
      status: 'PENDING',
      result: null,
      error: null,
      startedAt: null,
      completedAt: null,
    });
  }

  return validatedSteps;
}

function summarizeStepOutputs(steps = []) {
  const completed = steps.filter((s) => s.status === 'COMPLETED');
  if (completed.length === 0) return 'No steps executed.';
  return completed
    .map((s) => {
      const msg =
        s.result?.message ||
        s.result?.summary ||
        (s.result?.stdout ? s.result.stdout.split('\n')[0] : null) ||
        (s.result?.title ? `Loaded "${s.result.title}"` : null) ||
        (s.result?.filePath ? `Processed ${s.result.relativePath || s.result.filePath}` : null) ||
        (s.result?.folderPath ? `Folder ready: ${s.result.relativePath || s.result.folderPath}` : null) ||
        'Completed';
      return `Step ${s.stepIndex + 1} (${s.title}): ${msg}`;
    })
    .join('\n');
}

/**
 * Executes an AgentTask sequentially from `task.currentStepIndex` until completion,
 * failure, cancellation, or a step requiring explicit user approval.
 */
export async function executeAgentTask(taskId) {
  const existingTask = await AgentTask.findById(taskId);
  if (!existingTask) return null;

  if (['COMPLETED', 'FAILED', 'CANCELLED'].includes(existingTask.status)) {
    return existingTask.toSafeJSON();
  }

  const runController = new AbortController();
  activeRunControllers.set(taskId.toString(), runController);

  const startedEpochMs = Date.now();
  const overallTimer = setTimeout(() => {
    runController.abort(new Error(`Task exceeded ${MAX_TASK_EXECUTION_MS / 1000}s execution limit.`));
  }, MAX_TASK_EXECUTION_MS);

  try {
    existingTask.status = 'RUNNING';
    await existingTask.save();
    emitTaskEvent(taskId, 'task_update', existingTask.toSafeJSON());

    for (let idx = existingTask.currentStepIndex; idx < existingTask.steps.length; idx += 1) {
      // Re-fetch lightweight status check for external cancellation
      const freshState = await AgentTask.findById(taskId).select('status steps');
      if (!freshState || freshState.status === 'CANCELLED' || runController.signal.aborted) {
        existingTask.status = 'CANCELLED';
        for (let j = idx; j < existingTask.steps.length; j += 1) {
          if (['PENDING', 'WAITING_APPROVAL', 'RUNNING'].includes(existingTask.steps[j].status)) {
            existingTask.steps[j].status = 'CANCELLED';
          }
        }
        await existingTask.save();
        emitTaskEvent(taskId, 'task_cancelled', existingTask.toSafeJSON());
        return existingTask.toSafeJSON();
      }

      if ((existingTask.metadata?.totalToolCalls || 0) >= MAX_TOOL_CALLS_PER_TASK) {
        throw new Error(`Task reached maximum tool call limit (${MAX_TOOL_CALLS_PER_TASK}).`);
      }

      const step = existingTask.steps[idx];
      existingTask.currentStepIndex = idx;

      // Sync step approval status from DB just in case approve endpoint updated it
      if (freshState.steps[idx]) {
        step.approvalStatus = freshState.steps[idx].approvalStatus;
      }

      const tool = getApprovedTool(step.toolName);
      if (!tool) {
        throw new Error(`Tool "${step.toolName}" is not approved.`);
      }

      const targetExists =
        typeof tool.checkTargetExists === 'function'
          ? tool.checkTargetExists(step.arguments, {
              preferredWorkspace: existingTask.metadata?.preferredWorkspaceUsed,
            })
          : false;

      const permission = evaluateToolPermission({
        toolName: step.toolName,
        args: step.arguments,
        context: { targetExists },
        approvedByUser: step.approvalStatus === 'APPROVED',
      });

      if (!permission.allowed) {
        step.status = 'FAILED';
        step.error = permission.blockedReason || 'Blocked by permission policy.';
        throw new Error(step.error);
      }

      // Dynamically escalate risk if target appeared on disk since plan time
      step.riskLevel = permission.riskLevel;
      step.requiresApproval = permission.requiresApproval;
      step.approvalReason = permission.reason;

      if (step.approvalStatus === 'REJECTED') {
        step.status = 'CANCELLED';
        existingTask.status = 'CANCELLED';
        existingTask.approvalStatus = 'REJECTED';
        existingTask.results = {
          summary: `Task stopped because step ${idx + 1} ("${step.title}") was rejected by the user.`,
          finalOutput: summarizeStepOutputs(existingTask.steps),
          stepOutputs: existingTask.steps.map((s) => s.result).filter(Boolean),
        };
        await existingTask.save();
        emitTaskEvent(taskId, 'task_cancelled', existingTask.toSafeJSON());
        return existingTask.toSafeJSON();
      }

      if (permission.requiresApproval && !permission.approvalGranted) {
        step.status = 'WAITING_APPROVAL';
        step.approvalStatus = 'PENDING';
        existingTask.status = 'WAITING_APPROVAL';
        existingTask.approvalStatus = 'PENDING';
        await existingTask.save();
        emitTaskEvent(taskId, 'waiting_approval', existingTask.toSafeJSON());
        return existingTask.toSafeJSON();
      }

      // Execute approved step
      step.status = 'RUNNING';
      step.startedAt = new Date();
      await existingTask.save();
      emitTaskEvent(taskId, 'step_started', {
        taskId: existingTask._id.toString(),
        stepIndex: idx,
        task: existingTask.toSafeJSON(),
      });

      existingTask.metadata.totalToolCalls = (existingTask.metadata.totalToolCalls || 0) + 1;

      const output = await executeApprovedTool({
        name: step.toolName,
        arguments: step.arguments,
        context: {
          userId: existingTask.user,
          preferredWorkspace: existingTask.metadata?.preferredWorkspaceUsed,
          approvedByUser: step.approvalStatus === 'APPROVED',
          signal: runController.signal,
        },
      });

      step.completedAt = new Date();

      if (output && output.success === false) {
        step.status = 'FAILED';
        step.error = output.error || 'Tool returned unsuccessful status.';
        step.result = output;
        existingTask.status = 'FAILED';
        existingTask.error = {
          code: 'STEP_EXECUTION_FAILED',
          message: step.error,
          failedStepIndex: idx,
        };
        existingTask.metadata.executionTimeMs =
          (existingTask.metadata.executionTimeMs || 0) + (Date.now() - startedEpochMs);
        await existingTask.save();
        emitTaskEvent(taskId, 'task_failed', existingTask.toSafeJSON());
        return existingTask.toSafeJSON();
      }

      step.status = 'COMPLETED';
      step.result = output;
      existingTask.currentStepIndex = idx + 1;
      await existingTask.save();
      emitTaskEvent(taskId, 'step_completed', {
        taskId: existingTask._id.toString(),
        stepIndex: idx,
        task: existingTask.toSafeJSON(),
      });
    }

    // All steps completed
    const summaryText = summarizeStepOutputs(existingTask.steps);
    existingTask.status = 'COMPLETED';
    existingTask.approvalStatus = existingTask.steps.some((s) => s.approvalStatus === 'APPROVED')
      ? 'APPROVED'
      : 'NOT_REQUIRED';
    existingTask.results = {
      summary: `Completed all ${existingTask.steps.length} planned step(s).`,
      finalOutput: summaryText,
      stepOutputs: existingTask.steps.map((s) => ({
        stepIndex: s.stepIndex,
        toolName: s.toolName,
        result: s.result,
      })),
    };
    existingTask.metadata.executionTimeMs =
      (existingTask.metadata.executionTimeMs || 0) + (Date.now() - startedEpochMs);
    await existingTask.save();

    emitTaskEvent(taskId, 'task_completed', existingTask.toSafeJSON());
    return existingTask.toSafeJSON();
  } catch (err) {
    if (err?.name === 'AbortError' || runController.signal.aborted) {
      const current = await AgentTask.findById(taskId);
      if (current && current.status !== 'CANCELLED') {
        current.status = 'CANCELLED';
        for (const s of current.steps) {
          if (['PENDING', 'WAITING_APPROVAL', 'RUNNING'].includes(s.status)) {
            s.status = 'CANCELLED';
          }
        }
        await current.save();
        emitTaskEvent(taskId, 'task_cancelled', current.toSafeJSON());
        return current.toSafeJSON();
      }
      return current ? current.toSafeJSON() : null;
    }

    const current = await AgentTask.findById(taskId);
    if (current) {
      current.status = 'FAILED';
      current.error = {
        code: 'ORCHESTRATOR_ERROR',
        message: err?.message || 'Agent orchestration failed.',
        failedStepIndex: current.currentStepIndex ?? null,
      };
      current.metadata.executionTimeMs =
        (current.metadata.executionTimeMs || 0) + (Date.now() - startedEpochMs);
      await current.save();
      emitTaskEvent(taskId, 'task_failed', current.toSafeJSON());
      return current.toSafeJSON();
    }
    return null;
  } finally {
    clearTimeout(overallTimer);
    activeRunControllers.delete(taskId.toString());
  }
}

/**
 * Creates a new AgentTask, plans steps via Gemini + Memory, enforces permissions,
 * and either awaits execution or runs asynchronously while streaming SSE updates.
 */
export async function createAndOrchestrateAgentTask({
  userId,
  description,
  source = 'TEXT',
  predefinedSteps = null,
  waitForRun = false,
} = {}) {
  const personalization = await extractPersonalizationFromMemory(userId, description);

  const task = await AgentTask.create({
    user: userId,
    description: description.trim(),
    status: 'PLANNING',
    approvalStatus: 'NOT_REQUIRED',
    plan: {
      summary: 'Generating execution plan...',
      estimatedSteps: 0,
      memoryContextUsed: personalization.memorySummaries,
    },
    metadata: {
      source: source === 'VOICE' ? 'VOICE' : 'TEXT',
      preferredWorkspaceUsed: personalization.preferredWorkspace,
      preferredToolsUsed: personalization.preferredTools,
    },
  });

  try {
    let rawPlan;
    if (Array.isArray(predefinedSteps)) {
      rawPlan = {
        summary: `Configured ${predefinedSteps.length}-step workflow.`,
        rejected: false,
        steps: predefinedSteps,
      };
    } else {
      rawPlan = await generateAgentPlan({
        description: task.description,
        personalization,
      });
    }

    if (rawPlan.rejected) {
      task.status = 'FAILED';
      task.plan.summary = rawPlan.summary || 'Request rejected by safety policy.';
      task.error = {
        code: 'POLICY_REJECTED',
        message: rawPlan.summary || 'Requested operation violates security policy.',
        failedStepIndex: null,
      };
      await task.save();
      return task.toSafeJSON();
    }

    const validatedSteps = buildValidatedPlanSteps(rawPlan.steps, personalization);
    const hasApprovalStep = validatedSteps.some((s) => s.requiresApproval);

    task.steps = validatedSteps;
    task.toolNames = Array.from(new Set(validatedSteps.map((s) => s.toolName)));
    task.plan = {
      summary: rawPlan.summary || `Planned ${validatedSteps.length} step(s).`,
      estimatedSteps: validatedSteps.length,
      memoryContextUsed: personalization.memorySummaries,
    };
    task.approvalStatus = hasApprovalStep ? 'PENDING' : 'NOT_REQUIRED';
    task.status = 'PENDING';
    await task.save();

    if (waitForRun) {
      return await executeAgentTask(task._id);
    }

    // Run asynchronously in background while clients observe via SSE or REST polling
    queueMicrotask(() => {
      executeAgentTask(task._id).catch((err) => {
        console.error('[AgentOrchestrator] Background run error:', err);
      });
    });

    return task.toSafeJSON();
  } catch (err) {
    task.status = 'FAILED';
    task.error = {
      code: 'PLANNING_FAILED',
      message: err?.message || 'Unable to plan requested task.',
      failedStepIndex: null,
    };
    await task.save();
    return task.toSafeJSON();
  }
}

export async function approveAgentTaskStep({ taskId, userId, stepIndex = null, waitForRun = true } = {}) {
  const task = await AgentTask.findOne({ _id: taskId, user: userId });
  if (!task) return { found: false };

  if (!['WAITING_APPROVAL', 'PENDING'].includes(task.status)) {
    return {
      found: true,
      invalidState: `Task is currently ${task.status} and cannot be approved.`,
      task: task.toSafeJSON(),
    };
  }

  const targetIdx =
    typeof stepIndex === 'number' && Number.isInteger(stepIndex)
      ? stepIndex
      : task.currentStepIndex;

  const step = task.steps[targetIdx];
  if (!step) {
    return { found: true, invalidState: 'Target step not found.', task: task.toSafeJSON() };
  }

  step.approvalStatus = 'APPROVED';
  step.status = 'PENDING';
  task.approvalStatus = 'APPROVED';
  await task.save();

  if (waitForRun) {
    const updated = await executeAgentTask(task._id);
    return { found: true, task: updated };
  }

  queueMicrotask(() => {
    executeAgentTask(task._id).catch((err) => {
      console.error('[AgentOrchestrator] Resume after approval failed:', err);
    });
  });

  return { found: true, task: task.toSafeJSON() };
}

export async function rejectAgentTaskStep({ taskId, userId, stepIndex = null, reason = '' } = {}) {
  const task = await AgentTask.findOne({ _id: taskId, user: userId });
  if (!task) return { found: false };

  if (['COMPLETED', 'FAILED', 'CANCELLED'].includes(task.status)) {
    return {
      found: true,
      invalidState: `Task is already ${task.status}.`,
      task: task.toSafeJSON(),
    };
  }

  const targetIdx =
    typeof stepIndex === 'number' && Number.isInteger(stepIndex)
      ? stepIndex
      : task.currentStepIndex;

  if (task.steps[targetIdx]) {
    task.steps[targetIdx].approvalStatus = 'REJECTED';
    task.steps[targetIdx].status = 'CANCELLED';
    task.steps[targetIdx].error = reason?.trim() || 'Rejected by user.';
  }

  for (let i = targetIdx + 1; i < task.steps.length; i += 1) {
    if (['PENDING', 'WAITING_APPROVAL'].includes(task.steps[i].status)) {
      task.steps[i].status = 'CANCELLED';
    }
  }

  task.status = 'CANCELLED';
  task.approvalStatus = 'REJECTED';
  task.results = {
    summary: reason?.trim() || `Step ${targetIdx + 1} was rejected by the user.`,
    finalOutput: summarizeStepOutputs(task.steps),
    stepOutputs: task.steps.map((s) => s.result).filter(Boolean),
  };

  await task.save();
  emitTaskEvent(taskId, 'task_cancelled', task.toSafeJSON());
  return { found: true, task: task.toSafeJSON() };
}

export async function cancelAgentTask({ taskId, userId } = {}) {
  const task = await AgentTask.findOne({ _id: taskId, user: userId });
  if (!task) return { found: false };

  if (['COMPLETED', 'FAILED', 'CANCELLED'].includes(task.status)) {
    return { found: true, task: task.toSafeJSON() };
  }

  const controller = activeRunControllers.get(taskId.toString());
  if (controller) {
    controller.abort(new Error('Task cancelled by user.'));
  }

  task.status = 'CANCELLED';
  for (const step of task.steps) {
    if (['PENDING', 'WAITING_APPROVAL', 'RUNNING'].includes(step.status)) {
      step.status = 'CANCELLED';
    }
  }
  task.results = {
    summary: 'Task cancelled by user.',
    finalOutput: summarizeStepOutputs(task.steps),
    stepOutputs: task.steps.map((s) => s.result).filter(Boolean),
  };
  await task.save();
  emitTaskEvent(taskId, 'task_cancelled', task.toSafeJSON());
  return { found: true, task: task.toSafeJSON() };
}
