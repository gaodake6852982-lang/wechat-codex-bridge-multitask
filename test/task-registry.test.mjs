import test from "node:test";
import assert from "node:assert/strict";

import {
  createEmptyTaskStore,
  ensureChatRecord,
  createTaskRecord,
  reopenTaskRecord,
  clearCompletedTaskRecords,
  listActiveTasks,
  listResendableTasks,
  markInterruptedTasksFailed,
  markTaskRunning,
  recordTaskProgress,
  markTaskCompleted,
  resetChatTasks,
} from "../scripts/task-registry.mjs";

test("createTaskRecord allocates a new task number and stores synthetic session metadata", () => {
  const store = createEmptyTaskStore();
  const chat = ensureChatRecord(store, "wx-user");

  const task = createTaskRecord(chat, {
    requestText: "research Shanwei food",
    sessionKey: "wx-user::task-0001",
    taskId: "task-0001",
    workspaceDir: "D:\\wechat-codex-multitask-workspace\\tasks\\task-0001",
    now: "2026-04-20T22:40:00.000Z",
  });

  assert.equal(task.taskNumber, 1);
  assert.equal(task.status, "queued");
  assert.equal(chat.nextTaskNumber, 2);
  assert.equal(listActiveTasks(chat).length, 1);
});

test("ensureChatRecord initializes and backfills latest reply context metadata", () => {
  const store = createEmptyTaskStore();
  const freshChat = ensureChatRecord(store, "wx-user");
  assert.equal(freshChat.latestContextToken, "");
  assert.equal(freshChat.latestSessionId, "");

  store.chats["wx-legacy"] = {
    nextTaskNumber: 3,
    progressMode: "concise",
    pendingAttachmentContext: null,
    pendingLocalFileSelection: null,
    tasks: {},
  };

  const legacyChat = ensureChatRecord(store, "wx-legacy");
  assert.equal(legacyChat.latestContextToken, "");
  assert.equal(legacyChat.latestSessionId, "");
});

test("reopenTaskRecord reuses the same terminal task number and workspace", () => {
  const store = createEmptyTaskStore();
  const chat = ensureChatRecord(store, "wx-user");
  const task = createTaskRecord(chat, {
    requestText: "old task",
    sessionKey: "wx-user::task-0001",
    taskId: "task-0001",
    workspaceDir: "D:\\wechat-codex-multitask-workspace\\tasks\\task-0001",
    now: "2026-04-20T22:40:00.000Z",
  });
  task.status = "completed";
  task.pendingDelivery = {
    files: ["D:\\wechat-codex-multitask-workspace\\tasks\\task-0001\\result.docx"],
    summary: "ready to resend",
    updatedAt: "2026-04-20T22:45:00.000Z",
  };
  task.resultFiles = ["D:\\wechat-codex-multitask-workspace\\tasks\\task-0001\\result.docx"];
  task.latestStage = "completed";
  task.latestProgressText = "done";

  const reopened = reopenTaskRecord(chat, 1, {
    requestText: "continue task 1 with another paragraph",
    now: "2026-04-20T22:50:00.000Z",
  });

  assert.equal(reopened.taskNumber, 1);
  assert.equal(
    reopened.workspaceDir,
    "D:\\wechat-codex-multitask-workspace\\tasks\\task-0001",
  );
  assert.equal(reopened.status, "queued");
  assert.equal(reopened.pendingDelivery, null);
  assert.deepEqual(reopened.resultFiles, []);
  assert.equal(reopened.latestStage, "");
  assert.equal(reopened.latestProgressText, "");
});

test("markInterruptedTasksFailed converts running and delivering tasks on startup", () => {
  const store = createEmptyTaskStore();
  const chat = ensureChatRecord(store, "wx-user");
  createTaskRecord(chat, {
    requestText: "task 1",
    sessionKey: "wx-user::task-0001",
    taskId: "task-0001",
    workspaceDir: "D:\\wechat-codex-multitask-workspace\\tasks\\task-0001",
    now: "2026-04-20T22:40:00.000Z",
  }).status = "running";
  createTaskRecord(chat, {
    requestText: "task 2",
    sessionKey: "wx-user::task-0002",
    taskId: "task-0002",
    workspaceDir: "D:\\wechat-codex-multitask-workspace\\tasks\\task-0002",
    now: "2026-04-20T22:41:00.000Z",
  }).status = "delivering";

  const changed = markInterruptedTasksFailed(store, {
    now: "2026-04-20T23:00:00.000Z",
    reason: "bridge restarted before task completion",
  });

  assert.equal(changed, true);
  assert.equal(chat.tasks["1"].status, "failed");
  assert.equal(chat.tasks["2"].status, "failed");
  assert.equal(listResendableTasks(chat).length, 0);
});

