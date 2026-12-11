import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import {
  ALLOWED_TEXT_EXTENSIONS,
  isSensitiveFilename,
  resolveSafeWorkspacePath,
  validateSafeTextExtension,
} from './workspaceSecurityService.js';

const MAX_READ_BYTES = 100 * 1024;
const MAX_WRITE_CHARS = 50000;
const MAX_LIST_ENTRIES = 120;
const MAX_SEARCH_RESULTS = 60;

const ORGANIZE_RULES = {
  docs: new Set(['.md', '.txt', '.pdf', '.doc', '.docx', '.log']),
  code: new Set(['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.py', '.html', '.css']),
  data: new Set(['.json', '.csv', '.yml', '.yaml']),
  images: new Set(['.png', '.jpg', '.jpeg', '.webp', '.svg', '.gif']),
};

function getOrganizeBucket(fileName) {
  const ext = path.extname(fileName).toLowerCase();
  for (const [folder, exts] of Object.entries(ORGANIZE_RULES)) {
    if (exts.has(ext)) return folder;
  }
  return 'misc';
}

export async function listWorkspaceDirectory({ targetPath, baseWorkspace } = {}) {
  const { resolvedPath, relativePath } = resolveSafeWorkspacePath(targetPath, {
    baseWorkspace,
    allowEmpty: true,
  });

  const stat = await fs.stat(resolvedPath).catch(() => null);
  if (!stat || !stat.isDirectory()) {
    throw new Error(`Directory not found: "${targetPath || relativePath}".`);
  }

  const entries = await fs.readdir(resolvedPath, { withFileTypes: true });
  const visible = [];

  for (const entry of entries) {
    if (visible.length >= MAX_LIST_ENTRIES) break;
    if (isSensitiveFilename(entry.name) || entry.name === 'node_modules') {
      continue;
    }
    const fullEntry = path.join(resolvedPath, entry.name);
    let size = null;
    if (entry.isFile()) {
      const s = await fs.stat(fullEntry).catch(() => null);
      size = s ? s.size : null;
    }
    visible.push({
      name: entry.name,
      type: entry.isDirectory() ? 'directory' : 'file',
      size,
      path: fullEntry,
    });
  }

  return {
    success: true,
    directory: resolvedPath,
    relativePath,
    count: visible.length,
    entries: visible,
  };
}

export async function readWorkspaceTextFile({ filePath, baseWorkspace } = {}) {
  const { resolvedPath, relativePath } = resolveSafeWorkspacePath(filePath, { baseWorkspace });
  validateSafeTextExtension(resolvedPath);

  const stat = await fs.stat(resolvedPath).catch(() => null);
  if (!stat || !stat.isFile()) {
    throw new Error(`File not found: "${filePath}".`);
  }
  if (stat.size > MAX_READ_BYTES) {
    throw new Error(`File exceeds maximum read limit (${MAX_READ_BYTES} bytes).`);
  }

  const content = await fs.readFile(resolvedPath, 'utf8');
  return {
    success: true,
    filePath: resolvedPath,
    relativePath,
    sizeBytes: stat.size,
    content,
  };
}

export async function searchWorkspaceFiles({ directoryPath, query, baseWorkspace } = {}) {
  if (typeof query !== 'string' || !query.trim()) {
    throw new Error('A search query string is required.');
  }
  const needle = query.trim().toLowerCase();
  const { resolvedPath, relativePath } = resolveSafeWorkspacePath(directoryPath, {
    baseWorkspace,
    allowEmpty: true,
  });

  const matches = [];
  async function walk(dir, depth = 0) {
    if (depth > 5 || matches.length >= MAX_SEARCH_RESULTS) return;
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (matches.length >= MAX_SEARCH_RESULTS) break;
      if (isSensitiveFilename(entry.name) || entry.name === 'node_modules' || entry.name === 'dist') {
        continue;
      }
      const full = path.join(dir, entry.name);
      if (entry.name.toLowerCase().includes(needle)) {
        matches.push({
          name: entry.name,
          type: entry.isDirectory() ? 'directory' : 'file',
          path: full,
          relativePath: path.relative(resolvedPath, full),
        });
      }
      if (entry.isDirectory()) {
        await walk(full, depth + 1);
      }
    }
  }

  await walk(resolvedPath, 0);
  return {
    success: true,
    rootDirectory: resolvedPath,
    relativeRoot: relativePath,
    query: query.trim(),
    count: matches.length,
    matches,
  };
}

export async function createWorkspaceFolder({ folderPath, baseWorkspace } = {}) {
  const { resolvedPath, relativePath } = resolveSafeWorkspacePath(folderPath, { baseWorkspace });
  const alreadyExists = fsSync.existsSync(resolvedPath);
  await fs.mkdir(resolvedPath, { recursive: true });

  return {
    success: true,
    folderPath: resolvedPath,
    relativePath,
    created: !alreadyExists,
    message: alreadyExists
      ? `Folder already exists at "${resolvedPath}".`
      : `Created folder "${resolvedPath}".`,
  };
}

