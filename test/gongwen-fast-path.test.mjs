import test from "node:test";
import assert from "node:assert/strict";

import {
  buildGongwenSpecFromText,
  detectGongwenFastPath,
} from "../scripts/gongwen-fast-path.mjs";

test("detectGongwenFastPath requires gongwen intent and a recent local attachment", () => {
  assert.equal(
    detectGongwenFastPath({
      userText: "\u5e2e\u6211\u628a\u8fd9\u4e2a\u6587\u6863\u516c\u6587\u6392\u7248\uff0c\u518d\u53d1\u56de\u7ed9\u6211",
      attachmentPaths: ["D:\\wechat-codex-workspace\\inbox\\a.txt"],
    }),
    true,
  );

  assert.equal(
    detectGongwenFastPath({
      userText: "\u4ecb\u7ecd\u4e00\u4e0b\u4f60\u81ea\u5df1",
      attachmentPaths: ["D:\\wechat-codex-workspace\\inbox\\a.txt"],
    }),
    false,
  );

  assert.equal(
    detectGongwenFastPath({
      userText: "\u5e2e\u6211\u6309\u516c\u6587\u683c\u5f0f\u6392\u7248",
      attachmentPaths: [],
    }),
    false,
  );
});

test("buildGongwenSpecFromText turns outline text into structured official-document blocks", () => {
  const spec = buildGongwenSpecFromText({
    sourceName: "\u6d4b\u8bd5\u8d44\u6599.txt",
    sourceText: [
      "\u5173\u4e8e\u6d4b\u8bd5\u60c5\u51b5\u7684\u8bf4\u660e",
      "",
      "\u4e00\u3001\u603b\u4f53\u60c5\u51b5",
      "\uff08\u4e00\uff09\u5de5\u4f5c\u57fa\u7840",
      "\u57fa\u672c\u60c5\u51b5\u3002\u8fd9\u91cc\u662f\u6b63\u6587\u5185\u5bb9\u3002",
      "",
      "\u4e8c\u3001\u4e0b\u4e00\u6b65\u5b89\u6392",
      "\u7ee7\u7eed\u63a8\u8fdb\u843d\u5b9e\u3002",
    ].join("\n"),
  });

  assert.equal(spec.title, "\u5173\u4e8e\u6d4b\u8bd5\u60c5\u51b5\u7684\u8bf4\u660e");
  assert.equal(spec.addressee, "");
  assert.deepEqual(spec.body.slice(0, 6), [
    { type: "paragraph", text: "\u5173\u4e8e\u6d4b\u8bd5\u60c5\u51b5\uff0c\u73b0\u8bf4\u660e\u5982\u4e0b\u3002" },
    { type: "heading1", text: "\u4e00\u3001\u603b\u4f53\u60c5\u51b5" },
    { type: "heading2", text: "\uff08\u4e00\uff09\u5de5\u4f5c\u57fa\u7840" },
    { type: "heading3", text: "1. \u57fa\u672c\u60c5\u51b5" },
    { type: "paragraph", text: "\u8fd9\u91cc\u662f\u6b63\u6587\u5185\u5bb9\u3002" },
    { type: "heading1", text: "\u4e8c\u3001\u4e0b\u4e00\u6b65\u5b89\u6392" },
  ]);
});
