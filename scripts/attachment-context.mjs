export const ATTACHMENT_CONTEXT_TTL_MS = Number.POSITIVE_INFINITY;

const EXCEL_EXTENSIONS = new Set([".xls", ".xlsx", ".csv", ".tsv"]);
const IMAGE_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".bmp",
  ".tif",
  ".tiff",
  ".heic",
]);

function dedupePaths(paths = []) {
  return Array.from(new Set(paths.filter(Boolean)));
}

function extnameForPath(filePath) {
  const source = String(filePath || "");
  const match = source.match(/(\.[^.\\/]+)$/);
  return match ? match[1].toLowerCase() : "";
}

export function detectAttachmentKind(filePath) {
  const ext = extnameForPath(filePath);
  if (EXCEL_EXTENSIONS.has(ext)) {
    return "excel";
  }
  if (IMAGE_EXTENSIONS.has(ext)) {
    return "image";
  }
  return "other";
}

function inferRequestedAttachmentKind(text = "") {
  const source = String(text || "");
  if (/(excel|xlsx|xls|csv|tsv|表格|报表|台账|数据表)/i.test(source)) {
    return "excel";
  }
  if (/(图片|照片|图像|配图|截图|海报|封面|image|photo|png|jpg|jpeg|webp|gif)/i.test(source)) {
    return "image";
  }
  return "";
}

function classifyBatch(paths = []) {
  if (!paths.length) {
    return "none";
  }
  const kinds = new Set(paths.map((filePath) => detectAttachmentKind(filePath)));
  if (kinds.size === 1) {
    return paths.length > 0 ? Array.from(kinds)[0] : "none";
  }
  return "mixed";
}

function normalizeBatch(batch) {
  const paths = dedupePaths(batch?.paths ?? []);
  if (!paths.length) {
    return null;
  }
  return {
    paths,
    createdAt: Number(batch?.createdAt || 0) || Date.now(),
  };
}

function buildBatchesFromLegacyContext(pendingAttachmentContext) {
  if (Array.isArray(pendingAttachmentContext?.batches)) {
    return pendingAttachmentContext.batches.map(normalizeBatch).filter(Boolean);
  }

  const legacyPaths = dedupePaths(pendingAttachmentContext?.paths ?? []);
  if (!legacyPaths.length) {
    return [];
  }

  const baseCreatedAt = Number(pendingAttachmentContext?.createdAt || 0) || Date.now();

  // Old runtime state stored all pending files in one flat list. Split those
  // paths into singleton batches so the upgraded bridge defaults to consuming
  // only the most recently uploaded file unless the user explicitly asks for
  // a multi-file operation.
  return legacyPaths.map((filePath, index) => ({
    paths: [filePath],
    createdAt: baseCreatedAt + index,
  }));
}

function hasMultiAttachmentIntent(text = "") {
  const source = String(text || "");
  return /(这两个|这两份|这两张|这些|全部|所有|一起|批量|分别|逐个|汇总)/u.test(source);
}

function normalizePendingContext(pendingAttachmentContext, now, ttlMs) {
  const batches = buildBatchesFromLegacyContext(pendingAttachmentContext);
  if (!batches.length) {
    return null;
  }

  const freshBatches = batches.filter((batch) => {
    if (!(Number.isFinite(ttlMs) && ttlMs >= 0)) {
      return true;
    }
    return now - batch.createdAt <= ttlMs;
  });

  if (!freshBatches.length) {
    return null;
  }

  const allPaths = dedupePaths(freshBatches.flatMap((batch) => batch.paths));
  return {
    paths: allPaths,
    createdAt: freshBatches[freshBatches.length - 1].createdAt,
    batches: freshBatches,
  };
}

function pickBatchPaths(paths, preferredKind) {
  if (!paths.length) {
    return {
      selectedPaths: [],
      remainingPaths: [],
      selectedAttachmentKind: "none",
    };
  }

  if (preferredKind) {
    const selectedPaths = paths.filter((filePath) => detectAttachmentKind(filePath) === preferredKind);
    if (selectedPaths.length > 0) {
      return {
        selectedPaths,
        remainingPaths: paths.filter((filePath) => detectAttachmentKind(filePath) !== preferredKind),
        selectedAttachmentKind: preferredKind,
      };
    }
  }

  const batchKind = classifyBatch(paths);
  if (batchKind !== "mixed") {
    return {
      selectedPaths: [...paths],
      remainingPaths: [],
      selectedAttachmentKind: batchKind,
    };
  }

  return {
    selectedPaths: [],
    remainingPaths: [...paths],
    selectedAttachmentKind: "mixed",
  };
}

