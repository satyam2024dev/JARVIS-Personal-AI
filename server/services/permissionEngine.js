import { RISK_LEVELS } from '../models/AgentTask.js';

export const PERMISSION_TIERS = {
  READ_ONLY: 'READ_ONLY',
  LOW_RISK: 'LOW_RISK',
  MODERATE_RISK: 'MODERATE_RISK',
  HIGH_RISK: 'HIGH_RISK',
};

const BASE_TOOL_POLICIES = {
  // Existing Phase 3B tools
  get_current_datetime: {
    riskLevel: PERMISSION_TIERS.READ_ONLY,
    requiresApproval: false,
    reason: 'Reads system clock and timezone only.',
  },
  calculate_expression: {
    riskLevel: PERMISSION_TIERS.READ_ONLY,
    requiresApproval: false,
    reason: 'Pure mathematical evaluation.',
  },
  get_weather: {
    riskLevel: PERMISSION_TIERS.READ_ONLY,
    requiresApproval: false,
    reason: 'Read-only external Open-Meteo weather lookup.',
  },
  web_search: {
    riskLevel: PERMISSION_TIERS.READ_ONLY,
    requiresApproval: false,
    reason: 'Read-only web search query.',
  },
  list_tasks: {
    riskLevel: PERMISSION_TIERS.READ_ONLY,
    requiresApproval: false,
    reason: 'Reads authenticated user task list.',
  },
  create_task: {
    riskLevel: PERMISSION_TIERS.LOW_RISK,
    requiresApproval: false,
    reason: 'Creates a personal reminder/task record for the current user.',
  },
  update_task: {
    riskLevel: PERMISSION_TIERS.LOW_RISK,
    requiresApproval: false,
    reason: 'Updates an existing user-owned task.',
  },
  delete_task: {
    riskLevel: PERMISSION_TIERS.MODERATE_RISK,
    requiresApproval: true,
    reason: 'Deletes an existing task record.',
  },

  // Phase 5 Module 2: Application Launcher
  open_application: {
    riskLevel: PERMISSION_TIERS.LOW_RISK,
    requiresApproval: false,
    reason: 'Launches an explicitly allowlisted local Windows application.',
  },

  // Phase 5 Module 3: Workspace File Management
  list_directory: {
    riskLevel: PERMISSION_TIERS.READ_ONLY,
    requiresApproval: false,
    reason: 'Lists files inside an approved workspace directory.',
  },
  read_workspace_file: {
    riskLevel: PERMISSION_TIERS.READ_ONLY,
    requiresApproval: false,
    reason: 'Reads an allowed non-secret text file inside an approved workspace.',
  },
  search_files: {
    riskLevel: PERMISSION_TIERS.READ_ONLY,
    requiresApproval: false,
    reason: 'Searches file names inside an approved workspace.',
  },
  create_folder: {
    riskLevel: PERMISSION_TIERS.LOW_RISK,
    requiresApproval: false,
    reason: 'Creates a new folder inside an approved workspace.',
  },
  create_text_file: {
    riskLevel: PERMISSION_TIERS.LOW_RISK,
    requiresApproval: false,
    reason: 'Creates a new permitted text file without overwriting existing data.',
  },
  rename_workspace_item: {
    riskLevel: PERMISSION_TIERS.MODERATE_RISK,
    requiresApproval: true,
    reason: 'Renames an existing file or directory inside the workspace.',
  },
  move_workspace_item: {
    riskLevel: PERMISSION_TIERS.MODERATE_RISK,
    requiresApproval: true,
    reason: 'Moves an existing file or directory inside the workspace.',
  },
  organize_directory: {
    riskLevel: PERMISSION_TIERS.MODERATE_RISK,
    requiresApproval: true,
    reason: 'Moves multiple files into categorized subfolders.',
  },
  delete_workspace_item: {
    riskLevel: PERMISSION_TIERS.HIGH_RISK,
    requiresApproval: true,
    reason: 'Deletes a workspace file or empty folder permanently.',
  },

  // Phase 5 Module 4: Controlled System Commands
  run_allowed_command: {
    riskLevel: PERMISSION_TIERS.READ_ONLY,
    requiresApproval: false,
    reason: 'Executes an allowlisted read-only diagnostic command.',
  },

  // Phase 5 Module 5: Playwright Browser Automation
  browser_open_and_extract: {
    riskLevel: PERMISSION_TIERS.READ_ONLY,
    requiresApproval: false,
    reason: 'Opens a public web page in headless Playwright and extracts visible text.',
  },
  browser_search_site: {
    riskLevel: PERMISSION_TIERS.LOW_RISK,
    requiresApproval: false,
    reason: 'Navigates to an approved web page and submits a non-sensitive search query.',
  },
  browser_fill_form: {
    riskLevel: PERMISSION_TIERS.MODERATE_RISK,
    requiresApproval: true,
    reason: 'Fills permitted non-sensitive fields in a web form.',
  },
  browser_click_element: {
    riskLevel: PERMISSION_TIERS.MODERATE_RISK,
    requiresApproval: true,
    reason: 'Clicks a specified UI element on an active web page.',
  },

  // Phase 6: Proactive Assistant Tools (non-destructive scheduling, briefing & analytics)
  create_reminder: {
    riskLevel: PERMISSION_TIERS.LOW_RISK,
    requiresApproval: false,
    reason: 'Creates a personal reminder notification schedule for the current user.',
  },
  list_reminders: {
    riskLevel: PERMISSION_TIERS.READ_ONLY,
    requiresApproval: false,
    reason: 'Reads reminders owned by the authenticated user.',
  },
  generate_daily_plan: {
    riskLevel: PERMISSION_TIERS.LOW_RISK,
    requiresApproval: false,
    reason: 'Generates non-destructive schedule and priority suggestions for the user.',
  },
  get_proactive_briefing: {
    riskLevel: PERMISSION_TIERS.READ_ONLY,
    requiresApproval: false,
    reason: 'Reads pending tasks, approaching deadlines, reminders, and daily plan.',
  },
  get_productivity_insights: {
    riskLevel: PERMISSION_TIERS.READ_ONLY,
    requiresApproval: false,
    reason: 'Reads aggregated user task and planner productivity statistics.',
  },

  // Phase 7E-D: User-scoped Multimodal Context Lookup Tools
  list_multimodal_context: {
    riskLevel: PERMISSION_TIERS.READ_ONLY,
    requiresApproval: false,
    reason: 'Lists documents and vision analyses owned by the authenticated user.',
  },
  search_uploaded_document: {
    riskLevel: PERMISSION_TIERS.READ_ONLY,
    requiresApproval: false,
    reason: 'Retrieves relevant text excerpts from a user-owned document.',
  },
};

