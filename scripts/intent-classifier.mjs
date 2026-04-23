import { CLASSIFIER_INTENT, QUESTION_TYPE } from "./intent-taxonomy.mjs";
import { classifyWithCodexExec } from "./intent-classifier-codex-exec.mjs";
import { parseTaskResultQuestion } from "./task-result-question.mjs";

function countMatches(text, patterns) {
  return patterns.reduce((count, pattern) => count + (pattern.test(text) ? 1 : 0), 0);
}

function latestTerminalTaskNumber(tasks = []) {
  return [...(Array.isArray(tasks) ? tasks : [])]
    .filter((task) => ["completed", "failed"].includes(task.status))
    .sort((left, right) => {
      const rightTime = Date.parse(right.updatedAt || right.createdAt || 0) || 0;
      const leftTime = Date.parse(left.updatedAt || left.createdAt || 0) || 0;
      return rightTime - leftTime || right.taskNumber - left.taskNumber;
    })[0]?.taskNumber;
}

function isTaskResultContinuationRequest(text) {
  const source = String(text || "");
  if (!source) {
    return false;
  }
  const referencesTaskResult =
    /(?:\d+\s*号任务(?:的)?结果|第?\d+\s*号任务结果|任务结果)/u.test(source);
  const asksForFurtherWork =
    /(?:找配图|配图|插图|重新编辑|再编辑|继续修改|继续加工|润色|改写|扩写|补充|重写|生成|发给我|发回给我|再发给我)/u.test(
      source,
    );
  return referencesTaskResult && asksForFurtherWork;
}

function scoreIntent(text, context = {}) {
  const source = String(text || "");
  const tasks = context.tasks || [];
  const statusScore = countMatches(source, [
    /进度/u,
    /到哪一步/u,
    /现在在做什么/u,
    /现在在调用什么skill/iu,
    /还要多久/u,
  ]);
  const helpIntroScore = countMatches(source, [
    /^你好$/u,
    /^hello$/iu,
    /介绍一下你自己/u,
    /你是谁/u,
  ]);
  const capabilityScore = countMatches(source, [
    /你有什么功能/u,
    /你能做什么/u,
    /你有哪些指令/u,
    /你都能做啥/u,
    /你有哪些本事/u,
    /能帮我做啥/u,
    /^帮助$/u,
  ]);
  const newTaskScore = countMatches(source, [
    /帮我/u,
    /整理/u,
    /生成/u,
    /查一下/u,
    /做成/u,
    /排版/u,
    /导出/u,
  ]);
  const resultQuestion = parseTaskResultQuestion({
    text: source,
    knownTaskNumbers: context.knownTaskNumbers || [],
    tasks,
  });

  if (resultQuestion) {
    return {
      intent: CLASSIFIER_INTENT.TASK_RESULT_QUESTION,
      confidence: 0.96,
      command: resultQuestion,
      reason: "historical_task_result_question",
    };
  }

  if (isTaskResultContinuationRequest(source)) {
    return {
      intent: CLASSIFIER_INTENT.NEW_TASK,
      confidence: 0.98,
      command: { kind: "new_task" },
      reason: "task_result_continuation_request",
    };
  }

  if (capabilityScore > 0) {
    return {
      intent: CLASSIFIER_INTENT.HELP_CAPABILITIES,
      confidence: 0.92,
      command: { kind: "help", topic: "capabilities" },
      reason: "capability_question",
    };
  }

  if (helpIntroScore > 0) {
    return {
      intent: CLASSIFIER_INTENT.HELP_INTRO,
      confidence: 0.9,
      command: { kind: "help", topic: "intro" },
      reason: "intro_question",
    };
  }

  if (
    /第1个|第2个|第3个|第一个|第二个|第三个/u.test(source) &&
    /(什么时候|何时|啥时候).*(安装|装的)|安装.*时间/u.test(source)
  ) {
    const taskNumber = latestTerminalTaskNumber(tasks);
    if (taskNumber) {
      return {
        intent: CLASSIFIER_INTENT.TASK_RESULT_QUESTION,
        confidence: 0.84,
        command: {
          kind: "task_result_question",
          questionType: QUESTION_TYPE.SKILL_INSTALL_TIME,
          taskNumber,
          skillOrdinal: source.includes("第2个") || source.includes("第二个") ? 2 : 1,
          source: "classifier_latest_terminal_task",
        },
        reason: "ordinal_install_time_question",
      };
    }
  }

  if (statusScore > 0 && newTaskScore === 0) {
    if ((context.activeTaskNumbers || []).length === 1) {
      return {
        intent: CLASSIFIER_INTENT.TASK_STATUS_QUERY,
        confidence: 0.82,
        command: {
          kind: "status",
          taskNumber: context.activeTaskNumbers[0],
        },
        reason: "single_active_task_status_question",
      };
    }
    return {
      intent: CLASSIFIER_INTENT.TASK_LIST,
      confidence: 0.72,
      command: { kind: "list" },
      reason: "generic_status_question_without_target",
    };
  }

  if (newTaskScore > 0) {
    return {
      intent: CLASSIFIER_INTENT.NEW_TASK,
      confidence: 0.7,
      command: { kind: "new_task" },
      reason: "action_request",
    };
  }

  return {
    intent: CLASSIFIER_INTENT.UNKNOWN,
    confidence: 0.3,
    command: null,
    reason: "no_strong_signal",
  };
}

