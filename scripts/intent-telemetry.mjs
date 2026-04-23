export function formatIntentTelemetry({ normalizedText = "", ruleResult, classifierResult, finalCommand }) {
  const parts = [
    `normalized="${normalizedText}"`,
    `rule=${ruleResult?.command?.kind || "unknown"}`,
    `rule_conf=${String(ruleResult?.diagnostics?.confidence ?? "")}`,
    `classifier_provider=${classifierResult?.provider || "none"}`,
    `classifier=${classifierResult?.result?.intent || "none"}`,
    `classifier_conf=${String(classifierResult?.result?.confidence ?? "")}`,
    `final=${finalCommand?.kind || "unknown"}`,
  ];
  if (classifierResult?.error) {
    parts.push(`classifier_error=${classifierResult.error}`);
  }
  return `Intent decision: ${parts.join(" | ")}`;
}
