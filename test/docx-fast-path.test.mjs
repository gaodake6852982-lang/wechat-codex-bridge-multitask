import test from "node:test";
import assert from "node:assert/strict";

import {
  buildStandardDocSpecFromText,
  detectDocxFastPath,
} from "../scripts/docx-fast-path.mjs";

test("detectDocxFastPath requires explicit Word intent and a text attachment", () => {
  assert.equal(
    detectDocxFastPath({
      userText: "\u5e2e\u6211\u628a\u8fd9\u4e2a txt \u6574\u7406\u6210 Word \u6587\u6863\u518d\u53d1\u56de\u7ed9\u6211",
      attachmentPaths: ["D:\\wechat-codex-workspace\\inbox\\a.txt"],
    }),
    true,
  );

  assert.equal(
    detectDocxFastPath({
      userText: "\u628a\u5b83\u7ffb\u8bd1\u6210\u4e2d\u6587\u518d\u53d1\u56de\u7ed9\u6211",
      attachmentPaths: ["D:\\wechat-codex-workspace\\inbox\\a.txt"],
    }),
    false,
  );

  assert.equal(
    detectDocxFastPath({
      userText: "\u5e2e\u6211\u6574\u7406\u6210 Word",
      attachmentPaths: [],
    }),
    false,
  );
});

test("buildStandardDocSpecFromText turns markdown-like text into a stable Word spec", () => {
  const spec = buildStandardDocSpecFromText({
    sourceName: "\u4f1a\u8bae\u7eaa\u8981.md",
    sourceText: [
      "# \u9879\u76ee\u5468\u4f1a\u7eaa\u8981",
      "",
      "## \u8fdb\u5c55\u60c5\u51b5",
      "\u540e\u7aef\u63a5\u53e3\u5df2\u5b8c\u6210\u8054\u8c03\u3002",
      "",
      "### \u98ce\u9669\u63d0\u793a",
      "\u9700\u8981\u786e\u8ba4\u5916\u90e8\u4f9d\u8d56\u7248\u672c\u3002",
    ].join("\n"),
  });

  assert.equal(spec.title, "\u9879\u76ee\u5468\u4f1a\u7eaa\u8981");
  assert.deepEqual(spec.body, [
    { type: "heading2", text: "\u8fdb\u5c55\u60c5\u51b5" },
    { type: "paragraph", text: "\u540e\u7aef\u63a5\u53e3\u5df2\u5b8c\u6210\u8054\u8c03\u3002" },
    { type: "heading3", text: "\u98ce\u9669\u63d0\u793a" },
    { type: "paragraph", text: "\u9700\u8981\u786e\u8ba4\u5916\u90e8\u4f9d\u8d56\u7248\u672c\u3002" },
  ]);
});
