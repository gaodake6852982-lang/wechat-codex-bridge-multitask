# WeChat Codex Setup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a local `wechat-acp` workspace that forwards WeChat private messages to the locally installed and already authenticated Codex environment.

**Architecture:** Use `wechat-acp` as the WeChat bridge and the `@zed-industries/codex-acp` adapter as the ACP-compatible process that talks to Codex. Keep all runtime files, scripts, and the Codex working directory inside `D:\wechat-codex-workspace`.

**Tech Stack:** Node.js, npm, PowerShell, Codex CLI, wechat-acp, @zed-industries/codex-acp

---

### Task 1: Create the local workspace skeleton

**Files:**
- Create: `D:\wechat-codex-workspace\docs\superpowers\plans\2026-04-20-wechat-codex-setup.md`
- Create: `D:\wechat-codex-workspace\README-local.md`
- Create: `D:\wechat-codex-workspace\start-wechat-codex.cmd`
- Create: `D:\wechat-codex-workspace\start-wechat-codex.ps1`

- [ ] **Step 1: Create the workspace directories**

Run: `New-Item -ItemType Directory -Force 'D:\wechat-codex-workspace'`
Expected: directory exists at `D:\wechat-codex-workspace`

- [ ] **Step 2: Add startup documentation**

Write a local README that explains:
- `wechat-acp` forwards WeChat messages to an ACP agent
- the selected agent is `codex`
- the Codex working directory is `D:\wechat-codex-workspace`
- the user starts the bridge by double-clicking `start-wechat-codex.cmd`

- [ ] **Step 3: Add Windows startup scripts**

Write one `.cmd` launcher and one `.ps1` launcher that both start `wechat-acp` with the `codex` agent path and the working directory set to `D:\wechat-codex-workspace`.

### Task 2: Install runtime dependencies

**Files:**
- Create: `D:\wechat-codex-workspace\package.json`
- Create: `D:\wechat-codex-workspace\package-lock.json`

- [ ] **Step 1: Initialize npm metadata**

Run: `npm init -y`
Expected: `package.json` is created

- [ ] **Step 2: Install the bridge packages**

Run: `npm install wechat-acp @zed-industries/codex-acp`
Expected: `node_modules` exists and `package-lock.json` is created

- [ ] **Step 3: Verify the key commands are available**

Run: `npx wechat-acp --help`
Expected: help text prints successfully

Run: `npx @zed-industries/codex-acp --help`
Expected: help text or a non-crashing usage response prints successfully

### Task 3: Verify Codex connectivity and handoff

**Files:**
- Modify: `D:\wechat-codex-workspace\README-local.md`

- [ ] **Step 1: Verify local Codex authentication**

Run: `codex login status`
Expected: shows a logged-in state

- [ ] **Step 2: Smoke-test the startup command**

Run the startup command in a terminal and verify it reaches the WeChat login stage without immediate command-not-found errors.

- [ ] **Step 3: Document user-facing run steps**

Add a final README section covering:
- how to start the bridge
- that WeChat login requires scanning a QR code
- where the active workspace lives
- how to stop the bridge
