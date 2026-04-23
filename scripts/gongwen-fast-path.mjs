import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const GONGWEN_REQUEST_PATTERNS = [
  /\u516c\u6587\u6392\u7248/,
  /\u516c\u6587\u683c\u5f0f/,
  /\u6807\u51c6\u516c\u6587/,
  /\u6309.*\u516c\u6587.*\u683c\u5f0f/,
  /\u6392\u597d\u7248/,
];

const TEXT_ATTACHMENT_PATTERNS = [/\.(txt|md|markdown|log|json|csv)$/i];
const HEADING1_RE = /^[\u4e00\u4e8c\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d\u5341]+\u3001/;
const HEADING2_RE = /^\uff08[\u4e00\u4e8c\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d\u5341]+\uff09/;
const HEADING3_RE = /^[0-9]+[.\u3001]\s*/;
const SENTENCE_END_RE = /[\u3002\uff01\uff1f\uff1b\uff1a:]$/;
const INLINE_PUNCTUATION_RE = /[\uff0c\uff1b\uff1a\u3001,!?？！]/;
const INTRO_PREFIX_RE = /^\u5173\u4e8e/;
const INTRO_SUFFIX_RE = /\u7684?(\u8bf4\u660e|\u6c47\u62a5|\u62a5\u544a|\u8bf7\u793a|\u901a\u77e5)$/;
const LEAD_BLOCK_RE = /^(\u5173\u4e8e|\u73b0\u5c06|\u8bf4\u660e\u5982\u4e0b|\u8bf7\u793a|\u62a5\u544a)/;
const FIRST_LINE_CHARS_RE = /\u9996\u884c.*?(\d+)\s*\u5b57\u7b26/;

function sanitizeFileName(name) {
  return String(name || "gongwen")
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
    .replace(/\s+/g, " ")
    .trim();
}

function splitParagraphs(sourceText) {
  const lines = String(sourceText || "")
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trim());

  const parts = [];
  let paragraphLines = [];

  const flushParagraph = () => {
    if (paragraphLines.length === 0) {
      return;
    }
    parts.push(paragraphLines.join(" ").trim());
    paragraphLines = [];
  };

  for (const line of lines) {
    if (!line) {
      flushParagraph();
      continue;
    }

    if (
      HEADING1_RE.test(line) ||
      HEADING2_RE.test(line) ||
      HEADING3_RE.test(line) ||
      (line.length <= 40 && !SENTENCE_END_RE.test(line))
    ) {
      flushParagraph();
      parts.push(line);
      continue;
    }

    paragraphLines.push(line);
  }

  flushParagraph();
  return parts.filter(Boolean);
}

function deriveTitle(paragraphs, sourceName) {
  const first = paragraphs[0] || "";
  if (first && first.length <= 40 && !SENTENCE_END_RE.test(first)) {
    return first;
  }

  const baseName = path.parse(sourceName || "\u516c\u6587\u6750\u6599").name.replace(/[_-]+/g, "");
  return `\u5173\u4e8e${baseName}\u7684\u8bf4\u660e`;
}

function buildIntroParagraph(title) {
  const subject = String(title || "")
    .replace(INTRO_PREFIX_RE, "")
    .replace(INTRO_SUFFIX_RE, "")
    .trim();

  if (!subject) {
    return "\u73b0\u5c06\u6709\u5173\u60c5\u51b5\u8bf4\u660e\u5982\u4e0b\u3002";
  }

  return `\u5173\u4e8e${subject}\uff0c\u73b0\u8bf4\u660e\u5982\u4e0b\u3002`;
}

function normalizeHeading3(text, counter) {
  const cleaned = text.replace(HEADING3_RE, "").trim();
  return `${counter}. ${cleaned}`;
}

function splitLeadSentenceAsHeading3(text, state) {
  const sentenceIndex = text.indexOf("\u3002");
  if (sentenceIndex <= 0 || sentenceIndex >= text.length - 1) {
    return null;
  }

  const lead = text.slice(0, sentenceIndex).trim();
  const rest = text.slice(sentenceIndex + 1).trim();

  if (!rest || lead.length < 2 || lead.length > 18) {
    return null;
  }

  if (INLINE_PUNCTUATION_RE.test(lead) || LEAD_BLOCK_RE.test(lead)) {
    return null;
  }

  state.heading3Counter += 1;
  return [
    { type: "heading3", text: `${state.heading3Counter}. ${lead}` },
    {
      type: "paragraph",
      text: /[\u3002\uff01\uff1f\uff1b]$/.test(rest) ? rest : `${rest}\u3002`,
    },
  ];
}

