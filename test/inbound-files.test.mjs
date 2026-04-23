import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  appendLocalFileHints,
  extractMaterializedLocalPaths,
  materializeInboundFiles,
} from "../scripts/inbound-files.mjs";

test("materializeInboundFiles saves text resources into workspace inbox and appends a path hint", async () => {
  const workspaceDir = await fs.mkdtemp(path.join(os.tmpdir(), "wechat-inbound-"));
  const blocks = [
    {
      type: "resource",
      resource: {
        uri: "file:///3.txt",
        mimeType: "text/plain",
        text: "hello from wechat",
      },
    },
    { type: "text", text: "帮我排版后发回微信" },
  ];

  const result = await materializeInboundFiles(blocks, workspaceDir);

  assert.equal(result.length, 3);
  assert.equal(result[0].type, "resource");
  assert.equal(result[1].type, "text");
  assert.match(result[1].text, /saved to local workspace file/i);
  assert.match(result[1].text, /inbox\//i);

  const relPath = result[1].text.match(/inbox\/[^\s]+/i)?.[0];
  assert.ok(relPath);

  const savedPath = path.join(workspaceDir, ...relPath.split("/"));
  const content = await fs.readFile(savedPath, "utf-8");
  assert.equal(content, "hello from wechat");
});

test("materializeInboundFiles leaves non-resource blocks unchanged", async () => {
  const workspaceDir = await fs.mkdtemp(path.join(os.tmpdir(), "wechat-inbound-"));
  const blocks = [{ type: "text", text: "你好" }];

  const result = await materializeInboundFiles(blocks, workspaceDir);

  assert.deepEqual(result, blocks);
});

test("materializeInboundFiles saves binary file attachments into workspace inbox and appends a path hint", async () => {
  const workspaceDir = await fs.mkdtemp(path.join(os.tmpdir(), "wechat-inbound-"));
  const blocks = [{ type: "text", text: "请处理我刚发的表格" }];

  const result = await materializeInboundFiles(blocks, workspaceDir, {
    messageItems: [
      {
        type: 4,
        file_item: {
          file_name: "report.xlsx",
          media: {
            aes_key: Buffer.from("1234567890abcdef").toString("base64"),
            encrypt_query_param: "mock-download-token",
          },
        },
      },
    ],
    cdnBaseUrl: "https://cdn.example.test",
    downloadAttachmentBuffer: async ({ fileName, encryptQueryParam, cdnBaseUrl }) => {
      assert.equal(fileName, "report.xlsx");
      assert.equal(encryptQueryParam, "mock-download-token");
      assert.equal(cdnBaseUrl, "https://cdn.example.test");
      return Buffer.from("excel-binary");
    },
  });

  assert.equal(result.length, 2);
  assert.equal(result[1].type, "text");
  assert.match(result[1].text, /saved to local workspace file/i);
  assert.match(result[1].text, /inbox\//i);

  const relPath = result[1].text.match(/inbox\/[^\s]+/i)?.[0];
  assert.ok(relPath);

  const savedPath = path.join(workspaceDir, ...relPath.split("/"));
  const content = await fs.readFile(savedPath);
  assert.equal(content.toString("utf-8"), "excel-binary");
});

test("extractMaterializedLocalPaths returns saved inbox paths from prompt blocks", () => {
  const blocks = [
    { type: "text", text: "Attached text file saved to local workspace file: inbox/a.txt" },
    { type: "text", text: "Attached file saved to local workspace file: inbox/report.xlsx" },
    { type: "text", text: "Attached text file saved to local workspace file: inbox/b.md" },
    { type: "text", text: "nothing here" },
  ];

  assert.deepEqual(extractMaterializedLocalPaths(blocks, "D:\\wechat-codex-workspace"), [
    "D:\\wechat-codex-workspace\\inbox\\a.txt",
    "D:\\wechat-codex-workspace\\inbox\\report.xlsx",
    "D:\\wechat-codex-workspace\\inbox\\b.md",
  ]);
});

test("appendLocalFileHints appends reusable local file hints for deferred attachment tasks", () => {
  const blocks = [{ type: "text", text: "请继续处理" }];

  const result = appendLocalFileHints(
    blocks,
    ["D:\\wechat-codex-workspace\\inbox\\a.txt"],
    "D:\\wechat-codex-workspace",
  );

  assert.deepEqual(result, [
    { type: "text", text: "请继续处理" },
    {
      type: "text",
      text: "Previously uploaded local file available for this task: inbox/a.txt",
    },
  ]);
});