const COMMAND_RISK_OVERRIDES = {
  git_status: {
    riskLevel: PERMISSION_TIERS.READ_ONLY,
    requiresApproval: false,
    reason: 'Read-only Git repository status check.',
  },
  git_log: {
    riskLevel: PERMISSION_TIERS.READ_ONLY,
    requiresApproval: false,
    reason: 'Read-only recent Git commit history.',
  },
  node_version: {
    riskLevel: PERMISSION_TIERS.READ_ONLY,
    requiresApproval: false,
    reason: 'Read-only Node.js runtime version check.',
  },
  npm_version: {
    riskLevel: PERMISSION_TIERS.READ_ONLY,
    requiresApproval: false,
    reason: 'Read-only npm version check.',
  },
  npm_run_lint: {
    riskLevel: PERMISSION_TIERS.MODERATE_RISK,
    requiresApproval: true,
    reason: 'Executes project linter inside the client workspace.',
  },
  npm_run_build: {
    riskLevel: PERMISSION_TIERS.MODERATE_RISK,
    requiresApproval: true,
    reason: 'Builds production bundle and writes output artifacts to disk.',
  },
};

const BLOCKED_BROWSER_ACTION_PATTERN =
  /\b(pay|payment|checkout|purchase|buy\s*now|place\s*order|confirm\s*order|delete\s*account|close\s*account|deactivate\s*account|transfer\s*funds|wire\s*money|card\s*number|cvv|billing)\b/i;