test("clearCompletedTaskRecords only removes finished tasks without pending delivery", () => {
  const store = createEmptyTaskStore();
  const chat = ensureChatRecord(store, "wx-user");

  createTaskRecord(chat, {
    requestText: "completed task",
    sessionKey: "wx-user::task-0001",
    taskId: "task-0001",
    workspaceDir: "D:\\wechat-codex-multitask-workspace\\tasks\\task-0001",
    now: "2026-04-20T22:40:00.000Z",
  }).status = "completed";

  const resendable = createTaskRecord(chat, {
    requestText: "failed but resendable",
    sessionKey: "wx-user::task-0002",
    taskId: "task-0002",
    workspaceDir: "D:\\wechat-codex-multitask-workspace\\tasks\\task-0002",
    now: "2026-04-20T22:41:00.000Z",
  });
  resendable.status = "failed";
  resendable.pendingDelivery = {
    files: ["D:\\wechat-codex-multitask-workspace\\tasks\\task-0002\\result.pdf"],
    summary: "retry later",
    updatedAt: "2026-04-20T22:42:00.000Z",
  };

  createTaskRecord(chat, {
    requestText: "active task",
    sessionKey: "wx-user::task-0003",
    taskId: "task-0003",
    workspaceDir: "D:\\wechat-codex-multitask-workspace\\tasks\\task-0003",
    now: "2026-04-20T22:43:00.000Z",
  }).status = "running";

  const removedTaskNumbers = clearCompletedTaskRecords(chat);

  assert.deepEqual(removedTaskNumbers, [1]);
  assert.equal(chat.tasks["1"], undefined);
  assert.notEqual(chat.tasks["2"], undefined);
  assert.notEqual(chat.tasks["3"], undefined);
});

test("task registry helpers persist live running and completed state updates", () => {
  const store = createEmptyTaskStore();
  const chat = ensureChatRecord(store, "wx-user");
  const task = createTaskRecord(chat, {
    requestText: "combine previous task results",
    sessionKey: "wx-user::task-0001",
    taskId: "task-0001",
    workspaceDir: "D:\\wechat-codex-multitask-workspace\\tasks\\task-0001",
    now: "2026-04-20T22:40:00.000Z",
  });

  markTaskRunning(task, { now: "2026-04-20T22:41:00.000Z" });
  recordTaskProgress(task, {
    stage: "researching",
    progressText: "task 1 is collecting source material",
    now: "2026-04-20T22:42:00.000Z",
  });
  markTaskCompleted(task, {
    resultFiles: ["D:\\wechat-codex-multitask-workspace\\tasks\\task-0001\\result.docx"],
    latestProgressText: "task 1 completed and returned a file",
    now: "2026-04-20T22:43:00.000Z",
  });

  assert.equal(task.status, "completed");
  assert.equal(task.latestStage, "completed");
  assert.equal(task.latestProgressText, "task 1 completed and returned a file");
  assert.deepEqual(task.resultFiles, [
    "D:\\wechat-codex-multitask-workspace\\tasks\\task-0001\\result.docx",
  ]);
  assert.equal(task.updatedAt, "2026-04-20T22:43:00.000Z");
});

test("resetChatTasks clears all tasks and resets numbering to 1", () => {
  const store = createEmptyTaskStore();
  const chat = ensureChatRecord(store, "wx-user");
  chat.latestContextToken = "ctx-latest";
  chat.latestSessionId = "session-latest";
  chat.pendingAttachmentContext = {
    paths: ["D:\\wechat-codex-multitask-workspace\\tasks\\task-0002\\inbox\\3.txt"],
    createdAt: 123,
  };

  const task1 = createTaskRecord(chat, {
    requestText: "task 1",
    sessionKey: "wx-user::task-0001",
    taskId: "task-0001",
    workspaceDir: "D:\\wechat-codex-multitask-workspace\\tasks\\task-0001",
    now: "2026-04-20T22:40:00.000Z",
  });
  const task2 = createTaskRecord(chat, {
    requestText: "task 2",
    sessionKey: "wx-user::task-0002",
    taskId: "task-0002",
    workspaceDir: "D:\\wechat-codex-multitask-workspace\\tasks\\task-0002",
    now: "2026-04-20T22:41:00.000Z",
  });
  task2.pendingDelivery = {
    files: ["D:\\wechat-codex-multitask-workspace\\tasks\\task-0002\\result.pdf"],
    summary: "retry later",
    updatedAt: "2026-04-20T22:42:00.000Z",
  };

  const reset = resetChatTasks(chat);

  assert.deepEqual(reset.taskNumbers, [1, 2]);
  assert.deepEqual(reset.sessionKeys, [task1.sessionKey, task2.sessionKey]);
  assert.deepEqual(reset.workspaceDirs, [task1.workspaceDir, task2.workspaceDir]);
  assert.deepEqual(chat.tasks, {});
  assert.equal(chat.nextTaskNumber, 1);
  assert.equal(chat.latestContextToken, "ctx-latest");
  assert.equal(chat.latestSessionId, "session-latest");
  assert.equal(chat.pendingAttachmentContext, null);

  const newTask = createTaskRecord(chat, {
    requestText: "new task after reset",
    sessionKey: "wx-user::task-0001",
    taskId: "task-0001",
    workspaceDir: "D:\\wechat-codex-multitask-workspace\\tasks\\task-0001",
    now: "2026-04-20T22:50:00.000Z",
  });

  assert.equal(newTask.taskNumber, 1);
});
