# WeChat File Return Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Automatically send generated result files back to the WeChat user as attachments, with text fallback when no file exists or upload fails.

**Architecture:** Track a per-turn workspace snapshot before each user prompt, detect newly created or updated result files after the agent finishes, then upload the best candidate files to WeChat via `getUploadUrl` + CDN upload + `sendmessage`. Keep this logic in the local launcher so upstream packages remain unchanged.

**Tech Stack:** Node.js, wechat-acp, WeChat iLink API, node:test

---

### Task 1: Detect result files

**Files:**
- Create: `D:\wechat-codex-workspace\scripts\result-files.mjs`
- Test: `D:\wechat-codex-workspace\test\result-files.test.mjs`

- [ ] **Step 1: Write failing tests for snapshot diffing and ignore rules**
- [ ] **Step 2: Verify the tests fail**
- [ ] **Step 3: Implement snapshot and candidate selection helpers**
- [ ] **Step 4: Verify the tests pass**

### Task 2: Upload and send file attachments

**Files:**
- Create: `D:\wechat-codex-workspace\scripts\wechat-file-send.mjs`
- Test: `D:\wechat-codex-workspace\test\wechat-file-send.test.mjs`

- [ ] **Step 1: Write failing tests for request payload construction**
- [ ] **Step 2: Verify the tests fail**
- [ ] **Step 3: Implement file metadata, upload, and send helpers**
- [ ] **Step 4: Verify the tests pass**

### Task 3: Wire file return into the launcher

**Files:**
- Modify: `D:\wechat-codex-workspace\scripts\run-wechat-codex.mjs`
- Modify: `D:\wechat-codex-workspace\README-local.md`

- [ ] **Step 1: Record snapshots before prompt submission**
- [ ] **Step 2: Prefer sending detected files, then fall back to text**
- [ ] **Step 3: Update docs and run the full test suite**
