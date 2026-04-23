import test from "node:test";
import assert from "node:assert/strict";

import { parseTaskCommand } from "../scripts/task-command-parser.mjs";

test("parseTaskCommand recognizes explicit task commands", () => {
  assert.deepEqual(
    parseTaskCommand({
      text: "继续1号",
      activeTaskNumbers: [1, 2],
      knownTaskNumbers: [1, 2],
    }),
    {
      kind: "followup",
      taskNumber: 1,
    },
  );

  assert.deepEqual(
    parseTaskCommand({
      text: "查2号进度",
      activeTaskNumbers: [1, 2],
      knownTaskNumbers: [1, 2],
    }),
    {
      kind: "status",
      taskNumber: 2,
    },
  );

  assert.deepEqual(
    parseTaskCommand({
      text: "取消3号",
      activeTaskNumbers: [1, 2, 3],
      knownTaskNumbers: [1, 2, 3],
    }),
    {
      kind: "cancel",
      taskNumber: 3,
    },
  );

  assert.deepEqual(
    parseTaskCommand({
      text: "18号取消",
      activeTaskNumbers: [18],
      knownTaskNumbers: [16, 17, 18],
    }),
    {
      kind: "cancel",
      taskNumber: 18,
    },
  );

  assert.deepEqual(
    parseTaskCommand({
      text: "补发1号",
      activeTaskNumbers: [],
      knownTaskNumbers: [1, 2, 3],
    }),
    {
      kind: "resend",
      taskNumber: 1,
    },
  );

  assert.deepEqual(
    parseTaskCommand({
      text: "任务列表",
      activeTaskNumbers: [1],
      knownTaskNumbers: [1],
    }),
    {
      kind: "list",
    },
  );
});

test("parseTaskCommand only allows implicit followup when exactly one active task exists", () => {
  assert.deepEqual(
    parseTaskCommand({
      text: "继续",
      activeTaskNumbers: [2],
      knownTaskNumbers: [1, 2],
    }),
    {
      kind: "followup",
      taskNumber: 2,
    },
  );

  assert.deepEqual(
    parseTaskCommand({
      text: "继续",
      activeTaskNumbers: [1, 2],
      knownTaskNumbers: [1, 2],
    }),
    {
      kind: "ambiguous_target",
    },
  );
});

test("parseTaskCommand recognizes the global task clear command", () => {
  assert.deepEqual(
    parseTaskCommand({
      text: "任务清空",
      activeTaskNumbers: [1, 2],
      knownTaskNumbers: [1, 2],
    }),
    {
      kind: "clear_all",
    },
  );
});

test("parseTaskCommand treats bare progress as a status query instead of a new task when idle", () => {
  assert.deepEqual(
    parseTaskCommand({
      text: "进度",
      activeTaskNumbers: [],
      knownTaskNumbers: [1, 2],
    }),
    {
      kind: "list",
    },
  );
});

test("parseTaskCommand keeps cross-task synthesis requests as new tasks", () => {
  assert.deepEqual(
    parseTaskCommand({
      text: "把1号、2号、3号任务的结果整理成一个Word文档，在网上找到对应插图，再生成PDF",
      activeTaskNumbers: [],
      knownTaskNumbers: [1, 2, 3, 4],
    }),
    {
      kind: "new_task",
    },
  );
});

test("parseTaskCommand routes obvious self-introduction and help requests away from task creation", () => {
  assert.deepEqual(
    parseTaskCommand({
      text: "你好",
      activeTaskNumbers: [],
      knownTaskNumbers: [],
    }),
    {
      kind: "help",
      topic: "intro",
    },
  );

  assert.deepEqual(
    parseTaskCommand({
      text: "你有什么功能",
      activeTaskNumbers: [],
      knownTaskNumbers: [],
    }),
    {
      kind: "help",
      topic: "capabilities",
    },
  );

  assert.deepEqual(
    parseTaskCommand({
      text: "介绍一下你自己",
      activeTaskNumbers: [],
      knownTaskNumbers: [],
    }),
    {
      kind: "help",
      topic: "intro",
    },
  );
});
