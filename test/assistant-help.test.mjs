import test from "node:test";
import assert from "node:assert/strict";

import { buildAssistantHelpReply } from "../scripts/assistant-help.mjs";

test("buildAssistantHelpReply returns a self-introduction for intro prompts", () => {
  const text = buildAssistantHelpReply("intro");
  assert.match(text, /CODEX 微信助手/);
  assert.match(text, /公文排版/);
  assert.match(text, /任务列表/);
  assert.match(text, /本地文件/);
});

test("buildAssistantHelpReply returns feature-oriented guidance for capability prompts", () => {
  const text = buildAssistantHelpReply("capabilities");
  assert.match(text, /收到 X 个 Excel 文件/);
  assert.match(text, /收到 X 个图片文件/);
  assert.match(text, /补发 N 号/);
  assert.match(text, /不会新建任务/);
});
