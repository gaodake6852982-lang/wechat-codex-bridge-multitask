import test from "node:test";
import assert from "node:assert/strict";

import { classifyIntentAsync, mapStructuredIntentToCommand } from "../scripts/intent-classifier.mjs";
import {
  buildCodexSpawnSpec,
  parseCodexExecJsonEvents,
  resolveCodexExecutable,
} from "../scripts/intent-classifier-codex-exec.mjs";
import { normalizeIntentText } from "../scripts/intent-normalizer.mjs";
import { resolveIntentRoute } from "../scripts/intent-router.mjs";
import { parseTaskCommand } from "../scripts/task-command-parser.mjs";

test("normalizeIntentText stabilizes task numbers and skill wording", () => {
  assert.equal(
    normalizeIntentText("十二号任务结果中的第二个技能什么时候安装的？"),
    "12号任务结果中的第2个skill什么时候安装的",
  );
});

test("classifyIntent recognizes ambiguous ordinal install-time questions from latest terminal task", async () => {
  const result = await classifyIntentAsync({
    text: "第一个skill什么时候安装的",
    normalizedText: "第1个skill什么时候安装的",
    knownTaskNumbers: [12, 13],
    tasks: [
      { taskNumber: 12, status: "completed", updatedAt: "2026-04-22T23:26:28.839Z" },
      { taskNumber: 13, status: "completed", updatedAt: "2026-04-22T23:27:47.842Z" },
    ],
    config: {
      enabled: true,
      classifier: {
        enabled: true,
        provider: "heuristic",
        mode: "shadow",
      },
    },
  });

  assert.equal(result.enabled, true);
  assert.equal(result.result.intent, "task_result_question");
  assert.equal(result.result.command.taskNumber, 13);
});

test("resolveIntentRoute keeps rule output in shadow mode", async () => {
  const result = await resolveIntentRoute({
    text: "你有什么功能",
    tasks: [],
    knownTaskNumbers: [],
    activeTaskNumbers: [],
    intentConfig: {
      enabled: true,
      classifier: {
        enabled: true,
        provider: "heuristic",
        mode: "shadow",
        overrideThreshold: 0.9,
      },
    },
  });

  assert.deepEqual(result.command, {
    kind: "help",
    topic: "capabilities",
  });
});

test("resolveIntentRoute can override a weak new-task guess in active mode", async () => {
  const result = await resolveIntentRoute({
    text: "你都能做啥",
    tasks: [],
    knownTaskNumbers: [],
    activeTaskNumbers: [],
    intentConfig: {
      enabled: true,
      classifier: {
        enabled: true,
        provider: "heuristic",
        mode: "active",
        overrideThreshold: 0.8,
      },
    },
  });

  assert.deepEqual(result.command, {
    kind: "help",
    topic: "capabilities",
  });
});

test("classifyIntentAsync short-circuits obvious task-result continuation requests before codex exec", async () => {
  const result = await classifyIntentAsync({
    workspaceDir: "D:/wechat-codex-multitask-workspace",
    text: "将17号任务的结果找一些合适的配图，再发给我",
    normalizedText: "将17号任务的结果找一些合适的配图，再发给我",
    knownTaskNumbers: [17],
    tasks: [{ taskNumber: 17, status: "completed" }],
    config: {
      enabled: true,
      classifier: {
        enabled: true,
        provider: "codex_exec",
        mode: "active",
        timeoutMs: 8000,
      },
    },
  });

  assert.equal(result.provider, "heuristic_short_circuit");
  assert.equal(result.result.intent, "new_task");
  assert.deepEqual(result.result.command, { kind: "new_task" });
});

