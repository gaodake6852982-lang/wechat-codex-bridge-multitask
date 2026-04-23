import test from "node:test";
import assert from "node:assert/strict";

import {
  shouldAutoFlushPendingStatusQuery,
  shouldFlushPendingDelivery,
} from "../scripts/pending-delivery-intent.mjs";

test("shouldFlushPendingDelivery recognizes explicit retry intents", () => {
  assert.equal(shouldFlushPendingDelivery("1"), true);
  assert.equal(shouldFlushPendingDelivery("补发上次结果"), true);
  assert.equal(shouldFlushPendingDelivery("把刚才的文件发回来"), true);
});

test("shouldFlushPendingDelivery ignores unrelated new tasks", () => {
  assert.equal(shouldFlushPendingDelivery("帮我查一下汕尾美食的资料"), false);
  assert.equal(shouldFlushPendingDelivery("重新写一篇并排成公文"), false);
});

test("shouldAutoFlushPendingStatusQuery only triggers for idle status checks with pending results", () => {
  assert.equal(
    shouldAutoFlushPendingStatusQuery({
      text: "进度如何",
      activeTask: false,
      hasPendingDelivery: true,
    }),
    true,
  );

  assert.equal(
    shouldAutoFlushPendingStatusQuery({
      text: "生成结束了吗",
      activeTask: true,
      hasPendingDelivery: true,
    }),
    false,
  );

  assert.equal(
    shouldAutoFlushPendingStatusQuery({
      text: "帮我查一下汕尾美食",
      activeTask: false,
      hasPendingDelivery: true,
    }),
    false,
  );

  assert.equal(
    shouldAutoFlushPendingStatusQuery({
      text: "到哪一步了",
      activeTask: false,
      hasPendingDelivery: false,
    }),
    false,
  );
});

test("shouldAutoFlushPendingStatusQuery only triggers when exactly one resendable task exists and no task is active", () => {
  assert.equal(
    shouldAutoFlushPendingStatusQuery({
      text: "进度如何",
      activeTaskCount: 0,
      resendableTaskNumbers: [2],
    }),
    true,
  );

  assert.equal(
    shouldAutoFlushPendingStatusQuery({
      text: "进度如何",
      activeTaskCount: 0,
      resendableTaskNumbers: [1, 2],
    }),
    false,
  );

  assert.equal(
    shouldAutoFlushPendingStatusQuery({
      text: "进度如何",
      activeTaskCount: 1,
      resendableTaskNumbers: [2],
    }),
    false,
  );
});
