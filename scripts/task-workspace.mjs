import fs from "node:fs/promises";
import path from "node:path";

export function buildTaskId(taskNumber) {
  return `task-${String(taskNumber).padStart(4, "0")}`;
}

export function buildTaskSessionKey(userId, taskNumber) {
  return `${userId}::${buildTaskId(taskNumber)}`;
}

export function buildTaskWorkspacePath(workspaceRoot, taskNumber) {
  return path.join(workspaceRoot, "tasks", buildTaskId(taskNumber));
}

export async function ensureTaskWorkspace(workspaceRoot, taskNumber) {
  const taskDir = buildTaskWorkspacePath(workspaceRoot, taskNumber);
  await fs.mkdir(taskDir, { recursive: true });
  await fs.mkdir(path.join(taskDir, "inbox"), { recursive: true });
  await fs.mkdir(path.join(taskDir, "runtime"), { recursive: true });
  return taskDir;
}
