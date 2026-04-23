# WeChat Single-Chat Multi-Task Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Allow one WeChat chat to run multiple tasks in parallel, each with its own task number, agent session, workspace, progress, cancel/resend behavior, and automatic file return.

**Architecture:** Add a persisted per-chat task registry plus per-task workspaces under `D:\wechat-codex-workspace\tasks`. Route ACP sessions by synthetic keys like `<wechat-user-id>::task-0002`, keep progress and delivery state per task, and leave only chat preferences and staged attachments at chat scope. The workspace is not a git repo, so execution should use the existing stable backup for rollback instead of commit checkpoints.

**Tech Stack:** Node.js `.mjs` modules, `wechat-acp`, `@zed-industries/codex-acp`, `node:test`

---

## File Structure

- Create: `D:\wechat-codex-workspace\scripts\task-workspace.mjs`
  Responsibility: Build stable task ids, session keys, and per-task workspace paths.
- Create: `D:\wechat-codex-workspace\scripts\task-registry.mjs`
  Responsibility: Persist per-chat task metadata, reopen terminal tasks, and recover interrupted tasks on restart.
- Create: `D:\wechat-codex-workspace\scripts\task-command-parser.mjs`
  Responsibility: Parse `继续N号` / `查N号进度` / `取消N号` / `补发N号` / `任务列表` / `清理已完成任务` and safe implicit follow-ups.
- Create: `D:\wechat-codex-workspace\scripts\task-dispatch.mjs`
  Responsibility: Combine chat state, attachment staging, command parsing, and existing `task-routing.mjs` into one dispatch decision.
- Create: `D:\wechat-codex-workspace\scripts\task-runtime-index.mjs`
  Responsibility: Keep in-memory session-key-to-task runtime metadata for progress, reply routing, and per-session `cwd`.
- Modify: `D:\wechat-codex-workspace\scripts\progress-updates.mjs`
  Responsibility: Prefix progress with task numbers, format multi-task status lists, and keep `SKILL` explanations useful.
- Modify: `D:\wechat-codex-workspace\scripts\pending-delivery-intent.mjs`
  Responsibility: Allow auto-resend only when exactly one resendable task exists and no active task is running.
- Modify: `D:\wechat-codex-workspace\scripts\run-wechat-codex.mjs`
  Responsibility: Replace user-level task state with chat + task registries, enqueue by synthetic session key, use per-task workspaces, wire cancel/resend/restart recovery.
- Modify: `D:\wechat-codex-workspace\README-local.md`
  Responsibility: Document the new task commands and explain that one chat can run multiple parallel tasks.
- Create: `D:\wechat-codex-workspace\test\task-workspace.test.mjs`
- Create: `D:\wechat-codex-workspace\test\task-registry.test.mjs`
- Create: `D:\wechat-codex-workspace\test\task-command-parser.test.mjs`
- Create: `D:\wechat-codex-workspace\test\task-dispatch.test.mjs`
- Create: `D:\wechat-codex-workspace\test\task-runtime-index.test.mjs`
- Modify: `D:\wechat-codex-workspace\test\progress-updates.test.mjs`
- Modify: `D:\wechat-codex-workspace\test\pending-delivery-intent.test.mjs`

## Execution Notes

- Rollback source if execution goes sideways: `D:\wechat-codex-backups\stable-20260420-214539`
- Keep the launcher entrypoints unchanged: `start-wechat-codex.cmd` and `start-wechat-codex.ps1`
- Do not edit `node_modules\wechat-acp\dist\src\acp\session.js`; patch behavior from `run-wechat-codex.mjs` instead

### Task 1: Build Persistent Task Registry and Task Workspace Helpers

**Files:**
- Create: `D:\wechat-codex-workspace\scripts\task-workspace.mjs`
- Create: `D:\wechat-codex-workspace\scripts\task-registry.mjs`
- Test: `D:\wechat-codex-workspace\test\task-workspace.test.mjs`
- Test: `D:\wechat-codex-workspace\test\task-registry.test.mjs`

- [ ] **Step 1: Write the failing tests for stable task ids, per-task workspaces, and registry lifecycle**

```javascript
// D:\wechat-codex-workspace\test\task-workspace.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  buildTaskId,
  buildTaskSessionKey,
  buildTaskWorkspacePath,
  ensureTaskWorkspace,
} from "../scripts/task-workspace.mjs";

test("task workspace helpers produce stable ids and directories", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "wechat-task-workspace-"));

  assert.equal(buildTaskId(2), "task-0002");
  assert.equal(buildTaskSessionKey("wx-user", 2), "wx-user::task-0002");
  assert.equal(
    buildTaskWorkspacePath(root, 2),
    path.join(root, "tasks", "task-0002"),
  );

  const workspaceDir = await ensureTaskWorkspace(root, 2);
  const stat = await fs.stat(workspaceDir);
  assert.equal(stat.isDirectory(), true);
});
```

