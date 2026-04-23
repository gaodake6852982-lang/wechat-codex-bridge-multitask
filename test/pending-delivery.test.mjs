import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  clearPendingDelivery,
  createPendingDeliveryPayload,
  listPendingDeliveryUserIds,
  loadPendingDelivery,
  savePendingDelivery,
} from "../scripts/pending-delivery.mjs";

async function makeTempFile() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "wechat-pending-"));
  return path.join(dir, "pending-deliveries.json");
}

test("savePendingDelivery persists a user's pending result payload", async () => {
  const filePath = await makeTempFile();

  await savePendingDelivery(filePath, "user-1", {
    files: ["D:\\wechat-codex-workspace\\out\\answer.docx"],
    summary: "结果文件已生成，待自动补发。",
    failureReason: "ret=-2",
  });

  assert.deepEqual(await loadPendingDelivery(filePath, "user-1"), {
    files: ["D:\\wechat-codex-workspace\\out\\answer.docx"],
    summary: "结果文件已生成，待自动补发。",
    failureReason: "ret=-2",
  });
});

test("clearPendingDelivery removes only the targeted user payload", async () => {
  const filePath = await makeTempFile();

  await savePendingDelivery(filePath, "user-1", {
    files: ["a.docx"],
    summary: "first",
  });
  await savePendingDelivery(filePath, "user-2", {
    files: ["b.docx"],
    summary: "second",
  });

  await clearPendingDelivery(filePath, "user-1");

  assert.equal(await loadPendingDelivery(filePath, "user-1"), null);
  assert.deepEqual(await loadPendingDelivery(filePath, "user-2"), {
    files: ["b.docx"],
    summary: "second",
  });
});

test("listPendingDeliveryUserIds returns queued users", async () => {
  const filePath = await makeTempFile();

  await savePendingDelivery(filePath, "user-2", {
    files: ["b.docx"],
    summary: "second",
  });
  await savePendingDelivery(filePath, "user-1", {
    files: ["a.docx"],
    summary: "first",
  });

  assert.deepEqual(await listPendingDeliveryUserIds(filePath), ["user-1", "user-2"]);
});

test("createPendingDeliveryPayload keeps only files, a short summary, and failure reason", () => {
  const payload = createPendingDeliveryPayload(
    {
      files: ["a.docx"],
      summary: "上次结果待补发。",
      failureReason: "ret=-2",
    },
    {
      files: ["a.docx", "b.docx"],
      text: "我先用 web-access 查资料，再按 gongwen-paiban 生成成品，随后直接发回微信。这里还有一大段过程说明，不应该整段进入待补发队列。",
      reason: "final_delivery_failure",
      failureReason: "context expired",
    },
  );

  assert.deepEqual(payload.files, ["a.docx", "b.docx"]);
  assert.equal(payload.summary.includes("不应该整段进入待补发队列"), false);
  assert.equal(payload.summary.length <= 80, true);
  assert.equal(payload.failureReason, "context expired");
  assert.equal(Object.hasOwn(payload, "text"), false);
  assert.equal(Object.hasOwn(payload, "reason"), false);
});
