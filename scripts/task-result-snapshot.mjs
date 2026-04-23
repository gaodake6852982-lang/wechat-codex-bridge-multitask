import fs from "node:fs/promises";
import path from "node:path";

const SNAPSHOT_FILE_NAME = "final-result.json";

function normalizeString(value) {
  return String(value || "").trim();
}

function normalizeFileList(files) {
  const seen = new Set();
  const output = [];

  for (const filePath of Array.isArray(files) ? files : []) {
    const normalized = normalizeString(filePath);
    if (!normalized || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    output.push(normalized);
  }

  return output;
}

export function buildTaskResultSnapshotPath(workspaceDir) {
  return path.join(workspaceDir, "runtime", SNAPSHOT_FILE_NAME);
}

export async function writeTaskResultSnapshot(workspaceDir, snapshotInput) {
  const snapshot = {
    version: 1,
    taskId: normalizeString(snapshotInput?.taskId),
    taskNumber: Number(snapshotInput?.taskNumber || 0),
    requestText: normalizeString(snapshotInput?.requestText),
    finalReplyText: String(snapshotInput?.finalReplyText || ""),
    resultFiles: normalizeFileList(snapshotInput?.resultFiles),
    status: normalizeString(snapshotInput?.status),
    summary: normalizeString(snapshotInput?.summary),
    failureReason: normalizeString(snapshotInput?.failureReason),
    updatedAt: normalizeString(snapshotInput?.updatedAt) || new Date().toISOString(),
  };

  const snapshotPath = buildTaskResultSnapshotPath(workspaceDir);
  await fs.mkdir(path.dirname(snapshotPath), { recursive: true });
  await fs.writeFile(snapshotPath, `${JSON.stringify(snapshot, null, 2)}\n`, "utf-8");
  return snapshot;
}

export async function readTaskResultSnapshot(workspaceDir) {
  try {
    const raw = await fs.readFile(buildTaskResultSnapshotPath(workspaceDir), "utf-8");
    return JSON.parse(raw);
  } catch (error) {
    if (error && typeof error === "object" && error.code === "ENOENT") {
      return null;
    }
    throw error;
  }
}
