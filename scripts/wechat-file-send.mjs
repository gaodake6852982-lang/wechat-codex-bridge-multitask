import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  assertWechatApiSuccess,
  withWechatContextFallback,
} from "./wechat-api-response.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workspaceDir = path.resolve(__dirname, "..");
const wechatMediaModulePath = path.join(
  workspaceDir,
  "node_modules",
  "wechat-acp",
  "dist",
  "src",
  "weixin",
  "media.js",
);

const BASE_INFO = {
  channel_version: "1.0.2",
};

export function createUploadRequestBody({
  toUserId,
  fileKey,
  fileSize,
  encryptedSize,
  md5,
  aesKeyHex,
}) {
  return {
    to_user_id: toUserId,
    filekey: fileKey,
    media_type: 3,
    rawsize: fileSize,
    filesize: encryptedSize,
    rawfilemd5: md5,
    no_need_thumb: true,
    aeskey: aesKeyHex,
  };
}

export function getEncryptedSize(fileSize) {
  const blockSize = 16;
  const remainder = fileSize % blockSize;
  const padding = remainder === 0 ? blockSize : blockSize - remainder;
  return fileSize + padding;
}

export function makeSafeFileKey(fileName) {
  return crypto.randomBytes(16).toString("hex");
}

export function encodeMessageAesKey(aesKeyHex) {
  return Buffer.from(aesKeyHex, "utf-8").toString("base64");
}

export function buildFileMessageItem({
  fileName,
  fileSize,
  md5,
  downloadParam,
  aesKeyHex,
}) {
  return {
    type: 4,
    file_item: {
      file_name: fileName,
      len: String(fileSize),
      md5,
      media: {
        encrypt_query_param: downloadParam,
        aes_key: encodeMessageAesKey(aesKeyHex),
        encrypt_type: 1,
      },
    },
  };
}

export function buildFileMessageBody({
  toUserId,
  fromUserId = "",
  sessionId,
  contextToken,
  fileName,
  fileSize,
  md5,
  downloadParam,
  aesKeyHex,
  clientId = `wechat-acp-${crypto.randomUUID()}`,
}) {
  const msg = {
    from_user_id: fromUserId,
    to_user_id: toUserId,
    client_id: clientId,
    message_type: 2,
    message_state: 2,
    item_list: [
      buildFileMessageItem({
        fileName,
        fileSize,
        md5,
        downloadParam,
        aesKeyHex,
      }),
    ],
  };

  if (sessionId) {
    msg.session_id = sessionId;
  }

  if (contextToken) {
    msg.context_token = contextToken;
  }

  return { msg };
}

async function loadWechatModules() {
  const mediaModule = await import(pathToFileURL(wechatMediaModulePath).href);
  return { mediaModule };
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

async function readFileMetadata(filePath) {
  const buffer = await fs.readFile(filePath);
  const md5 = crypto.createHash("md5").update(buffer).digest("hex");
  const aesKey = crypto.randomBytes(16);
  const aesKeyHex = aesKey.toString("hex");
  const fileName = path.basename(filePath);
  const fileKey = makeSafeFileKey(fileName);

  return {
    buffer,
    md5,
    aesKey,
    aesKeyHex,
    fileKey,
    fileSize: buffer.length,
    fileName,
  };
}

export async function sendFileAttachment({
  filePath,
  toUserId,
  fromUserId = "",
  sessionId,
  contextToken,
  baseUrl,
  token,
  cdnBaseUrl,
}) {
  const { mediaModule } = await loadWechatModules();
  const metadata = await readFileMetadata(filePath);

  const uploadResp = await postWechatJson({
    baseUrl,
    token,
    endpoint: "ilink/bot/getuploadurl",
    label: "getUploadUrl",
    body: createUploadRequestBody({
      toUserId,
      fileKey: metadata.fileKey,
      fileSize: metadata.fileSize,
      encryptedSize: getEncryptedSize(metadata.fileSize),
      md5: metadata.md5,
      aesKeyHex: metadata.aesKeyHex,
    }),
  });

  const uploadParam = uploadResp.upload_param ?? uploadResp.upload_full_url;
  if (!uploadParam) {
    throw new Error("WeChat upload URL response missing upload_param");
  }

  const downloadParam = await mediaModule.uploadToCdn({
    buffer: metadata.buffer,
    aesKey: metadata.aesKey,
    uploadParam,
    filekey: metadata.fileKey,
    cdnBaseUrl,
  });

  const clientId = `wechat-acp-${crypto.randomUUID()}`;
  await withWechatContextFallback({
    contextToken,
    sessionId,
    attempt: (activeContextToken, activeSessionId) =>
      postWechatJson({
        baseUrl,
        token,
        endpoint: "ilink/bot/sendmessage",
        label: "sendFileAttachment",
        body: buildFileMessageBody({
          toUserId,
          fromUserId,
          sessionId: activeSessionId,
          contextToken: activeContextToken,
          fileName: metadata.fileName,
          fileSize: metadata.fileSize,
          md5: metadata.md5,
          downloadParam,
          aesKeyHex: metadata.aesKeyHex,
          clientId,
        }),
      }),
  });

  return {
    fileName: metadata.fileName,
    filePath,
  };
}
