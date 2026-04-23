import test from "node:test";
import assert from "node:assert/strict";

import {
  assertWechatApiSuccess,
  isWechatContextExpiredError,
  withWechatContextFallback,
} from "../scripts/wechat-api-response.mjs";

test("assertWechatApiSuccess accepts ret=0 responses", () => {
  const response = { ret: 0, upload_param: "abc" };
  assert.equal(assertWechatApiSuccess(response, "getUploadUrl"), response);
});

test("assertWechatApiSuccess throws on non-zero ret responses", () => {
  assert.throws(
    () =>
      assertWechatApiSuccess(
        {
          ret: -10001,
          errcode: 40001,
          errmsg: "context token expired",
        },
        "sendMessage",
      ),
    /sendMessage.*ret=-10001.*errcode=40001.*context token expired/i,
  );
});

test("isWechatContextExpiredError recognizes ret=-2 send failures", () => {
  const error = new Error("sendMessage failed: ret=-2 errcode=0 errmsg=unknown error");
  assert.equal(isWechatContextExpiredError(error), true);
});

test("withWechatContextFallback retries without context and then without session when context expires", async () => {
  const attempts = [];

  const result = await withWechatContextFallback({
    contextToken: "ctx-1",
    sessionId: "session-1",
    attempt: async (activeContextToken, activeSessionId) => {
      attempts.push([activeContextToken ?? null, activeSessionId ?? null]);
      if (attempts.length < 3) {
        throw new Error("sendMessage failed: ret=-2 errcode=0 errmsg=unknown error");
      }
      return "ok";
    },
  });

  assert.equal(result, "ok");
  assert.deepEqual(attempts, [
    ["ctx-1", "session-1"],
    [null, "session-1"],
    [null, null],
  ]);
});

test("withWechatContextFallback retries without session when only session looks expired", async () => {
  const attempts = [];

  const result = await withWechatContextFallback({
    contextToken: "",
    sessionId: "session-1",
    attempt: async (activeContextToken, activeSessionId) => {
      attempts.push([activeContextToken ?? null, activeSessionId ?? null]);
      if (attempts.length === 1) {
        throw new Error("sendMessage failed: ret=-2 errcode=0 errmsg=unknown error");
      }
      return "ok";
    },
  });

  assert.equal(result, "ok");
  assert.deepEqual(attempts, [
    [null, "session-1"],
    [null, null],
  ]);
});