```javascript
// D:\wechat-codex-workspace\test\task-registry.test.mjs
import test from "node:test";
import assert from "node:assert/strict";

import {
  createEmptyTaskStore,
  ensureChatRecord,
  createTaskRecord,
  reopenTaskRecord,
  listActiveTasks,
  listResendableTasks,
  markInterruptedTasksFailed,
} from "../scripts/task-registry.mjs";

test("createTaskRecord allocates a new task number and stores synthetic session metadata", () => {
  const store = createEmptyTaskStore();
  const chat = ensureChatRecord(store, "wx-user");

  const task = createTaskRecord(chat, {
    requestText: "查汕尾美食资料",
    sessionKey: "wx-user::task-0001",
    taskId: "task-0001",
    workspaceDir: "D:\\\\wechat-codex-workspace\\\\tasks\\\\task-0001",
    now: "2026-04-20T22:40:00.000Z",
  });

  assert.equal(task.taskNumber, 1);
  assert.equal(task.status, "queued");
  assert.equal(chat.nextTaskNumber, 2);
  assert.equal(listActiveTasks(chat).length, 1);
});

test("reopenTaskRecord reuses the same terminal task number and workspace", () => {
  const store = createEmptyTaskStore();
  const chat = ensureChatRecord(store, "wx-user");
  createTaskRecord(chat, {
    requestText: "旧任务",
    sessionKey: "wx-user::task-0001",
    taskId: "task-0001",
    workspaceDir: "D:\\\\wechat-codex-workspace\\\\tasks\\\\task-0001",
    now: "2026-04-20T22:40:00.000Z",
  }).status = "completed";

  const reopened = reopenTaskRecord(chat, 1, {
    requestText: "继续1号，补一段结论",
    now: "2026-04-20T22:50:00.000Z",
  });

  assert.equal(reopened.taskNumber, 1);
  assert.equal(reopened.workspaceDir, "D:\\\\wechat-codex-workspace\\\\tasks\\\\task-0001");
  assert.equal(reopened.status, "queued");
});

test("markInterruptedTasksFailed converts running and delivering tasks on startup", () => {
  const store = createEmptyTaskStore();
  const chat = ensureChatRecord(store, "wx-user");
  createTaskRecord(chat, {
    requestText: "任务1",
    sessionKey: "wx-user::task-0001",
    taskId: "task-0001",
    workspaceDir: "D:\\\\wechat-codex-workspace\\\\tasks\\\\task-0001",
    now: "2026-04-20T22:40:00.000Z",
  }).status = "running";
  createTaskRecord(chat, {
    requestText: "任务2",
    sessionKey: "wx-user::task-0002",
    taskId: "task-0002",
    workspaceDir: "D:\\\\wechat-codex-workspace\\\\tasks\\\\task-0002",
    now: "2026-04-20T22:41:00.000Z",
  }).status = "delivering";

  const changed = markInterruptedTasksFailed(store, {
    now: "2026-04-20T23:00:00.000Z",
    reason: "bridge restarted before task completion",
  });

  assert.equal(changed, true);
  assert.equal(chat.tasks["1"].status, "failed");
  assert.equal(chat.tasks["2"].status, "failed");
  assert.equal(listResendableTasks(chat).length, 0);
});
```

- [ ] **Step 2: Run the new tests and verify they fail because the modules do not exist yet**

Run:

```powershell
node --test test\task-workspace.test.mjs test\task-registry.test.mjs
```

Expected:
- FAIL with `ERR_MODULE_NOT_FOUND` for `task-workspace.mjs` and `task-registry.mjs`

- [ ] **Step 3: Implement the minimal task workspace and registry modules**

```javascript
// D:\wechat-codex-workspace\scripts\task-workspace.mjs
import fs from "node:fs/promises";
import path from "node:path";

export function buildTaskId(taskNumber) {
  return `task-${String(taskNumber).padStart(4, "0")}`;
}

export function buildTaskSessionKey(userId, taskNumber) {
  return `${userId}::${buildTaskId(taskNumber)}`;
}

export function buildTaskWorkspacePath(workspaceRoot, taskNumber) {
  return path.join(workspaceRoot, "tasks", buildTaskId(taskNumber));
}

export async function ensureTaskWorkspace(workspaceRoot, taskNumber) {
  const taskDir = buildTaskWorkspacePath(workspaceRoot, taskNumber);
  await fs.mkdir(taskDir, { recursive: true });
  await fs.mkdir(path.join(taskDir, "inbox"), { recursive: true });
  await fs.mkdir(path.join(taskDir, "runtime"), { recursive: true });
  return taskDir;
}
```

```javascript
// D:\wechat-codex-workspace\scripts\task-registry.mjs
import fs from "node:fs/promises";
import path from "node:path";

const ACTIVE_STATUSES = new Set(["queued", "running", "waiting_user", "delivering"]);
const RESENDABLE_STATUSES = new Set(["completed", "failed"]);

export function createEmptyTaskStore() {
  return { version: 1, chats: {} };
}

export async function loadTaskStore(filePath) {
  try {
    const raw = await fs.readFile(filePath, "utf-8");
    return JSON.parse(raw);
  } catch (error) {
    if (error && typeof error === "object" && error.code === "ENOENT") {
      return createEmptyTaskStore();
    }
    throw error;
  }
}

export async function saveTaskStore(filePath, store) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(store, null, 2)}\n`, "utf-8");
}

export function ensureChatRecord(store, userId) {
  if (!store.chats[userId]) {
    store.chats[userId] = {
      nextTaskNumber: 1,
      progressMode: "concise",
      pendingAttachmentContext: null,
      tasks: {},
    };
  }
  return store.chats[userId];
}

export function createTaskRecord(chat, input) {
  const taskNumber = chat.nextTaskNumber++;
  const task = {
    taskNumber,
    taskId: input.taskId,
    sessionKey: input.sessionKey,
    workspaceDir: input.workspaceDir,
    requestText: input.requestText,
    status: "queued",
    createdAt: input.now,
    updatedAt: input.now,
    latestStage: "",
    latestProgressText: "",
    pendingDelivery: null,
    resultFiles: [],
    failureReason: "",
  };
  chat.tasks[String(taskNumber)] = task;
  return task;
}

