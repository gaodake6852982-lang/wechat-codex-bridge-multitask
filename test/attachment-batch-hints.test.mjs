import test from "node:test";
import assert from "node:assert/strict";

import { buildBatchAttachmentHints } from "../scripts/attachment-batch-hints.mjs";

test("buildBatchAttachmentHints is empty for single attachments", () => {
  assert.deepEqual(
    buildBatchAttachmentHints({
      attachmentKind: "image",
      attachmentPaths: ["D:\\x\\a.jpg"],
    }),
    [],
  );
});

test("buildBatchAttachmentHints instructs per-file processing for multi-image tasks", () => {
  const result = buildBatchAttachmentHints({
    attachmentKind: "image",
    attachmentPaths: ["D:\\x\\a.jpg", "D:\\x\\b.jpg"],
  });

  assert.equal(result.length, 1);
  assert.match(result[0].text, /2 uploaded images/i);
  assert.match(result[0].text, /process every input file/i);
  assert.match(result[0].text, /one final deliverable file per input file/i);
});
