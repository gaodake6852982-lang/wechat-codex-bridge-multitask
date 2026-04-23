import { parseTaskCommand } from "./task-command-parser.mjs";

export function resolveIntentByRules({
  text,
  activeTaskNumbers = [],
  knownTaskNumbers = [],
  tasks = [],
}) {
  const command = parseTaskCommand({
    text,
    activeTaskNumbers,
    knownTaskNumbers,
    tasks,
  });

  return {
    command,
    diagnostics: {
      source: "rule_engine",
      confidence: command.kind === "new_task" ? 0.55 : 0.99,
      matchedBy: command.kind,
    },
  };
}