export async function createWorkspaceTextFile({
  filePath,
  content = '',
  overwrite = false,
  approvedOverwrite = false,
  baseWorkspace,
} = {}) {
  const { resolvedPath, relativePath } = resolveSafeWorkspacePath(filePath, { baseWorkspace });
  validateSafeTextExtension(resolvedPath);

  if (typeof content !== 'string') {
    throw new Error('File content must be a string.');
  }
  if (content.length > MAX_WRITE_CHARS) {
    throw new Error(`File content exceeds ${MAX_WRITE_CHARS} characters.`);
  }

  const exists = fsSync.existsSync(resolvedPath);
  if (exists && (!overwrite || !approvedOverwrite)) {
    throw new Error(
      `File "${resolvedPath}" already exists. Overwriting requires explicit user confirmation.`
    );
  }

  await fs.mkdir(path.dirname(resolvedPath), { recursive: true });
  await fs.writeFile(resolvedPath, content, 'utf8');

  return {
    success: true,
    filePath: resolvedPath,
    relativePath,
    overwritten: exists,
    bytesWritten: Buffer.byteLength(content, 'utf8'),
  };
}

export async function renameWorkspaceItem({ itemPath, newName, baseWorkspace } = {}) {
  if (typeof newName !== 'string' || !newName.trim() || /[\\/:*?"<>|]/.test(newName)) {
    throw new Error('A valid new filename/folder name without path separators is required.');
  }

  const { resolvedPath } = resolveSafeWorkspacePath(itemPath, { baseWorkspace });
  if (!fsSync.existsSync(resolvedPath)) {
    throw new Error(`Target not found: "${itemPath}".`);
  }

  const targetDir = path.dirname(resolvedPath);
  const { resolvedPath: destinationPath, relativePath } = resolveSafeWorkspacePath(
    path.join(targetDir, newName.trim()),
    { baseWorkspace }
  );

  const stat = await fs.stat(resolvedPath);
  if (stat.isFile()) {
    validateSafeTextExtension(destinationPath);
  }

  if (fsSync.existsSync(destinationPath)) {
    throw new Error(`Destination "${destinationPath}" already exists.`);
  }

  await fs.rename(resolvedPath, destinationPath);
  return {
    success: true,
    oldPath: resolvedPath,
    newPath: destinationPath,
    relativePath,
  };
}

export async function moveWorkspaceItem({ sourcePath, destinationDir, baseWorkspace } = {}) {
  const { resolvedPath: src } = resolveSafeWorkspacePath(sourcePath, { baseWorkspace });
  if (!fsSync.existsSync(src)) {
    throw new Error(`Source not found: "${sourcePath}".`);
  }

  const { resolvedPath: destDir } = resolveSafeWorkspacePath(destinationDir, { baseWorkspace });
  await fs.mkdir(destDir, { recursive: true });

  const destPath = path.join(destDir, path.basename(src));
  const { resolvedPath: safeDest, relativePath } = resolveSafeWorkspacePath(destPath, {
    baseWorkspace,
  });

  if (fsSync.existsSync(safeDest)) {
    throw new Error(`Destination "${safeDest}" already exists.`);
  }

  await fs.rename(src, safeDest);
  return {
    success: true,
    from: src,
    to: safeDest,
    relativePath,
  };
}

export async function organizeWorkspaceDirectory({ directoryPath, baseWorkspace } = {}) {
  const { resolvedPath } = resolveSafeWorkspacePath(directoryPath, {
    baseWorkspace,
    allowEmpty: true,
  });

  const stat = await fs.stat(resolvedPath).catch(() => null);
  if (!stat || !stat.isDirectory()) {
    throw new Error(`Directory not found: "${directoryPath || resolvedPath}".`);
  }

  const entries = await fs.readdir(resolvedPath, { withFileTypes: true });
  const movedFiles = [];

  for (const entry of entries) {
    if (!entry.isFile() || isSensitiveFilename(entry.name)) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (!ALLOWED_TEXT_EXTENSIONS.has(ext) && !ORGANIZE_RULES.images.has(ext)) continue;

    const bucket = getOrganizeBucket(entry.name);
    const bucketDir = path.join(resolvedPath, bucket);
    await fs.mkdir(bucketDir, { recursive: true });

    const from = path.join(resolvedPath, entry.name);
    const to = path.join(bucketDir, entry.name);
    if (!fsSync.existsSync(to)) {
      await fs.rename(from, to);
      movedFiles.push({ file: entry.name, folder: bucket });
    }
  }

  return {
    success: true,
    directory: resolvedPath,
    movedCount: movedFiles.length,
    movedFiles,
  };
}

export async function deleteWorkspaceItem({ targetPath, baseWorkspace } = {}) {
  const { resolvedPath, relativePath } = resolveSafeWorkspacePath(targetPath, { baseWorkspace });
  const stat = await fs.stat(resolvedPath).catch(() => null);
  if (!stat) {
    throw new Error(`Target not found: "${targetPath}".`);
  }

  if (stat.isDirectory()) {
    const items = await fs.readdir(resolvedPath);
    if (items.length > 0) {
      throw new Error('Cannot delete a non-empty directory. Remove or move its contents first.');
    }
    await fs.rmdir(resolvedPath);
    return {
      success: true,
      deletedPath: resolvedPath,
      relativePath,
      type: 'directory',
    };
  }

  validateSafeTextExtension(resolvedPath);
  await fs.unlink(resolvedPath);
  return {
    success: true,
    deletedPath: resolvedPath,
    relativePath,
    type: 'file',
  };
}
