import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

const GONGWEN_GENERATOR_PATH =
  "C:/Users/Admin/.codex/skills/gongwen-paiban/scripts/generate_official_doc.py";

function runPythonJson(script, payload, { cwd = process.cwd(), timeoutMs = 120000 } = {}) {
  return new Promise((resolve) => {
    const child = spawn("python", ["-c", script], {
      cwd,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    let settled = false;

    const finish = (result) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    const timer = setTimeout(() => {
      child.kill();
      finish({
        ok: false,
        error: `timeout after ${timeoutMs}ms`,
        stdout,
        stderr,
      });
    }, timeoutMs);

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", (error) => {
      finish({
        ok: false,
        error: String(error),
        stdout,
        stderr,
      });
    });
    child.on("close", (code) => {
      let parsed = null;
      try {
        parsed = JSON.parse(stdout || "{}");
      } catch {
        parsed = null;
      }
      finish({
        ok: code === 0 && Boolean(parsed),
        code,
        parsed,
        stdout,
        stderr,
      });
    });

    child.stdin.write(JSON.stringify(payload), "utf8");
    child.stdin.end();
  });
}

const PYTHON_REPAIR_SCRIPT = `
import json
import re
import sys
import zipfile
from html import unescape
from pathlib import Path

MOJIBAKE_RE = re.compile(r"(?:闂佽法鍠愰弸濠氬箯|杩欐|銆婅|鈥滄|鍏)")
GBK_UTF8_RE = re.compile(r"[闁哄倿宕ョ紓浣规媴闁挎盯濡撮梻鍐礃鐎规瓕灏欓弫鎾诲箣閹邦厽鐎ù鐘虫构缁楀尳]")

def count_matches(text, pattern):
    return len(pattern.findall(text))

def looks_corrupted(text):
    source = str(text or "")
    compact = re.sub(r"\\s+", "", source)
    if len(compact) < 24:
        return False

    question_count = compact.count("?")
    replacement_count = len(re.findall(r"(?:锟|�)", compact))
    chinese_count = len(re.findall(r"[\\u3400-\\u9fff]", compact))
    mojibake_count = count_matches(compact, MOJIBAKE_RE)
    gbk_decoded_utf8_count = count_matches(compact, GBK_UTF8_RE)

    if mojibake_count > 0:
        return True
    if gbk_decoded_utf8_count >= 8 and chinese_count > 0:
        return True
    if replacement_count >= 3:
        return True
    if question_count < 8:
        return False

    question_ratio = question_count / max(len(compact), 1)
    if chinese_count == 0 and question_ratio >= 0.2:
        return True
    return chinese_count > 0 and question_count > chinese_count * 2 and question_ratio >= 0.15

def score_text(text):
    source = str(text or "")
    compact = re.sub(r"\\s+", "", source)
    chinese_count = len(re.findall(r"[\\u3400-\\u9fff]", compact))
    question_count = compact.count("?")
    mojibake_count = count_matches(compact, MOJIBAKE_RE)
    gbk_decoded_utf8_count = count_matches(compact, GBK_UTF8_RE)
    replacement_count = len(re.findall(r"(?:锟|�)", compact))
    return (
        chinese_count * 4
        - question_count * 3
        - mojibake_count * 30
        - gbk_decoded_utf8_count * 12
        - replacement_count * 20
    )

def try_roundtrip(text, source_encoding):
    try:
        return text.encode(source_encoding, errors="ignore").decode("utf-8", errors="ignore")
    except Exception:
        return text

def candidate_repairs(text):
    current = str(text or "")
    seen = {current}
    variants = [current]
    for _ in range(2):
        next_variants = []
        for variant in list(variants):
            for enc in ("gb18030", "gbk", "cp936", "latin1", "cp1252"):
                repaired = try_roundtrip(variant, enc)
                if repaired and repaired not in seen:
                    seen.add(repaired)
                    next_variants.append(repaired)
        variants.extend(next_variants)
    return variants

def choose_best_text(text):
    variants = candidate_repairs(text)
    best = text
    best_score = score_text(text)
    for variant in variants:
        score = score_text(variant)
        if score > best_score:
            best = variant
            best_score = score
    return best, best != text

def repair_plain_file(file_path):
    raw = file_path.read_text(encoding="utf-8", errors="ignore")
    fixed, changed = choose_best_text(raw)
    if not changed or looks_corrupted(fixed):
        return None
    repaired_path = file_path.with_name(f"{file_path.stem}-repaired{file_path.suffix}")
    repaired_path.write_text(fixed, encoding="utf-8")
    return repaired_path

def repair_zip_office_file(file_path):
    repaired_path = file_path.with_name(f"{file_path.stem}-repaired{file_path.suffix}")
    changed_any = False
    with zipfile.ZipFile(file_path, "r") as src, zipfile.ZipFile(repaired_path, "w") as dst:
        for info in src.infolist():
            data = src.read(info.filename)
            if info.filename.endswith(".xml"):
                text = data.decode("utf-8", errors="ignore")
                fixed, changed = choose_best_text(text)
                if changed:
                    changed_any = True
                    data = fixed.encode("utf-8")
            dst.writestr(info, data)
    if not changed_any:
        try:
            repaired_path.unlink()
        except FileNotFoundError:
            pass
        return None
    return repaired_path

def inspect_file(file_path):
    suffix = file_path.suffix.lower()
    if suffix in {".txt", ".md", ".json", ".csv", ".log"}:
        return file_path.read_text(encoding="utf-8", errors="ignore")
    if suffix in {".docx", ".pptx"}:
        parts = []
        with zipfile.ZipFile(file_path, "r") as archive:
            for name in archive.namelist():
                if not name.endswith(".xml"):
                    continue
                if suffix == ".docx" and not name.startswith("word/"):
                    continue
                if suffix == ".pptx" and not name.startswith("ppt/slides/"):
                    continue
                parts.append(archive.read(name).decode("utf-8", errors="ignore"))
        return unescape(re.sub(r"<[^>]+>", " ", "\\n".join(parts)))
    return ""

def attempt_repair(file_path):
    suffix = file_path.suffix.lower()
    if suffix in {".txt", ".md", ".json", ".csv", ".log"}:
        return repair_plain_file(file_path)
    if suffix in {".docx", ".pptx"}:
        return repair_zip_office_file(file_path)
    return None

def main():
    payload = json.load(sys.stdin)
    repaired_files = []
    attempts = []
    for file_name in payload.get("filePaths", []):
        file_path = Path(file_name)
        if not file_path.exists():
            attempts.append({"filePath": str(file_path), "status": "missing"})
            continue
        before_text = inspect_file(file_path)
        before_corrupted = looks_corrupted(before_text) if before_text else False
        if not before_corrupted:
            attempts.append({"filePath": str(file_path), "status": "clean"})
            continue
        repaired_path = attempt_repair(file_path)
        if not repaired_path or not repaired_path.exists():
            attempts.append({"filePath": str(file_path), "status": "unrepaired"})
            continue
        after_text = inspect_file(repaired_path)
        after_corrupted = looks_corrupted(after_text) if after_text else False
        if after_corrupted:
            attempts.append({"filePath": str(file_path), "status": "repair_failed_validation"})
            continue
        repaired_files.append(str(repaired_path))
        attempts.append({
            "filePath": str(file_path),
            "status": "repaired",
            "repairedPath": str(repaired_path),
        })
    print(json.dumps({"repairedFiles": repaired_files, "attempts": attempts}, ensure_ascii=False))

main()
`;

