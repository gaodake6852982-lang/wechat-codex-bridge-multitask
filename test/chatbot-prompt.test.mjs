import test from "node:test";
import assert from "node:assert/strict";

import { augmentPromptBlocks } from "../scripts/chatbot-prompt.mjs";

test("augmentPromptBlocks prepends a concise chatbot instruction", () => {
  const blocks = [{ type: "text", text: "\u4f60\u597d" }];

  const result = augmentPromptBlocks(blocks);

  assert.equal(result.length, 2);
  assert.equal(result[1].text, "\u4f60\u597d");
  assert.match(result[0].text, /\u81ea\u7136/);
  assert.match(result[0].text, /skill/i);
  assert.match(result[0].text, /\u6587\u4ef6|\u9644\u4ef6/);
  assert.match(
    result[0].text,
    /\u4f18\u5148\u590d\u7528|\u73b0\u6210\u811a\u672c|\u4e0d\u8981\u91cd\u590d\u5b9e\u73b0/,
  );
  assert.match(result[0].text, /\u8fdb\u5ea6|\u6846\u67b6|\u6865\u63a5\u5c42/);
  assert.match(result[0].text, /\u6700\u7ec8\u56de\u590d.*\u4e0d\u8981.*\u56de\u653e|\u4e0d\u8981.*\u590d\u8ff0.*\u8fc7\u7a0b/);
  assert.match(result[0].text, /UTF-8|utf-8/i);
  assert.match(result[0].text, /json|txt|md/i);
  assert.match(result[0].text, /\?/);
  assert.doesNotMatch(result[0].text, /tool/i);
});
