import fs from "node:fs/promises";
import path from "node:path";

const IGNORED_PREFIXES = [
  ".git/",
  "node_modules/",
  "docs/superpowers/",
];

const IGNORED_NAMES = new Set([
  "README-local.md",
  "package-lock.json",
  "package.json",
  "wechat-acp.config.json",
]);

const IGNORED_EXTENSIONS = new Set([
  ".py",
  ".ps1",
  ".mjs",
  ".js",
  ".ts",
  ".tsx",
  ".jsx",
  ".sh",
  ".bat",
  ".cmd",
  ".json",
]);

const EXTENSION_PRIORITY = new Map([
  [".docx", 100],
  [".pdf", 95],
  [".pptx", 90],
  [".xlsx", 85],
  [".csv", 80],
  [".md", 70],
  [".txt", 65],
  [".json", 60],
  [".html", 55],
  [".png", 50],
  [".jpg", 50],
  [".jpeg", 50],
  [".webp", 50],
  [".gif", 50],
  [".zip", 45],
]);

const INBOX_DELIVERABLE_EXTENSIONS = new Set([
  ".docx",
  ".pdf",
  ".pptx",
  ".xlsx",
  ".csv",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".zip",
]);

const RESULT_DIR_PRIORITY = new Map([
  ["outbox", 60],
  ["out", 55],
  ["output", 55],
  ["exports", 50],
  ["export", 50],
  ["runtime", 35],
  ["docs", 25],
  ["doc", 25],
  ["work", -20],
  ["workspace", -20],
  ["tmp", -30],
  ["temp", -30],
  ["inbox", -40],
]);

const FORMAT_PREFERENCE_RULES = [
  { pattern: /(pptx|ppt|幻灯片|演示稿|演示文稿|汇报ppt|做ppt|制作ppt)/i, extensions: [".pptx", ".ppt"] },
  { pattern: /(pdf|导出pdf|转成pdf|生成pdf)/i, extensions: [".pdf"] },
  { pattern: /(word|docx|doc|文档|word文档)/i, extensions: [".docx", ".doc"] },
  { pattern: /(excel|xlsx|xls|表格|台账|报表)/i, extensions: [".xlsx", ".xls", ".csv"] },
  { pattern: /(图片|图像|配图|照片|海报|截图|png|jpg|jpeg|webp|gif)/i, extensions: [".png", ".jpg", ".jpeg", ".webp", ".gif"] },
];

function normalizeRelative(relPath) {
  return relPath.split(path.sep).join("/");
}

function isIgnoredRuntimeFile(relPath) {
  const normalized = normalizeRelative(relPath);
  const segments = normalized.split("/");
  if (segments[0] !== "runtime" || segments.length < 2) {
    return false;
  }

  const baseName = path.basename(normalized);
  const lowerBaseName = baseName.toLowerCase();

  if (
    lowerBaseName === "bridge.log" ||
    lowerBaseName === "task-registry.json" ||
    lowerBaseName === "window-profile.json" ||
    lowerBaseName === "final-result.json" ||
    lowerBaseName === "qr-login.png" ||
    lowerBaseName === "qr-login.txt" ||
    lowerBaseName === "token.json"
  ) {
    return true;
  }

  if (lowerBaseName.endsWith("_spec.json") || lowerBaseName.endsWith("-spec.json")) {
    return true;
  }

  return false;
}

function isIgnoredInboxFile(relPath) {
  const normalized = normalizeRelative(relPath);
  const segments = normalized.split("/");
  if (segments[0] !== "inbox" || segments.length < 2) {
    return false;
  }

  const ext = path.extname(normalized).toLowerCase();
  return !INBOX_DELIVERABLE_EXTENSIONS.has(ext);
}

function isIgnoredByExtension(relPath) {
  const normalized = normalizeRelative(relPath);
  const ext = path.extname(normalized).toLowerCase();
  return IGNORED_EXTENSIONS.has(ext);
}

