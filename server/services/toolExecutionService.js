import { getApprovedTool, validateToolArgs } from '../tools/toolRegistry.js';
import { evaluateToolPermission } from './permissionEngine.js';

const DEFAULT_TOOL_TIMEOUT_MS = 10000;

/**
 * Executes a single allowlisted tool with schema validation, permission check, timeout, and AbortSignal support.
 */
export async function executeApprovedTool({ name, arguments: rawArgs, context = {} }) {
  const tool = getApprovedTool(name);
  if (!tool) {
    return {
      success: false,
      error: `Tool "${String(name)}" is not registered or approved for execution.`,
    };
  }

  const validation = validateToolArgs(tool.parameters, rawArgs);
  if (!validation.valid) {
    return {
      success: false,
      error: validation.error,
    };
  }

  const targetExists =
    typeof tool.checkTargetExists === 'function'
      ? tool.checkTargetExists(validation.args, context)
      : false;

  const permission = evaluateToolPermission({
    toolName: name,
    args: validation.args,
    context: { ...context, targetExists },
    approvedByUser: Boolean(context.approvedByUser),
  });

  if (!permission.allowed) {
    return {
      success: false,
      blocked: true,
      riskLevel: permission.riskLevel,
      error: permission.blockedReason || 'Operation blocked by permission policy.',
    };
  }

  // Enforce confirmation gate centrally: delete_task already emits pendingAction;
  // other MODERATE_RISK / HIGH_RISK actions require explicit Agent Workspace approval or confirmed context.
  if (
    permission.requiresApproval &&
    !permission.approvalGranted &&
    name !== 'delete_task'
  ) {
    return {
      success: false,
      requiresConfirmation: true,
      riskLevel: permission.riskLevel,
      error: `Permission check: "${name}" is classified as ${permission.riskLevel} (${permission.reason}) and requires explicit user confirmation. Submit or approve this workflow in the Agent Workspace.`,
    };
  }

  const timeoutMs = tool.timeoutMs || DEFAULT_TOOL_TIMEOUT_MS;
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error(`Tool "${name}" timed out`));
  }, timeoutMs);

  const onExternalAbort = () => {
    controller.abort(context.signal?.reason);
  };

  if (context.signal) {
    if (context.signal.aborted) {
      clearTimeout(timer);
      controller.abort(context.signal.reason);
    } else {
      context.signal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  try {
    const result = await tool.execute(validation.args, {
      ...context,
      signal: controller.signal,
    });
    return result;
  } catch (err) {
    if (context.signal?.aborted) {
      const abortErr = new Error('Tool execution cancelled by user.');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    if (timedOut) {
      return {
        success: false,
        error: `Tool "${name}" timed out after ${timeoutMs}ms.`,
      };
    }
    return {
      success: false,
      error: err?.message || `Tool "${name}" encountered an unexpected error.`,
    };
  } finally {
    clearTimeout(timer);
    if (context.signal) {
      context.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}
