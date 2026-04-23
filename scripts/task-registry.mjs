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
      latestContextToken: "",
      latestSessionId: "",
      pendingAttachmentContext: null,
      pendingLocalFileSelection: null,
      tasks: {},
    };
  }
  if (!("latestContextToken" in store.chats[userId])) {
    store.chats[userId].latestContextToken = "";
  }
  if (!("latestSessionId" in store.chats[userId])) {
    store.chats[userId].latestSessionId = "";
  }
  if (!("pendingLocalFileSelection" in store.chats[userId])) {
    store.chats[userId].pendingLocalFileSelection = null;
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
  task.latestStage = "";
  task.latestProgressText = "";
  task.pendingDelivery = null;
  task.resultFiles = [];
  task.failureReason = "";
  return task;
}

export function markTaskRunning(task, { now }) {
  task.status = "running";
  task.updatedAt = now;
  return task;
}

export function recordTaskProgress(task, { stage = "", progressText = "", now }) {
  let changed = false;

  if (stage && task.latestStage !== stage) {
    task.latestStage = stage;
    changed = true;
  }

  if (progressText && task.latestProgressText !== progressText) {
    task.latestProgressText = progressText;
    changed = true;
  }

  if (changed) {
    task.updatedAt = now;
  }

  return changed;
}

export function markTaskCompleted(
  task,
  { resultFiles = [], latestProgressText = "", now },
) {
  task.status = "completed";
  task.resultFiles = [...resultFiles];
  task.latestStage = "completed";
  if (latestProgressText) {
    task.latestProgressText = latestProgressText;
  }
  task.failureReason = "";
  task.updatedAt = now;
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

export function clearCompletedTaskRecords(chat) {
  const removedTaskNumbers = [];

  for (const [taskNumber, task] of Object.entries(chat.tasks)) {
    if (ACTIVE_STATUSES.has(task.status)) {
      continue;
    }

    if (task.pendingDelivery) {
      continue;
    }

    delete chat.tasks[taskNumber];
    removedTaskNumbers.push(Number(taskNumber));
  }

  return removedTaskNumbers.sort((left, right) => left - right);
}

export function resetChatTasks(chat) {
  const tasks = Object.values(chat.tasks).sort((left, right) => left.taskNumber - right.taskNumber);

  const reset = {
    taskNumbers: tasks.map((task) => task.taskNumber),
    sessionKeys: tasks.map((task) => task.sessionKey),
    workspaceDirs: tasks.map((task) => task.workspaceDir),
  };

  chat.tasks = {};
  chat.nextTaskNumber = 1;
  chat.pendingAttachmentContext = null;
  chat.pendingLocalFileSelection = null;

  return reset;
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
