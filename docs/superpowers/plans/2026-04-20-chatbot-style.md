# Chatbot Style Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make WeChat replies feel like a natural chatbot while still allowing brief mention of an active skill when it materially helps the user.

**Architecture:** Keep `wechat-acp` and `codex-acp` unchanged. Inject a short behavior instruction into each ACP prompt from the local launcher layer so the bot stays conversational without exposing internal tool chatter.

**Tech Stack:** Node.js, wechat-acp runtime patching, node:test

---

### Task 1: Add a prompt wrapper helper

**Files:**
- Create: `D:\wechat-codex-workspace\scripts\chatbot-prompt.mjs`
- Test: `D:\wechat-codex-workspace\test\chatbot-prompt.test.mjs`

- [ ] **Step 1: Write the failing test**
- [ ] **Step 2: Run the test and verify it fails**
- [ ] **Step 3: Implement a helper that prepends one concise instruction block**
- [ ] **Step 4: Re-run the test and verify it passes**

### Task 2: Wire the helper into the launcher

**Files:**
- Modify: `D:\wechat-codex-workspace\scripts\run-wechat-codex.mjs`

- [ ] **Step 1: Apply the helper right before ACP prompt submission**
- [ ] **Step 2: Verify existing QR flow still works**
- [ ] **Step 3: Update local README if the bot behavior changes**
