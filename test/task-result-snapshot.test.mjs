import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  buildTaskResultSnapshotPath,
  readTaskResultSnapshot,
  writeTaskResultSnapshot,
} from "../scripts/task-result-snapshot.mjs";
import { ensureTaskWorkspace } from "../scripts/task-workspace.mjs";

test("writeTaskResultSnapshot persists the final reply and result file metadata", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "wechat-task-snapshot-"));
  const workspaceDir = await ensureTaskWorkspace(root, 1);
  const outputPath = path.join(workspaceDir, "result.docx");
  await fs.writeFile(outputPath, "docx placeholder", "utf-8");

  await writeTaskResultSnapshot(workspaceDir, {
    taskId: "task-0001",
    taskNumber: 1,
    requestText: "search Shanwei food",
    finalReplyText: "Shanwei has several representative dishes.",
    resultFiles: [outputPath],
    status: "completed",
    updatedAt: "2026-04-20T22:43:00.000Z",
  });

  const snapshot = await readTaskResultSnapshot(workspaceDir);

  assert.equal(snapshot.taskId, "task-0001");
  assert.equal(snapshot.taskNumber, 1);
  assert.equal(snapshot.requestText, "search Shanwei food");
  assert.equal(snapshot.finalReplyText, "Shanwei has several representative dishes.");
  assert.deepEqual(snapshot.resultFiles, [outputPath]);
  assert.equal(snapshot.status, "completed");
  assert.equal(snapshot.updatedAt, "2026-04-20T22:43:00.000Z");
});

test("readTaskResultSnapshot returns null when no snapshot exists yet", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "wechat-task-snapshot-"));
  const workspaceDir = await ensureTaskWorkspace(root, 2);

  const snapshot = await readTaskResultSnapshot(workspaceDir);

  assert.equal(snapshot, null);
  assert.equal(
    buildTaskResultSnapshotPath(workspaceDir),
    path.join(workspaceDir, "runtime", "final-result.json"),
  );
});
