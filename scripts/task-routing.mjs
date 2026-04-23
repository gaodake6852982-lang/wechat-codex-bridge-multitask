import { detectGongwenFastPath } from "./gongwen-fast-path.mjs";
import { detectDocxFastPath } from "./docx-fast-path.mjs";

const ATTACHMENT_REFERENCE_PATTERNS = [
  /\u8fd9\u4e2a\u6587\u6863/,
  /\u8fd9\u4e2a\u6587\u4ef6/,
  /\u8fd9\u5f20\u56fe/,
  /\u8fd9\u5f20\u56fe\u7247/,
  /\u8fd9\u4e24\u5f20\u56fe/,
  /\u56fe\u7247\u91cc/,
  /\u56fe\u4e2d/,
  /\u8f93\u5165\u7684\u56fe\u7247/,
  /\u521a\u53d1\u7684\u56fe/,
  /\u521a\u53d1\u7684\u56fe\u7247/,
  /\u4e0a\u9762\u7684\u56fe/,
  /\u4e0a\u9762\u7684\u56fe\u7247/,
  /\u539f\u56fe/,
  /\u8fd9\u4efd\u6587\u6863/,
  /\u8fd9\u4efd\u6587\u4ef6/,
  /\u8fd9\u4efd\u6750\u6599/,
  /\u521a\u53d1\u7684\u6587\u4ef6/,
  /\u521a\u53d1\u7684\u6587\u6863/,
  /\u9644\u4ef6/,
  /\u4e0a\u9762\u7684\u6587\u6863/,
  /\u4e0a\u9762\u7684\u6587\u4ef6/,
  /\u53d1\u7ed9\u4f60\u7684\u6587\u6863/,
  /\u53d1\u7ed9\u4f60\u7684\u6587\u4ef6/,
  /\u628a\u5b83/,
  /\u628a\u8fd9\u4e2a/,
];

const ATTACHMENT_OPERATION_PATTERNS = [
  /\u7ffb\u8bd1/,
  /\u603b\u7ed3/,
  /\u6458\u8981/,
  /\u63d0\u70bc/,
  /\u6574\u7406/,
  /\u6da6\u8272/,
  /\u6539\u5199/,
  /\u91cd\u5199/,
  /\u6821\u5bf9/,
  /\u5ba1\u6821/,
  /\u63d0\u53d6/,
  /\u62bd\u53d6/,
  /\u6392\u7248/,
  /\u6253\u7801/,
  /\u6a21\u7cca/,
  /\u906e\u6321/,
  /\u906e\u4f4f/,
  /\u9690\u85cf/,
  /\u6d88\u9664/,
  /\u6298\u53e0/,
  /\u8f6c\u6210/,
  /\u8f6c\u6362/,
  /\u5bfc\u51fa/,
  /\u5206\u6790/,
  /\u68b3\u7406/,
  /\u5f52\u7eb3/,
  /\u6269\u5199/,
  /\u538b\u7f29/,
  /\u505a\u6210/,
  /\u5904\u7406\u4e00\u4e0b/,
  /\u5904\u7406/,
  /\u770b\u4e00\u4e0b/,
  /\u770b\u4e0b/,
  /\u770b\u770b/,
  /\u6539\u4e00\u4e0b/,
  /\u6539\u6210/,
  /\u6309.*\u683c\u5f0f/,
  /\u6839\u636e.*\u6587\u6863/,
  /\u6839\u636e.*\u6587\u4ef6/,
  /\u4ece.*\u6587\u6863/,
  /\u4ece.*\u6587\u4ef6/,
];

const RESEARCH_OR_CREATION_PATTERNS = [
  /\u4e0a\u7f51/,
  /\u5728\u7f51\u4e0a/,
  /\u8054\u7f51/,
  /\u641c\u7d22/,
  /\u641c\u4e00\u4e0b/,
  /\u641c\u4e00\u641c/,
  /\u67e5\u4e00\u4e0b/,
  /\u67e5\u627e/,
  /\u627e\u4e00\u4e0b/,
  /\u627e\u4e00\u627e/,
  /\u641c\u96c6/,
  /\u6536\u96c6/,
  /\u5199\u4e00\u7bc7/,
  /\u5199\u7bc7/,
  /\u5199\u6587\u7ae0/,
  /\u64b0\u5199/,
  /\u751f\u6210\u4e00\u7bc7/,
  /\u751f\u6210\u6587\u7ae0/,
  /\u4ecb\u7ecd\u4e00\u4e0b/,
  /\u4ecb\u7ecd/,
];

export function hasAttachmentReference(userText) {
  const source = String(userText || "");
  return ATTACHMENT_REFERENCE_PATTERNS.some((pattern) => pattern.test(source));
}

export function hasAttachmentOperationIntent(userText) {
  const source = String(userText || "");
  return ATTACHMENT_OPERATION_PATTERNS.some((pattern) => pattern.test(source));
}

export function hasResearchOrCreationIntent(userText) {
  const source = String(userText || "");
  return RESEARCH_OR_CREATION_PATTERNS.some((pattern) => pattern.test(source));
}

export function decideTaskRoute({
  userText,
  attachmentSelectionSource = "none",
  attachmentPaths = [],
}) {
  const source = String(userText || "");
  const hasSelectedAttachment = attachmentPaths.length > 0 && attachmentSelectionSource !== "none";
  const referencesAttachment = hasAttachmentReference(source);
  const attachmentOperation = hasAttachmentOperationIntent(source);
  const researchOrCreation = hasResearchOrCreationIntent(source);

  let useSelectedAttachment = false;
  if (attachmentSelectionSource === "current") {
    useSelectedAttachment = attachmentPaths.length > 0;
  } else if (attachmentSelectionSource === "pending") {
    useSelectedAttachment =
      attachmentPaths.length > 0 &&
      (referencesAttachment || attachmentOperation) &&
      !researchOrCreation;
  }

  if (
    detectGongwenFastPath({
      userText: source,
      attachmentPaths: useSelectedAttachment ? attachmentPaths : [],
    }) &&
    useSelectedAttachment &&
    !researchOrCreation
  ) {
    return {
      route: "gongwen_fast_path",
      reason: "attachment_transform_with_explicit_gongwen_intent",
      useSelectedAttachment: true,
    };
  }

  if (
    detectDocxFastPath({
      userText: source,
      attachmentPaths: useSelectedAttachment ? attachmentPaths : [],
    }) &&
    useSelectedAttachment &&
    !researchOrCreation
  ) {
    return {
      route: "docx_fast_path",
      reason: "attachment_transform_with_explicit_docx_intent",
      useSelectedAttachment: true,
    };
  }

  if (researchOrCreation) {
    return {
      route: "general_agent",
      reason: hasSelectedAttachment
        ? "new_research_or_creation_task_ignores_previous_attachment"
        : "new_research_or_creation_task",
      useSelectedAttachment: attachmentSelectionSource === "current",
    };
  }

  if (useSelectedAttachment) {
    return {
      route: "general_agent",
      reason: "attachment_task_routed_to_general_agent",
      useSelectedAttachment: true,
    };
  }

  return {
    route: "general_agent",
    reason: hasSelectedAttachment
      ? "pending_attachment_not_explicitly_referenced"
      : "general_text_task",
    useSelectedAttachment: false,
  };
}
