import fs from "node:fs/promises";
import path from "node:path";
import { execFile as execFileCallback } from "node:child_process";
import { promisify } from "node:util";

const execFile = promisify(execFileCallback);

const TEXT_EXTENSIONS = new Set([
  ".json",
  ".txt",
  ".md",
  ".csv",
  ".log",
  ".py",
  ".ps1",
]);

function countMatches(text, pattern) {
  return (String(text || "").match(pattern) || []).length;
}

export function looksCorruptedText(text) {
  const source = String(text || "");
  const compact = source.replace(/\s+/g, "");
  if (compact.length < 24) {
    return false;
  }

  const questionCount = countMatches(compact, /\?/g);
  const replacementCount = countMatches(compact, /(?:�|锟斤拷)/g);
  const chineseCount = countMatches(compact, /[\u3400-\u9fff]/gu);
  const mojibakeCount = countMatches(compact, /(?:閿熸枻鎷|æ|æœ|æ–|ç›|å)/g);
  const gbkDecodedUtf8Count = countMatches(compact, /[鏂鍚缁浣锛銆闃鍐宸茬敓鎴愭枃浠朵笅]/g);

  if (mojibakeCount > 0) {
    return true;
  }

  if (gbkDecodedUtf8Count >= 8 && chineseCount > 0) {
    return true;
  }

  if (replacementCount >= 3) {
    return true;
  }

  if (questionCount < 8) {
    return false;
  }

  const questionRatio = questionCount / compact.length;
  if (chineseCount === 0 && questionRatio >= 0.2) {
    return true;
  }

  return chineseCount > 0 && questionCount > chineseCount * 2 && questionRatio >= 0.15;
}

async function extractPlainText(filePath) {
  return fs.readFile(filePath, "utf8");
}

async function extractOfficeZipText(filePath, prefix) {
  const script = [
    "import sys",
    "import html, re, zipfile",
    "from pathlib import Path",
    "sys.stdout.reconfigure(encoding='utf-8')",
    `p = Path(r'''${filePath}''')`,
    `prefix = ${JSON.stringify(prefix)}`,
    "parts = []",
    "with zipfile.ZipFile(p) as z:",
    "    for name in z.namelist():",
    "        if not name.startswith(prefix) or not name.endswith('.xml'):",
    "            continue",
    "        data = z.read(name).decode('utf-8', errors='ignore')",
    "        parts.append(data)",
    "joined = '\\n'.join(parts)",
    "plain = re.sub(r'<[^>]+>', ' ', joined)",
    "plain = html.unescape(plain)",
    "print(plain)",
  ].join('\n');

  const { stdout } = await execFile("python", ["-c", script], {
    windowsHide: true,
    maxBuffer: 8 * 1024 * 1024,
  });

  return String(stdout || "");
}

async function inspectDocxVisibleText(filePath) {
  const script = [
    "import sys",
    "import json",
    "from pathlib import Path",
    "from docx import Document",
    "sys.stdout.reconfigure(encoding='utf-8')",
    `p = Path(r'''${filePath}''')`,
    "doc = Document(p)",
    "paragraphs = [para.text.strip() for para in doc.paragraphs if para.text and para.text.strip()]",
    "table_text = []",
    "for table in doc.tables:",
    "    for row in table.rows:",
    "        for cell in row.cells:",
    "            text = cell.text.strip()",
    "            if text:",
    "                table_text.append(text)",
    "payload = {",
    "    'text': '\\n'.join(paragraphs + table_text),",
    "    'paragraphCount': len(paragraphs),",
    "    'tableTextCount': len(table_text),",
    "    'imageCount': len(doc.inline_shapes),",
    "}",
    "print(json.dumps(payload, ensure_ascii=False))",
  ].join('\n');

  const { stdout } = await execFile("python", ["-c", script], {
    windowsHide: true,
    maxBuffer: 8 * 1024 * 1024,
  });

  const parsed = JSON.parse(String(stdout || "{}"));
  return {
    text: String(parsed.text || ""),
    paragraphCount: Number(parsed.paragraphCount || 0),
    tableTextCount: Number(parsed.tableTextCount || 0),
    imageCount: Number(parsed.imageCount || 0),
  };
}

async function extractPdfText(filePath) {
  const script = [
    "import sys",
    "from pypdf import PdfReader",
    "from pathlib import Path",
    "sys.stdout.reconfigure(encoding='utf-8')",
    `p = Path(r'''${filePath}''')`,
    "reader = PdfReader(str(p))",
    "texts = []",
    "for page in reader.pages[:3]:",
    "    texts.append((page.extract_text() or '')[:4000])",
    "print('\\n'.join(texts))",
  ].join("\n");

  const { stdout } = await execFile("python", ["-c", script], {
    windowsHide: true,
    maxBuffer: 4 * 1024 * 1024,
  });
  return String(stdout || "");
}

async function extractCandidateText(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (TEXT_EXTENSIONS.has(ext)) {
    return extractPlainText(filePath);
  }
  if (ext === ".docx") {
    return extractOfficeZipText(filePath, "word/");
  }
  if (ext === ".pptx") {
    return extractOfficeZipText(filePath, "ppt/slides/");
  }
  if (ext === ".pdf") {
    return extractPdfText(filePath);
  }
  return "";
}

function isHealthyDocxStructure(inspection) {
  if (!inspection || typeof inspection !== "object") {
    return false;
  }
  const visibleText = String(inspection.text || "").replace(/\s+/g, "");
  return (
    inspection.paragraphCount > 0 ||
    inspection.tableTextCount > 0 ||
    inspection.imageCount > 0 ||
    visibleText.length > 0
  );
}

export async function inspectFilesForCorruption({
  filePaths = [],
  expectChinese = false,
  logger = () => {},
}) {
  if (!expectChinese) {
    return { corrupted: false, reason: "", filePath: "" };
  }

  for (const filePath of filePaths.filter(Boolean)) {
    try {
      const ext = path.extname(filePath).toLowerCase();
      if (ext === ".docx") {
        const inspection = await inspectDocxVisibleText(filePath);
        if (!isHealthyDocxStructure(inspection)) {
          return {
            corrupted: true,
            reason: "docx file could not be parsed into visible document content",
            filePath,
          };
        }

        if (inspection.text && looksCorruptedText(inspection.text)) {
          return {
            corrupted: true,
            reason: "detected corrupted placeholder characters in generated content",
            filePath,
          };
        }
        continue;
      }

      const text = await extractCandidateText(filePath);
      if (!text) {
        continue;
      }
      if (looksCorruptedText(text)) {
        return {
          corrupted: true,
          reason: "detected corrupted placeholder characters in generated content",
          filePath,
        };
      }
    } catch (error) {
      logger(`Result integrity check skipped for ${filePath}: ${String(error)}`);
    }
  }

  return { corrupted: false, reason: "", filePath: "" };
}

export function collectIntegrityProbeFiles({ taskWorkspaceDir, resultFiles = [] }) {
  const siblingTextVariants = resultFiles.flatMap((filePath) => {
    const dir = path.dirname(filePath);
    const baseName = path.basename(filePath, path.extname(filePath));
    return [
      path.join(dir, `${baseName}.json`),
      path.join(dir, `${baseName}.txt`),
      path.join(dir, `${baseName}.md`),
      path.join(dir, `${baseName}.csv`),
    ];
  });

  return [
    ...resultFiles,
    ...siblingTextVariants,
  ];
}
