import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { generateQrArtifacts } from "../scripts/render-qr.mjs";

test("generateQrArtifacts creates a PNG file and terminal output", async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "wechat-codex-qr-"));

  const result = await generateQrArtifacts("https://example.com/login", tempDir);

  assert.ok(result.terminalQr.includes("\n"));
  assert.equal(result.pngPath, path.join(tempDir, "qr-login.png"));
  assert.ok(fs.existsSync(result.pngPath));
  assert.ok(fs.statSync(result.pngPath).size > 0);
});
