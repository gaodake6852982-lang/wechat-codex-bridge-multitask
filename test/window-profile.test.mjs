import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  buildBridgeWindowTitle,
  loadWindowProfile,
  normalizeWindowLabel,
  saveWindowProfile,
} from "../scripts/window-profile.mjs";

test("normalizeWindowLabel trims and collapses whitespace", () => {
  assert.equal(normalizeWindowLabel("  我的  助手   A  "), "我的 助手 A");
});

test("saveWindowProfile and loadWindowProfile persist the chosen label", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "wechat-window-profile-"));
  const profilePath = path.join(dir, "window-profile.json");

  await saveWindowProfile(profilePath, {
    label: "测试窗口",
    botId: "bot-1",
    updatedAt: "2026-04-21 12:00:00",
  });

  const loaded = await loadWindowProfile(profilePath);
  assert.deepEqual(loaded, {
    label: "测试窗口",
    botId: "bot-1",
    updatedAt: "2026-04-21 12:00:00",
  });
});

test("buildBridgeWindowTitle places the custom label before the timestamp", () => {
  assert.equal(
    buildBridgeWindowTitle({
      label: "测试窗口",
      botId: "fb8b707be2eb@im.bot",
      startedAt: "2026-04-21 12:30:00",
      isQrLogin: true,
    }),
    "WeChat MultiTask Bridge | QR | 测试窗口 | Bot: fb8b707be2eb@im.bot | 2026-04-21 12:30:00",
  );
});

