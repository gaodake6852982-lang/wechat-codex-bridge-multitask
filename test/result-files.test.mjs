import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  chooseResultFiles,
  createWorkspaceSnapshot,
  filterPrimaryResultFiles,
  inferPreferredResultExtensions,
} from "../scripts/result-files.mjs";

test("chooseResultFiles returns only new or modified user-facing files", async () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "wechat-results-"));
  fs.mkdirSync(path.join(workspace, "docs"), { recursive: true });
  fs.mkdirSync(path.join(workspace, "runtime"), { recursive: true });
  fs.mkdirSync(path.join(workspace, "inbox"), { recursive: true });
  fs.writeFileSync(path.join(workspace, "docs", "old.txt"), "before", "utf-8");

  const before = await createWorkspaceSnapshot(workspace);

  await new Promise((resolve) => setTimeout(resolve, 20));
  fs.writeFileSync(
    path.join(workspace, "docs", "report.docx"),
    "generated",
    "utf-8",
  );
  fs.writeFileSync(
    path.join(workspace, "docs", "old.txt"),
    "after",
    "utf-8",
  );
  fs.writeFileSync(
    path.join(workspace, "runtime", "qr-login.png"),
    "ignore",
    "utf-8",
  );
  fs.writeFileSync(
    path.join(workspace, "inbox", "3.txt"),
    "input",
    "utf-8",
  );

  const after = await createWorkspaceSnapshot(workspace);
  const result = chooseResultFiles(before, after, workspace);

  assert.deepEqual(
    result.map((item) => item.relativePath).sort(),
    ["docs/old.txt", "docs/report.docx"],
  );
});

test("chooseResultFiles keeps deliverables generated under runtime but skips internal runtime files", async () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "wechat-runtime-results-"));
  fs.mkdirSync(path.join(workspace, "runtime"), { recursive: true });

  const before = await createWorkspaceSnapshot(workspace);

  await new Promise((resolve) => setTimeout(resolve, 20));
  fs.writeFileSync(
    path.join(workspace, "runtime", "budget_report_spec.json"),
    "{}",
    "utf-8",
  );
  fs.writeFileSync(
    path.join(workspace, "runtime", "final-result.json"),
    "{}",
    "utf-8",
  );
  fs.writeFileSync(
    path.join(workspace, "runtime", "bridge.log"),
    "ignore",
    "utf-8",
  );
  fs.writeFileSync(
    path.join(workspace, "runtime", "report.docx"),
    "generated",
    "utf-8",
  );

  const after = await createWorkspaceSnapshot(workspace);
  const result = chooseResultFiles(before, after, workspace);

  assert.deepEqual(
    result.map((item) => item.relativePath),
    ["runtime/report.docx"],
  );
});

test("chooseResultFiles keeps deliverables generated under inbox but skips script artifacts", async () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "wechat-inbox-results-"));
  fs.mkdirSync(path.join(workspace, "inbox"), { recursive: true });
  fs.mkdirSync(path.join(workspace, "runtime"), { recursive: true });
  fs.writeFileSync(
    path.join(workspace, "inbox", "input.xlsx"),
    "input",
    "utf-8",
  );

  const before = await createWorkspaceSnapshot(workspace);

  await new Promise((resolve) => setTimeout(resolve, 20));
  fs.writeFileSync(
    path.join(workspace, "inbox", "report.docx"),
    "generated",
    "utf-8",
  );
  fs.writeFileSync(
    path.join(workspace, "runtime", "build_report.py"),
    "print('helper')",
    "utf-8",
  );

  const after = await createWorkspaceSnapshot(workspace);
  const result = chooseResultFiles(before, after, workspace);

  assert.deepEqual(
    result.map((item) => item.relativePath),
    ["inbox/report.docx"],
  );
});

test("filterPrimaryResultFiles prefers final deliverables over helper json files", () => {
  const files = [
    { path: "D:/x/docs/report.docx", relativePath: "docs/report.docx", mtimeMs: 3, size: 10 },
    { path: "D:/x/docs/spec.json", relativePath: "docs/spec.json", mtimeMs: 2, size: 10 },
    { path: "D:/x/docs/notes.txt", relativePath: "docs/notes.txt", mtimeMs: 1, size: 10 },
  ];

  const result = filterPrimaryResultFiles(files);

  assert.deepEqual(result.map((item) => item.relativePath), ["docs/report.docx"]);
});

test("filterPrimaryResultFiles keeps all same-priority deliverables ordered by recency", () => {
  const files = [
    { path: "D:/x/out/older.docx", relativePath: "out/older.docx", mtimeMs: 100, size: 10 },
    { path: "D:/x/out/newer.docx", relativePath: "out/newer.docx", mtimeMs: 200, size: 12 },
    { path: "D:/x/out/spec.json", relativePath: "out/spec.json", mtimeMs: 300, size: 5 },
  ];

  const result = filterPrimaryResultFiles(files);

  assert.deepEqual(result.map((item) => item.relativePath), [
    "out/newer.docx",
    "out/older.docx",
  ]);
});

test("filterPrimaryResultFiles prefers deliverables in output folders over higher-extension temporary work files", () => {
  const files = [
    {
      path: "D:/x/work/input1.docx",
      relativePath: "work/input1.docx",
      mtimeMs: 300,
      size: 10,
    },
    {
      path: "D:/x/outbox/final.pptx",
      relativePath: "outbox/final.pptx",
      mtimeMs: 200,
      size: 10,
    },
  ];

  const result = filterPrimaryResultFiles(files);

  assert.deepEqual(result.map((item) => item.relativePath), ["outbox/final.pptx"]);
});

test("inferPreferredResultExtensions detects common target formats from the request text", () => {
  assert.deepEqual(inferPreferredResultExtensions("根据这个文档做一个PPT发回给我"), [".pptx", ".ppt"]);
  assert.deepEqual(inferPreferredResultExtensions("整理成Word文档给我"), [".docx", ".doc"]);
  assert.deepEqual(inferPreferredResultExtensions("最后导出PDF"), [".pdf"]);
});

test("filterPrimaryResultFiles prefers the requested output format even when an intermediate file has a higher default priority", () => {
  const files = [
    {
      path: "D:/x/runtime/source.docx",
      relativePath: "runtime/source.docx",
      mtimeMs: 300,
      size: 10,
    },
    {
      path: "D:/x/runtime/final.pptx",
      relativePath: "runtime/final.pptx",
      mtimeMs: 200,
      size: 10,
    },
  ];

  const result = filterPrimaryResultFiles(files, {
    preferredExtensions: [".pptx", ".ppt"],
  });

  assert.deepEqual(result.map((item) => item.relativePath), ["runtime/final.pptx"]);
});
