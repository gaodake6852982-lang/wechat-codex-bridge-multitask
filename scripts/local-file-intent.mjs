const FILE_REQUEST_PATTERNS = [
  /发给我/u,
  /发回微信/u,
  /发回给我/u,
  /把.*文件.*给我/u,
  /从电脑.*取文件/u,
  /电脑里.*文件/u,
  /本机里.*文件/u,
  /找.*文件/u,
  /找.*pdf/u,
  /找.*word/u,
  /找.*docx/u,
  /找.*excel/u,
  /找.*xlsx/u,
  /找.*图片/u,
  /找.*照片/u,
  /类似.*pdf/u,
  /类似.*word/u,
  /类似.*docx/u,
  /类似.*excel/u,
  /类似.*xlsx/u,
  /类似.*图片/u,
  /相关.*pdf/u,
  /相关.*word/u,
  /相关.*docx/u,
  /相关.*excel/u,
  /相关.*xlsx/u,
  /相关.*图片/u,
];

const NON_LOCAL_PROCESSING_PATTERNS = [
  /^根据(这个|这份|该)?文件/u,
  /^根据(这个|这份|该)?附件/u,
  /^把(这个|这份|该)?文件/u,
  /^把(这个|这份|该)?附件/u,
  /(写一篇|写个|写成|整理成|生成|汇总|总结|改写|润色|排版|公文排版|输出|制作)/u,
];

const TASK_RESULT_PROCESSING_PATTERNS = [
  /\d+\s*号任务的结果/u,
  /第?\d+\s*号任务结果/u,
  /基于.*任务.*结果/u,
  /把.*任务.*结果.*(再|继续|重新)/u,
  /任务.*结果.*(找配图|配图|插图|重新编辑|再编辑|继续修改|继续加工|润色|改写|扩写|排版|生成)/u,
];

const CANDIDATE_PICK_PATTERNS = [
  /^\s*发\s*(\d+)\s*$/u,
  /^\s*(\d+)\s*$/u,
  /^\s*第\s*(\d+)\s*个\s*$/u,
  /^\s*发\s*第\s*(\d+)\s*个\s*$/u,
];