export function reopenTaskRecord(chat, taskNumber, input) {
  const task = chat.tasks[String(taskNumber)];
  if (!task) {
    return null;
  }
  task.requestText = input.requestText;
  task.status = "queued";
  task.updatedAt = input.now;
  task.failureReason = "";
  return task;
}

export function listActiveTasks(chat) {
  return Object.values(chat.tasks).filter((task) => ACTIVE_STATUSES.has(task.status));
}

export function listResendableTasks(chat) {
  return Object.values(chat.tasks).filter(
    (task) => RESENDABLE_STATUSES.has(task.status) && task.pendingDelivery,
  );
}

export function markInterruptedTasksFailed(store, { now, reason }) {
  let changed = false;
  for (const chat of Object.values(store.chats)) {
    for (const task of Object.values(chat.tasks)) {
      if (task.status === "running" || task.status === "delivering") {
        task.status = "failed";
        task.failureReason = reason;
        task.updatedAt = now;
        changed = true;
      }
    }
  }
  return changed;
}
```

- [ ] **Step 4: Run the registry and workspace tests again and verify they pass**

Run:

```powershell
node --test test\task-workspace.test.mjs test\task-registry.test.mjs
```

Expected:
- PASS for all tests in both files

### Task 2: Parse Task Commands and Resolve Safe Dispatch Decisions

**Files:**
- Create: `D:\wechat-codex-workspace\scripts\task-command-parser.mjs`
- Create: `D:\wechat-codex-workspace\scripts\task-dispatch.mjs`
- Test: `D:\wechat-codex-workspace\test\task-command-parser.test.mjs`
- Test: `D:\wechat-codex-workspace\test\task-dispatch.test.mjs`
- Test: `D:\wechat-codex-workspace\test\attachment-context.test.mjs`

- [ ] **Step 1: Write failing tests for explicit commands, safe implicit follow-ups, and attachment binding**

```javascript
// D:\wechat-codex-workspace\test\task-command-parser.test.mjs
import test from "node:test";
import assert from "node:assert/strict";

import { parseTaskCommand } from "../scripts/task-command-parser.mjs";

test("parseTaskCommand recognizes explicit task commands", () => {
  assert.deepEqual(parseTaskCommand({ text: "继续1号", activeTaskNumbers: [1, 2], knownTaskNumbers: [1, 2] }), {
    kind: "followup",
    taskNumber: 1,
  });
  assert.deepEqual(parseTaskCommand({ text: "查2号进度", activeTaskNumbers: [1, 2], knownTaskNumbers: [1, 2] }), {
    kind: "status",
    taskNumber: 2,
  });
  assert.deepEqual(parseTaskCommand({ text: "取消3号", activeTaskNumbers: [1, 2, 3], knownTaskNumbers: [1, 2, 3] }), {
    kind: "cancel",
    taskNumber: 3,
  });
  assert.deepEqual(parseTaskCommand({ text: "补发1号", activeTaskNumbers: [], knownTaskNumbers: [1, 2, 3] }), {
    kind: "resend",
    taskNumber: 1,
  });
  assert.deepEqual(parseTaskCommand({ text: "任务列表", activeTaskNumbers: [1], knownTaskNumbers: [1] }), {
    kind: "list",
  });
});

test("parseTaskCommand only allows implicit followup when exactly one active task exists", () => {
  assert.deepEqual(parseTaskCommand({ text: "继续", activeTaskNumbers: [2], knownTaskNumbers: [1, 2] }), {
    kind: "followup",
    taskNumber: 2,
  });
  assert.deepEqual(parseTaskCommand({ text: "继续", activeTaskNumbers: [1, 2], knownTaskNumbers: [1, 2] }), {
    kind: "ambiguous_target",
  });
});
```

```javascript
// D:\wechat-codex-workspace\test\task-dispatch.test.mjs
import test from "node:test";
import assert from "node:assert/strict";

import { resolveTaskDispatch } from "../scripts/task-dispatch.mjs";

test("resolveTaskDispatch creates a new task from a fresh request plus pending attachment", () => {
  const result = resolveTaskDispatch({
    text: "帮我把这个文档公文排版再发回给我",
    knownTaskNumbers: [],
    activeTaskNumbers: [],
    currentAttachmentPaths: [],
    pendingAttachmentContext: {
      paths: ["D:\\\\wechat-codex-workspace\\\\tasks\\\\task-0001\\\\inbox\\\\3.txt"],
      createdAt: 100,
    },
    now: 101,
  });

  assert.equal(result.kind, "start_task");
  assert.equal(result.command.kind, "new_task");
  assert.deepEqual(result.selectedAttachmentPaths, [
    "D:\\\\wechat-codex-workspace\\\\tasks\\\\task-0001\\\\inbox\\\\3.txt",
  ]);
  assert.equal(result.attachmentSelectionSource, "pending");
});

test("resolveTaskDispatch refuses to guess when multiple active tasks exist", () => {
  const result = resolveTaskDispatch({
    text: "继续",
    knownTaskNumbers: [1, 2],
    activeTaskNumbers: [1, 2],
    currentAttachmentPaths: [],
    pendingAttachmentContext: null,
    now: 101,
  });

  assert.deepEqual(result, {
    kind: "ambiguous_target",
  });
});
```

```javascript
// D:\wechat-codex-workspace\test\attachment-context.test.mjs
import test from "node:test";
import assert from "node:assert/strict";

import { resolveAttachmentState } from "../scripts/attachment-context.mjs";

