# WeChat Progress Interaction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make WeChat-side interactions visible and reassuring by broadcasting concise task progress, explicit skill usage, heartbeat updates, and clear completion/failure states.

**Architecture:** Add a lightweight progress state machine in the local WeChat bridge layer. It will interpret inbound message shape plus ACP tool/session events into user-facing WeChat status messages, while keeping low-level logs in `bridge.log` only.

**Tech Stack:** Node.js ESM, local `wechat-acp` runtime patching, existing WeChat send API, node test runner

---

### Task 1: Progress State Helpers

**Files:**
- Create: `D:\wechat-codex-workspace\scripts\progress-updates.mjs`
- Create: `D:\wechat-codex-workspace\test\progress-updates.test.mjs`

- [ ] Add pure helpers for mode detection, attachment-only detection, tool-event-to-stage mapping, and user-facing message formatting.
- [ ] Cover concise vs detailed mode and heartbeat/failure wording with unit tests.

### Task 2: Bridge Progress Broadcasting

**Files:**
- Modify: `D:\wechat-codex-workspace\scripts\run-wechat-codex.mjs`

- [ ] Track per-user active turn state in the bridge.
- [ ] Acknowledge attachment-only messages without spawning Codex.
- [ ] Broadcast stage transitions, skill detection, heartbeat updates, upload start, completion, and failure summaries to WeChat.

### Task 3: Verification

**Files:**
- Modify: `D:\wechat-codex-workspace\test\chatbot-prompt.test.mjs`
- Modify: `D:\wechat-codex-workspace\test\result-files.test.mjs`

- [ ] Verify progress helper tests pass.
- [ ] Run the full Node test suite to ensure progress work does not break file-return behavior.
