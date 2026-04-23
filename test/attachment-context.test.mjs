import test from "node:test";
import assert from "node:assert/strict";

import {
  ATTACHMENT_CONTEXT_TTL_MS,
  buildAttachmentReceiptText,
  resolveAttachmentState,
} from "../scripts/attachment-context.mjs";

test("resolveAttachmentState stores attachment-only messages as pending", () => {
  assert.deepEqual(
    resolveAttachmentState({
      isAttachmentOnly: true,
      currentAttachmentPaths: ["D:\\wechat-codex-workspace\\inbox\\a.txt"],
      pendingAttachmentContext: {
        paths: ["old.txt"],
        createdAt: 1,
      },
      now: 100,
    }),
    {
      selectedAttachmentPaths: [],
      selectedAttachmentKind: "none",
      attachmentSelectionSource: "none",
      nextPendingAttachmentContext: {
        paths: ["old.txt", "D:\\wechat-codex-workspace\\inbox\\a.txt"],
        createdAt: 100,
        batches: [
          {
            paths: ["old.txt"],
            createdAt: 1,
          },
          {
            paths: ["D:\\wechat-codex-workspace\\inbox\\a.txt"],
            createdAt: 100,
          },
        ],
      },
    },
  );
});

test("resolveAttachmentState consumes pending attachments on the next text turn", () => {
  assert.deepEqual(
    resolveAttachmentState({
      isAttachmentOnly: false,
      currentAttachmentPaths: [],
      pendingAttachmentContext: {
        paths: ["D:\\wechat-codex-workspace\\inbox\\a.txt"],
        createdAt: 100,
      },
      now: 101,
    }),
    {
      selectedAttachmentPaths: ["D:\\wechat-codex-workspace\\inbox\\a.txt"],
      selectedAttachmentKind: "other",
      attachmentSelectionSource: "pending",
      nextPendingAttachmentContext: null,
    },
  );
});

test("resolveAttachmentState prefers current attachments and preserves any other pending queue", () => {
  assert.deepEqual(
    resolveAttachmentState({
      isAttachmentOnly: false,
      currentAttachmentPaths: ["D:\\wechat-codex-workspace\\inbox\\new.txt"],
      pendingAttachmentContext: {
        paths: ["D:\\wechat-codex-workspace\\inbox\\old.txt"],
        createdAt: 100,
      },
      now: 101,
    }),
    {
      selectedAttachmentPaths: ["D:\\wechat-codex-workspace\\inbox\\new.txt"],
      selectedAttachmentKind: "other",
      attachmentSelectionSource: "current",
      nextPendingAttachmentContext: {
        paths: ["D:\\wechat-codex-workspace\\inbox\\old.txt"],
        createdAt: 100,
        batches: [
          {
            paths: ["D:\\wechat-codex-workspace\\inbox\\old.txt"],
            createdAt: 100,
          },
        ],
      },
    },
  );
});

test("resolveAttachmentState keeps pending attachments available by default even after long delays", () => {
  assert.deepEqual(
    resolveAttachmentState({
      isAttachmentOnly: false,
      currentAttachmentPaths: [],
      pendingAttachmentContext: {
        paths: ["D:\\wechat-codex-workspace\\inbox\\old.txt"],
        createdAt: 100,
      },
      now: 100 + ATTACHMENT_CONTEXT_TTL_MS + 1,
    }),
    {
      selectedAttachmentPaths: ["D:\\wechat-codex-workspace\\inbox\\old.txt"],
      selectedAttachmentKind: "other",
      attachmentSelectionSource: "pending",
      nextPendingAttachmentContext: null,
    },
  );
});

test("resolveAttachmentState can still drop expired pending attachments when an explicit ttl is provided", () => {
  assert.deepEqual(
    resolveAttachmentState({
      isAttachmentOnly: false,
      currentAttachmentPaths: [],
      pendingAttachmentContext: {
        paths: ["D:\\wechat-codex-workspace\\inbox\\old.txt"],
        createdAt: 100,
      },
      ttlMs: 5 * 60 * 1000,
      now: 100 + 5 * 60 * 1000 + 1,
    }),
    {
      selectedAttachmentPaths: [],
      selectedAttachmentKind: "none",
      attachmentSelectionSource: "none",
      nextPendingAttachmentContext: null,
    },
  );
});

test("resolveAttachmentState accumulates attachment-only uploads instead of overwriting", () => {
  assert.deepEqual(
    resolveAttachmentState({
      isAttachmentOnly: true,
      currentAttachmentPaths: [
        "D:\\wechat-codex-multitask-workspace\\inbox\\b.xlsx",
      ],
      pendingAttachmentContext: {
        paths: [
          "D:\\wechat-codex-multitask-workspace\\inbox\\a.xlsx",
        ],
        createdAt: 100,
      },
      now: 101,
    }),
    {
      selectedAttachmentPaths: [],
      selectedAttachmentKind: "none",
      attachmentSelectionSource: "none",
      nextPendingAttachmentContext: {
        paths: [
          "D:\\wechat-codex-multitask-workspace\\inbox\\a.xlsx",
          "D:\\wechat-codex-multitask-workspace\\inbox\\b.xlsx",
        ],
        createdAt: 101,
        batches: [
          {
            paths: [
              "D:\\wechat-codex-multitask-workspace\\inbox\\a.xlsx",
            ],
            createdAt: 100,
          },
          {
            paths: [
              "D:\\wechat-codex-multitask-workspace\\inbox\\b.xlsx",
            ],
            createdAt: 101,
          },
        ],
      },
    },
  );
});

