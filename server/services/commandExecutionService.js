import { spawn } from 'node:child_process';
import path from 'node:path';
import { REPO_ROOT, resolveSafeWorkspacePath } from './workspaceSecurityService.js';

const COMMAND_TIMEOUT_MS = 25000;
const MAX_OUTPUT_CHARS = 12000;

const CLIENT_ROOT = path.join(REPO_ROOT, 'client');
const CMD_EXE = process.env.ComSpec || 'C:\\WINDOWS\\system32\\cmd.exe';

/**
 * Strictly static allowlist of permitted system commands.
 * Raw model-supplied shell strings are NEVER executed.
 */
const ALLOWED_COMMANDS = {
  git_status: {
    id: 'git_status',
    label: 'git status --short --branch',
    bin: 'git',
    args: ['status', '--short', '--branch'],
    defaultCwd: REPO_ROOT,
  },
  git_log: {
    id: 'git_log',
    label: 'git log -n 10 --oneline',
    bin: 'git',
    args: ['log', '-n', '10', '--oneline'],
    defaultCwd: REPO_ROOT,
  },
  node_version: {
    id: 'node_version',
    label: 'node --version',
    bin: 'node',
    args: ['--version'],
    defaultCwd: REPO_ROOT,
  },
  npm_version: {
    id: 'npm_version',
    label: 'npm --version',
    bin: CMD_EXE,
    args: ['/d', '/c', 'npm.cmd', '--version'],
    defaultCwd: REPO_ROOT,
  },
  npm_run_lint: {
    id: 'npm_run_lint',
    label: 'npm run lint (client)',
    bin: CMD_EXE,
    args: ['/d', '/c', 'npm.cmd', 'run', 'lint'],
    defaultCwd: CLIENT_ROOT,
  },
  npm_run_build: {
    id: 'npm_run_build',
    label: 'npm run build (client)',
    bin: CMD_EXE,
    args: ['/d', '/c', 'npm.cmd', 'run', 'build'],
    defaultCwd: CLIENT_ROOT,
  },
};

export function listAllowedCommands() {
  return Object.values(ALLOWED_COMMANDS).map((cmd) => ({
    id: cmd.id,
    label: cmd.label,
    defaultCwd: cmd.defaultCwd,
  }));
}

function truncateOutput(text) {
  if (!text) return '';
  if (text.length <= MAX_OUTPUT_CHARS) return text;
  return `${text.slice(0, MAX_OUTPUT_CHARS)}\n...[truncated]`;
}

/**
 * Executes a strictly allowlisted command inside an approved working directory.
 */
export async function executeAllowedCommand({
  commandId,
  workingDirectory = null,
  baseWorkspace = null,
  signal,
  timeoutMs = COMMAND_TIMEOUT_MS,
} = {}) {
  const id = typeof commandId === 'string' ? commandId.trim() : '';
  const cmdSpec = ALLOWED_COMMANDS[id];

  if (!cmdSpec) {
    throw new Error(
      `Command "${id}" is not allowed. Permitted commandIds: ${Object.keys(ALLOWED_COMMANDS).join(', ')}.`
    );
  }

  let safeCwd = cmdSpec.defaultCwd;
  if (workingDirectory && String(workingDirectory).trim()) {
    const resolved = resolveSafeWorkspacePath(workingDirectory, { baseWorkspace });
    safeCwd = resolved.resolvedPath;
  }

  const startMs = Date.now();

  return await new Promise((resolve, reject) => {
    const child = spawn(cmdSpec.bin, cmdSpec.args, {
      cwd: safeCwd,
      shell: false,
      windowsHide: true,
    });

    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        child.kill('SIGTERM');
      } catch {
        // Ignore kill failures
      }
      reject(new Error(`Command "${cmdSpec.label}" timed out after ${timeoutMs}ms.`));
    }, timeoutMs);

    const onAbort = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        child.kill('SIGTERM');
      } catch {
        // Ignore kill failures
      }
      const abortErr = new Error('Command execution cancelled by user.');
      abortErr.name = 'AbortError';
      reject(abortErr);
    };

    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    child.stdout?.on('data', (chunk) => {
      if (stdout.length < MAX_OUTPUT_CHARS * 2) {
        stdout += chunk.toString('utf8');
      }
    });

    child.stderr?.on('data', (chunk) => {
      if (stderr.length < MAX_OUTPUT_CHARS * 2) {
        stderr += chunk.toString('utf8');
      }
    });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
      reject(new Error(`Command execution error: ${err.message}`));
    });

    child.on('close', (exitCode) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);

      const durationMs = Date.now() - startMs;
      resolve({
        success: exitCode === 0,
        commandId: cmdSpec.id,
        command: cmdSpec.label,
        cwd: safeCwd,
        exitCode,
        durationMs,
        stdout: truncateOutput(stdout.trim()),
        stderr: truncateOutput(stderr.trim()),
      });
    });
  });
}
