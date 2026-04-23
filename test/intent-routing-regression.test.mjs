import test from "node:test";
import assert from "node:assert/strict";

import { detectStatusQueryText } from "../scripts/progress-updates.mjs";
import { parseTaskCommand } from "../scripts/task-command-parser.mjs";
import { resolveTaskDispatch } from "../scripts/task-dispatch.mjs";
import { extractMentionedSkills, parseTaskResultQuestion } from "../scripts/task-result-question.mjs";

test("detectStatusQueryText keeps current skill questions but ignores historical skill-install questions", () => {
  assert.equal(detectStatusQueryText("现在在调用什么skill"), true);
  assert.equal(detectStatusQueryText("12号任务的结果中的第二个skill什么时候安装的"), false);
});

test("parseTaskResultQuestion recognizes explicit and fallback historical task result questions", () => {
  assert.deepEqual(
    parseTaskResultQuestion({
      text: "12号任务的结果中的第二个skill什么时候安装的",
      knownTaskNumbers: [11, 12, 13],
      tasks: [],
    }),
    {
      kind: "task_result_question",
      questionType: "skill_install_time",
      taskNumber: 12,
      skillOrdinal: 2,
      source: "explicit_task_reference",
    },
  );

  assert.deepEqual(
    parseTaskResultQuestion({
      text: "第一个什么时候安装的",
      knownTaskNumbers: [12, 13],
      tasks: [
        { taskNumber: 12, status: "completed", updatedAt: "2026-04-22T23:26:28.839Z" },
        { taskNumber: 13, status: "completed", updatedAt: "2026-04-22T23:27:47.842Z" },
      ],
    }),
    {
      kind: "task_result_question",
      questionType: "skill_install_time",
      taskNumber: 13,
      skillOrdinal: 1,
      source: "latest_terminal_task",
    },
  );
});

test("extractMentionedSkills normalizes installed skill aliases from task replies", () => {
  const reply = [
    "当前和 PPT 最相关的 skill 主要有这几个：",
    "1. `pptx`",
    "2. `html-ppt`",
    "3. `baoyu-slide-deck`",
  ].join("\n");

  assert.deepEqual(
    extractMentionedSkills(reply, ["pptx", "html-ppt-skill", "baoyu-slide-deck"]),
    ["pptx", "html-ppt-skill", "baoyu-slide-deck"],
  );
});

test("parseTaskCommand routes historical task-result questions away from new tasks", () => {
  assert.deepEqual(
    parseTaskCommand({
      text: "十二号任务结果中的第二个skill什么时候安装的",
      activeTaskNumbers: [],
      knownTaskNumbers: [11, 12, 13],
      tasks: [],
    }),
    {
      kind: "task_result_question",
      questionType: "skill_install_time",
      taskNumber: 12,
      skillOrdinal: 2,
      source: "explicit_task_reference",
    },
  );
});

test("resolveTaskDispatch returns a historical-result query instead of starting a task", () => {
  const result = resolveTaskDispatch({
    text: "12号任务的结果中的第二个skill什么时候安装的",
    tasks: [{ taskNumber: 12, status: "completed", updatedAt: "2026-04-22T23:26:28.839Z" }],
    knownTaskNumbers: [12],
    activeTaskNumbers: [],
    currentAttachmentPaths: [],
    pendingAttachmentContext: null,
    now: 101,
  });

  assert.deepEqual(result, {
    kind: "task_result_question",
    command: {
      kind: "task_result_question",
      questionType: "skill_install_time",
      taskNumber: 12,
      skillOrdinal: 2,
      source: "explicit_task_reference",
    },
  });
});