/**
 * Evaluates a single tool invocation against the central permission policy.
 * Never trusts any model-supplied approval boolean.
 */
export function evaluateToolPermission({
  toolName,
  args = {},
  context = {},
  approvedByUser = false,
} = {}) {
  const basePolicy = BASE_TOOL_POLICIES[toolName];
  if (!basePolicy) {
    return {
      allowed: false,
      riskLevel: PERMISSION_TIERS.HIGH_RISK,
      requiresApproval: true,
      approvalGranted: false,
      blockedReason: `Tool "${String(toolName)}" is not on the approved permission policy allowlist.`,
      reason: 'Unregistered tool blocked by security policy.',
    };
  }

  let riskLevel = basePolicy.riskLevel;
  let requiresApproval = basePolicy.requiresApproval;
  let reason = basePolicy.reason;

  // Dynamic risk escalation based on tool arguments or target state
  if (toolName === 'create_text_file') {
    if (args?.overwrite === true || context?.targetExists === true) {
      riskLevel = PERMISSION_TIERS.MODERATE_RISK;
      requiresApproval = true;
      reason = 'Overwriting an existing workspace file requires user confirmation.';
    }
  } else if (toolName === 'run_allowed_command') {
    const cmdId = typeof args?.commandId === 'string' ? args.commandId.trim() : '';
    const cmdOverride = COMMAND_RISK_OVERRIDES[cmdId];
    if (!cmdOverride) {
      return {
        allowed: false,
        riskLevel: PERMISSION_TIERS.HIGH_RISK,
        requiresApproval: true,
        approvalGranted: false,
        blockedReason: `Command "${cmdId || '(empty)'}" is not in the allowlisted command catalog.`,
        reason: 'Disallowed command blocked.',
      };
    }
    riskLevel = cmdOverride.riskLevel;
    requiresApproval = cmdOverride.requiresApproval;
    reason = cmdOverride.reason;
  } else if (toolName === 'browser_fill_form' || toolName === 'browser_click_element') {
    const serialized = JSON.stringify(args || {});
    if (BLOCKED_BROWSER_ACTION_PATTERN.test(serialized)) {
      return {
        allowed: false,
        riskLevel: PERMISSION_TIERS.HIGH_RISK,
        requiresApproval: true,
        approvalGranted: false,
        blockedReason:
          'Sensitive financial, checkout, credential, or account-deletion browser actions are strictly prohibited.',
        reason: 'Prohibited consequential browser action blocked by policy.',
      };
    }
    if (args?.submit === true) {
      riskLevel = PERMISSION_TIERS.HIGH_RISK;
      requiresApproval = true;
      reason = 'Submitting a web form requires explicit user confirmation and safety checks.';
    }
  } else if (toolName === 'delete_workspace_item') {
    if (args?.recursive === true) {
      return {
        allowed: false,
        riskLevel: PERMISSION_TIERS.HIGH_RISK,
        requiresApproval: true,
        approvalGranted: false,
        blockedReason: 'Recursive folder deletion is disabled for workspace safety.',
        reason: 'Recursive deletion blocked.',
      };
    }
  }

  // Validate risk tier sanity
  if (!RISK_LEVELS.includes(riskLevel)) {
    riskLevel = PERMISSION_TIERS.HIGH_RISK;
    requiresApproval = true;
  }

  // Only trusted application user confirmation satisfies requiresApproval
  const approvalGranted = !requiresApproval || approvedByUser === true;

  return {
    allowed: true,
    riskLevel,
    requiresApproval,
    approvalGranted,
    blockedReason: null,
    reason,
  };
}

export function getPermissionCatalogSummary() {
  return {
    tiers: RISK_LEVELS,
    tools: Object.entries(BASE_TOOL_POLICIES).map(([name, policy]) => ({
      name,
      riskLevel: policy.riskLevel,
      requiresApproval: policy.requiresApproval,
      reason: policy.reason,
    })),
    commands: Object.entries(COMMAND_RISK_OVERRIDES).map(([commandId, policy]) => ({
      commandId,
      riskLevel: policy.riskLevel,
      requiresApproval: policy.requiresApproval,
      reason: policy.reason,
    })),
  };
}
