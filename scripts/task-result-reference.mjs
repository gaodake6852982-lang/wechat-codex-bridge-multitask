import fs from "node:fs/promises";
import path from "node:path";

import { readTaskResultSnapshot } from "./task-result-snapshot.mjs";

const IMPLICIT_TWO_TASK_PATTERNS = [
  /上面已完成的两个任务/u,
  /已完成的两个任务/u,
  /两个任务结果/u,
  /两个任务的结果/u,
];

function normalizeTaskList(tasks) {
  return Array.isArray(tasks) ? tasks.filter(Boolean) : [];
}

function listTerminalTasks(tasks) {
  return normalizeTaskList(tasks)
    .filter((task) => !["queued", "running", "waiting_user", "delivering", "cancelled"].includes(task.status))
    .sort((left, right) => left.taskNumber - right.taskNumber);
}

function uniqueNumbers(numbers) {
  return Array.from(new Set(numbers)).sort((left, right) => left - right);
}

function clipText(text, maxChars = 4000) {
  const source = String(text || "").trim();
  if (!source || source.length <= maxChars) {
    return source;
  }
  return `${source.slice(0, maxChars)}...`;
}

function explicitTaskNumbers(text, knownTaskNumbers) {
  const matches = Array.from(String(text || "").matchAll(/(\d+)\s*号/g));
  if (matches.length === 0) {
    return [];
  }

  const known = new Set(knownTaskNumbers);
  return uniqueNumbers(
    matches
      .map((match) => Number(match[1]))
      .filter((taskNumber) => known.has(taskNumber)),
  );
}

export function resolveReferencedTaskNumbers({ text, tasks = [] }) {
  const normalizedTasks = normalizeTaskList(tasks);
  const explicit = explicitTaskNumbers(
    text,
    normalizedTasks.map((task) => task.taskNumber),
  );
  if (explicit.length > 0) {
    return explicit;
  }

  if (IMPLICIT_TWO_TASK_PATTERNS.some((pattern) => pattern.test(String(text || "")))) {
    const terminalTasks = listTerminalTasks(normalizedTasks);
    if (terminalTasks.length >= 2) {
      return terminalTasks.slice(-2).map((task) => task.taskNumber);
    }
  }

  return [];
}

async function copyReferenceFile(filePath, taskWorkspaceDir, taskNumber) {
  const targetDir = path.join(taskWorkspaceDir, "inbox", "task-references");
  const targetName = `task-${String(taskNumber).padStart(4, "0")}-${path.basename(filePath)}`;
  const targetPath = path.join(targetDir, targetName);
  await fs.mkdir(targetDir, { recursive: true });
  await fs.copyFile(filePath, targetPath);
  return targetPath;
}

export async function materializeTaskResultReferences({
  text,
  tasks = [],
  taskWorkspaceDir,
  maxCharsPerTask = 4000,
  maxFilesPerTask = 3,
}) {
  const taskNumbers = resolveReferencedTaskNumbers({ text, tasks });
  if (taskNumbers.length === 0) {
    return {
      taskNumbers: [],
      blocks: [],
      copiedFiles: [],
    };
  }

  const taskMap = new Map(normalizeTaskList(tasks).map((task) => [task.taskNumber, task]));
  const blocks = [];
  const copiedFiles = [];

  for (const taskNumber of taskNumbers) {
    const task = taskMap.get(taskNumber);
    if (!task?.workspaceDir) {
      continue;
    }

    const snapshot = await readTaskResultSnapshot(task.workspaceDir);
    const requestText = String(snapshot?.requestText || task.requestText || "").trim();
    const finalReplyText = clipText(snapshot?.finalReplyText, maxCharsPerTask);

    const referencedFiles = Array.from(
      new Set([
        ...(Array.isArray(snapshot?.resultFiles) ? snapshot.resultFiles : []),
        ...(Array.isArray(task.resultFiles) ? task.resultFiles : []),
      ]),
    ).slice(0, maxFilesPerTask);

    const copiedForTask = [];
    for (const filePath of referencedFiles) {
      try {
        await fs.access(filePath);
      } catch {
        continue;
      }
      const copiedPath = await copyReferenceFile(filePath, taskWorkspaceDir, taskNumber);
      copiedFiles.push(copiedPath);
      copiedForTask.push(copiedPath);
    }

    const lines = [`Referenced task ${taskNumber} result:`];
    if (requestText) {
      lines.push(`Original request: ${requestText}`);
    }
    if (finalReplyText) {
      lines.push(`Final text result:\n${finalReplyText}`);
    }
    if (copiedForTask.length > 0) {
      lines.push("Local result files copied into this task workspace:");
      for (const copiedPath of copiedForTask) {
        const relativePath = path
          .relative(taskWorkspaceDir, copiedPath)
          .split(path.sep)
          .join("/");
        lines.push(`- ${relativePath}`);
      }
    }

    if (lines.length > 1) {
      blocks.push({
        type: "text",
        text: lines.join("\n"),
      });
    }
  }

  return {
    taskNumbers,
    blocks,
    copiedFiles,
  };
}
