import fs from "node:fs/promises";
import path from "node:path";
import { execFile as execFileCallback } from "node:child_process";
import { promisify } from "node:util";

const execFile = promisify(execFileCallback);

const EVERYTHING_EXE_PATH = "C:\\Program Files\\Everything\\Everything.exe";
const EVERYTHING_CLI_PATH = path.join(path.dirname(EVERYTHING_EXE_PATH), "es.exe");
const DEFAULT_MAX_RESULTS = 10;
const QUERY_SPLIT_PATTERN = /[\s,\uFF0C\uFF1B\u3002()\uFF08\uFF09[\]{}]+/u;
const EXTENSION_ALIAS_GROUPS = [
  { aliases: ["pdf"], extensions: [".pdf"] },
  { aliases: ["word", "doc", "docx"], extensions: [".doc", ".docx"] },
  { aliases: ["excel", "xls", "xlsx", "csv", "tsv"], extensions: [".xls", ".xlsx", ".csv", ".tsv"] },
  { aliases: ["ppt", "pptx"], extensions: [".ppt", ".pptx"] },
  { aliases: ["txt", "text"], extensions: [".txt", ".md", ".rtf"] },
  { aliases: ["图片", "照片", "图像", "image", "photo", "png", "jpg", "jpeg", "webp", "gif", "bmp"], extensions: [".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"] },
];
const USER_HOME = process.env.USERPROFILE || "C:\\Users\\Admin";
const SEARCH_ROOTS = [
  "D:\\workspace",
  "D:\\\u4e34\u65f6\u5de5\u4f5c",
  "D:\\wechat-codex-multitask-workspace",
  path.join(USER_HOME, "Desktop"),
  path.join(USER_HOME, "Documents"),
  path.join(USER_HOME, "Downloads"),
];

function unique(items) {
  return [...new Set(items.filter(Boolean))];
}

