import fs from 'node:fs';
import { launchApprovedApplication } from '../services/appLauncherService.js';
import {
  browserClickElement,
  browserFillForm,
  browserOpenAndExtract,
  browserSearchSite,
} from '../services/browserAutomationService.js';
import { executeAllowedCommand } from '../services/commandExecutionService.js';
import {
  createWorkspaceFolder,
  createWorkspaceTextFile,
  deleteWorkspaceItem,
  listWorkspaceDirectory,
  moveWorkspaceItem,
  organizeWorkspaceDirectory,
  readWorkspaceTextFile,
  renameWorkspaceItem,
  searchWorkspaceFiles,
} from '../services/fileManagementService.js';
import { resolveSafeWorkspacePath } from '../services/workspaceSecurityService.js';

export const openApplicationToolDefinition = {
  name: 'open_application',
  description:
    'Launch an approved Windows application: vscode, chrome, edge, notepad, calculator, or explorer. Cannot accept arbitrary executable paths.',
  parameters: {
    type: 'object',
    properties: {
      appId: {
        type: 'string',
        enum: ['vscode', 'chrome', 'edge', 'notepad', 'calculator', 'explorer'],
        description: 'Identifier of the approved application to open.',
      },
      workspacePath: {
        type: 'string',
        description:
          'Optional approved workspace directory path (supported for vscode and explorer).',
      },
    },
    required: ['appId'],
    additionalProperties: false,
  },
  getStatusText: (args) => `Launching ${args?.appId || 'application'}...`,
  timeoutMs: 8000,
  async execute(args = {}, context = {}) {
    return launchApprovedApplication({
      appId: args.appId,
      workspacePath: args.workspacePath || null,
      baseWorkspace: context.preferredWorkspace || null,
    });
  },
};

export const listDirectoryToolDefinition = {
  name: 'list_directory',
  description: 'List files and folders inside an approved workspace directory.',
  parameters: {
    type: 'object',
    properties: {
      targetPath: {
        type: 'string',
        description: 'Relative or absolute path within approved workspaces (defaults to agent workspace).',
      },
    },
    required: [],
    additionalProperties: false,
  },
  getStatusText: () => 'Listing workspace directory...',
  timeoutMs: 8000,
  async execute(args = {}, context = {}) {
    return listWorkspaceDirectory({
      targetPath: args.targetPath,
      baseWorkspace: context.preferredWorkspace || null,
    });
  },
};

export const readWorkspaceFileToolDefinition = {
  name: 'read_workspace_file',
  description: 'Read a permitted non-secret text file inside an approved workspace.',
  parameters: {
    type: 'object',
    properties: {
      filePath: {
        type: 'string',
        description: 'Path to the permitted text file to read.',
      },
    },
    required: ['filePath'],
    additionalProperties: false,
  },
  getStatusText: () => 'Reading workspace file...',
  timeoutMs: 8000,
  async execute(args = {}, context = {}) {
    return readWorkspaceTextFile({
      filePath: args.filePath,
      baseWorkspace: context.preferredWorkspace || null,
    });
  },
};

export const searchFilesToolDefinition = {
  name: 'search_files',
  description: 'Search files and folders by filename inside an approved workspace directory.',
  parameters: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        description: 'Case-insensitive filename substring to search for.',
      },
      directoryPath: {
        type: 'string',
        description: 'Optional starting directory inside an approved workspace.',
      },
    },
    required: ['query'],
    additionalProperties: false,
  },
  getStatusText: (args) => `Searching files for "${args?.query || ''}"...`,
  timeoutMs: 10000,
  async execute(args = {}, context = {}) {
    return searchWorkspaceFiles({
      directoryPath: args.directoryPath,
      query: args.query,
      baseWorkspace: context.preferredWorkspace || null,
    });
  },
};

export const createFolderToolDefinition = {
  name: 'create_folder',
  description: 'Create a directory inside an approved workspace.',
  parameters: {
    type: 'object',
    properties: {
      folderPath: {
        type: 'string',
        description: 'Folder path relative to workspace or inside an approved workspace.',
      },
    },
    required: ['folderPath'],
    additionalProperties: false,
  },
  getStatusText: () => 'Creating workspace folder...',
  timeoutMs: 8000,
  async execute(args = {}, context = {}) {
    return createWorkspaceFolder({
      folderPath: args.folderPath,
      baseWorkspace: context.preferredWorkspace || null,
    });
  },
};

