export const INTENT_KIND = Object.freeze({
  EMPTY: "empty",
  HELP: "help",
  LIST: "list",
  CLEAR_ALL: "clear_all",
  CLEANUP_COMPLETED: "cleanup_completed",
  FOLLOWUP: "followup",
  STATUS: "status",
  CANCEL: "cancel",
  RESEND: "resend",
  TASK_RESULT_QUESTION: "task_result_question",
  AMBIGUOUS_TARGET: "ambiguous_target",
  UNKNOWN_TARGET: "unknown_target",
  NEW_TASK: "new_task",
});

export const CLASSIFIER_INTENT = Object.freeze({
  NEW_TASK: "new_task",
  TASK_STATUS_QUERY: "task_status_query",
  TASK_RESULT_QUESTION: "task_result_question",
  TASK_FOLLOWUP: "task_followup",
  TASK_CANCEL: "task_cancel",
  TASK_RESEND: "task_resend",
  TASK_LIST: "task_list",
  TASK_CLEAR_ALL: "task_clear_all",
  HELP_INTRO: "help_intro",
  HELP_CAPABILITIES: "help_capabilities",
  SMALLTALK: "smalltalk",
  UNKNOWN: "unknown",
});

export const QUESTION_TYPE = Object.freeze({
  SKILL_INSTALL_TIME: "skill_install_time",
});

export function defaultIntentConfig() {
  return {
    enabled: true,
    classifier: {
      enabled: true,
      provider: "heuristic",
      mode: "shadow",
      overrideThreshold: 0.9,
      clarifyThreshold: 0.6,
      timeoutMs: 12000,
      model: "",
      logTelemetry: true,
    },
  };
}