async function pathExists(targetPath) {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

function scoreCandidate(filePath, tokens) {
  const lowerPath = filePath.toLowerCase();
  const baseName = path.basename(filePath).toLowerCase();
  let score = 0;
  for (const token of tokens) {
    const lowerToken = token.toLowerCase();
    if (baseName === lowerToken) {
      score += 200;
      continue;
    }
    if (baseName.includes(lowerToken)) {
      score += 80;
      continue;
    }
    if (lowerPath.includes(lowerToken)) {
      score += 20;
    }
  }
  return score;
}

function tokenizeQuery(query) {
  const source = String(query || "").trim();
  if (!source) {
    return [];
  }
  const rawTokens = source
    .split(QUERY_SPLIT_PATTERN)
    .map((item) => item.trim())
    .filter(Boolean);
  const tokens = rawTokens.filter((item) => item.length >= 2 || /\.[A-Za-z0-9]{1,8}$/u.test(item));
  return unique(tokens.length > 0 ? tokens : [source]);
}

function inferRequestedExtensions(query) {
  const source = String(query || "").trim().toLowerCase();
  if (!source) {
    return [];
  }

  const matchedExtensions = new Set();
  for (const group of EXTENSION_ALIAS_GROUPS) {
    if (group.aliases.some((alias) => source.includes(alias.toLowerCase()))) {
      for (const extension of group.extensions) {
        matchedExtensions.add(extension);
      }
    }
  }
  return [...matchedExtensions];
}

function filterCandidatesByRequestedExtensions(candidates, requestedExtensions) {
  if (!requestedExtensions.length) {
    return candidates;
  }
  const allowed = new Set(requestedExtensions.map((item) => item.toLowerCase()));
  const filtered = candidates.filter((filePath) => allowed.has(path.extname(filePath).toLowerCase()));
  return filtered.length > 0 ? filtered : candidates;
}

async function searchWithEverythingCli(query, maxResults) {
  if (!(await pathExists(EVERYTHING_CLI_PATH))) {
    return [];
  }

  try {
    const { stdout } = await execFile(
      EVERYTHING_CLI_PATH,
      ["-n", String(maxResults), query],
      {
        windowsHide: true,
        timeout: 10_000,
        maxBuffer: 1024 * 1024,
      },
    );
    return unique(
      String(stdout || "")
        .split(/\r?\n/u)
        .map((line) => line.trim())
        .filter(Boolean),
    );
  } catch {
    return [];
  }
}

function escapePowerShellSingleQuotedText(value) {
  return String(value || "").replace(/'/g, "''");
}

function decodePowerShellUnicodeOutput(stdout) {
  const buffer = Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout || "");
  return buffer.toString("utf16le").replace(/^\uFEFF/u, "");
}

async function searchWithPowerShell(query, maxResults, roots = SEARCH_ROOTS) {
  const safeQuery = escapePowerShellSingleQuotedText(query);
  const rootsLiteral = roots.map((item) => `'${escapePowerShellSingleQuotedText(item)}'`).join(", ");
  const splitPattern = String.raw`[\s,\uFF0C\uFF1B\u3002()\uFF08\uFF09\[\]{}]+`;
  const script = `
[Console]::OutputEncoding = [System.Text.Encoding]::Unicode
$OutputEncoding = [System.Text.Encoding]::Unicode
$ErrorActionPreference = 'SilentlyContinue'
$query = '${safeQuery}'
$maxResults = ${Number(maxResults)}
$tokens = $query -split '${splitPattern}' | Where-Object { $_ -and $_.Trim().Length -gt 0 }
if (-not $tokens -or $tokens.Count -eq 0) { $tokens = @($query) }
$primaryToken = $tokens | Sort-Object Length -Descending | Select-Object -First 1
$filter = if ($primaryToken) { '*' + $primaryToken + '*' } else { '*' }
$roots = @(${rootsLiteral}) | Where-Object { Test-Path -LiteralPath $_ }
$results = foreach ($root in $roots) {
  Get-ChildItem -LiteralPath $root -File -Recurse -Filter $filter -ErrorAction SilentlyContinue | Where-Object {
    $name = $_.Name
    $fullName = $_.FullName
    foreach ($token in $tokens) {
      if ($name -like ('*' + $token + '*') -or $fullName -like ('*' + $token + '*')) {
        return $true
      }
    }
    return $false
  } | Select-Object -ExpandProperty FullName
}
$results | Select-Object -Unique -First $maxResults
`;
  const encodedScript = Buffer.from(script, "utf16le").toString("base64");

  const { stdout } = await execFile(
    "powershell",
    [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-EncodedCommand",
      encodedScript,
    ],
    {
      windowsHide: true,
      timeout: 20_000,
      maxBuffer: 4 * 1024 * 1024,
      encoding: "buffer",
    },
  );

  return unique(
    decodePowerShellUnicodeOutput(stdout)
      .split(/\r?\n/u)
      .map((line) => line.trim())
      .filter(Boolean),
  );
}

export async function resolveLocalFileRequest({
  requestedPaths = [],
  searchRoots = [],
  query = "",
  maxResults = DEFAULT_MAX_RESULTS,
}) {
  const absoluteMatches = [];
  for (const requestedPath of requestedPaths) {
    if (await pathExists(requestedPath)) {
      absoluteMatches.push(requestedPath);
    }
  }
  if (absoluteMatches.length > 0) {
    return {
      kind: "direct",
      candidates: unique(absoluteMatches).slice(0, 1),
      query,
      searchBackend: "direct_path",
    };
  }

  const searchQuery = String(query || "").trim();
  if (!searchQuery) {
    return {
      kind: "not_found",
      candidates: [],
      query: "",
      searchBackend: "none",
    };
  }

  const effectiveRoots = unique(searchRoots.filter(Boolean));
  let candidates = [];
  let searchBackend = "powershell_scan";
  if (effectiveRoots.length === 0) {
    candidates = await searchWithEverythingCli(searchQuery, maxResults * 4);
    searchBackend = candidates.length > 0 ? "everything_cli" : "powershell_scan";
  }
  if (candidates.length === 0) {
    candidates = await searchWithPowerShell(
      searchQuery,
      maxResults * 4,
      effectiveRoots.length > 0 ? effectiveRoots : SEARCH_ROOTS,
    );
  }

  const requestedExtensions = inferRequestedExtensions(searchQuery);
  candidates = filterCandidatesByRequestedExtensions(candidates, requestedExtensions);
  const tokens = tokenizeQuery(searchQuery);
  candidates = candidates
    .map((filePath) => ({ filePath, score: scoreCandidate(filePath, tokens) }))
    .sort((left, right) => right.score - left.score || left.filePath.localeCompare(right.filePath))
    .map((item) => item.filePath);

  const uniqueCandidates = unique(candidates).slice(0, maxResults);
  return {
    kind: uniqueCandidates.length > 0 ? "matches" : "not_found",
    candidates: uniqueCandidates,
    query: searchQuery,
    searchBackend,
  };
}
