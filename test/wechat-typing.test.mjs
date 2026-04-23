import test from "node:test";
import assert from "node:assert/strict";

import {
  TYPING_STATUS,
  buildGetConfigBody,
  buildSendTypingBody,
} from "../scripts/wechat-typing.mjs";

test("buildGetConfigBody includes context_token when available", () => {
  assert.deepEqual(
    buildGetConfigBody({
      toUserId: "user-1",
      contextToken: "ctx-1",
    }),
    {
      ilink_user_id: "user-1",
      context_token: "ctx-1",
    },
  );
});

test("buildGetConfigBody omits context_token when unavailable", () => {
  assert.deepEqual(
    buildGetConfigBody({
      toUserId: "user-1",
    }),
    {
      ilink_user_id: "user-1",
    },
  );
});

test("buildSendTypingBody creates a typing start payload", () => {
  assert.deepEqual(
    buildSendTypingBody({
      toUserId: "user-1",
      typingTicket: "ticket-1",
      status: TYPING_STATUS.TYPING,
    }),
    {
      ilink_user_id: "user-1",
      typing_ticket: "ticket-1",
      status: 1,
    },
  );
});
