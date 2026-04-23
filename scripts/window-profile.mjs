import fs from "node:fs/promises";
import path from "node:path";

export function normalizeWindowLabel(label) {
  const normalized = String(label || "").trim().replace(/\s+/g, " ");
  return normalized.slice(0, 60);
}

export async function loadWindowProfile(profilePath) {
  try {
    const raw = await fs.readFile(profilePath, "utf-8");
    const parsed = JSON.parse(raw);
    const label = normalizeWindowLabel(parsed?.label);
    if (!label) {
      return null;
    }
    return {
      label,
      botId: String(parsed?.botId || "").trim(),
      updatedAt: String(parsed?.updatedAt || "").trim(),
    };
  } catch (error) {
    if (error?.code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

export async function saveWindowProfile(profilePath, input) {
  const label = normalizeWindowLabel(input?.label);
  if (!label) {
    return null;
  }

  const payload = {
    label,
    botId: String(input?.botId || "").trim(),
    updatedAt: String(input?.updatedAt || "").trim(),
  };

  await fs.mkdir(path.dirname(profilePath), { recursive: true });
  await fs.writeFile(profilePath, JSON.stringify(payload, null, 2), "utf-8");
  return payload;
}

export function buildBridgeWindowTitle({
  label = "",
  botId = "",
  startedAt = "",
  isQrLogin = false,
}) {
  const parts = ["WeChat MultiTask Bridge"];
  if (isQrLogin) {
    parts.push("QR");
  }
  if (label) {
    parts.push(label);
  }
  if (botId) {
    parts.push(`Bot: ${botId}`);
  }
  if (startedAt) {
    parts.push(startedAt);
  }
  return parts.join(" | ");
}