test("resolveAttachmentState upgrades legacy flat pending paths into latest-first batches", () => {
  assert.deepEqual(
    resolveAttachmentState({
      isAttachmentOnly: false,
      currentAttachmentPaths: [],
      pendingAttachmentContext: {
        paths: [
          "D:\\wechat-codex-multitask-workspace\\inbox\\old.doc",
          "D:\\wechat-codex-multitask-workspace\\inbox\\new.doc",
        ],
        createdAt: 100,
      },
      text: "根据这个文件做一个ppt发回给我",
      now: 200,
    }),
    {
      selectedAttachmentPaths: ["D:\\wechat-codex-multitask-workspace\\inbox\\new.doc"],
      selectedAttachmentKind: "other",
      attachmentSelectionSource: "pending",
      nextPendingAttachmentContext: {
        paths: ["D:\\wechat-codex-multitask-workspace\\inbox\\old.doc"],
        createdAt: 100,
        batches: [
          {
            paths: ["D:\\wechat-codex-multitask-workspace\\inbox\\old.doc"],
            createdAt: 100,
          },
        ],
      },
    },
  );
});

test("resolveAttachmentState selects only pending excel files when the text asks to process spreadsheets", () => {
  assert.deepEqual(
    resolveAttachmentState({
      isAttachmentOnly: false,
      currentAttachmentPaths: [],
      pendingAttachmentContext: {
        paths: [
          "D:\\wechat-codex-multitask-workspace\\inbox\\a.xlsx",
          "D:\\wechat-codex-multitask-workspace\\inbox\\b.xlsx",
          "D:\\wechat-codex-multitask-workspace\\inbox\\cover.png",
        ],
        createdAt: 100,
      },
      text: "把这两个EXCEL整理成一个报告",
      now: 101,
    }),
    {
      selectedAttachmentPaths: [
        "D:\\wechat-codex-multitask-workspace\\inbox\\a.xlsx",
        "D:\\wechat-codex-multitask-workspace\\inbox\\b.xlsx",
      ],
      selectedAttachmentKind: "excel",
      attachmentSelectionSource: "pending",
      nextPendingAttachmentContext: {
        paths: [
          "D:\\wechat-codex-multitask-workspace\\inbox\\cover.png",
        ],
        createdAt: 101,
        batches: [
          {
            paths: [
              "D:\\wechat-codex-multitask-workspace\\inbox\\cover.png",
            ],
            createdAt: 101,
          },
        ],
      },
    },
  );
});

test("resolveAttachmentState consumes only the most recent pending batch by default", () => {
  assert.deepEqual(
    resolveAttachmentState({
      isAttachmentOnly: false,
      currentAttachmentPaths: [],
      pendingAttachmentContext: {
        paths: [
          "D:\\wechat-codex-multitask-workspace\\inbox\\old.doc",
          "D:\\wechat-codex-multitask-workspace\\inbox\\new.doc",
        ],
        createdAt: 200,
        batches: [
          {
            paths: ["D:\\wechat-codex-multitask-workspace\\inbox\\old.doc"],
            createdAt: 100,
          },
          {
            paths: ["D:\\wechat-codex-multitask-workspace\\inbox\\new.doc"],
            createdAt: 200,
          },
        ],
      },
      text: "根据这个文件做一个ppt发回给我",
      now: 201,
    }),
    {
      selectedAttachmentPaths: ["D:\\wechat-codex-multitask-workspace\\inbox\\new.doc"],
      selectedAttachmentKind: "other",
      attachmentSelectionSource: "pending",
      nextPendingAttachmentContext: {
        paths: ["D:\\wechat-codex-multitask-workspace\\inbox\\old.doc"],
        createdAt: 100,
        batches: [
          {
            paths: ["D:\\wechat-codex-multitask-workspace\\inbox\\old.doc"],
            createdAt: 100,
          },
        ],
      },
    },
  );
});

test("resolveAttachmentState can merge all pending batches when the text explicitly asks for multiple attachments", () => {
  assert.deepEqual(
    resolveAttachmentState({
      isAttachmentOnly: false,
      currentAttachmentPaths: [],
      pendingAttachmentContext: {
        paths: [
          "D:\\wechat-codex-multitask-workspace\\inbox\\a.xlsx",
          "D:\\wechat-codex-multitask-workspace\\inbox\\b.xlsx",
        ],
        createdAt: 200,
        batches: [
          {
            paths: ["D:\\wechat-codex-multitask-workspace\\inbox\\a.xlsx"],
            createdAt: 100,
          },
          {
            paths: ["D:\\wechat-codex-multitask-workspace\\inbox\\b.xlsx"],
            createdAt: 200,
          },
        ],
      },
      text: "把这两个excel汇总成一个报告",
      now: 201,
    }),
    {
      selectedAttachmentPaths: [
        "D:\\wechat-codex-multitask-workspace\\inbox\\a.xlsx",
        "D:\\wechat-codex-multitask-workspace\\inbox\\b.xlsx",
      ],
      selectedAttachmentKind: "excel",
      attachmentSelectionSource: "pending",
      nextPendingAttachmentContext: null,
    },
  );
});

test("buildAttachmentReceiptText formats receipt for excel and image batches", () => {
  assert.equal(
    buildAttachmentReceiptText([
      "D:\\wechat-codex-multitask-workspace\\inbox\\a.xlsx",
      "D:\\wechat-codex-multitask-workspace\\inbox\\b.xlsx",
    ]),
    "收到2个EXCEL文件",
  );
  assert.equal(
    buildAttachmentReceiptText([
      "D:\\wechat-codex-multitask-workspace\\inbox\\a.png",
      "D:\\wechat-codex-multitask-workspace\\inbox\\b.jpg",
    ]),
    "收到2个图片文件",
  );
  assert.equal(
    buildAttachmentReceiptText([
      "D:\\wechat-codex-multitask-workspace\\inbox\\a.docx",
    ]),
    "",
  );
});
