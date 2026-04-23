import fs from "node:fs/promises";
import path from "node:path";

const DEFAULT_PENDING_SUMMARY = "结果已生成，待自动补发。";
const DEFAULT_PENDING_FILE_SUMMARY = "结果文件已生成，待自动补发。";
const MAX_PENDING_SUMMARY_LENGTH = 80;

function uniqueFiles(files) {
  return [...new Set((Array.isArray(files) ? files : []).filter(Boolean))];
}

function clampSummary(text) {
  const normalized = String(text || "").replace(/\s+/g, " ").trim();
  if (!normalized) {
    return "";
  }

  const firstSentence = normalized.split(/(?<=[。！？!?])/u)[0]?.trim() || normalized;
  const firstChunk = firstSentence.length > MAX_PENDING_SUMMARY_LENGTH
    ? firstSentence.slice(0, MAX_PENDING_SUMMARY_LENGTH - 3).trimEnd()
    : firstSentence;

  return firstChunk.length < normalized.length ? `${firstChunk}...` : firstChunk;
}

async function readStore(filePath) {
  try {
    const raw = await fs.readFile(filePath, "utf-8");
    return JSON.parse(raw);
  } catch (error) {
    if (error && typeof error === "object" && error.code === "ENOENT") {
      return {};
    }
    throw error;
  }
}

async function writeStore(filePath, store) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(store, null, 2)}\n`, "utf-8");
}

export async function loadPendingDelivery(filePath, userId) {
  const store = await readStore(filePath);
  return store[userId] ?? null;
}

export async function listPendingDeliveryUserIds(filePath) {
  const store = await readStore(filePath);
  return Object.keys(store).sort();
}

export function createPendingDeliveryPayload(current = {}, payload = {}) {
  const files = uniqueFiles([...(current.files ?? []), ...(payload.files ?? [])]);
  const summary =
    clampSummary(
      payload.summary ??
        current.summary ??
        payload.text ??
        (files.length > 0 ? DEFAULT_PENDING_FILE_SUMMARY : DEFAULT_PENDING_SUMMARY),
    ) ||
    (files.length > 0 ? DEFAULT_PENDING_FILE_SUMMARY : DEFAULT_PENDING_SUMMARY);
  const failureReason = String(
    payload.failureReason ?? current.failureReason ?? payload.reason ?? "",
  ).trim();

  const next = {
    files,
    summary,
    updatedAt: payload.updatedAt ?? new Date().toISOString(),
  };

  if (failureReason) {
    next.failureReason = failureReason;
  }

  return next;
}

export async function savePendingDelivery(filePath, userId, payload) {
  const store = await readStore(filePath);
  store[userId] = payload;
  await writeStore(filePath, store);
}

export async function clearPendingDelivery(filePath, userId) {
  const store = await readStore(filePath);
  if (!(userId in store)) {
    return;
  }
  delete store[userId];
  await writeStore(filePath, store);
}