async function regenerateDocxFromNearbySpec(filePath, workspaceDir, logger = () => {}) {
  if (path.extname(filePath).toLowerCase() !== ".docx") {
    return "";
  }

  const dir = path.dirname(filePath);
  const specCandidates = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.json$/i.test(entry.name) && /spec/i.test(entry.name))
    .map((entry) => path.join(dir, entry.name));

  if (specCandidates.length === 0 || !fs.existsSync(GONGWEN_GENERATOR_PATH)) {
    return "";
  }

  const repairedPath = path.join(
    dir,
    `${path.basename(filePath, path.extname(filePath))}-repaired${path.extname(filePath)}`,
  );

  for (const specPath of specCandidates) {
    const result = await new Promise((resolve) => {
      const child = spawn(
        "python",
        [GONGWEN_GENERATOR_PATH, "--spec", specPath, "--output", repairedPath],
        {
          cwd: workspaceDir,
          windowsHide: true,
          stdio: ["ignore", "pipe", "pipe"],
        },
      );
      let stderr = "";
      child.stderr.on("data", (chunk) => {
        stderr += chunk.toString("utf8");
      });
      child.on("error", (error) => resolve({ ok: false, error: String(error) }));
      child.on("close", (code) => resolve({ ok: code === 0, error: stderr }));
    });

    if (result.ok && fs.existsSync(repairedPath)) {
      logger(`Regenerated docx from nearby spec: ${specPath}`);
      return repairedPath;
    }
  }

  return "";
}

export async function attemptAutoRepair({
  filePaths = [],
  workspaceDir = process.cwd(),
  logger = () => {},
}) {
  const existingFiles = (Array.isArray(filePaths) ? filePaths : []).filter(
    (filePath, index, array) => filePath && array.indexOf(filePath) === index && fs.existsSync(filePath),
  );

  if (existingFiles.length === 0) {
    return {
      repaired: false,
      repairedFiles: [],
      summary: "",
      attempts: [],
    };
  }

  const result = await runPythonJson(
    PYTHON_REPAIR_SCRIPT,
    { filePaths: existingFiles },
    { cwd: workspaceDir, timeoutMs: 120000 },
  );

  if (!result.ok || !result.parsed) {
    logger(`Auto repair failed: ${result.error || result.stderr || "unknown error"}`);
    return {
      repaired: false,
      repairedFiles: [],
      summary: "",
      attempts: [],
      error: result.error || result.stderr || "",
    };
  }

  const repairedFiles = Array.isArray(result.parsed.repairedFiles)
    ? result.parsed.repairedFiles.filter((filePath) => filePath && fs.existsSync(filePath))
    : [];
  const attempts = Array.isArray(result.parsed.attempts) ? result.parsed.attempts : [];

  if (repairedFiles.length === 0) {
    for (const filePath of existingFiles) {
      const regeneratedPath = await regenerateDocxFromNearbySpec(filePath, workspaceDir, logger);
      if (regeneratedPath) {
        repairedFiles.push(regeneratedPath);
        attempts.push({
          filePath,
          status: "regenerated_from_spec",
          repairedPath: regeneratedPath,
        });
      }
    }
  }

  if (repairedFiles.length === 0) {
    return {
      repaired: false,
      repairedFiles: [],
      summary: "",
      attempts,
    };
  }

  return {
    repaired: true,
    repairedFiles,
    summary: `Auto-repair succeeded; returning repaired file(s): ${repairedFiles
      .map((filePath) => path.basename(filePath))
      .join(", ")}`,
    attempts,
  };
}
