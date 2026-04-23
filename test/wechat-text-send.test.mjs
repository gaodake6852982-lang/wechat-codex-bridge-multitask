import test from "node:test";
import assert from "node:assert/strict";

import {
  BOT_MESSAGE_STATE,
  buildTextMessageBody,
  sendTextMessageWithState,
} from "../scripts/wechat-text-send.mjs";

test("buildTextMessageBody preserves the requested message state", () => {
  const body = buildTextMessageBody({
    toUserId: "user-1",
    contextToken: "ctx-1",
    text: "processing",
    clientId: "client-1",
    messageState: BOT_MESSAGE_STATE.GENERATING,
  });

  assert.deepEqual(body, {
    msg: {
      from_user_id: "",
      to_user_id: "user-1",
      client_id: "client-1",
      message_type: 2,
      message_state: 1,
      context_token: "ctx-1",
      item_list: [{ type: 1, text_item: { text: "processing" } }],
    },
  });
});

test("buildTextMessageBody omits context_token when no context is available", () => {
  const body = buildTextMessageBody({
    toUserId: "user-1",
    text: "done",
    clientId: "client-2",
    messageState: BOT_MESSAGE_STATE.FINISH,
  });

  assert.deepEqual(body, {
    msg: {
      from_user_id: "",
      to_user_id: "user-1",
      client_id: "client-2",
      message_type: 2,
      message_state: 2,
      item_list: [{ type: 1, text_item: { text: "done" } }],
    },
  });
});

test("buildTextMessageBody includes from_user_id and session_id when provided", () => {
  const body = buildTextMessageBody({
    toUserId: "user-1",
    fromUserId: "bot-1",
    sessionId: "session-1",
    contextToken: "ctx-1",
    text: "done",
    clientId: "client-3",
    messageState: BOT_MESSAGE_STATE.FINISH,
  });

  assert.deepEqual(body, {
    msg: {
      from_user_id: "bot-1",
      to_user_id: "user-1",
      client_id: "client-3",
      session_id: "session-1",
      message_type: 2,
      message_state: 2,
      context_token: "ctx-1",
      item_list: [{ type: 1, text_item: { text: "done" } }],
    },
  });
});

test("sendTextMessageWithState retries once without context token after ret=-2", async () => {
  const originalFetch = global.fetch;
  const requests = [];

  global.fetch = async (_url, init) => {
    requests.push(JSON.parse(init.body));
    if (requests.length === 1) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ ret: -2, errcode: 0, errmsg: "unknown error" }),
      };
    }
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ ret: 0, errcode: 0 }),
    };
  };

  try {
    await sendTextMessageWithState({
      toUserId: "user-1",
      contextToken: "ctx-1",
      text: "hello",
      baseUrl: "https://example.com",
      token: "token-1",
      state: "finish",
    });
  } finally {
    global.fetch = originalFetch;
  }

  assert.equal(requests.length, 2);
  assert.equal(requests[0].msg.context_token, "ctx-1");
  assert.equal("context_token" in requests[1].msg, false);
});