export const createTextFileToolDefinition = {
  name: 'create_text_file',
  description:
    'Create a permitted text file inside an approved workspace. Overwriting existing files requires explicit confirmation.',
  parameters: {
    type: 'object',
    properties: {
      filePath: {
        type: 'string',
        description: 'Target text file path inside an approved workspace.',
      },
      content: {
        type: 'string',
        description: 'Text content to write into the file.',
      },
      overwrite: {
        type: 'boolean',
        description: 'Whether to overwrite if file already exists (requires user approval).',
      },
    },
    required: ['filePath', 'content'],
    additionalProperties: false,
  },
  checkTargetExists(args = {}, context = {}) {
    try {
      const { resolvedPath } = resolveSafeWorkspacePath(args.filePath, {
        baseWorkspace: context.preferredWorkspace || null,
      });
      return fs.existsSync(resolvedPath);
    } catch {
      return false;
    }
  },
  getStatusText: () => 'Writing workspace text file...',
  timeoutMs: 8000,
  async execute(args = {}, context = {}) {
    return createWorkspaceTextFile({
      filePath: args.filePath,
      content: args.content,
      overwrite: Boolean(args.overwrite),
      approvedOverwrite: Boolean(context.approvedByUser),
      baseWorkspace: context.preferredWorkspace || null,
    });
  },
};

export const renameWorkspaceItemToolDefinition = {
  name: 'rename_workspace_item',
  description: 'Rename a file or directory inside an approved workspace (requires confirmation).',
  parameters: {
    type: 'object',
    properties: {
      itemPath: {
        type: 'string',
        description: 'Existing file or folder path inside an approved workspace.',
      },
      newName: {
        type: 'string',
        description: 'New file or folder name (filename only, no separators).',
      },
    },
    required: ['itemPath', 'newName'],
    additionalProperties: false,
  },
  getStatusText: () => 'Renaming workspace item...',
  timeoutMs: 8000,
  async execute(args = {}, context = {}) {
    return renameWorkspaceItem({
      itemPath: args.itemPath,
      newName: args.newName,
      baseWorkspace: context.preferredWorkspace || null,
    });
  },
};

export const moveWorkspaceItemToolDefinition = {
  name: 'move_workspace_item',
  description: 'Move a file or folder into another directory inside an approved workspace (requires confirmation).',
  parameters: {
    type: 'object',
    properties: {
      sourcePath: {
        type: 'string',
        description: 'Existing item path inside an approved workspace.',
      },
      destinationDir: {
        type: 'string',
        description: 'Destination folder inside an approved workspace.',
      },
    },
    required: ['sourcePath', 'destinationDir'],
    additionalProperties: false,
  },
  getStatusText: () => 'Moving workspace item...',
  timeoutMs: 8000,
  async execute(args = {}, context = {}) {
    return moveWorkspaceItem({
      sourcePath: args.sourcePath,
      destinationDir: args.destinationDir,
      baseWorkspace: context.preferredWorkspace || null,
    });
  },
};

export const organizeDirectoryToolDefinition = {
  name: 'organize_directory',
  description:
    'Organize files in an approved workspace directory into docs, code, data, images, and misc subfolders (requires confirmation).',
  parameters: {
    type: 'object',
    properties: {
      directoryPath: {
        type: 'string',
        description: 'Directory inside an approved workspace to organize.',
      },
    },
    required: ['directoryPath'],
    additionalProperties: false,
  },
  getStatusText: () => 'Organizing workspace directory...',
  timeoutMs: 12000,
  async execute(args = {}, context = {}) {
    return organizeWorkspaceDirectory({
      directoryPath: args.directoryPath,
      baseWorkspace: context.preferredWorkspace || null,
    });
  },
};

export const deleteWorkspaceItemToolDefinition = {
  name: 'delete_workspace_item',
  description:
    'Delete a single permitted file or empty directory inside an approved workspace (HIGH RISK: requires confirmation).',
  parameters: {
    type: 'object',
    properties: {
      targetPath: {
        type: 'string',
        description: 'Path to file or empty directory inside an approved workspace.',
      },
    },
    required: ['targetPath'],
    additionalProperties: false,
  },
  getStatusText: () => 'Deleting workspace item...',
  timeoutMs: 8000,
  async execute(args = {}, context = {}) {
    return deleteWorkspaceItem({
      targetPath: args.targetPath,
      baseWorkspace: context.preferredWorkspace || null,
    });
  },
};

