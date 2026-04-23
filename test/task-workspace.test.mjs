import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  buildTaskId,
  buildTaskSessionKey,
  buildTaskWorkspacePath,
  ensureTaskWorkspace,
} from "../scripts/task-workspace.mjs";

test("task workspace helpers produce stable ids and directories", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "wechat-task-workspace-"));

  assert.equal(buildTaskId(2), "task-0002");
  assert.equal(buildTaskSessionKey("wx-user", 2), "wx-user::task-0002");
  assert.equal(
    buildTaskWorkspacePath(root, 2),
    path.join(root, "tasks", "task-0002"),
  );

  const workspaceDir = await ensureTaskWorkspace(root, 2);
  const stat = await fs.stat(workspaceDir);
  assert.equal(stat.isDirectory(), true);
});
