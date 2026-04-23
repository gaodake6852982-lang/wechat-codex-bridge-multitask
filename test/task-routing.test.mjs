import test from "node:test";
import assert from "node:assert/strict";

import { decideTaskRoute } from "../scripts/task-routing.mjs";

test("routes attachment gongwen formatting requests to the fast path", () => {
  assert.deepEqual(
    decideTaskRoute({
      userText: "\u5e2e\u6211\u628a\u8fd9\u4e2a\u6587\u6863\u516c\u6587\u6392\u7248\uff0c\u518d\u53d1\u56de\u7ed9\u6211",
      attachmentSelectionSource: "pending",
      attachmentPaths: ["D:\\wechat-codex-workspace\\inbox\\a.txt"],
    }),
    {
      route: "gongwen_fast_path",
      reason: "attachment_transform_with_explicit_gongwen_intent",
      useSelectedAttachment: true,
    },
  );
});

test("routes explicit Word formatting requests to the docx fast path", () => {
  assert.deepEqual(
    decideTaskRoute({
      userText: "\u5e2e\u6211\u628a\u8fd9\u4e2a txt \u6574\u7406\u6210 Word \u6587\u6863\uff0c\u518d\u53d1\u56de\u7ed9\u6211",
      attachmentSelectionSource: "pending",
      attachmentPaths: ["D:\\wechat-codex-workspace\\inbox\\a.txt"],
    }),
    {
      route: "docx_fast_path",
      reason: "attachment_transform_with_explicit_docx_intent",
      useSelectedAttachment: true,
    },
  );
});

test("routes new research-and-writing tasks to the general agent and ignores old attachments", () => {
  assert.deepEqual(
    decideTaskRoute({
      userText: "\u5728\u7f51\u4e0a\u627e\u4e00\u4e0b\u6c55\u5c3e\u7f8e\u98df\u7684\u8d44\u6599\uff0c\u7136\u540e\u6309\u516c\u6587\u6807\u9898\u683c\u5f0f\u5199\u4e00\u7bc7\u6587\u7ae0\uff0c\u6700\u540e\u6392\u7248\u53d1\u56de\u7ed9\u6211",
      attachmentSelectionSource: "pending",
      attachmentPaths: ["D:\\wechat-codex-workspace\\inbox\\a.txt"],
    }),
    {
      route: "general_agent",
      reason: "new_research_or_creation_task_ignores_previous_attachment",
      useSelectedAttachment: false,
    },
  );
});

test("routes deferred attachment tasks to the general agent when they are not fast-path eligible", () => {
  assert.deepEqual(
    decideTaskRoute({
      userText: "\u628a\u5b83\u7ffb\u8bd1\u6210\u4e2d\u6587\u518d\u53d1\u56de\u7ed9\u6211",
      attachmentSelectionSource: "pending",
      attachmentPaths: ["D:\\wechat-codex-workspace\\inbox\\a.txt"],
    }),
    {
      route: "general_agent",
      reason: "attachment_task_routed_to_general_agent",
      useSelectedAttachment: true,
    },
  );
});

test("ignores stale-looking pending attachments when the new message does not reference document work", () => {
  assert.deepEqual(
    decideTaskRoute({
      userText: "\u4ecb\u7ecd\u4e00\u4e0b\u4f60\u81ea\u5df1",
      attachmentSelectionSource: "pending",
      attachmentPaths: ["D:\\wechat-codex-workspace\\inbox\\a.txt"],
    }),
    {
      route: "general_agent",
      reason: "new_research_or_creation_task_ignores_previous_attachment",
      useSelectedAttachment: false,
    },
  );
});

test("routes pending image redaction requests as attachment tasks", () => {
  assert.deepEqual(
    decideTaskRoute({
      userText: "将输入的图片中的持证人名称、姓名都打码",
      attachmentSelectionSource: "pending",
      attachmentPaths: [
        "D:\\wechat-codex-workspace\\inbox\\image-1.jpg",
        "D:\\wechat-codex-workspace\\inbox\\image-2.jpg",
      ],
    }),
    {
      route: "general_agent",
      reason: "attachment_task_routed_to_general_agent",
      useSelectedAttachment: true,
    },
  );
});