function pickPendingAttachments(pending, text, preferredKind, now) {
  const batches = pending?.batches ?? [];
  if (!batches.length) {
    return {
      selectedPaths: [],
      remainingBatches: [],
      selectedAttachmentKind: "none",
    };
  }

  const consumeAllBatches = hasMultiAttachmentIntent(text);
  if (consumeAllBatches) {
    const picked = pickBatchPaths(
      dedupePaths(batches.flatMap((batch) => batch.paths)),
      preferredKind,
    );
    const remainingPaths = picked.remainingPaths;
    return {
      selectedPaths: picked.selectedPaths,
      selectedAttachmentKind: picked.selectedAttachmentKind,
      remainingBatches: remainingPaths.length
        ? [
            {
              paths: remainingPaths,
              createdAt: now,
            },
          ]
        : [],
    };
  }

  const latestBatch = batches[batches.length - 1];
  const earlierBatches = batches.slice(0, -1);
  const picked = pickBatchPaths(latestBatch.paths, preferredKind);
  const remainingBatches = [...earlierBatches];
  if (picked.remainingPaths.length) {
    remainingBatches.push({
      paths: picked.remainingPaths,
      createdAt: latestBatch.createdAt,
    });
  }
  return {
    selectedPaths: picked.selectedPaths,
    selectedAttachmentKind: picked.selectedAttachmentKind,
    remainingBatches,
  };
}

function serializePendingContextFromBatches(batches, now) {
  const normalized = batches.map(normalizeBatch).filter(Boolean);
  if (!normalized.length) {
    return null;
  }
  return {
    paths: dedupePaths(normalized.flatMap((batch) => batch.paths)),
    createdAt: normalized[normalized.length - 1].createdAt || now,
    batches: normalized,
  };
}

export function buildAttachmentReceiptText(attachmentPaths = []) {
  const count = attachmentPaths.length;
  if (count <= 0) {
    return "";
  }

  const kind = classifyBatch(attachmentPaths);
  if (kind === "excel") {
    return `收到${count}个EXCEL文件`;
  }
  if (kind === "image") {
    return `收到${count}个图片文件`;
  }
  return "";
}

export function resolveAttachmentState({
  text = "",
  isAttachmentOnly = false,
  currentAttachmentPaths = [],
  pendingAttachmentContext = null,
  now = Date.now(),
  ttlMs = ATTACHMENT_CONTEXT_TTL_MS,
}) {
  const current = dedupePaths(currentAttachmentPaths);
  const pending = normalizePendingContext(pendingAttachmentContext, now, ttlMs);

  if (isAttachmentOnly) {
    const nextBatches = [...(pending?.batches ?? [])];
    if (current.length > 0) {
      nextBatches.push({
        paths: current,
        createdAt: now,
      });
    }
    return {
      selectedAttachmentPaths: [],
      selectedAttachmentKind: "none",
      attachmentSelectionSource: "none",
      nextPendingAttachmentContext: serializePendingContextFromBatches(nextBatches, now),
    };
  }

  if (current.length > 0) {
    return {
      selectedAttachmentPaths: current,
      selectedAttachmentKind: classifyBatch(current),
      attachmentSelectionSource: "current",
      nextPendingAttachmentContext: pending,
    };
  }

  if (pending?.paths?.length) {
    const selected = pickPendingAttachments(
      pending,
      text,
      inferRequestedAttachmentKind(text),
      now,
    );
    if (selected.selectedPaths.length > 0) {
      return {
        selectedAttachmentPaths: selected.selectedPaths,
        selectedAttachmentKind: selected.selectedAttachmentKind,
        attachmentSelectionSource: "pending",
        nextPendingAttachmentContext: serializePendingContextFromBatches(
          selected.remainingBatches,
          now,
        ),
      };
    }

    return {
      selectedAttachmentPaths: [],
      selectedAttachmentKind: "none",
      attachmentSelectionSource: "none",
      nextPendingAttachmentContext: pending,
    };
  }

  return {
    selectedAttachmentPaths: [],
    selectedAttachmentKind: "none",
    attachmentSelectionSource: "none",
    nextPendingAttachmentContext: null,
  };
}