function isIgnored(relPath) {
  const normalized = normalizeRelative(relPath);
  if (IGNORED_NAMES.has(path.basename(normalized))) {
    return true;
  }
  if (isIgnoredInboxFile(normalized)) {
    return true;
  }
  if (isIgnoredByExtension(normalized)) {
    return true;
  }
  if (isIgnoredRuntimeFile(normalized)) {
    return true;
  }
  return IGNORED_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

async function walk(dir, root, snapshot) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    const relPath = path.relative(root, fullPath);
    if (isIgnored(relPath)) {
      continue;
    }

    if (entry.isDirectory()) {
      await walk(fullPath, root, snapshot);
      continue;
    }

    const stat = await fs.stat(fullPath);
    snapshot.set(normalizeRelative(relPath), {
      path: fullPath,
      mtimeMs: stat.mtimeMs,
      size: stat.size,
    });
  }
}

export async function createWorkspaceSnapshot(workspaceDir) {
  const snapshot = new Map();
  await walk(workspaceDir, workspaceDir, snapshot);
  return snapshot;
}

function scoreResultFile(item, preferredExtensions = []) {
  return getResultPriority(item, preferredExtensions) * 1_000_000 + Math.round(item.mtimeMs);
}

function getExtensionPriority(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return EXTENSION_PRIORITY.get(ext) ?? 10;
}

function getPreferredExtensionBoost(filePath, preferredExtensions = []) {
  const ext = path.extname(filePath).toLowerCase();
  const index = preferredExtensions.findIndex((value) => value === ext);
  if (index === -1) {
    return 0;
  }
  return 200 - index * 10;
}

function getDirectoryPriority(relativePath) {
  const normalized = normalizeRelative(relativePath);
  const segments = normalized.split("/").filter(Boolean);
  for (const segment of segments) {
    const priority = RESULT_DIR_PRIORITY.get(segment.toLowerCase());
    if (priority !== undefined) {
      return priority;
    }
  }
  return 0;
}

function getResultPriority(item, preferredExtensions = []) {
  return (
    getExtensionPriority(item.path) +
    getDirectoryPriority(item.relativePath) +
    getPreferredExtensionBoost(item.path, preferredExtensions)
  );
}

export function inferPreferredResultExtensions(userText = "") {
  const source = String(userText || "");
  for (const rule of FORMAT_PREFERENCE_RULES) {
    if (rule.pattern.test(source)) {
      return [...rule.extensions];
    }
  }
  return [];
}

export function chooseResultFiles(beforeSnapshot, afterSnapshot, workspaceDir, options = {}) {
  const preferredExtensions = Array.isArray(options.preferredExtensions)
    ? options.preferredExtensions.map((value) => String(value || "").toLowerCase()).filter(Boolean)
    : [];
  const results = [];
  for (const [relPath, current] of afterSnapshot.entries()) {
    const previous = beforeSnapshot.get(relPath);
    const changed =
      !previous ||
      previous.mtimeMs !== current.mtimeMs ||
      previous.size !== current.size;

    if (!changed) {
      continue;
    }

    results.push({
      path: current.path,
      relativePath: normalizeRelative(path.relative(workspaceDir, current.path)),
      mtimeMs: current.mtimeMs,
      size: current.size,
    });
  }

  return results.sort(
    (left, right) => scoreResultFile(right, preferredExtensions) - scoreResultFile(left, preferredExtensions),
  );
}

export function filterPrimaryResultFiles(files, options = {}) {
  if (files.length === 0) {
    return files;
  }

  const preferredExtensions = Array.isArray(options.preferredExtensions)
    ? options.preferredExtensions.map((value) => String(value || "").toLowerCase()).filter(Boolean)
    : [];
  const highestPriority = Math.max(
    ...files.map((item) => getResultPriority(item, preferredExtensions)),
  );
  return files
    .filter((item) => getResultPriority(item, preferredExtensions) === highestPriority)
    .sort((left, right) => {
      if (right.mtimeMs !== left.mtimeMs) {
        return right.mtimeMs - left.mtimeMs;
      }
      return right.size - left.size;
    });
}
