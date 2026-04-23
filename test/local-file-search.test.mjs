import test from "node:test";
import assert from "node:assert/strict";

import { resolveLocalFileRequest } from "../scripts/local-file-search.mjs";

test("resolveLocalFileRequest keeps only requested pdf candidates when mixed file types are found", async () => {
  const result = await resolveLocalFileRequest({
    requestedPaths: [],
    query: "穿透式监管工作现状 pdf",
    maxResults: 5,
  });

  assert.equal(result.kind, "matches");
  assert.ok(result.candidates.length > 0);
  assert.ok(result.candidates.every((filePath) => filePath.toLowerCase().endsWith(".pdf")));
});

test("resolveLocalFileRequest respects explicit search roots", async () => {
  const result = await resolveLocalFileRequest({
    requestedPaths: [],
    searchRoots: ["C:\\"],
    query: "穿透式监管工作现状 pdf",
    maxResults: 5,
  });

  assert.equal(result.kind, "matches");
  assert.ok(result.candidates.length > 0);
  assert.ok(result.candidates.every((filePath) => filePath.startsWith("C:\\")));
});