export function classifyIntent({
  workspaceDir = "",
  text,
  normalizedText = "",
  activeTaskNumbers = [],
  knownTaskNumbers = [],
  tasks = [],
  config = {},
}) {
  const classifierConfig = config?.classifier ?? {};
  if (!config?.enabled || !classifierConfig.enabled) {
    return {
      enabled: false,
      provider: classifierConfig.provider || "heuristic",
      mode: classifierConfig.mode || "shadow",
      result: null,
    };
  }

  throw new Error("classifyIntent is now async; use classifyIntentAsync");
}

function mapStructuredIntentToCommand(structured) {
  if (!structured) {
    return null;
  }

  switch (structured.intent) {
    case "help_capabilities":
    case "capability_overview":
      return { kind: "help", topic: "capabilities" };
    case "help_intro":
      return { kind: "help", topic: "intro" };
    case "task_list":
      return { kind: "list" };
    case "task_status_query":
      if (structured.target_task_number != null) {
        return { kind: "status", taskNumber: structured.target_task_number };
      }
      return { kind: "list" };
    case "task_result_question":
      if (
        structured.target_task_number != null &&
        structured.question_type === QUESTION_TYPE.SKILL_INSTALL_TIME &&
        structured.skill_ordinal != null
      ) {
        return {
          kind: "task_result_question",
          questionType: QUESTION_TYPE.SKILL_INSTALL_TIME,
          taskNumber: structured.target_task_number,
          skillOrdinal: structured.skill_ordinal,
          source: "codex_exec_classifier",
        };
      }
      return null;
    case "new_task":
      return { kind: "new_task" };
    default:
      return null;
  }
}

function shouldInvokeModelClassifier(ruleCommand) {
  return new Set(["new_task", "list", "ambiguous_target"]).has(ruleCommand?.kind);
}

export async function classifyIntentAsync({
  workspaceDir = "",
  text,
  normalizedText = "",
  activeTaskNumbers = [],
  knownTaskNumbers = [],
  tasks = [],
  config = {},
}) {
  const classifierConfig = config?.classifier ?? {};
  if (!config?.enabled || !classifierConfig.enabled) {
    return {
      enabled: false,
      provider: classifierConfig.provider || "heuristic",
      mode: classifierConfig.mode || "shadow",
      result: null,
    };
  }

  if (classifierConfig.provider === "codex_exec") {
    const heuristicFirst = scoreIntent(normalizedText || text, {
      activeTaskNumbers,
      knownTaskNumbers,
      tasks,
    });

    if (heuristicFirst.command && heuristicFirst.confidence >= 0.88) {
      return {
        enabled: true,
        provider: "heuristic_short_circuit",
        mode: classifierConfig.mode || "shadow",
        result: {
          ...heuristicFirst,
          reason: `${heuristicFirst.reason}_short_circuit`,
        },
      };
    }

    const codexResult = await classifyWithCodexExec({
      workspaceDir,
      text,
      normalizedText,
      activeTaskNumbers,
      knownTaskNumbers,
      tasks,
      model: classifierConfig.model || "",
      timeoutMs: classifierConfig.timeoutMs || 12000,
    });

    const heuristicFallback = scoreIntent(normalizedText || text, {
      activeTaskNumbers,
      knownTaskNumbers,
      tasks,
    });
    const shouldUseHeuristicFallback =
      !codexResult.parsed ||
      codexResult.parsed.intent === CLASSIFIER_INTENT.UNKNOWN ||
      !mapStructuredIntentToCommand(codexResult.parsed);

    return {
      enabled: true,
      provider: "codex_exec",
      mode: classifierConfig.mode || "shadow",
      result: shouldUseHeuristicFallback
        ? {
            ...heuristicFallback,
            reason: codexResult.parsed ? "codex_exec_fallback_heuristic" : "codex_exec_error_fallback_heuristic",
            fallbackProvider: "heuristic",
            upstream: codexResult.parsed || null,
          }
        : {
            intent: codexResult.parsed.intent,
            confidence: codexResult.parsed.confidence,
            command: mapStructuredIntentToCommand(codexResult.parsed),
            reason: "codex_exec_classifier",
            needs_clarification: codexResult.parsed.needs_clarification,
            raw: codexResult.parsed,
          },
      rawAgentText: codexResult.rawAgentText || "",
      error: codexResult.ok ? "" : codexResult.error || "",
    };
  }

  const result = scoreIntent(normalizedText || text, {
    activeTaskNumbers,
    knownTaskNumbers,
    tasks,
  });

  return {
    enabled: true,
    provider: classifierConfig.provider || "heuristic",
    mode: classifierConfig.mode || "shadow",
    result,
  };
}

export { mapStructuredIntentToCommand, shouldInvokeModelClassifier };
