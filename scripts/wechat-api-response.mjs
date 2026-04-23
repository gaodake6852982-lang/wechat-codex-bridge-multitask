export function assertWechatApiSuccess(response, label = "wechat_api") {
  const ret = response?.ret ?? 0;
  const errcode = response?.errcode ?? 0;

  if (ret === 0 && errcode === 0) {
    return response;
  }

  const errmsg = String(response?.errmsg || "unknown error");
  throw new Error(`${label} failed: ret=${ret} errcode=${errcode} errmsg=${errmsg}`);
}

export function isWechatContextExpiredError(error) {
  const message = String(error?.message || error || "");
  return /\bret=-2\b/i.test(message) || /context token/i.test(message);
}

export async function withWechatContextFallback({ contextToken, sessionId, attempt }) {
  const normalizedContextToken = contextToken || undefined;
  const normalizedSessionId = sessionId || undefined;
  const fallbacks = [];
  const seen = new Set();

  function queueFallback(activeContextToken, activeSessionId) {
    const key = `${activeContextToken ?? ""}::${activeSessionId ?? ""}`;
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    fallbacks.push([activeContextToken, activeSessionId]);
  }

  queueFallback(normalizedContextToken, normalizedSessionId);
  if (normalizedContextToken) {
    queueFallback(undefined, normalizedSessionId);
  }
  if (normalizedSessionId) {
    queueFallback(undefined, undefined);
  }

  let lastError = null;
  for (const [activeContextToken, activeSessionId] of fallbacks) {
    try {
      return await attempt(activeContextToken, activeSessionId);
    } catch (error) {
      lastError = error;
      if (!isWechatContextExpiredError(error)) {
        throw error;
      }
    }
  }

  throw lastError;
}
