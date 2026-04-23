import { detectStatusQueryText } from "./progress-updates.mjs";

const RETRY_PATTERNS = [
  /^1$/,
  /^继续$/,
  /^补发/,
  /^上次结果$/,
  /^刚才的结果/,
  /^发回来/,
  /^发结果/,
  /^领取结果$/,
  /上次.*(结果|文件|文档)/,
  /刚才.*(结果|文件|文档)/,
  /(补发|重发).*(结果|文件|文档)/,
  /发回.*(结果|文件|文档)/,
];

export function shouldFlushPendingDelivery(text) {
  const normalized = String(text || "").trim();
  if (!normalized) {
    return false;
  }

  return RETRY_PATTERNS.some((pattern) => pattern.test(normalized));
}

export function shouldAutoFlushPendingStatusQuery({
  text,
  activeTask = false,
  hasPendingDelivery = false,
  activeTaskCount,
  resendableTaskNumbers = [],
}) {
  const normalizedActiveTaskCount =
    typeof activeTaskCount === "number" ? activeTaskCount : activeTask ? 1 : 0;
  const normalizedPendingCount =
    resendableTaskNumbers.length > 0 ? resendableTaskNumbers.length : hasPendingDelivery ? 1 : 0;

  if (normalizedActiveTaskCount > 0 || normalizedPendingCount !== 1) {
    return false;
  }

  if (shouldFlushPendingDelivery(text)) {
    return false;
  }

  return detectStatusQueryText(text);
}