function paragraphToBodyItems(text, state) {
  if (HEADING1_RE.test(text)) {
    state.heading3Counter = 0;
    return [{ type: "heading1", text }];
  }

  if (HEADING2_RE.test(text)) {
    state.heading3Counter = 0;
    return [{ type: "heading2", text }];
  }

  if (HEADING3_RE.test(text)) {
    state.heading3Counter += 1;
    return [{ type: "heading3", text: normalizeHeading3(text, state.heading3Counter) }];
  }

  const splitItems = splitLeadSentenceAsHeading3(text, state);
  if (splitItems) {
    return splitItems;
  }

  return [{ type: "paragraph", text }];
}

function parseFirstLineChars(requestText) {
  const match = String(requestText || "").match(FIRST_LINE_CHARS_RE);
  if (!match) {
    return null;
  }

  const count = Number(match[1]);
  return Number.isFinite(count) && count > 0 ? count : null;
}

export function detectGongwenFastPath({ userText, attachmentPaths = [] }) {
  const source = String(userText || "");
  const hasIntent = GONGWEN_REQUEST_PATTERNS.some((pattern) => pattern.test(source));
  const hasAttachment = attachmentPaths.some((attachmentPath) =>
    TEXT_ATTACHMENT_PATTERNS.some((pattern) => pattern.test(attachmentPath)),
  );
  return hasIntent && hasAttachment;
}

export function buildGongwenSpecFromText({ sourceName, sourceText, requestText = "" }) {
  const paragraphs = splitParagraphs(sourceText);
  const title = deriveTitle(paragraphs, sourceName);
  const remaining = [...paragraphs];

  if (remaining[0] === title) {
    remaining.shift();
  }

  let addressee = "";
  if (remaining[0] && /[:\uff1a]$/.test(remaining[0]) && remaining[0].length <= 24) {
    addressee = remaining.shift();
  }

  const body = [];
  if (remaining[0] && HEADING1_RE.test(remaining[0])) {
    body.push({ type: "paragraph", text: buildIntroParagraph(title) });
  }

  const state = { heading3Counter: 0 };
  for (const paragraph of remaining) {
    body.push(...paragraphToBodyItems(paragraph, state));
  }

  const spec = {
    title,
    addressee,
    body,
    signature: "",
    date: "",
  };

  const firstLineChars = parseFirstLineChars(requestText);
  if (firstLineChars != null) {
    spec.style = { first_line_chars: firstLineChars };
  }

  return spec;
}

function runPython(scriptPath, specPath, outputPath, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "python",
      [scriptPath, "--spec", specPath, "--output", outputPath],
      {
        cwd,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      },
    );

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });

    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolve({ stdout, stderr });
        return;
      }

      reject(new Error(stderr.trim() || stdout.trim() || `python exited with code ${code}`));
    });
  });
}

export async function runGongwenFastPath({
  workspaceDir,
  attachmentPath,
  requestText = "",
}) {
  const sourceText = await fs.readFile(attachmentPath, "utf-8");
  const spec = buildGongwenSpecFromText({
    sourceName: path.basename(attachmentPath),
    sourceText,
    requestText,
  });

  const outDir = path.join(workspaceDir, "out");
  await fs.mkdir(outDir, { recursive: true });

  const outputStem = sanitizeFileName(spec.title || path.parse(attachmentPath).name);
  const specPath = path.join(outDir, `${outputStem}-fast-spec.json`);
  const outputPath = path.join(outDir, `${outputStem}-\u516c\u6587\u6392\u7248.docx`);
  const scriptPath = path.join(
    os.homedir(),
    ".codex",
    "skills",
    "gongwen-paiban",
    "scripts",
    "generate_official_doc.py",
  );

  await fs.writeFile(specPath, `${JSON.stringify(spec, null, 2)}\n`, "utf-8");
  await runPython(scriptPath, specPath, outputPath, workspaceDir);

  return {
    outputPath,
    specPath,
    skillName: "gongwen-paiban",
  };
}
