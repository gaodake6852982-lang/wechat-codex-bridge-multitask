import crypto from "node:crypto";

import { assertWechatApiSuccess } from "./wechat-api-response.mjs";

const BASE_INFO = {
  channel_version: "1.0.2",
};

export const TYPING_STATUS = {
  TYPING: 1,
  CANCEL: 2,
};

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

export function buildGetConfigBody({ toUserId, contextToken }) {
  const body = {
    ilink_user_id: toUserId,
  };

  if (contextToken) {
    body.context_token = contextToken;
  }

  return body;
}

export function buildSendTypingBody({
  toUserId,
  typingTicket,
  status = TYPING_STATUS.TYPING,
}) {
  return {
    ilink_user_id: toUserId,
    typing_ticket: typingTicket,
    status,
  };
}

export async function fetchTypingTicket({
  toUserId,
  contextToken,
  baseUrl,
  token,
}) {
  const response = await postWechatJson({
    baseUrl,
    token,
    endpoint: "ilink/bot/getconfig",
    label: "getConfig",
    body: buildGetConfigBody({
      toUserId,
      contextToken,
    }),
  });

  return String(response.typing_ticket || "");
}

export async function sendTypingStatus({
  toUserId,
  typingTicket,
  status = TYPING_STATUS.TYPING,
  baseUrl,
  token,
}) {
  if (!typingTicket) {
    return;
  }

  await postWechatJson({
    baseUrl,
    token,
    endpoint: "ilink/bot/sendtyping",
    label: "sendTyping",
    body: buildSendTypingBody({
      toUserId,
      typingTicket,
      status,
    }),
  });
}
