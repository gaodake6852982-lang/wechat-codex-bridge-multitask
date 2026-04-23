import test from "node:test";
import assert from "node:assert/strict";

import { formatResultDeliveryNotice } from "../scripts/result-delivery-notice.mjs";

test("formatResultDeliveryNotice formats image results with task number and ordinal", () => {
  assert.equal(
    formatResultDeliveryNotice({
      taskNumber: 5,
      fileIndex: 2,
      totalFiles: 3,
      filePath: "D:\\wechat-codex-multitask-workspace\\out\\cover.png",
    }),
    "5号任务第2个图片处理完成，已发回微信，请查收！",
  );
});

test("formatResultDeliveryNotice formats single Word result without ordinal", () => {
  assert.equal(
    formatResultDeliveryNotice({
      taskNumber: 7,
      fileIndex: 1,
      totalFiles: 1,
      filePath: "D:\\wechat-codex-multitask-workspace\\out\\report.docx",
    }),
    "7号任务Word文档处理完成，已发回微信，请查收！",
  );
});

test("formatResultDeliveryNotice falls back to generic result file wording", () => {
  assert.equal(
    formatResultDeliveryNotice({
      taskNumber: 9,
      fileIndex: 1,
      totalFiles: 2,
      filePath: "D:\\wechat-codex-multitask-workspace\\out\\archive.zip",
    }),
    "9号任务第1个结果文件处理完成，已发回微信，请查收！",
  );
});

