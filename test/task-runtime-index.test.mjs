import test from "node:test";
import assert from "node:assert/strict";

import {
  createTaskRuntimeIndex,
  rememberTaskRuntime,
  resolveTaskRuntime,
  updateTaskRuntimeReplyMeta,
  clearTaskRuntime,
} from "../scripts/task-runtime-index.mjs";

test("task runtime index maps synthetic session keys back to WeChat users and workspaces", () => {
  const index = createTaskRuntimeIndex();

  rememberTaskRuntime(index, {
    sessionKey: "wx-user::task-0002",
    userId: "wx-user",
    taskNumber: 2,
    workspaceDir: "D:\\wechat-codex-multitask-workspace\\tasks\\task-0002",
    contextToken: "ctx-1",
    sessionId: "",
  });

  updateTaskRuntimeReplyMeta(index, "wx-user::task-0002", {
    contextToken: "ctx-2",
    sessionId: "session-9",
  });

  assert.deepEqual(resolveTaskRuntime(index, "wx-user::task-0002"), {
    sessionKey: "wx-user::task-0002",
    userId: "wx-user",
    taskNumber: 2,
    workspaceDir: "D:\\wechat-codex-multitask-workspace\\tasks\\task-0002",
    contextToken: "ctx-2",
    sessionId: "session-9",
  });

  clearTaskRuntime(index, "wx-user::task-0002");
  assert.equal(resolveTaskRuntime(index, "wx-user::task-0002"), null);
});
