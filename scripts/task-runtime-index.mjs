export function createTaskRuntimeIndex() {
  return new Map();
}

export function rememberTaskRuntime(index, runtime) {
  index.set(runtime.sessionKey, { ...runtime });
}

export function resolveTaskRuntime(index, sessionKey) {
  return index.get(sessionKey) ?? null;
}

export function updateTaskRuntimeReplyMeta(index, sessionKey, patch) {
  const current = index.get(sessionKey);
  if (!current) {
    return null;
  }

  const next = { ...current, ...patch };
  index.set(sessionKey, next);
  return next;
}

export function clearTaskRuntime(index, sessionKey) {
  index.delete(sessionKey);
}
