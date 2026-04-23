import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DOCX_REQUEST_PATTERNS = [
  /word/i,
  /docx/i,
  /\u6574\u7406\u6210.*Word/u,
  /\u6392\u7248\u6210.*Word/u,
  /\u8f6c\u6210.*Word/u,
  /\u5bfc\u51fa.*Word/u,
  /\u505a\u6210.*Word/u,
  /\u751f\u6210.*Word/u,
  /\u6574\u7406\u6210.*\u6587\u6863/u,
  /\u6392\u7248.*\u6587\u6863/u,
  /\u8f93\u51fa.*\u6587\u6863/u,
  /\u751f\u6210.*\u6587\u6863/u,
];

const TEXT_ATTACHMENT_PATTERNS = [/\.(txt|md|markdown|log)$/i];
const MARKDOWN_HEADING_RE = /^(#{1,3})\s+(.+)$/;
const HEADING1_RE = /^[\u4e00\u4e8c\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d\u5341]+\u3001/;
const HEADING2_RE = /^\uff08[\u4e00\u4e8c\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d\u5341]+\uff09/;
const HEADING3_RE = /^[0-9]+[.\u3001]\s*/;
const SENTENCE_END_RE = /[\u3002\uff01\uff1f\uff1b\uff1a:]$/;

function sanitizeFileName(name) {
  return String(name || "document")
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
      MARKDOWN_HEADING_RE.test(line) ||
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
  const markdownHeading = first.match(MARKDOWN_HEADING_RE);
  if (markdownHeading) {
    return markdownHeading[2].trim();
  }

  if (first && first.length <= 40 && !SENTENCE_END_RE.test(first)) {
    return first;
  }

  const baseName = path.parse(sourceName || "\u6587\u6863").name.replace(/[_-]+/g, " ");
  return sanitizeFileName(baseName) || "\u6587\u6863";
}

function paragraphToBodyItems(text) {
  const markdownHeading = text.match(MARKDOWN_HEADING_RE);
  if (markdownHeading) {
    const level = markdownHeading[1].length;
    const headingType = level === 1 ? "heading1" : level === 2 ? "heading2" : "heading3";
    return [{ type: headingType, text: markdownHeading[2].trim() }];
  }

  if (HEADING1_RE.test(text)) {
    return [{ type: "heading1", text }];
  }

  if (HEADING2_RE.test(text)) {
    return [{ type: "heading2", text }];
  }

  if (HEADING3_RE.test(text)) {
    return [{ type: "heading3", text }];
  }

  return [{ type: "paragraph", text }];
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

export function detectDocxFastPath({ userText, attachmentPaths = [] }) {
  const source = String(userText || "");
  const hasIntent = DOCX_REQUEST_PATTERNS.some((pattern) => pattern.test(source));
  const hasTextAttachment = attachmentPaths.some((attachmentPath) =>
    TEXT_ATTACHMENT_PATTERNS.some((pattern) => pattern.test(attachmentPath)),
  );
  return hasIntent && hasTextAttachment;
}

export function buildStandardDocSpecFromText({ sourceName, sourceText }) {
  const paragraphs = splitParagraphs(sourceText);
  const title = deriveTitle(paragraphs, sourceName);
  const remaining = [...paragraphs];
  const first = remaining[0] || "";
  const firstMarkdownHeading = first.match(MARKDOWN_HEADING_RE);

  if ((firstMarkdownHeading && firstMarkdownHeading[2].trim() === title) || first === title) {
    remaining.shift();
  }

  return {
    title,
    body: remaining.flatMap((paragraph) => paragraphToBodyItems(paragraph)),
    images: {},
    style: {},
  };
}

export async function runDocxFastPath({
  workspaceDir,
  attachmentPath,
  requestText = "",
}) {
  const sourceText = await fs.readFile(attachmentPath, "utf-8");
  const spec = buildStandardDocSpecFromText({
    sourceName: path.basename(attachmentPath),
    sourceText,
    requestText,
  });

  const outDir = path.join(workspaceDir, "out");
  await fs.mkdir(outDir, { recursive: true });

  const outputStem = sanitizeFileName(spec.title || path.parse(attachmentPath).name);
  const specPath = path.join(outDir, `${outputStem}-docx-spec.json`);
  const outputPath = path.join(outDir, `${outputStem}-整理稿.docx`);
  const scriptPath = path.join(__dirname, "generate-standard-doc.py");

  await fs.writeFile(specPath, `${JSON.stringify(spec, null, 2)}\n`, "utf-8");
  await runPython(scriptPath, specPath, outputPath, workspaceDir);

  return {
    outputPath,
    specPath,
    skillName: "docx",
  };
}
