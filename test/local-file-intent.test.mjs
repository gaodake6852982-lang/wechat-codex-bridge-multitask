import test from "node:test";
import assert from "node:assert/strict";

import {
  buildLocalFileCandidateReply,
  extractAbsoluteWindowsPaths,
  extractLocalFileQuery,
  extractSearchRoots,
  isLocalFileRequestText,
  looksLikeAttachmentProcessingRequest,
  parseLocalFileCandidateSelection,
} from "../scripts/local-file-intent.mjs";

test("isLocalFileRequestText recognizes direct fuzzy and scoped local file requests", () => {
  assert.equal(isLocalFileRequestText("把电脑上的预算表发给我"), true);
  assert.equal(isLocalFileRequestText("D:\\docs\\预算表.xlsx 发给我"), true);
  assert.equal(isLocalFileRequestText("找 穿透式监管工作现状 类似的pdf 文件"), true);
  assert.equal(isLocalFileRequestText("在C盘 找 穿透式监管工作现状 类似文件名的pdf 文件"), true);
  assert.equal(isLocalFileRequestText("帮我把这个表格整理成报告"), false);
});

test("attachment processing requests are not treated as local file requests", () => {
  const text = "根据这个文件写一篇摘要，公文排版发回给我";
  assert.equal(looksLikeAttachmentProcessingRequest(text), true);
  assert.equal(isLocalFileRequestText(text), false);
});

test("task-result continuation requests are not treated as local file requests", () => {
  const text = "将17号任务的结果找一些合适的配图，再发给我";
  assert.equal(looksLikeAttachmentProcessingRequest(text), true);
  assert.equal(isLocalFileRequestText(text), false);
});

test("extractLocalFileQuery removes filler words and keeps fuzzy file query", () => {
  assert.equal(extractLocalFileQuery("把电脑上的 重复立项全量项目.xlsx 发给我"), "重复立项全量项目.xlsx");
  assert.equal(extractLocalFileQuery("找 穿透式监管工作现状 类似的pdf 文件"), "穿透式监管工作现状 pdf");
  assert.equal(
    extractLocalFileQuery("在C盘 找 穿透式监管工作现状 类似文件名的pdf 文件"),
    "穿透式监管工作现状 pdf",
  );
});

test("extractSearchRoots recognizes drives and explicit folders", () => {
  assert.deepEqual(extractSearchRoots("在C盘 找 穿透式监管工作现状 类似文件名的pdf 文件"), ["C:\\"]);
  assert.deepEqual(
    extractSearchRoots("在 D:\\临时工作\\材料库 文件夹找 穿透式监管工作现状 pdf"),
    ["D:\\临时工作\\材料库"],
  );
});

test("extractAbsoluteWindowsPaths returns unique cleaned Windows paths", () => {
  assert.deepEqual(extractAbsoluteWindowsPaths("请把 D:\\a\\b.docx 和 D:\\a\\b.docx 发我。"), [
    "D:\\a\\b.docx",
  ]);
});

test("parseLocalFileCandidateSelection supports concise reply formats", () => {
  const pendingSelection = {
    candidates: ["D:\\docs\\a.pdf", "D:\\docs\\b.pdf"],
  };

  assert.deepEqual(parseLocalFileCandidateSelection("发2", pendingSelection), {
    kind: "pick",
    selectedNumber: 2,
    selectedIndex: 1,
    selectedPath: "D:\\docs\\b.pdf",
  });

  assert.deepEqual(parseLocalFileCandidateSelection("第3个", pendingSelection), {
    kind: "out_of_range",
    selectedNumber: 3,
  });
});

test("buildLocalFileCandidateReply renders numbered choices", () => {
  const reply = buildLocalFileCandidateReply({
    query: "预算表 xlsx",
    candidates: ["D:\\docs\\预算表1.xlsx", "D:\\docs\\预算表2.xlsx"],
  });

  assert.match(reply, /预算表 xlsx/);
  assert.match(reply, /1\. D:\\docs\\预算表1\.xlsx/);
  assert.match(reply, /发1/);
});
