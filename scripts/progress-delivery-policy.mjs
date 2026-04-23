const ALWAYS_ALLOWED_STAGES = new Set([
  "mode_detailed",
  "mode_concise",
  "file_received",
  "generating_result",
  "failed",
  "completed",
  "completed_with_file",
]);

const TURN_KICKOFF_STAGES = new Set([
  "received",
  "skill_detected",
]);

export function createProgressDeliveryState() {
  return {
    turnTextSent: false,
    blocked: false,
  };
}

export function resetProgressDeliveryState(state) {
  state.turnTextSent = false;
  state.blocked = false;
}

export function shouldSendProgressText(state, stage) {
  if (state.blocked && stage !== "failed" && stage !== "completed" && stage !== "completed_with_file") {
    return false;
  }

  if (ALWAYS_ALLOWED_STAGES.has(stage)) {
    return true;
  }

  if (TURN_KICKOFF_STAGES.has(stage)) {
    return !state.turnTextSent;
  }

  return false;
}

export function markProgressTextSent(state, stage) {
  if (TURN_KICKOFF_STAGES.has(stage)) {
    state.turnTextSent = true;
  }
}

export function markProgressTextBlocked(state) {
  state.blocked = true;
}