test("resolveAttachmentState still stages file-only messages for later task binding", () => {
  assert.deepEqual(
    resolveAttachmentState({
      isAttachmentOnly: true,
      currentAttachmentPaths: ["D:\\\\wechat-codex-workspace\\\\tasks\\\\task-0009\\\\inbox\\\\a.txt"],
      pendingAttachmentContext: null,
      now: 200,
    }),
    {
      selectedAttachmentPaths: [],
      attachmentSelectionSource: "none",
      nextPendingAttachmentContext: {
        paths: ["D:\\\\wechat-codex-workspace\\\\tasks\\\\task-0009\\\\inbox\\\\a.txt"],
        createdAt: 200,
      },
    },
  );
});
```

- [ ] **Step 2: Run the parser and dispatch tests and verify they fail**

Run:

```powershell
node --test test\task-command-parser.test.mjs test\task-dispatch.test.mjs test\attachment-context.test.mjs
```

Expected:
- FAIL with `ERR_MODULE_NOT_FOUND` for the new parser and dispatch files
- Existing `attachment-context` assertions should remain unchanged after the missing modules are added

- [ ] **Step 3: Implement parser and dispatch helpers, and keep attachment staging compatible with persisted chat state**

```javascript
// D:\wechat-codex-workspace\scripts\task-command-parser.mjs
import { detectStatusQueryText } from "./progress-updates.mjs";

const LIST_PATTERN = /^任务列表$/;
const CLEANUP_PATTERN = /^清理已完成任务$/;
const CONTINUE_PATTERN = /^继续\s*(\d+)号?$/;
const STATUS_PATTERN = /^(查|看)?\s*(\d+)号.*(进度|状态|到哪一步)/;
const CANCEL_PATTERN = /^取消\s*(\d+)号?$/;
const RESEND_PATTERN = /^补发\s*(\d+)号?$/;

export function parseTaskCommand({ text, activeTaskNumbers = [], knownTaskNumbers = [] }) {
  const source = String(text || "").trim();
  if (!source) {
    return { kind: "empty" };
  }
  if (LIST_PATTERN.test(source)) {
    return { kind: "list" };
  }
  if (CLEANUP_PATTERN.test(source)) {
    return { kind: "cleanup_completed" };
  }
  const continueMatch = source.match(CONTINUE_PATTERN);
  if (continueMatch) {
    return { kind: "followup", taskNumber: Number(continueMatch[1]) };
  }
  const statusMatch = source.match(STATUS_PATTERN);
  if (statusMatch) {
    return { kind: "status", taskNumber: Number(statusMatch[2]) };
  }
  const cancelMatch = source.match(CANCEL_PATTERN);
  if (cancelMatch) {
    return { kind: "cancel", taskNumber: Number(cancelMatch[1]) };
  }
  const resendMatch = source.match(RESEND_PATTERN);
  if (resendMatch) {
    return { kind: "resend", taskNumber: Number(resendMatch[1]) };
  }
  if (/^继续$/.test(source) || /^改短一点$/.test(source) || detectStatusQueryText(source)) {
    if (activeTaskNumbers.length === 1) {
      return {
        kind: detectStatusQueryText(source) ? "status" : "followup",
        taskNumber: activeTaskNumbers[0],
      };
    }
    if (activeTaskNumbers.length > 1) {
      return { kind: "ambiguous_target" };
    }
  }
  if (knownTaskNumbers.length > 0 && /(\d+)号/.test(source)) {
    return { kind: "unknown_target" };
  }
  return { kind: "new_task" };
}
```

```javascript
// D:\wechat-codex-workspace\scripts\task-dispatch.mjs
import { resolveAttachmentState } from "./attachment-context.mjs";
import { decideTaskRoute } from "./task-routing.mjs";
import { parseTaskCommand } from "./task-command-parser.mjs";