test("resolveIntentRoute keeps task-result continuation as a new task without waiting on model override", async () => {
  const result = await resolveIntentRoute({
    workspaceDir: "D:/wechat-codex-multitask-workspace",
    text: "将17号任务的结果找一些合适的配图，再发给我",
    tasks: [{ taskNumber: 17, status: "completed" }],
    knownTaskNumbers: [17],
    activeTaskNumbers: [],
    intentConfig: {
      enabled: true,
      classifier: {
        enabled: true,
        provider: "codex_exec",
        mode: "active",
        overrideThreshold: 0.9,
        timeoutMs: 8000,
      },
    },
  });

  assert.deepEqual(result.command, { kind: "new_task" });
  assert.equal(result.diagnostics.classifierResult.provider, "heuristic_short_circuit");
});

test("parseTaskCommand treats combined greeting and capability text as help instead of new task", () => {
  assert.deepEqual(parseTaskCommand({ text: "你好，你有什么功能，介绍一下你自己" }), {
    kind: "help",
    topic: "capabilities",
  });
});

test("resolveIntentRoute keeps historical skill-install question out of new task flow", async () => {
  const result = await resolveIntentRoute({
    text: "12号任务结果中的第二个skill什么时候安装的",
    tasks: [
      { taskNumber: 12, status: "completed", updatedAt: "2026-04-22T23:26:28.839Z" },
      { taskNumber: 13, status: "running", updatedAt: "2026-04-22T23:29:00.000Z" },
    ],
    knownTaskNumbers: [12, 13],
    activeTaskNumbers: [13],
    intentConfig: {
      enabled: true,
      classifier: {
        enabled: true,
        provider: "heuristic",
        mode: "active",
        overrideThreshold: 0.8,
      },
    },
  });

  assert.deepEqual(result.command, {
    kind: "task_result_question",
    questionType: "skill_install_time",
    taskNumber: 12,
    skillOrdinal: 2,
    source: "explicit_task_reference",
  });
});

test("parseCodexExecJsonEvents extracts the last structured agent message", () => {
  const stdout = [
    '{"type":"thread.started","thread_id":"1"}',
    '{"type":"item.completed","item":{"type":"agent_message","text":"{\\"intent\\":\\"help_capabilities\\",\\"confidence\\":0.98,\\"needs_clarification\\":false,\\"target_task_number\\":null,\\"question_type\\":null,\\"skill_ordinal\\":null}"}}',
  ].join("\n");

  assert.deepEqual(parseCodexExecJsonEvents(stdout), {
    lastAgentText:
      '{"intent":"help_capabilities","confidence":0.98,"needs_clarification":false,"target_task_number":null,"question_type":null,"skill_ordinal":null}',
    parsed: {
      intent: "help_capabilities",
      confidence: 0.98,
      needs_clarification: false,
      target_task_number: null,
      question_type: null,
      skill_ordinal: null,
    },
  });
});

test("mapStructuredIntentToCommand converts codex classifier output into internal commands", () => {
  assert.deepEqual(
    mapStructuredIntentToCommand({
      intent: "help_capabilities",
    }),
    {
      kind: "help",
      topic: "capabilities",
    },
  );
});

test("resolveCodexExecutable prefers the Windows npm shim when available", () => {
  const env = {
    APPDATA: "C:\\Users\\Admin\\AppData\\Roaming",
    USERPROFILE: "C:\\Users\\Admin",
  };
  const resolved = resolveCodexExecutable(env);
  assert.match(resolved, /codex\.(cmd|ps1)$/i);
});

test("buildCodexSpawnSpec wraps Windows shim executables through cmd.exe", () => {
  const spec = buildCodexSpawnSpec("C:\\Users\\Admin\\AppData\\Roaming\\npm\\codex.cmd", [
    "exec",
    "--json",
    "hello world",
  ]);

  if (process.platform === "win32") {
    assert.equal(spec.command, "cmd.exe");
    assert.equal(spec.args[0], "/d");
    assert.match(spec.args[3], /codex\.cmd/i);
  } else {
    assert.equal(spec.command, "C:\\Users\\Admin\\AppData\\Roaming\\npm\\codex.cmd");
  }
});