const PATH_WITH_EXT_PATTERN = /[A-Za-z]:\\[^\r\n]*?\.[A-Za-z0-9]{1,8}/g;
const WINDOWS_PATH_PATTERN = /[A-Za-z]:\\[^\r\n"'，。；！？]+/g;
const DRIVE_SCOPE_PATTERN = /([A-Za-z])盘/gu;
const FOLDER_SCOPE_PATTERNS = [
  /在\s*([A-Za-z]:\\[^"'，。\r\n]+?)\s*文件夹/gu,
  /在\s*([A-Za-z]:\\[^"'，。\r\n]+?)\s*目录/gu,
];

const FILLER_PATTERNS = [
  /请/u,
  /帮我/u,
  /帮忙/u,
  /把/u,
  /电脑上的/u,
  /电脑里的/u,
  /本机上的/u,
  /本机里的/u,
  /这个/u,
  /那个/u,
  /类似的/u,
  /类似文件名的/u,
  /类似/u,
  /相关的/u,
  /相关/u,
  /文件/u,
  /文档/u,
  /资料/u,
  /发给我/u,
  /发回微信/u,
  /发回给我/u,
  /给我/u,
  /找/u,
  /找一个/u,
  /搜索/u,
  /搜一个/u,
  /搜一搜/u,
  /取一个/u,
  /取出来/u,
  /发送/u,
  /在[A-Za-z]盘/u,
  /在.*?文件夹/u,
  /在.*?目录/u,
];

function normalizeText(value) {
  return String(value || "").trim();
}

function normalizeWindowsPath(rawPath) {
  return String(rawPath || "")
    .trim()
    .replace(/\s*(文件夹|目录).*/u, "")
    .replace(/[。，“”"'`]+$/u, "")
    .replace(/[\\/]+$/u, "");
}

export function extractAbsoluteWindowsPaths(text) {
  const source = String(text || "");
  const matches = source.match(PATH_WITH_EXT_PATTERN) ?? [];
  return [...new Set(matches.map((item) => normalizeWindowsPath(item)))];
}

export function extractSearchRoots(text) {
  const source = String(text || "");
  const roots = [];

  for (const match of source.matchAll(DRIVE_SCOPE_PATTERN)) {
    roots.push(`${String(match[1]).toUpperCase()}:\\`);
  }

  for (const pattern of FOLDER_SCOPE_PATTERNS) {
    for (const match of source.matchAll(pattern)) {
      roots.push(normalizeWindowsPath(match[1]));
    }
  }

  const windowsPaths = source.match(WINDOWS_PATH_PATTERN) ?? [];
  for (const rawPath of windowsPaths) {
    const normalized = normalizeWindowsPath(rawPath);
    if (!normalized) {
      continue;
    }
    if (roots.includes(normalized)) {
      continue;
    }
    if (!/\.[A-Za-z0-9]{1,8}$/u.test(normalized)) {
      roots.push(normalized);
    }
  }

  return [...new Set(roots)];
}

export function looksLikeAttachmentProcessingRequest(text) {
  const source = normalizeText(text);
  if (!source) {
    return false;
  }
  if (TASK_RESULT_PROCESSING_PATTERNS.some((pattern) => pattern.test(source))) {
    return true;
  }
  return NON_LOCAL_PROCESSING_PATTERNS.some((pattern) => pattern.test(source));
}

export function isLocalFileRequestText(text) {
  const source = normalizeText(text);
  if (!source) {
    return false;
  }
  if (looksLikeAttachmentProcessingRequest(source)) {
    return false;
  }
  if (extractAbsoluteWindowsPaths(source).length > 0) {
    return true;
  }
  if (extractSearchRoots(source).length > 0) {
    return true;
  }
  return FILE_REQUEST_PATTERNS.some((pattern) => pattern.test(source));
}

export function extractLocalFileQuery(text) {
  let source = normalizeText(text);
  const paths = extractAbsoluteWindowsPaths(source);
  for (const filePath of paths) {
    source = source.replace(filePath, " ");
  }
  const searchRoots = extractSearchRoots(source);
  for (const root of searchRoots) {
    source = source.replace(root, " ");
  }
  for (const pattern of FILLER_PATTERNS) {
    source = source.replace(pattern, " ");
  }
  source = source.replace(/\s+/g, " ").trim();
  return source;
}

export function parseLocalFileCandidateSelection(text, pendingSelection) {
  if (!pendingSelection?.candidates?.length) {
    return null;
  }

  const source = normalizeText(text);
  if (!source) {
    return null;
  }

  for (const pattern of CANDIDATE_PICK_PATTERNS) {
    const match = source.match(pattern);
    if (!match) {
      continue;
    }
    const selectedIndex = Number(match[1]) - 1;
    if (selectedIndex < 0 || selectedIndex >= pendingSelection.candidates.length) {
      return { kind: "out_of_range", selectedNumber: Number(match[1]) };
    }
    return {
      kind: "pick",
      selectedNumber: Number(match[1]),
      selectedIndex,
      selectedPath: pendingSelection.candidates[selectedIndex],
    };
  }

  return null;
}

export function buildLocalFileCandidateReply({ query = "", candidates = [] }) {
  const lines = [];
  if (query) {
    lines.push(`我先在本机里按“${query}”找到了这些更像的文件：`);
  } else {
    lines.push("我先在本机里找到了这些更像的文件：");
  }
  for (let index = 0; index < candidates.length; index += 1) {
    lines.push(`${index + 1}. ${candidates[index]}`);
  }
  lines.push(`请直接回复“发1”到“发${candidates.length}”。`);
  return lines.join("\n");
}
