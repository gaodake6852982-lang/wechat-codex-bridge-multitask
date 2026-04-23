import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  materializeTaskResultReferences,
  resolveReferencedTaskNumbers,
} from "../scripts/task-result-reference.mjs";
import { writeTaskResultSnapshot } from "../scripts/task-result-snapshot.mjs";
import { ensureTaskWorkspace } from "../scripts/task-workspace.mjs";

test("resolveReferencedTaskNumbers detects an explicit cross-task reference", () => {
  const tasks = [
    { taskNumber: 1, status: "completed" },
    { taskNumber: 2, status: "completed" },
    { taskNumber: 3, status: "running" },
  ];

  const taskNumbers = resolveReferencedTaskNumbers({
    text: "\u628a1\u53f7\u548c2\u53f7\u4efb\u52a1\u7684\u7ed3\u679c\u6574\u7406\u6210\u4e00\u4e2aWord\u6587\u6863",
    tasks,
  });

  assert.deepEqual(taskNumbers, [1, 2]);
});

test("resolveReferencedTaskNumbers falls back to the latest two completed tasks for implicit wording", () => {
  const tasks = [
    { taskNumber: 1, status: "completed" },
    { taskNumber: 2, status: "completed" },
    { taskNumber: 3, status: "running" },
  ];

  const taskNumbers = resolveReferencedTaskNumbers({
    text: "\u628a\u4e0a\u9762\u5df2\u5b8c\u6210\u7684\u4e24\u4e2a\u4efb\u52a1\u7ed3\u679c\u6574\u7406\u6210\u4e00\u4e2aPDF",
    tasks,
  });

  assert.deepEqual(taskNumbers, [1, 2]);
});

test("resolveReferencedTaskNumbers detects explicit references to 1, 2, and 3 in a synthesis request", () => {
  const tasks = [
    { taskNumber: 1, status: "completed" },
    { taskNumber: 2, status: "completed" },
    { taskNumber: 3, status: "completed" },
    { taskNumber: 4, status: "completed" },
  ];

  const taskNumbers = resolveReferencedTaskNumbers({
    text:
      "\u628a1\u53f7\u30012\u53f7\u30013\u53f7\u4efb\u52a1\u7684\u7ed3\u679c\u6574\u7406\u6210\u4e00\u4e2aWord\u6587\u6863\uff0c\u5728\u7f51\u4e0a\u627e\u5230\u5bf9\u5e94\u63d2\u56fe\uff0c\u518d\u751f\u6210PDF",
    tasks,
  });

  assert.deepEqual(taskNumbers, [1, 2, 3]);
});

test("materializeTaskResultReferences injects prior task text and copied result files", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "wechat-task-reference-"));
  const workspace1 = await ensureTaskWorkspace(root, 1);
  const workspace2 = await ensureTaskWorkspace(root, 2);
  const workspace3 = await ensureTaskWorkspace(root, 3);

  const resultFile1 = path.join(workspace1, "shanwei-food.md");
  await fs.writeFile(resultFile1, "# Shanwei food", "utf-8");

  await writeTaskResultSnapshot(workspace1, {
    taskId: "task-0001",
    taskNumber: 1,
    requestText: "search Shanwei food",
    finalReplyText: "Shanwei food summary",
    resultFiles: [resultFile1],
    status: "completed",
    updatedAt: "2026-04-20T22:50:00.000Z",
  });

  await writeTaskResultSnapshot(workspace2, {
    taskId: "task-0002",
    taskNumber: 2,
    requestText: "search Huazhou food",
    finalReplyText: "Huazhou food summary",
    resultFiles: [],
    status: "completed",
    updatedAt: "2026-04-20T22:51:00.000Z",
  });

  const result = await materializeTaskResultReferences({
    text: "\u628a1\u53f7\u548c2\u53f7\u4efb\u52a1\u7684\u7ed3\u679c\u6574\u7406\u6210\u4e00\u4e2aWord\u6587\u6863",
    tasks: [
      { taskNumber: 1, status: "completed", workspaceDir: workspace1, requestText: "search Shanwei food" },
      { taskNumber: 2, status: "completed", workspaceDir: workspace2, requestText: "search Huazhou food" },
    ],
    taskWorkspaceDir: workspace3,
  });

  assert.deepEqual(result.taskNumbers, [1, 2]);
  assert.equal(result.blocks.length, 2);
  assert.match(result.blocks[0].text, /Shanwei food summary/);
  assert.match(result.blocks[1].text, /Huazhou food summary/);
  assert.equal(result.copiedFiles.length, 1);
  assert.match(result.blocks[0].text, /inbox\/task-references\//);

  const copiedFile = result.copiedFiles[0];
  const copiedContent = await fs.readFile(copiedFile, "utf-8");
  assert.equal(copiedContent, "# Shanwei food");
});
