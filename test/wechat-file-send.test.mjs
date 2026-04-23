import test from "node:test";
import assert from "node:assert/strict";

import {
  buildFileMessageItem,
  buildFileMessageBody,
  createUploadRequestBody,
  getEncryptedSize,
  makeSafeFileKey,
} from "../scripts/wechat-file-send.mjs";

test("createUploadRequestBody builds the expected file upload request", () => {
  const result = createUploadRequestBody({
    toUserId: "user-1",
    fileKey: "file-key-1",
    fileSize: 1024,
    encryptedSize: 1040,
    md5: "0123456789abcdef0123456789abcdef",
    aesKeyHex: "00112233445566778899aabbccddeeff",
  });

  assert.deepEqual(result, {
    to_user_id: "user-1",
    filekey: "file-key-1",
    media_type: 3,
    rawsize: 1024,
    filesize: 1040,
    rawfilemd5: "0123456789abcdef0123456789abcdef",
    no_need_thumb: true,
    aeskey: "00112233445566778899aabbccddeeff",
  });
});

test("getEncryptedSize returns AES-ECB ciphertext size with PKCS padding", () => {
  assert.equal(getEncryptedSize(1), 16);
  assert.equal(getEncryptedSize(16), 32);
  assert.equal(getEncryptedSize(17), 32);
  assert.equal(getEncryptedSize(1024), 1040);
});

test("makeSafeFileKey returns a 16-byte hex file key", () => {
  const result = makeSafeFileKey("gongwen-output.docx");

  assert.match(result, /^[0-9a-f]{32}$/);
});

test("buildFileMessageItem builds a WeChat file attachment item", () => {
  const aesKeyHex = "00112233445566778899aabbccddeeff";
  const result = buildFileMessageItem({
    fileName: "answer.docx",
    fileSize: 2048,
    md5: "fedcba9876543210fedcba9876543210",
    downloadParam: "download-param",
    aesKeyHex,
  });

  assert.deepEqual(result, {
    type: 4,
    file_item: {
      file_name: "answer.docx",
      len: "2048",
      md5: "fedcba9876543210fedcba9876543210",
      media: {
        encrypt_query_param: "download-param",
        aes_key: Buffer.from(aesKeyHex, "utf-8").toString("base64"),
        encrypt_type: 1,
      },
    },
  });
});

test("buildFileMessageBody omits context_token when no context is available", () => {
  const body = buildFileMessageBody({
    toUserId: "user-1",
    fileName: "answer.docx",
    fileSize: 2048,
    md5: "fedcba9876543210fedcba9876543210",
    downloadParam: "download-param",
    aesKeyHex: "00112233445566778899aabbccddeeff",
    clientId: "client-3",
  });

  assert.deepEqual(body, {
    msg: {
      from_user_id: "",
      to_user_id: "user-1",
      client_id: "client-3",
      message_type: 2,
      message_state: 2,
      item_list: [
        {
          type: 4,
          file_item: {
            file_name: "answer.docx",
            len: "2048",
            md5: "fedcba9876543210fedcba9876543210",
            media: {
              encrypt_query_param: "download-param",
              aes_key: Buffer.from("00112233445566778899aabbccddeeff", "utf-8").toString("base64"),
              encrypt_type: 1,
            },
          },
        },
      ],
    },
  });
});

test("buildFileMessageBody includes from_user_id and session_id when provided", () => {
  const body = buildFileMessageBody({
    toUserId: "user-1",
    fromUserId: "bot-1",
    sessionId: "session-1",
    contextToken: "ctx-1",
    fileName: "answer.docx",
    fileSize: 2048,
    md5: "fedcba9876543210fedcba9876543210",
    downloadParam: "download-param",
    aesKeyHex: "00112233445566778899aabbccddeeff",
    clientId: "client-4",
  });

  assert.deepEqual(body, {
    msg: {
      from_user_id: "bot-1",
      to_user_id: "user-1",
      client_id: "client-4",
      session_id: "session-1",
      message_type: 2,
      message_state: 2,
      context_token: "ctx-1",
      item_list: [
        {
          type: 4,
          file_item: {
            file_name: "answer.docx",
            len: "2048",
            md5: "fedcba9876543210fedcba9876543210",
            media: {
              encrypt_query_param: "download-param",
              aes_key: Buffer.from("00112233445566778899aabbccddeeff", "utf-8").toString("base64"),
              encrypt_type: 1,
            },
          },
        },
      ],
    },
  });
});
