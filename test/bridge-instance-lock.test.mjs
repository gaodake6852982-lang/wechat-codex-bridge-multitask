import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  acquireBridgeInstanceLock,
  isProcessAlive,
  readBridgeInstanceLock,
  releaseBridgeInstanceLock,
} from "../scripts/bridge-instance-lock.mjs";

async function withTempDir(run) {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "wechat-bridge-lock-"));
  try {
    await run(tempDir);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
}

test("bridge instance lock acquires once and blocks a second live owner", async () => {
  await withTempDir(async (tempDir) => {
    const lockPath = path.join(tempDir, "bridge-instance.lock.json");

    const first = await acquireBridgeInstanceLock(lockPath, {
      pid: process.pid,
      workspaceDir: "D:\\wechat-codex-multitask-workspace",
    });
    assert.equal(first.acquired, true);

    const second = await acquireBridgeInstanceLock(lockPath, {
      pid: process.pid + 1,
      workspaceDir: "D:\\wechat-codex-multitask-workspace",
    });
    assert.equal(second.acquired, false);
    assert.equal(second.lock.pid, process.pid);

    const stored = await readBridgeInstanceLock(lockPath);
    assert.equal(stored.pid, process.pid);
  });
});

test("bridge instance lock replaces stale owners and can be released by current owner", async () => {
  await withTempDir(async (tempDir) => {
    const lockPath = path.join(tempDir, "bridge-instance.lock.json");

    await fs.writeFile(
      lockPath,
      `${JSON.stringify({
        pid: 999999,
        createdAt: "2026-04-23T00:00:00.000Z",
        workspaceDir: "D:\\wechat-codex-multitask-workspace",
        entry: "run-wechat-codex.mjs",
      }, null, 2)}\n`,
      "utf8",
    );

    const acquired = await acquireBridgeInstanceLock(lockPath, {
      pid: process.pid,
      workspaceDir: "D:\\wechat-codex-multitask-workspace",
    });
    assert.equal(acquired.acquired, true);
    assert.equal(acquired.replacedStale, true);

    assert.equal(await releaseBridgeInstanceLock(lockPath, { pid: process.pid + 1 }), false);
    assert.equal(await releaseBridgeInstanceLock(lockPath, { pid: process.pid }), true);
    assert.equal(await readBridgeInstanceLock(lockPath), null);
  });
});

test("isProcessAlive recognizes the current process and rejects invalid pids", () => {
  assert.equal(isProcessAlive(process.pid), true);
  assert.equal(isProcessAlive(0), false);
  assert.equal(isProcessAlive(-1), false);
});
