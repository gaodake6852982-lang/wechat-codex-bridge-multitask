import crypto from "node:crypto";
import {
  assertWechatApiSuccess,
  withWechatContextFallback,
} from "./wechat-api-response.mjs";

export const BOT_MESSAGE_STATE = {
  GENERATING: 1,
  FINISH: 2,
};

const BASE_INFO = {
  channel_version: "1.0.2",
};

export function buildTextMessageBody({
  toUserId,
  fromUserId = "",
  sessionId,
  contextToken,
  text,
  clientId = `wechat-acp-${crypto.randomUUID()}`,
  messageState = BOT_MESSAGE_STATE.FINISH,
}) {
  const msg = {
    from_user_id: fromUserId,
    to_user_id: toUserId,
    client_id: clientId,
    message_type: 2,
    message_state: messageState,
    item_list: [{ type: 1, text_item: { text } }],
  };

  if (sessionId) {
    msg.session_id = sessionId;
  }

  if (contextToken) {
    msg.context_token = contextToken;
  }

  return { msg };
}

function randomWechatUin() {
  const uint32 = crypto.randomBytes(4).readUInt32BE(0);
  return Buffer.from(String(uint32), "utf-8").toString("base64");
}

async function postWechatJson({ baseUrl, token, endpoint, body, label }) {
  const url = `${String(baseUrl).replace(/\/$/, "")}/${endpoint}`;
  const bodyStr = JSON.stringify({ ...body, base_info: BASE_INFO });
  const headers = {
    "Content-Type": "application/json",
    AuthorizationType: "ilink_bot_token",
    "X-WECHAT-UIN": randomWechatUin(),
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(url, {
    method: "POST",
    headers,
    body: bodyStr,
  });
  const rawText = await response.text();
  if (!response.ok) {
    throw new Error(`${label} HTTP ${response.status}: ${rawText}`);
  }
  const parsed = rawText ? JSON.parse(rawText) : { ret: 0 };
  return assertWechatApiSuccess(parsed, label);
}

export async function sendTextMessageWithState({
  toUserId,
  fromUserId = "",
  sessionId,
  contextToken,
  text,
  baseUrl,
  token,
  state = "finish",
}) {
  const clientId = `wechat-acp-${crypto.randomUUID()}`;
  const messageState = state === "generating" ? BOT_MESSAGE_STATE.GENERATING : BOT_MESSAGE_STATE.FINISH;

  await withWechatContextFallback({
    contextToken,
    sessionId,
    attempt: (activeContextToken, activeSessionId) =>
      postWechatJson({
        baseUrl,
        token,
        endpoint: "ilink/bot/sendmessage",
        label: "sendTextMessage",
        body: buildTextMessageBody({
          toUserId,
          fromUserId,
          sessionId: activeSessionId,
          contextToken: activeContextToken,
          text,
          clientId,
          messageState,
        }),
      }),
  });

  return clientId;
}
