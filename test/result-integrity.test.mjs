import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import os from "node:os";
import fs from "node:fs/promises";
import { spawnSync } from "node:child_process";

import {
  collectIntegrityProbeFiles,
  inspectFilesForCorruption,
  looksCorruptedText,
} from "../scripts/result-integrity.mjs";

test("looksCorruptedText flags repeated placeholder corruption", () => {
  const corrupted = "这是一次失败的中间结果：" + "?".repeat(24) + " 正文继续 " + "?".repeat(24);
  assert.equal(looksCorruptedText(corrupted), true);
});

test("looksCorruptedText flags common mojibake fragments", () => {
  const corrupted = "缁撴灉宸茬敓鎴愶紝浣嗘槸杩欎釜鏂囨。宸茬粡鍙樻垚涔辩爜锛岄渶瑕佹嫤鎴洖浼犮";
  assert.equal(looksCorruptedText(corrupted), true);
});

test("looksCorruptedText keeps normal Chinese and English text", () => {
  const chinese = "这是正常的中文公文内容，用于测试乱码检测不要误伤，正文包括情况、分析、建议和结语几部分。";
  const english = "This is a normal English report body used to verify that integrity checks do not block healthy output files.";
  assert.equal(looksCorruptedText(chinese), false);
  assert.equal(looksCorruptedText(english), false);
});

test("collectIntegrityProbeFiles includes sibling manifest candidates for result files", () => {
  const result = collectIntegrityProbeFiles({
    taskWorkspaceDir: "D:\\wechat-codex-multitask-workspace\\tasks\\task-0001",
    resultFiles: ["D:\\wechat-codex-multitask-workspace\\tasks\\task-0001\\runtime\\report.pdf"],
  });

  assert.ok(result.includes("D:\\wechat-codex-multitask-workspace\\tasks\\task-0001\\runtime\\report.json"));
  assert.ok(result.includes("D:\\wechat-codex-multitask-workspace\\tasks\\task-0001\\runtime\\report.txt"));
  assert.ok(!result.includes(path.join("D:\\wechat-codex-multitask-workspace\\tasks\\task-0001", "runtime", "final-result.json")));
});

test("inspectFilesForCorruption does not misclassify healthy image-rich docx files", async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "wechat-docx-integrity-"));
  const docxPath = path.join(tempDir, "healthy-with-image.docx");
  const imagePath = path.join(tempDir, "tiny.png");

  try {
    const pngBase64 =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl9lWQAAAAASUVORK5CYII=";
    await fs.writeFile(imagePath, Buffer.from(pngBase64, "base64"));

    const script = [
      "from docx import Document",
      "from docx.shared import Cm",
      "doc = Document()",
      "doc.add_paragraph('\\u5173\\u4e8e\\u300a\\u82cf\\u683c\\u62c9\\u5e95\\u7684\\u7533\\u8fa9\\u300b\\u7684\\u4e66\\u8bc4')",
      "doc.add_paragraph('\\u6709\\u5173\\u8bfb\\u8005\\uff1a')",
      "doc.add_paragraph('\\u73b0\\u5c06\\u9605\\u8bfb\\u8bc4\\u4ef7\\u6574\\u7406\\u5982\\u4e0b\\uff0c\\u4f9b\\u53c2\\u8003\\u3002')",
      "doc.add_picture(r'" + imagePath.replace(/\\/g, "\\\\") + "', width=Cm(3))",
      "doc.add_paragraph('\\u4e00\\u3001\\u603b\\u4f53\\u8bc4\\u4ef7')",
      "doc.add_paragraph('\\u8fd9\\u662f\\u4e00\\u4efd\\u6b63\\u5e38\\u7684\\u4e2d\\u6587\\u6587\\u6863\\uff0c\\u5305\\u542b\\u63d2\\u56fe\\u4e0e\\u6b63\\u6587\\uff0c\\u4e0d\\u5e94\\u88ab\\u8bef\\u5224\\u4e3a\\u4e71\\u7801\\u635f\\u574f\\u3002')",
      "doc.save(r'" + docxPath.replace(/\\/g, "\\\\") + "')",
    ].join("\n");

    const run = spawnSync("python", ["-c", script], {
      encoding: "utf8",
      windowsHide: true,
    });
    assert.equal(run.status, 0, run.stderr || run.stdout);

    const result = await inspectFilesForCorruption({
      filePaths: [docxPath],
      expectChinese: true,
    });

    assert.deepEqual(result, {
      corrupted: false,
      reason: "",
      filePath: "",
    });
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});
