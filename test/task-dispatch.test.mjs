import test from "node:test";
import assert from "node:assert/strict";

import { resolveTaskDispatch } from "../scripts/task-dispatch.mjs";

test("resolveTaskDispatch creates a new task from a fresh request plus pending attachment", () => {
  const result = resolveTaskDispatch({
    text: "\u5e2e\u6211\u628a\u8fd9\u4e2a\u6587\u6863\u516c\u6587\u6392\u7248\u518d\u53d1\u56de\u7ed9\u6211",
    knownTaskNumbers: [],
    activeTaskNumbers: [],
    currentAttachmentPaths: [],
    pendingAttachmentContext: {
      paths: ["D:\\wechat-codex-multitask-workspace\\tasks\\task-0001\\inbox\\3.txt"],
      createdAt: 100,
    },
    now: 101,
  });

  assert.equal(result.kind, "start_task");
  assert.equal(result.command.kind, "new_task");
  assert.deepEqual(result.selectedAttachmentPaths, [
    "D:\\wechat-codex-multitask-workspace\\tasks\\task-0001\\inbox\\3.txt",
  ]);
  assert.equal(result.attachmentSelectionSource, "pending");
  assert.equal(result.nextPendingAttachmentContext, null);
});

test("resolveTaskDispatch consumes only the latest legacy pending image by default", () => {
  const result = resolveTaskDispatch({
    text: "把输入的图片里的姓名都打码",
    knownTaskNumbers: [],
    activeTaskNumbers: [],
    currentAttachmentPaths: [],
    pendingAttachmentContext: {
      paths: [
        "D:\\wechat-codex-multitask-workspace\\inbox\\a.jpg",
        "D:\\wechat-codex-multitask-workspace\\inbox\\b.jpg",
      ],
      createdAt: 100,
    },
    now: 101,
  });

  assert.equal(result.kind, "start_task");
  assert.deepEqual(result.selectedAttachmentPaths, [
    "D:\\wechat-codex-multitask-workspace\\inbox\\b.jpg",
  ]);
  assert.equal(result.attachmentSelectionSource, "pending");
  assert.deepEqual(result.nextPendingAttachmentContext, {
    paths: ["D:\\wechat-codex-multitask-workspace\\inbox\\a.jpg"],
    createdAt: 100,
    batches: [
      {
        paths: ["D:\\wechat-codex-multitask-workspace\\inbox\\a.jpg"],
        createdAt: 100,
      },
    ],
  });
});

test("resolveTaskDispatch refuses to guess when multiple active tasks exist", () => {
  const result = resolveTaskDispatch({
    text: "\u7ee7\u7eed",
    knownTaskNumbers: [1, 2],
    activeTaskNumbers: [1, 2],
    currentAttachmentPaths: [],
    pendingAttachmentContext: null,
    now: 101,
  });

  assert.deepEqual(result, {
    kind: "ambiguous_target",
  });
});

test("resolveTaskDispatch routes task clear as a global reset command", () => {
  const result = resolveTaskDispatch({
    text: "\u4efb\u52a1\u6e05\u7a7a",
    knownTaskNumbers: [1, 2],
    activeTaskNumbers: [1, 2],
    currentAttachmentPaths: [],
    pendingAttachmentContext: {
      paths: ["D:\\wechat-codex-multitask-workspace\\tasks\\task-0001\\inbox\\3.txt"],
      createdAt: 100,
    },
    now: 101,
  });

  assert.deepEqual(result, {
    kind: "clear_all",
    command: {
      kind: "clear_all",
    },
  });
});

test("resolveTaskDispatch does not start a new task for bare progress when idle", () => {
  const result = resolveTaskDispatch({
    text: "\u8fdb\u5ea6",
    knownTaskNumbers: [1, 2],
    activeTaskNumbers: [],
    currentAttachmentPaths: [],
    pendingAttachmentContext: null,
    now: 101,
  });

  assert.deepEqual(result, {
    kind: "list",
    command: {
      kind: "list",
    },
  });
});

test("resolveTaskDispatch returns empty for blank input instead of creating a task", () => {
  const result = resolveTaskDispatch({
    text: "   ",
    knownTaskNumbers: [1, 2],
    activeTaskNumbers: [],
    currentAttachmentPaths: [],
    pendingAttachmentContext: null,
    now: 101,
  });

  assert.deepEqual(result, {
    kind: "empty",
    command: {
      kind: "empty",
    },
  });
});

test("resolveTaskDispatch starts a new task for synthesis requests that mention prior task numbers", () => {
  const result = resolveTaskDispatch({
    text:
      "\u628a1\u53f7\u30012\u53f7\u30013\u53f7\u4efb\u52a1\u7684\u7ed3\u679c\u6574\u7406\u6210\u4e00\u4e2aWord\u6587\u6863\uff0c\u5728\u7f51\u4e0a\u627e\u63d2\u56fe\uff0c\u518d\u505a\u516c\u6587\u6392\u7248",
    knownTaskNumbers: [1, 2, 3, 4],
    activeTaskNumbers: [],
    currentAttachmentPaths: [],
    pendingAttachmentContext: null,
    now: 101,
  });

  assert.equal(result.kind, "start_task");
  assert.equal(result.command.kind, "new_task");
});

test("resolveTaskDispatch returns help instead of starting a task for obvious self-introduction prompts", () => {
  const result = resolveTaskDispatch({
    text: "介绍一下你自己",
    knownTaskNumbers: [1, 2],
    activeTaskNumbers: [],
    currentAttachmentPaths: [],
    pendingAttachmentContext: null,
    now: 101,
  });

  assert.deepEqual(result, {
    kind: "help",
    command: {
      kind: "help",
      topic: "intro",
    },
  });
});
