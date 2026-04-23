import { resolveAttachmentState } from "./attachment-context.mjs";
import { decideTaskRoute } from "./task-routing.mjs";
import { parseTaskCommand } from "./task-command-parser.mjs";

export function resolveTaskDispatch({
  text,
  commandOverride = null,
  tasks = [],
  knownTaskNumbers = [],
  activeTaskNumbers = [],
  currentAttachmentPaths = [],
  pendingAttachmentContext = null,
  now = Date.now(),
}) {
  const command =
    commandOverride ??
    parseTaskCommand({
      text,
      activeTaskNumbers,
      knownTaskNumbers,
      tasks,
    });

  if (
    command.kind === "empty" ||
    command.kind === "help" ||
    command.kind === "task_result_question" ||
    command.kind === "list" ||
    command.kind === "cleanup_completed" ||
    command.kind === "clear_all"
  ) {
    return { kind: command.kind, command };
  }

  if (command.kind === "status" || command.kind === "cancel" || command.kind === "resend") {
    return { kind: command.kind, command, taskNumber: command.taskNumber };
  }

  if (command.kind === "ambiguous_target" || command.kind === "unknown_target") {
    return { kind: command.kind };
  }

  const attachmentState = resolveAttachmentState({
    text,
    isAttachmentOnly: false,
    currentAttachmentPaths,
    pendingAttachmentContext,
    now,
  });

  const routeDecision = decideTaskRoute({
    userText: text,
    attachmentSelectionSource: attachmentState.attachmentSelectionSource,
    attachmentPaths: attachmentState.selectedAttachmentPaths,
  });

  return {
    kind: "start_task",
    command,
    taskNumber: command.taskNumber,
    routeDecision,
    selectedAttachmentPaths: routeDecision.useSelectedAttachment
      ? attachmentState.selectedAttachmentPaths
      : [],
    selectedAttachmentKind: routeDecision.useSelectedAttachment
      ? attachmentState.selectedAttachmentKind
      : "none",
    attachmentSelectionSource: attachmentState.attachmentSelectionSource,
    nextPendingAttachmentContext: attachmentState.nextPendingAttachmentContext,
  };
}
