import fs from "node:fs/promises";
import path from "node:path";

function normalizeLockData(raw) {
  if (!raw || typeof raw !== "object") {
    return null;
  }

  const pid = Number(raw.pid);
  if (!Number.isInteger(pid) || pid <= 0) {
    return null;
  }

  return {
    pid,
    createdAt: String(raw.createdAt || ""),
    workspaceDir: String(raw.workspaceDir || ""),
    entry: String(raw.entry || ""),
  };
}

export function isProcessAlive(pid) {
  const normalizedPid = Number(pid);
  if (!Number.isInteger(normalizedPid) || normalizedPid <= 0) {
    return false;
  }

  try {
    process.kill(normalizedPid, 0);
    return true;
  } catch (error) {
    if (error && typeof error === "object" && error.code === "EPERM") {
      return true;
    }
    if (error && typeof error === "object" && error.code === "ESRCH") {
      return false;
    }
    throw error;
  }
}

export async function readBridgeInstanceLock(lockPath) {
  try {
    const raw = await fs.readFile(lockPath, "utf8");
    return normalizeLockData(JSON.parse(raw));
  } catch (error) {
    if (error && typeof error === "object" && (error.code === "ENOENT" || error.name === "SyntaxError")) {
      return null;
    }
    throw error;
  }
}

export async function acquireBridgeInstanceLock(
  lockPath,
  { pid = process.pid, workspaceDir = "", entry = "run-wechat-codex.mjs" } = {},
) {
  await fs.mkdir(path.dirname(lockPath), { recursive: true });

  const lock = {
    pid,
    createdAt: new Date().toISOString(),
    workspaceDir,
    entry,
  };

  async function writeLockFile() {
    await fs.writeFile(lockPath, `${JSON.stringify(lock, null, 2)}\n`, {
      encoding: "utf8",
      flag: "wx",
    });
  }

  try {
    await writeLockFile();
    return {
      acquired: true,
      replacedStale: false,
      lock,
    };
  } catch (error) {
    if (!error || typeof error !== "object" || error.code !== "EEXIST") {
      throw error;
    }
  }

  const existing = await readBridgeInstanceLock(lockPath);
  if (existing && isProcessAlive(existing.pid)) {
    return {
      acquired: false,
      replacedStale: false,
      lock: existing,
    };
  }

  await fs.rm(lockPath, { force: true });
  await writeLockFile();
  return {
    acquired: true,
    replacedStale: Boolean(existing),
    lock,
  };
}

export async function releaseBridgeInstanceLock(lockPath, { pid = process.pid } = {}) {
  const existing = await readBridgeInstanceLock(lockPath);
  if (existing && existing.pid !== pid) {
    return false;
  }

  await fs.rm(lockPath, { force: true });
  return true;
}