export function resolveTaskDispatch({
  text,
  knownTaskNumbers = [],
  activeTaskNumbers = [],
  currentAttachmentPaths = [],
  pendingAttachmentContext = null,
  now = Date.now(),
}) {
  const command = parseTaskCommand({
    text,
    activeTaskNumbers,
    knownTaskNumbers,
  });

  if (command.kind === "list" || command.kind === "cleanup_completed") {
    return { kind: command.kind, command };
  }
  if (command.kind === "status" || command.kind === "cancel" || command.kind === "resend") {
    return { kind: command.kind, command, taskNumber: command.taskNumber };
  }
  if (command.kind === "ambiguous_target" || command.kind === "unknown_target") {
    return { kind: command.kind };
  }

  const attachmentState = resolveAttachmentState({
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
    attachmentSelectionSource: attachmentState.attachmentSelectionSource,
    nextPendingAttachmentContext: attachmentState.nextPendingAttachmentContext,
  };
}
```

Implementation note:

```text
Leave attachment-context.mjs unchanged in this task.
The existing resolveAttachmentState API already supports the needed TTL behavior.
The only multi-task change is that run-wechat-codex.mjs will now load and save
pendingAttachmentContext from the persisted chat record instead of a transient user map.
```

- [ ] **Step 4: Run the new dispatch tests and verify they pass**

Run:

```powershell
node --test test\task-command-parser.test.mjs test\task-dispatch.test.mjs test\attachment-context.test.mjs
```

Expected:
- PASS for all parser, dispatch, and attachment-context tests

### Task 3: Make Progress, Status, and Auto-Resend Task-Aware

**Files:**
- Modify: `D:\wechat-codex-workspace\scripts\progress-updates.mjs`
- Modify: `D:\wechat-codex-workspace\scripts\pending-delivery-intent.mjs`
- Test: `D:\wechat-codex-workspace\test\progress-updates.test.mjs`
- Test: `D:\wechat-codex-workspace\test\pending-delivery-intent.test.mjs`

- [ ] **Step 1: Add failing tests for task-number prefixes, multi-task status summaries, and resend disambiguation**

```javascript
// Append to D:\wechat-codex-workspace\test\progress-updates.test.mjs
test("formatProgressMessage prefixes progress with a task number", () => {
  assert.equal(
    formatProgressMessage({
      taskNumber: 2,
      stage: "skill_detected",
      mode: "concise",
      skillName: "web-access + gongwen-paiban",
      taskContext: { wantsResearch: true, wantsGongwen: true },
    }),
    "2号任务：SKILL：`web-access` + `gongwen-paiban`。我先用 `web-access` 查资料，再按 `gongwen-paiban` 整理成标准公文版式的 Word 文档；引用来源会控制在少量，不会铺太多文章。",
  );
});

test("formatStatusSummary returns a compact task list when multiple tasks are active", () => {
  assert.equal(
    formatStatusSummary({
      active: true,
      activeTasks: [
        { taskNumber: 1, stage: "researching" },
        { taskNumber: 2, stage: "generating_result" },
      ],
      skillName: "",
    }),
    "当前有 2 个进行中的任务：1号任务：查资料；2号任务：生成成品。",
  );
});
```

```javascript
// Replace the auto-flush assertions in D:\wechat-codex-workspace\test\pending-delivery-intent.test.mjs
test("shouldAutoFlushPendingStatusQuery only triggers when exactly one resendable task exists and no task is active", () => {
  assert.equal(
    shouldAutoFlushPendingStatusQuery({
      text: "进度如何",
      activeTaskCount: 0,
      resendableTaskNumbers: [2],
    }),
    true,
  );

  assert.equal(
    shouldAutoFlushPendingStatusQuery({
      text: "进度如何",
      activeTaskCount: 0,
      resendableTaskNumbers: [1, 2],
    }),
    false,
  );

  assert.equal(
    shouldAutoFlushPendingStatusQuery({
      text: "进度如何",
      activeTaskCount: 1,
      resendableTaskNumbers: [2],
    }),
    false,
  );
});
```

- [ ] **Step 2: Run the updated tests and verify they fail for the expected reasons**

Run:

```powershell
node --test test\progress-updates.test.mjs test\pending-delivery-intent.test.mjs
```

Expected:
- FAIL because `formatProgressMessage` and `formatStatusSummary` do not yet understand `taskNumber` / `activeTasks`
- FAIL because `shouldAutoFlushPendingStatusQuery` still expects a boolean `hasPendingDelivery`

- [ ] **Step 3: Implement task-aware progress formatting and stricter auto-resend rules**

```javascript
// D:\wechat-codex-workspace\scripts\progress-updates.mjs
function formatTaskPrefix(taskNumber) {
  return taskNumber ? `${taskNumber}号任务：` : "";
}

export function formatStatusSummary({ active, stage, skillName, activeTasks = [] }) {
  if (!active) {
    return "当前没有正在处理的任务。";
  }

  if (activeTasks.length > 1) {
    const summary = activeTasks
      .map((task) => `${task.taskNumber}号任务：${labelForStage(task.stage)}`)
      .join("；");
    return `当前有 ${activeTasks.length} 个进行中的任务：${summary}。`;
  }

  const segments = [];
  if (stage) {
    segments.push(`当前阶段：${labelForStage(stage)}`);
  }
  if (skillName) {
    segments.push(`当前 SKILL：${formatSkillLabel(skillName)}`);
  }
  return `${formatTaskPrefix(activeTasks[0]?.taskNumber)}还在处理中，${segments.join("；")}。`;
}

export function formatProgressMessage({
  taskNumber,
  stage,
  mode = "concise",
  skillName,
  fileName,
  currentStage,
  taskContext = {},
}) {
  const body = formatProgressBody({
    stage,
    mode,
    skillName,
    fileName,
    currentStage,
    taskContext,
  });
  return body ? `${formatTaskPrefix(taskNumber)}${body}` : "";
}

function formatProgressBody({
  stage,
  mode = "concise",
  skillName,
  fileName,
  currentStage,
  taskContext = {},
}) {
  switch (stage) {
    case "received":
      return "已收到请求，开始处理。";
    case "understanding":
      return mode === "detailed" ? "正在理解你的要求并整理处理步骤。" : "正在理解任务。";
    case "reading_attachment":
      return mode === "detailed" ? "正在读取你刚发来的附件内容。" : "正在读取附件内容。";
    case "skill_detected":
      return withSkillPrefix(
        stage,
        taskContext.wantsResearch && taskContext.wantsGongwen
          ? "我先用 `web-access` 查资料，再按 `gongwen-paiban` 整理成标准公文版式的 Word 文档；引用来源会控制在少量，不会铺太多文章。"
          : "已识别处理路径，开始进入处理。",
        skillName,
        taskContext,
      );
    case "researching":
      return withSkillPrefix(
        stage,
        "资料正在补齐，我会只留少量可靠来源，资料够了就直接收束成正式材料。",
        skillName,
        taskContext,
      );
    case "gongwen_layout":
      return withSkillPrefix(
        stage,
        "版式按标准公文做 A4 纵向、标题小标宋、正文仿宋、固定值 28 磅、首行缩进 2 字。随后直接生成 Word 成品。",
        skillName,
        taskContext,
      );
    case "generating_result":
      return withSkillPrefix(stage, "资料和结构都定了，现在直接生成最终成品文件。", skillName, taskContext);
    case "exporting_result":
      return withSkillPrefix(stage, "正文和版式都定了，现在开始导出最终文件。", skillName, taskContext);
    case "completed_with_file":
      return "文件已发回微信，请查收。";
    case "failed":
      return currentStage ? `处理失败，卡在“${labelForStage(currentStage)}”阶段。` : "处理失败。";
    default:
      return "";
  }
}
```

```javascript
// D:\wechat-codex-workspace\scripts\pending-delivery-intent.mjs
export function shouldAutoFlushPendingStatusQuery({
  text,
  activeTaskCount = 0,
  resendableTaskNumbers = [],
}) {
  if (activeTaskCount > 0) {
    return false;
  }
  if (resendableTaskNumbers.length !== 1) {
    return false;
  }
  if (shouldFlushPendingDelivery(text)) {
    return false;
  }
  return detectStatusQueryText(text);
}
```

- [ ] **Step 4: Run the task-aware progress tests and verify they pass**

Run:

```powershell
node --test test\progress-updates.test.mjs test\pending-delivery-intent.test.mjs
```

Expected:
- PASS for both test files

### Task 4: Rewire the Launcher for Synthetic Session Keys, Per-Task Workspaces, and Per-Task Delivery

**Files:**
- Create: `D:\wechat-codex-workspace\scripts\task-runtime-index.mjs`
- Modify: `D:\wechat-codex-workspace\scripts\run-wechat-codex.mjs`
- Test: `D:\wechat-codex-workspace\test\task-runtime-index.test.mjs`
- Test: `D:\wechat-codex-workspace\test\task-registry.test.mjs`
- Test: `D:\wechat-codex-workspace\test\task-dispatch.test.mjs`

- [ ] **Step 1: Write failing tests for runtime lookup from synthetic session keys**

```javascript
// D:\wechat-codex-workspace\test\task-runtime-index.test.mjs
import test from "node:test";
import assert from "node:assert/strict";

import {
  createTaskRuntimeIndex,
  rememberTaskRuntime,
  resolveTaskRuntime,
  updateTaskRuntimeReplyMeta,
  clearTaskRuntime,
} from "../scripts/task-runtime-index.mjs";

test("task runtime index maps synthetic session keys back to WeChat users and workspaces", () => {
  const index = createTaskRuntimeIndex();

  rememberTaskRuntime(index, {
    sessionKey: "wx-user::task-0002",
    userId: "wx-user",
    taskNumber: 2,
    workspaceDir: "D:\\\\wechat-codex-workspace\\\\tasks\\\\task-0002",
    contextToken: "ctx-1",
    sessionId: "",
  });

  updateTaskRuntimeReplyMeta(index, "wx-user::task-0002", {
    contextToken: "ctx-2",
    sessionId: "session-9",
  });

  assert.deepEqual(resolveTaskRuntime(index, "wx-user::task-0002"), {
    sessionKey: "wx-user::task-0002",
    userId: "wx-user",
    taskNumber: 2,
    workspaceDir: "D:\\\\wechat-codex-workspace\\\\tasks\\\\task-0002",
    contextToken: "ctx-2",
    sessionId: "session-9",
  });

  clearTaskRuntime(index, "wx-user::task-0002");
  assert.equal(resolveTaskRuntime(index, "wx-user::task-0002"), null);
});
```

- [ ] **Step 2: Run the runtime-index test and verify it fails because the module does not exist yet**

Run:

```powershell
node --test test\task-runtime-index.test.mjs
```

Expected:
- FAIL with `ERR_MODULE_NOT_FOUND` for `task-runtime-index.mjs`

- [ ] **Step 3: Implement the runtime index and then rewire `run-wechat-codex.mjs` around task records instead of raw `userId`**

```javascript
// D:\wechat-codex-workspace\scripts\task-runtime-index.mjs
export function createTaskRuntimeIndex() {
  return new Map();
}

export function rememberTaskRuntime(index, runtime) {
  index.set(runtime.sessionKey, { ...runtime });
}

export function resolveTaskRuntime(index, sessionKey) {
  return index.get(sessionKey) ?? null;
}

export function updateTaskRuntimeReplyMeta(index, sessionKey, patch) {
  const current = index.get(sessionKey);
  if (!current) {
    return null;
  }
  const next = { ...current, ...patch };
  index.set(sessionKey, next);
  return next;
}

export function clearTaskRuntime(index, sessionKey) {
  index.delete(sessionKey);
}
```

```javascript
// D:\wechat-codex-workspace\scripts\run-wechat-codex.mjs
// 1. Add imports
import {
  loadTaskStore,
  saveTaskStore,
  ensureChatRecord,
  createTaskRecord,
  reopenTaskRecord,
  listActiveTasks,
  listResendableTasks,
  markInterruptedTasksFailed,
} from "./task-registry.mjs";
import {
  buildTaskSessionKey,
  buildTaskId,
  ensureTaskWorkspace,
} from "./task-workspace.mjs";
import { resolveTaskDispatch } from "./task-dispatch.mjs";
import {
  createTaskRuntimeIndex,
  rememberTaskRuntime,
  resolveTaskRuntime,
  updateTaskRuntimeReplyMeta,
  clearTaskRuntime,
} from "./task-runtime-index.mjs";
const wechatAgentManagerModulePath = path.join(
  workspaceDir,
  "node_modules",
  "wechat-acp",
  "dist",
  "src",
  "acp",
  "agent-manager.js",
);
```

```javascript
// 2. Replace user-only paths and maps
const taskRegistryPath = path.join(workspaceDir, "runtime", "task-registry.json");
const taskRuntimeIndex = createTaskRuntimeIndex();
const taskProgress = new Map(); // keyed by sessionKey
const chatPreferences = new Map(); // keyed by userId
```

```javascript
// 3. On startup, recover interrupted tasks
const taskStore = await loadTaskStore(taskRegistryPath);
if (
  markInterruptedTasksFailed(taskStore, {
    now: new Date().toISOString(),
    reason: "bridge restarted before task completion",
  })
) {
  await saveTaskStore(taskRegistryPath, taskStore);
}
```

```javascript
// 4. In enqueueMessage, resolve a dispatch action before touching ACP
const chat = ensureChatRecord(taskStore, userId);
const dispatch = resolveTaskDispatch({
  text: userText,
  knownTaskNumbers: Object.keys(chat.tasks).map(Number),
  activeTaskNumbers: listActiveTasks(chat).map((task) => task.taskNumber),
  currentAttachmentPaths,
  pendingAttachmentContext: chat.pendingAttachmentContext,
  now: Date.now(),
});

if (dispatch.kind === "list") {
  await sendReplyText(userId, contextToken, formatStatusSummary({
    active: true,
    activeTasks: listActiveTasks(chat),
  }));
  return;
}

if (dispatch.kind === "cancel") {
  const task = chat.tasks[String(dispatch.taskNumber)];
  if (!task) {
    await sendReplyText(userId, contextToken, `${dispatch.taskNumber}号任务不存在。`);
    return;
  }
  if (task.status === "completed") {
    await sendReplyText(userId, contextToken, `${dispatch.taskNumber}号任务已经完成，无需取消。`);
    return;
  }
  const session = this.sessionManager.getSession(task.sessionKey);
  task.status = "cancelled";
  task.updatedAt = new Date().toISOString();
  if (session?.agentInfo?.process && session.processing) {
    session.agentInfo.process.kill();
  }
  await saveTaskStore(taskRegistryPath, taskStore);
  await sendReplyText(userId, contextToken, `${dispatch.taskNumber}号任务已取消。`);
  return;
}

if (dispatch.kind === "resend") {
  const task = chat.tasks[String(dispatch.taskNumber)];
  if (!task?.pendingDelivery) {
    await sendReplyText(userId, contextToken, `${dispatch.taskNumber}号任务当前没有可补发的结果。`);
    return;
  }
  for (const filePath of task.pendingDelivery.files ?? []) {
    await sendFileAttachment({
      filePath,
      toUserId: userId,
      fromUserId: getOutboundMessageMeta(userId, contextToken).fromUserId,
      sessionId: getOutboundMessageMeta(userId, contextToken).sessionId,
      contextToken: getOutboundMessageMeta(userId, contextToken).contextToken,
      baseUrl: this.tokenData.baseUrl,
      token: this.tokenData.token,
      cdnBaseUrl: this.config.wechat.cdnBaseUrl,
    });
  }
  if ((task.pendingDelivery.files?.length ?? 0) === 0 && task.pendingDelivery.summary) {
    await sendReplyText(userId, contextToken, task.pendingDelivery.summary);
  }
  task.pendingDelivery = null;
  task.updatedAt = new Date().toISOString();
  await saveTaskStore(taskRegistryPath, taskStore);
  await sendReplyText(userId, contextToken, `${dispatch.taskNumber}号任务已补发。`);
  return;
}
```

```javascript
// 5. When creating or reopening a task, use a task-specific workspace and session key
let task;
if (dispatch.command.kind === "followup" && chat.tasks[String(dispatch.taskNumber)]) {
  task = reopenTaskRecord(chat, dispatch.taskNumber, {
    requestText: userText,
    now: new Date().toISOString(),
  });
} else {
  const nextTaskNumber = chat.nextTaskNumber;
  const taskDir = await ensureTaskWorkspace(workspaceDir, nextTaskNumber);
  task = createTaskRecord(chat, {
    requestText: userText,
    taskId: buildTaskId(nextTaskNumber),
    sessionKey: buildTaskSessionKey(userId, nextTaskNumber),
    workspaceDir: taskDir,
    now: new Date().toISOString(),
  });
}

rememberTaskRuntime(taskRuntimeIndex, {
  sessionKey: task.sessionKey,
  userId,
  taskNumber: task.taskNumber,
  workspaceDir: task.workspaceDir,
  contextToken,
  sessionId: msg?.session_id || "",
});
await saveTaskStore(taskRegistryPath, taskStore);
```

```javascript
// 6. Materialize inbound files and result snapshots inside task.workspaceDir
const preparedPrompt = await materializeInboundFiles(prompt, task.workspaceDir);
const beforeSnapshot = await createWorkspaceSnapshot(task.workspaceDir);
updateTaskRuntimeReplyMeta(taskRuntimeIndex, task.sessionKey, {
  beforeSnapshot,
  contextToken,
  sessionId: msg?.session_id || "",
});
await this.sessionManager.enqueue(task.sessionKey, {
  prompt: augmentPromptBlocks(preparedPrompt),
  contextToken,
});
```

```javascript
// 7. Patch SessionManager.createSession to use sessionKey and per-task cwd
SessionManager.prototype.createSession = async function (sessionKey, contextToken) {
  const runtime = resolveTaskRuntime(taskRuntimeIndex, sessionKey);
  if (!runtime) {
    throw new Error(`Missing runtime for ${sessionKey}`);
  }
  const { spawnAgent } = await import(pathToFileURL(wechatAgentManagerModulePath).href);
  const client = new WeChatAcpClient({
    sendTyping: () => this.opts.sendTyping(sessionKey, contextToken),
    onThoughtFlush: (text) => this.opts.onReply(sessionKey, contextToken, text),
    log: (msg) => this.opts.log(`[${sessionKey}] ${msg}`),
    showThoughts: this.opts.showThoughts,
  });
  const agentInfo = await spawnAgent({
    command: this.opts.agentCommand,
    args: this.opts.agentArgs,
    cwd: runtime.workspaceDir,
    env: this.opts.agentEnv,
    client,
    log: (msg) => this.opts.log(`[${sessionKey}] ${msg}`),
  });
  return {
    userId: sessionKey,
    contextToken,
    client,
    agentInfo,
    queue: [],
    processing: false,
    lastActivity: Date.now(),
    createdAt: Date.now(),
  };
};
```

```javascript
// 8. In sendReply, resolve the real user and task from sessionKey
WeChatAcpBridge.prototype.sendReply = async function (sessionKey, contextToken, text) {
  const runtime = resolveTaskRuntime(taskRuntimeIndex, sessionKey);
  if (!runtime) {
    return;
  }
  const chat = ensureChatRecord(taskStore, runtime.userId);
  const task = chat.tasks[String(runtime.taskNumber)];
  task.status = "delivering";
  const afterSnapshot = await createWorkspaceSnapshot(task.workspaceDir);
  const resultFiles = filterPrimaryResultFiles(
    chooseResultFiles(runtime.beforeSnapshot, afterSnapshot, task.workspaceDir),
  );
  const sentFiles = [];
  const undeliveredFiles = [];
  for (const candidate of resultFiles) {
    try {
      await sendFileAttachment({
        filePath: candidate.path,
        toUserId: runtime.userId,
        fromUserId: getOutboundMessageMeta(runtime.userId, contextToken).fromUserId,
        sessionId: getOutboundMessageMeta(runtime.userId, contextToken).sessionId,
        contextToken: getOutboundMessageMeta(runtime.userId, contextToken).contextToken,
        baseUrl: this.tokenData.baseUrl,
        token: this.tokenData.token,
        cdnBaseUrl: this.config.wechat.cdnBaseUrl,
      });
      sentFiles.push(candidate.path);
    } catch (error) {
      undeliveredFiles.push(candidate.path);
      task.failureReason = String(error);
    }
  }
  task.resultFiles = sentFiles;
  if (undeliveredFiles.length > 0) {
    task.pendingDelivery = createPendingDeliveryPayload(task.pendingDelivery ?? {}, {
      files: undeliveredFiles,
      summary: "结果文件已生成，待自动补发。",
      failureReason: task.failureReason,
    });
    task.status = "failed";
  } else {
    task.pendingDelivery = null;
    task.status = "completed";
  }
  task.updatedAt = new Date().toISOString();
  await saveTaskStore(taskRegistryPath, taskStore);
  clearTaskRuntime(taskRuntimeIndex, sessionKey);
};
```

- [ ] **Step 4: Run the new runtime-index test, then run the full suite and verify everything stays green**

Run:

```powershell
node --test test\task-runtime-index.test.mjs
npm test
```

Expected:
- PASS for `task-runtime-index.test.mjs`
- PASS for the full suite, including the new task-registry, task-command-parser, task-dispatch, and updated progress tests

### Task 5: Document the New Chat Commands and Run Manual Acceptance

**Files:**
- Modify: `D:\wechat-codex-workspace\README-local.md`

- [ ] **Step 1: Update the local README so the stable launcher documents multi-task usage**

```markdown
## Multi-task chat commands

- `任务列表`：查看当前聊天里的任务
- `查N号进度`：查看某个任务当前到哪一步
- `继续N号`：继续修改某个已有任务
- `取消N号`：取消某个任务，不影响其他任务
- `补发N号`：只补发该任务的文件或结果
- `清理已完成任务`：清理已经结束且不再需要补发的任务目录

## How files work now

- 同一个微信聊天里可以并行跑多个任务
- 每个任务都有自己的工作目录 `tasks/task-000N`
- 生成的文件会优先按任务维度自动回传到微信
- 如果文件回传失败，会保留到该任务的补发队列中，不会在下一条新任务里误发
```

- [ ] **Step 2: Run the automated test suite one more time before any manual chat testing**

Run:

```powershell
npm test
```

Expected:
- PASS with zero failing tests

- [ ] **Step 3: Run the manual WeChat acceptance flow from the spec**

Manual verification checklist:

1. Start the launcher with `start-wechat-codex.cmd`.
2. In one WeChat chat, send two full requests back to back and confirm both become `1号任务` and `2号任务`.
3. While both are running, send `任务列表` and confirm it returns both tasks without mixing states.
4. Send `查1号进度` and confirm only task `1`'s stage is returned.
5. Send `取消2号` and confirm task `1` continues.
6. Force one task to generate a `.docx` and another to generate a `.pdf`; verify both files return to WeChat under the correct task.
7. If final delivery fails, send `补发N号` and verify only that task's result is resent.
8. Restart the launcher mid-task and verify interrupted tasks come back as `failed` with the restart reason.

- [ ] **Step 4: Record the rollback note instead of a git commit**

Rollback note:

```text
If execution regresses the bridge, restore from:
D:\wechat-codex-backups\stable-20260420-214539
```
