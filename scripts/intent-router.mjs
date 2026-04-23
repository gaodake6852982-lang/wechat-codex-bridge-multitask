import { classifyIntentAsync, shouldInvokeModelClassifier } from "./intent-classifier.mjs";
import { normalizeIntentText } from "./intent-normalizer.mjs";
import { resolveIntentByRules } from "./intent-rule-engine.mjs";
import { formatIntentTelemetry } from "./intent-telemetry.mjs";

export async function resolveIntentRoute({
  workspaceDir = "",
  text,
  tasks = [],
  knownTaskNumbers = [],
  activeTaskNumbers = [],
  intentConfig = {},
}) {
  const normalizedText = normalizeIntentText(text);
  const ruleResult = resolveIntentByRules({
    text: normalizedText,
    activeTaskNumbers,
    knownTaskNumbers,
    tasks,
  });
  const classifierResult = shouldInvokeModelClassifier(ruleResult.command)
    ? await classifyIntentAsync({
        workspaceDir,
        text,
        normalizedText,
        activeTaskNumbers,
        knownTaskNumbers,
        tasks,
        config: intentConfig,
      })
    : {
        enabled: false,
        provider: intentConfig?.classifier?.provider || "heuristic",
        mode: intentConfig?.classifier?.mode || "shadow",
        result: null,
      };

  let finalCommand = ruleResult.command;
  const classifierCommand = classifierResult?.result?.command;
  const classifierConfidence = classifierResult?.result?.confidence ?? 0;
  const overrideThreshold = intentConfig?.classifier?.overrideThreshold ?? 0.9;

  if (
    classifierResult?.enabled &&
    classifierResult.mode === "active" &&
    classifierCommand &&
    classifierConfidence >= overrideThreshold &&
    finalCommand.kind === "new_task"
  ) {
    finalCommand = classifierCommand;
  }

  return {
    command: finalCommand,
    diagnostics: {
      normalizedText,
      ruleResult,
      classifierResult,
      telemetryText: formatIntentTelemetry({
        normalizedText,
        ruleResult,
        classifierResult,
        finalCommand,
      }),
    },
  };
}
