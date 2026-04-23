import { detectStatusQueryText } from "./progress-updates.mjs";
import { parseTaskResultQuestion } from "./task-result-question.mjs";

const LIST_PATTERN = /^任务列表$/u;
const CLEAR_ALL_PATTERN = /^任务清空$/u;
const CLEANUP_PATTERN = /^清理已完成任务?$/u;

const CONTINUE_PATTERN = /^继续\s*(\d+)号(?:任务)?$/u;
const STATUS_PATTERN = /^(?:(?:查|查看)\s*(\d+)号(?:任务)?\s*)?(?:进度|状态|到哪一步了?)$/u;
const CANCEL_PATTERN = /^取消\s*(\d+)号(?:任务)?$/u;
const CANCEL_REVERSED_PATTERN = /^(\d+)号(?:任务)?取消$/u;
const RESEND_PATTERN = /^补发\s*(\d+)号(?:任务)?$/u;
const BARE_TASK_REF_PATTERN = /^(?:任务)?\s*(\d+)号(?:任务)?$/u;

const IMPLICIT_CONTINUE_PATTERNS = [/^继续$/u, /^继续处理$/u, /^接着做$/u];

const GREETING_PATTERNS = [
  /^你好[吗啊呀呢]?$/u,
  /^嗨[吗啊呀呢]?$/u,
  /^hello$/iu,
  /^hi$/iu,
];

const HELP_INTRO_PATTERNS = [
  /^介绍一下你自己$/u,
  /^介绍下你自己$/u,
  /^你是谁$/u,
  /^你是干什么的$/u,
  /^你叫什么$/u,
  /^自我介绍$/u,
];

const HELP_CAPABILITY_PATTERNS = [
  /^你有什么功能$/u,
  /^你都能做啥$/u,
  /^你都能做什么$/u,
  /^你能做什么$/u,
  /^你会什么$/u,
  /^怎么用你$/u,
  /^你有哪些指令$/u,
  /^你有什么指令$/u,
  /^帮助$/u,
  /^功能介绍$/u,
  /^使用说明$/u,
  /^能帮我做啥$/u,
];

function isKnownTaskNumber(taskNumber, knownTaskNumbers) {
  return new Set(knownTaskNumbers).has(taskNumber);
}

function splitClauses(source) {
  return String(source || "")
    .split(/[，,。！？；\n\r]+/u)
    .map((part) => part.trim())
    .filter(Boolean);
}

function isGreetingClause(clause) {
  return GREETING_PATTERNS.some((pattern) => pattern.test(clause));
}

function isIntroClause(clause) {
  return HELP_INTRO_PATTERNS.some((pattern) => pattern.test(clause));
}

function isCapabilityClause(clause) {
  return HELP_CAPABILITY_PATTERNS.some((pattern) => pattern.test(clause));
}

function detectHelpIntent(source) {
  const clauses = splitClauses(source);
  if (clauses.length === 0) {
    return null;
  }

  const hasIntro = clauses.some((clause) => isIntroClause(clause));
  const hasCapability = clauses.some((clause) => isCapabilityClause(clause));
  const allHelpLike = clauses.every(
    (clause) => isGreetingClause(clause) || isIntroClause(clause) || isCapabilityClause(clause),
  );

  if (!allHelpLike) {
    return null;
  }

  if (hasCapability) {
    return { kind: "help", topic: "capabilities" };
  }

  if (hasIntro || clauses.every((clause) => isGreetingClause(clause))) {
    return { kind: "help", topic: "intro" };
  }

  return null;
}

export function parseTaskCommand({ text, activeTaskNumbers = [], knownTaskNumbers = [], tasks = [] }) {
  const source = String(text || "").trim();
  if (!source) {
    return { kind: "empty" };
  }

  const historicalQuestion = parseTaskResultQuestion({
    text: source,
    knownTaskNumbers,
    tasks,
  });
  if (historicalQuestion) {
    return historicalQuestion;
  }

  const helpIntent = detectHelpIntent(source);
  if (helpIntent) {
    return helpIntent;
  }

  if (LIST_PATTERN.test(source)) {
    return { kind: "list" };
  }

  if (CLEAR_ALL_PATTERN.test(source)) {
    return { kind: "clear_all" };
  }

  if (CLEANUP_PATTERN.test(source)) {
    return { kind: "cleanup_completed" };
  }

  const continueMatch = source.match(CONTINUE_PATTERN);
  if (continueMatch) {
    return { kind: "followup", taskNumber: Number(continueMatch[1]) };
  }

  const statusMatch = source.match(STATUS_PATTERN);
  if (statusMatch) {
    if (statusMatch[1]) {
      return { kind: "status", taskNumber: Number(statusMatch[1]) };
    }
    return { kind: "list" };
  }

  const cancelMatch = source.match(CANCEL_PATTERN);
  if (cancelMatch) {
    return { kind: "cancel", taskNumber: Number(cancelMatch[1]) };
  }

  const cancelReversedMatch = source.match(CANCEL_REVERSED_PATTERN);
  if (cancelReversedMatch) {
    return { kind: "cancel", taskNumber: Number(cancelReversedMatch[1]) };
  }

  const resendMatch = source.match(RESEND_PATTERN);
  if (resendMatch) {
    return { kind: "resend", taskNumber: Number(resendMatch[1]) };
  }

  const isImplicitContinue = IMPLICIT_CONTINUE_PATTERNS.some((pattern) => pattern.test(source));
  const isStatusQuery = detectStatusQueryText(source);
  if (isImplicitContinue || isStatusQuery) {
    if (activeTaskNumbers.length === 1) {
      return {
        kind: isStatusQuery ? "status" : "followup",
        taskNumber: activeTaskNumbers[0],
      };
    }

    if (activeTaskNumbers.length > 1) {
      return { kind: "ambiguous_target" };
    }

    if (isStatusQuery) {
      return { kind: "list" };
    }
  }

  const bareTaskRefMatch = source.match(BARE_TASK_REF_PATTERN);
  if (bareTaskRefMatch) {
    const taskNumber = Number(bareTaskRefMatch[1]);
    if (!isKnownTaskNumber(taskNumber, knownTaskNumbers)) {
      return { kind: "unknown_target", taskNumber };
    }
  }

  return { kind: "new_task" };
}
