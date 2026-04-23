export function hasProgressDeliveryTarget(meta) {
  if (!meta) {
    return false;
  }

  if (meta.contextToken) {
    return true;
  }

  return Boolean(meta.sessionId && meta.fromUserId);
}
