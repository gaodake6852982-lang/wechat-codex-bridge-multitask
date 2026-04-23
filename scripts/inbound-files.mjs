import fs from "node:fs/promises";
import path from "node:path";

import { parseAesKey, downloadAndDecrypt } from "../node_modules/wechat-acp/dist/src/weixin/media.js";
import { MessageItemType } from "../node_modules/wechat-acp/dist/src/weixin/types.js";

function getFileNameFromUri(uri) {
  const rawName = uri.split("/").pop() || "attachment.txt";
  return rawName.replace(/[<>:"\\|?*\x00-\x1f]/g, "_");
}

function sanitizeFileName(name) {
  return String(name || "attachment").replace(/[<>:"\\|?*\x00-\x1f]/g, "_");
}

function buildInboxName(originalName) {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  return `${stamp}-${originalName}`;
}

async function writeInboxFile(workspaceDir, fileName, content) {
  const inboxDir = path.join(workspaceDir, "inbox");
  const safeName = buildInboxName(sanitizeFileName(fileName));
  const fullPath = path.join(inboxDir, safeName);
  await fs.mkdir(inboxDir, { recursive: true });
  await fs.writeFile(fullPath, content);
  return {
    fullPath,
    relativePath: `inbox/${safeName}`,
  };
}

function defaultDownloadAttachmentBuffer({ media, cdnBaseUrl }) {
  const aesKey = parseAesKey(media);
  if (!aesKey || !media?.encrypt_query_param) {
    throw new Error("attachment media is missing AES key or encrypted query param");
  }
  return downloadAndDecrypt(media.encrypt_query_param, aesKey, cdnBaseUrl);
}

export function extractMaterializedLocalPaths(blocks, workspaceDir) {
  const paths = [];

  for (const block of blocks ?? []) {
    if (block?.type !== "text" || typeof block.text !== "string") {
      continue;
    }

    const match = block.text.match(/inbox\/[^\s]+/i);
    if (!match) {
      continue;
    }

    const relPath = match[0].replaceAll("/", path.sep);
    paths.push(path.join(workspaceDir, relPath));
  }

  return Array.from(new Set(paths));
}

export function appendLocalFileHints(blocks, filePaths, workspaceDir) {
  const hints = filePaths.map((filePath) => {
    const relativePath = path.relative(workspaceDir, filePath).split(path.sep).join("/");
    return {
      type: "text",
      text: `Previously uploaded local file available for this task: ${relativePath}`,
    };
  });

  return [...blocks, ...hints];
}

async function materializeResourceBlock(block, workspaceDir) {
  const fileName = buildInboxName(getFileNameFromUri(block.resource.uri));
  const fullPath = path.join(workspaceDir, "inbox", fileName);

  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, block.resource.text, "utf-8");

  return {
    type: "text",
    text: `Attached text file saved to local workspace file: inbox/${fileName}`,
  };
}

async function materializeBinaryAttachments(messageItems, workspaceDir, options) {
  const output = [];
  const {
    cdnBaseUrl = "",
    downloadAttachmentBuffer = defaultDownloadAttachmentBuffer,
    skipFileNames = new Set(),
  } = options;

  for (const item of messageItems ?? []) {
    if (item?.type === MessageItemType.FILE && item.file_item?.media) {
      const fileName = item.file_item.file_name || "attachment";
      if (skipFileNames.has(sanitizeFileName(fileName).toLowerCase())) {
        continue;
      }
      const buffer = await downloadAttachmentBuffer({
        item,
        fileName,
        media: item.file_item.media,
        encryptQueryParam: item.file_item.media.encrypt_query_param,
        cdnBaseUrl,
      });
      const saved = await writeInboxFile(workspaceDir, fileName, buffer);
      output.push({
        type: "text",
        text: `Attached file saved to local workspace file: ${saved.relativePath}`,
      });
      continue;
    }

    if (item?.type === MessageItemType.IMAGE && item.image_item?.media) {
      const ext = item.image_item?.image_ext || "jpg";
      const fileName = `image.${ext}`;
      const buffer = await downloadAttachmentBuffer({
        item,
        fileName,
        media: item.image_item.media,
        encryptQueryParam: item.image_item.media.encrypt_query_param,
        cdnBaseUrl,
      });
      const saved = await writeInboxFile(workspaceDir, fileName, buffer);
      output.push({
        type: "text",
        text: `Attached file saved to local workspace file: ${saved.relativePath}`,
      });
    }
  }

  return output;
}

export async function materializeInboundFiles(blocks, workspaceDir, options = {}) {
  const output = [];
  const resourceFileNames = new Set();

  for (const block of blocks ?? []) {
    output.push(block);

    if (block.type !== "resource" || !block.resource?.text || !block.resource?.uri) {
      continue;
    }

    resourceFileNames.add(getFileNameFromUri(block.resource.uri).toLowerCase());
    output.push(await materializeResourceBlock(block, workspaceDir));
  }

  const binaryHints = await materializeBinaryAttachments(
    options.messageItems,
    workspaceDir,
    {
      ...options,
      skipFileNames: resourceFileNames,
    },
  );
  return [...output, ...binaryHints];
}
