import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const REPO_ROOT = path.resolve(__dirname, '../..');
export const DEFAULT_AGENT_WORKSPACE = path.join(REPO_ROOT, 'agent-workspace');

export const ALLOWED_TEXT_EXTENSIONS = new Set([
  '.txt',
  '.md',
  '.json',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.css',
  '.html',
  '.py',
  '.yml',
  '.yaml',
  '.csv',
  '.log',
  '.gitignore',
]);

const BLOCKED_FILENAME_PATTERNS = [
  /^\.env($|\.)/i,
  /\.pem$/i,
  /\.key$/i,
  /\.pfx$/i,
  /\.p12$/i,
  /^id_rsa/i,
  /^id_ed25519/i,
  /secret/i,
  /credential/i,
  /password/i,
  /\.git$/i,
];

const PROTECTED_SYSTEM_FRAGMENTS = [
  '\\windows\\',
  '\\program files',
  '\\programdata\\',
  '\\system32\\',
  '\\syswow64\\',
  '\\appdata\\',
  '/.ssh/',
  '\\.ssh\\',
];

/**
 * Returns configured approved workspace root directories.
 */
export function getApprovedWorkspaceRoots() {
  const envRaw = process.env.AGENT_ALLOWED_WORKSPACES;
  if (envRaw && envRaw.trim()) {
    const custom = envRaw
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean)
      .map((entry) => path.resolve(entry));
    if (custom.length > 0) {
      return custom;
    }
  }
  return [DEFAULT_AGENT_WORKSPACE, REPO_ROOT];
}

export function ensureDefaultAgentWorkspace() {
  if (!fs.existsSync(DEFAULT_AGENT_WORKSPACE)) {
    fs.mkdirSync(DEFAULT_AGENT_WORKSPACE, { recursive: true });
  }
}

export function isSensitiveFilename(targetPath = '') {
  const normalized = String(targetPath || '').replace(/\\/g, '/');
  const segments = normalized.split('/').filter(Boolean);

  for (const segment of segments) {
    for (const pattern of BLOCKED_FILENAME_PATTERNS) {
      if (pattern.test(segment)) {
        return true;
      }
    }
  }
  return false;
}

function isProtectedSystemPath(resolvedPath = '') {
  const lower = `${resolvedPath.toLowerCase()}${path.sep}`;
  if (resolvedPath.startsWith('\\\\')) return true; // Block UNC network paths
  return PROTECTED_SYSTEM_FRAGMENTS.some((frag) =>
    lower.includes(frag.replace(/\//g, path.sep).toLowerCase())
  );
}

export function isWithinRoot(candidatePath, rootPath) {
  const rel = path.relative(rootPath, candidatePath);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function resolveRealAncestor(targetPath) {
  let current = targetPath;
  const trailing = [];

  while (!fs.existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) break;
    trailing.unshift(path.basename(current));
    current = parent;
  }

  const realExisting = fs.existsSync(current) ? fs.realpathSync.native(current) : current;
  return trailing.length > 0 ? path.join(realExisting, ...trailing) : realExisting;
}

/**
 * Validates and resolves a user/agent supplied path inside approved workspaces only.
 */
export function resolveSafeWorkspacePath(rawPath, { baseWorkspace = null, allowEmpty = false } = {}) {
  ensureDefaultAgentWorkspace();

  const roots = getApprovedWorkspaceRoots();
  let defaultBase = DEFAULT_AGENT_WORKSPACE;
  if (baseWorkspace && typeof baseWorkspace === 'string') {
    const candidateBase = path.resolve(baseWorkspace);
    if (roots.some((r) => isWithinRoot(candidateBase, r))) {
      defaultBase = candidateBase;
    }
  }

  if (rawPath === undefined || rawPath === null || String(rawPath).trim() === '') {
    if (!allowEmpty) {
      throw new Error('A target path is required.');
    }
    return {
      resolvedPath: defaultBase,
      relativePath: path.relative(REPO_ROOT, defaultBase) || '.',
      matchedRoot: roots.find((r) => isWithinRoot(defaultBase, r)) || defaultBase,
    };
  }

  const input = String(rawPath).trim();
  if (input.includes('\0')) {
    throw new Error('Invalid null byte in path.');
  }

  const resolved = path.isAbsolute(input)
    ? path.resolve(input)
    : path.resolve(defaultBase, input);

  if (isProtectedSystemPath(resolved)) {
    throw new Error('Access to protected Windows or system directories is prohibited.');
  }

  if (isSensitiveFilename(resolved)) {
    throw new Error('Access to .env, credential, private key, or .git internals is prohibited.');
  }

  // Symlink escape defense using realpath of closest existing ancestor
  const realResolved = resolveRealAncestor(resolved);
  if (isProtectedSystemPath(realResolved) || isSensitiveFilename(realResolved)) {
    throw new Error('Resolved symlink target points to a protected or sensitive path.');
  }

  const matchedRoot = roots.find((root) => {
    const realRoot = fs.existsSync(root) ? fs.realpathSync.native(root) : root;
    return isWithinRoot(realResolved, realRoot);
  });

  if (!matchedRoot) {
    throw new Error(
      `Path "${input}" resolves outside approved workspace directories.`
    );
  }

  return {
    resolvedPath: realResolved,
    relativePath: path.relative(matchedRoot, realResolved) || '.',
    matchedRoot,
  };
}

/**
 * Validates that a file extension is in the safe text file allowlist.
 */
export function validateSafeTextExtension(filePath) {
  const baseName = path.basename(filePath).toLowerCase();
  const ext = path.extname(filePath).toLowerCase();
  if (baseName === '.gitignore' || ALLOWED_TEXT_EXTENSIONS.has(ext)) {
    return ext || '.txt';
  }
  throw new Error(
    `File extension "${ext || '(none)'}" is not allowed. Permitted: ${Array.from(ALLOWED_TEXT_EXTENSIONS).join(', ')}`
  );
}
