import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { resolveSafeWorkspacePath } from './workspaceSecurityService.js';

function getAppAllowlist() {
  const localAppData = process.env.LOCALAPPDATA || '';
  const systemRoot = process.env.SystemRoot || 'C:\\WINDOWS';

  return {
    vscode: {
      id: 'vscode',
      displayName: 'Visual Studio Code',
      candidates: [
        process.env.APP_PATH_VSCODE,
        localAppData
          ? path.join(localAppData, 'Programs', 'Microsoft VS Code', 'Code.exe')
          : null,
        'C:\\Program Files\\Microsoft VS Code\\Code.exe',
      ].filter(Boolean),
      supportsWorkspaceArg: true,
    },
    chrome: {
      id: 'chrome',
      displayName: 'Google Chrome',
      candidates: [
        process.env.APP_PATH_CHROME,
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
        localAppData
          ? path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe')
          : null,
      ].filter(Boolean),
      supportsWorkspaceArg: false,
    },
    edge: {
      id: 'edge',
      displayName: 'Microsoft Edge',
      candidates: [
        process.env.APP_PATH_EDGE,
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      ].filter(Boolean),
      supportsWorkspaceArg: false,
    },
    notepad: {
      id: 'notepad',
      displayName: 'Windows Notepad',
      candidates: [
        process.env.APP_PATH_NOTEPAD,
        path.join(systemRoot, 'system32', 'notepad.exe'),
      ].filter(Boolean),
      supportsWorkspaceArg: false,
    },
    calculator: {
      id: 'calculator',
      displayName: 'Windows Calculator',
      candidates: [
        process.env.APP_PATH_CALCULATOR,
        path.join(systemRoot, 'system32', 'calc.exe'),
      ].filter(Boolean),
      supportsWorkspaceArg: false,
    },
    explorer: {
      id: 'explorer',
      displayName: 'Windows File Explorer',
      candidates: [
        process.env.APP_PATH_EXPLORER,
        path.join(systemRoot, 'explorer.exe'),
      ].filter(Boolean),
      supportsWorkspaceArg: true,
    },
  };
}

export function listConfiguredApplications() {
  const allowlist = getAppAllowlist();
  return Object.values(allowlist).map((app) => {
    const resolvedExe = app.candidates.find((c) => fs.existsSync(c)) || null;
    return {
      id: app.id,
      displayName: app.displayName,
      available: Boolean(resolvedExe),
      executablePath: resolvedExe,
    };
  });
}

/**
 * Launches strictly allowlisted Windows applications without arbitrary paths or shell execution.
 */
export async function launchApprovedApplication({
  appId,
  workspacePath = null,
  baseWorkspace = null,
} = {}) {
  const normalizedId = typeof appId === 'string' ? appId.trim().toLowerCase() : '';
  const allowlist = getAppAllowlist();
  const appEntry = allowlist[normalizedId];

  if (!appEntry) {
    throw new Error(
      `Application "${appId || ''}" is not in the approved application allowlist (${Object.keys(allowlist).join(', ')}).`
    );
  }

  const executable = appEntry.candidates.find((candidate) => fs.existsSync(candidate));
  if (!executable) {
    throw new Error(
      `${appEntry.displayName} executable was not found on this machine. Configure APP_PATH_${appEntry.id.toUpperCase()} in server/.env.`
    );
  }

  const args = [];
  let validatedTarget = null;
  if (appEntry.supportsWorkspaceArg && workspacePath && String(workspacePath).trim()) {
    const safeTarget = resolveSafeWorkspacePath(workspacePath, { baseWorkspace });
    if (fs.existsSync(safeTarget.resolvedPath)) {
      args.push(safeTarget.resolvedPath);
      validatedTarget = safeTarget.resolvedPath;
    }
  }

  // Dry-run option for headless automated verification suites
  if (process.env.AGENT_DRY_RUN_APPS === 'true') {
    return {
      success: true,
      dryRun: true,
      appId: appEntry.id,
      displayName: appEntry.displayName,
      executable,
      args,
      openedPath: validatedTarget,
      message: `Dry-run validated launch of ${appEntry.displayName} (${executable}).`,
    };
  }

  const child = spawn(executable, args, {
    detached: true,
    stdio: 'ignore',
    shell: false,
    windowsHide: false,
  });
  child.unref();

  return {
    success: true,
    appId: appEntry.id,
    displayName: appEntry.displayName,
    executable,
    pid: child.pid ?? null,
    openedPath: validatedTarget,
    message: `Launched ${appEntry.displayName}.`,
  };
}
