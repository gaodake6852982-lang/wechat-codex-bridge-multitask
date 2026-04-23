export function buildBatchAttachmentHints({
  attachmentKind = "other",
  attachmentPaths = [],
} = {}) {
  if (!Array.isArray(attachmentPaths) || attachmentPaths.length <= 1) {
    return [];
  }

  const count = attachmentPaths.length;
  const kindLabel =
    attachmentKind === "image"
      ? "uploaded images"
      : attachmentKind === "excel"
        ? "uploaded spreadsheet files"
        : "uploaded files";

  return [
    {
      type: "text",
      text:
        `This task includes ${count} ${kindLabel}. ` +
        "Treat this as a batch-processing task. " +
        "You must process every input file, not just the first one. " +
        "Produce one final deliverable file per input file whenever the request is a per-file transformation. " +
        "Name outputs clearly so they can be sent back to the user one by one.",
    },
  ];
}