export const runAllowedCommandToolDefinition = {
  name: 'run_allowed_command',
  description:
    'Execute an approved read-only or build/lint system command from the strict static allowlist.',
  parameters: {
    type: 'object',
    properties: {
      commandId: {
        type: 'string',
        enum: [
          'git_status',
          'git_log',
          'node_version',
          'npm_version',
          'npm_run_lint',
          'npm_run_build',
        ],
        description: 'Approved static command identifier.',
      },
      workingDirectory: {
        type: 'string',
        description: 'Optional directory within approved workspaces.',
      },
    },
    required: ['commandId'],
    additionalProperties: false,
  },
  getStatusText: (args) => `Running ${args?.commandId || 'system command'}...`,
  timeoutMs: 26000,
  async execute(args = {}, context = {}) {
    return executeAllowedCommand({
      commandId: args.commandId,
      workingDirectory: args.workingDirectory || null,
      baseWorkspace: context.preferredWorkspace || null,
      signal: context.signal,
    });
  },
};

export const browserOpenAndExtractToolDefinition = {
  name: 'browser_open_and_extract',
  description: 'Open a public http/https website using Playwright and extract page title, visible text, and links.',
  parameters: {
    type: 'object',
    properties: {
      url: {
        type: 'string',
        description: 'Public http:// or https:// URL to open.',
      },
    },
    required: ['url'],
    additionalProperties: false,
  },
  getStatusText: () => 'Inspecting webpage with Playwright...',
  timeoutMs: 22000,
  async execute(args = {}) {
    return browserOpenAndExtract({ url: args.url });
  },
};

export const browserSearchSiteToolDefinition = {
  name: 'browser_search_site',
  description: 'Open a public website with Playwright, type a query into its search box, and extract results.',
  parameters: {
    type: 'object',
    properties: {
      url: {
        type: 'string',
        description: 'Public http:// or https:// website URL.',
      },
      query: {
        type: 'string',
        description: 'Search text to enter.',
      },
      inputSelector: {
        type: 'string',
        description: 'Optional CSS selector for the search input element.',
      },
    },
    required: ['url', 'query'],
    additionalProperties: false,
  },
  getStatusText: (args) => `Searching site for "${args?.query || ''}"...`,
  timeoutMs: 24000,
  async execute(args = {}) {
    return browserSearchSite({
      url: args.url,
      query: args.query,
      inputSelector: args.inputSelector,
    });
  },
};

export const browserFillFormToolDefinition = {
  name: 'browser_fill_form',
  description:
    'Fill permitted non-sensitive form inputs on a webpage using Playwright (requires confirmation; passwords/cards blocked).',
  parameters: {
    type: 'object',
    properties: {
      url: {
        type: 'string',
        description: 'Public http:// or https:// webpage URL.',
      },
      fields: {
        type: 'array',
        description: 'List of { selector, value } objects to fill.',
      },
      submit: {
        type: 'boolean',
        description: 'Whether to submit the form after filling (requires confirmation).',
      },
      submitSelector: {
        type: 'string',
        description: 'Optional CSS selector for the submit button.',
      },
    },
    required: ['url', 'fields'],
    additionalProperties: false,
  },
  getStatusText: () => 'Filling form with Playwright...',
  timeoutMs: 24000,
  async execute(args = {}) {
    return browserFillForm({
      url: args.url,
      fields: args.fields,
      submit: Boolean(args.submit),
      submitSelector: args.submitSelector,
    });
  },
};

export const browserClickElementToolDefinition = {
  name: 'browser_click_element',
  description:
    'Click a permitted non-sensitive button or link element on a webpage using Playwright (requires confirmation).',
  parameters: {
    type: 'object',
    properties: {
      url: {
        type: 'string',
        description: 'Public http:// or https:// webpage URL.',
      },
      selector: {
        type: 'string',
        description: 'CSS selector or Playwright text selector to click.',
      },
    },
    required: ['url', 'selector'],
    additionalProperties: false,
  },
  getStatusText: () => 'Clicking page element with Playwright...',
  timeoutMs: 22000,
  async execute(args = {}) {
    return browserClickElement({
      url: args.url,
      selector: args.selector,
    });
  },
};

export const PHASE5_SYSTEM_TOOLS = [
  openApplicationToolDefinition,
  listDirectoryToolDefinition,
  readWorkspaceFileToolDefinition,
  searchFilesToolDefinition,
  createFolderToolDefinition,
  createTextFileToolDefinition,
  renameWorkspaceItemToolDefinition,
  moveWorkspaceItemToolDefinition,
  organizeDirectoryToolDefinition,
  deleteWorkspaceItemToolDefinition,
  runAllowedCommandToolDefinition,
  browserOpenAndExtractToolDefinition,
  browserSearchSiteToolDefinition,
  browserFillFormToolDefinition,
  browserClickElementToolDefinition,
];
