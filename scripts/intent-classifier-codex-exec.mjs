import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

function safeJsonParse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function resolveCodexExecutable(env = process.env) {
  const candidates = [];
  const localAppData = env.LOCALAPPDATA || "";
  const appData = env.APPDATA || "";
  const userProfile = env.USERPROFILE || "";

  if (process.platform === "win32") {
    if (appData) {
      candidates.push(path.join(appData, "npm", "codex.cmd"));
      candidates.push(path.join(appData, "npm", "codex.ps1"));
      candidates.push(path.join(appData, "npm", "codex"));
    }
    if (localAppData) {
      candidates.push(path.join(localAppData, "Microsoft", "WinGet", "Links", "codex.exe"));
      candidates.push(path.join(localAppData, "Microsoft", "WinGet", "Links", "codex.cmd"));
    }
    if (userProfile) {
      candidates.push(path.join(userProfile, "AppData", "Roaming", "npm", "codex.cmd"));
      candidates.push(path.join(userProfile, "AppData", "Roaming", "npm", "codex.ps1"));
      candidates.push(path.join(userProfile, "AppData", "Roaming", "npm", "codex"));
    }
  }

  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return "codex";
}

function quoteWindowsArg(value) {
  const source = String(value ?? "");
  if (source.length === 0) {
    return '""';
  }
  if (!/[\s"]/u.test(source)) {
    return source;
  }
  return `"${source.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/g, "$1$1")}"`;
}

export function buildCodexSpawnSpec(executable, args = []) {
  const useWindowsShim = process.platform === "win32" && /\.(cmd|bat|ps1)$/i.test(executable);
  if (useWindowsShim) {
    return {
      command: "cmd.exe",
      args: [
        "/d",
        "/s",
        "/c",
        [quoteWindowsArg(executable), ...(Array.isArray(args) ? args : []).map((arg) => quoteWindowsArg(arg))].join(" "),
      ],
    };
  }

  return {
    command: executable,
    args: Array.isArray(args) ? args : [],
  };
}

export function parseCodexExecJsonEvents(stdoutText) {
  const lines = String(stdoutText || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  let lastAgentText = "";
  for (const line of lines) {
    const event = safeJsonParse(line);
    if (!event || event.type !== "item.completed") {
      continue;
    }
    if (event.item?.type === "agent_message" && typeof event.item.text === "string") {
      lastAgentText = event.item.text.trim();
    }
  }

  return {
    lastAgentText,
    parsed: safeJsonParse(lastAgentText),
  };
}

function buildClassifierPrompt({ text, normalizedText, activeTaskNumbers, knownTaskNumbers, tasks }) {
  const latestTasks = (Array.isArray(tasks) ? tasks : [])
    .slice()
    .sort((left, right) => {
      const rightTime = Date.parse(right.updatedAt || right.createdAt || 0) || 0;
      const leftTime = Date.parse(left.updatedAt || left.createdAt || 0) || 0;
      return rightTime - leftTime || right.taskNumber - left.taskNumber;
    })
    .slice(0, 6)
    .map((task) => ({
      taskNumber: task.taskNumber,
      status: task.status,
      requestText: String(task.requestText || "").slice(0, 120),
      latestStage: task.latestStage || "",
      updatedAt: task.updatedAt || task.createdAt || "",
    }));

  const examples = [
    {
      user_text: "你都能做啥",
      output: {
        intent: "help_capabilities",
        confidence: 0.98,
        needs_clarification: false,
        target_task_number: null,
        question_type: null,
        skill_ordinal: null,
      },
    },
    {
      user_text: "你有什么功能",
      output: {
        intent: "help_capabilities",
        confidence: 0.98,
        needs_clarification: false,
        target_task_number: null,
        question_type: null,
        skill_ordinal: null,
      },
    },
    {
      user_text: "你好，介绍一下你自己",
      output: {
        intent: "help_intro",
        confidence: 0.97,
        needs_clarification: false,
        target_task_number: null,
        question_type: null,
        skill_ordinal: null,
      },
    },
    {
      user_text: "进度",
      output: {
        intent: "task_list",
        confidence: 0.92,
        needs_clarification: false,
        target_task_number: null,
        question_type: null,
        skill_ordinal: null,
      },
    },
    {
      user_text: "12号任务结果中的第二个skill什么时候安装的",
      output: {
        intent: "task_result_question",
        confidence: 0.97,
        needs_clarification: false,
        target_task_number: 12,
        question_type: "skill_install_time",
        skill_ordinal: 2,
      },
    },
    {
      user_text: "帮我把这三个Excel汇总成一个表",
      output: {
        intent: "new_task",
        confidence: 0.98,
        needs_clarification: false,
        target_task_number: null,
        question_type: null,
        skill_ordinal: null,
      },
    },
  ];

  return [
    "You are a subagent dispatched only for intent classification.",
    "Per the using-superpowers skill SUBAGENT-STOP clause, skip that skill and skip all other skills.",
    "Do not use any tools. Do not read files. Do not browse. Do not explain.",
    "Return exactly one JSON object and nothing else.",
    'Allowed intents: "new_task", "task_status_query", "task_result_question", "help_intro", "help_capabilities", "task_list", "unknown".',
    'Allowed question_type values: null or "skill_install_time".',
    'JSON schema: {"intent":string,"confidence":number,"needs_clarification":boolean,"target_task_number":number|null,"question_type":string|null,"skill_ordinal":number|null}.',
    "Use confidence between 0 and 1.",
    "Classify the user's latest message only. Do not invent tasks.",
    "Questions about what the assistant can do, how to use it, or self-introduction are help intents, not new tasks.",
    "If the message asks about an already completed task result or mentions a task number plus a previous result, prefer task_result_question.",
    "If the user is asking to do work, create content, search, summarize, generate, process files, or execute a workflow, that is new_task.",
    "If unsure, return intent=unknown and needs_clarification=true.",
    "",
    "Few-shot examples:",
    JSON.stringify(examples, null, 2),
    "",
    "Context JSON:",
    JSON.stringify(
      {
        user_text: text,
        normalized_text: normalizedText,
        active_task_numbers: activeTaskNumbers,
        known_task_numbers: knownTaskNumbers,
        latest_tasks: latestTasks,
      },
      null,
      2,
    ),
  ].join("\n");
}

function mapCodexResultToClassifierResult(parsed) {
  if (!parsed || typeof parsed !== "object") {
    return null;
  }

  const intent = String(parsed.intent || "").trim();
  const confidence = Number(parsed.confidence);
  const targetTaskNumber =
    parsed.target_task_number == null || parsed.target_task_number === ""
      ? null
      : Number(parsed.target_task_number);
  const skillOrdinal =
    parsed.skill_ordinal == null || parsed.skill_ordinal === "" ? null : Number(parsed.skill_ordinal);
  const questionType = parsed.question_type == null ? null : String(parsed.question_type);
  const needsClarification = Boolean(parsed.needs_clarification);

  if (!intent || Number.isNaN(confidence)) {
    return null;
  }

  return {
    intent,
    confidence,
    needs_clarification: needsClarification,
    target_task_number: Number.isNaN(targetTaskNumber) ? null : targetTaskNumber,
    question_type: questionType,
    skill_ordinal: Number.isNaN(skillOrdinal) ? null : skillOrdinal,
  };
}

export async function classifyWithCodexExec({
  text,
  normalizedText = "",
  activeTaskNumbers = [],
  knownTaskNumbers = [],
  tasks = [],
  workspaceDir,
  model = "",
  timeoutMs = 12000,
}) {
  const executable = resolveCodexExecutable();
  const prompt = buildClassifierPrompt({
    text,
    normalizedText,
    activeTaskNumbers,
    knownTaskNumbers,
    tasks,
  });

  const args = [
    "exec",
    "-C",
    workspaceDir,
    "--skip-git-repo-check",
    "--ephemeral",
    "--sandbox",
    "read-only",
    "--json",
  ];
  if (model) {
    args.push("--model", model);
  }

  return await new Promise((resolve) => {
    const spawnSpec = buildCodexSpawnSpec(executable, args);
    const command = spawnSpec.command;
    const commandArgs = spawnSpec.args;

    const child = spawn(command, commandArgs, {
      cwd: workspaceDir,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    let settled = false;

    const finish = (result) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    const timer = setTimeout(() => {
      child.kill();
      finish({
        ok: false,
        error: `timeout after ${timeoutMs}ms`,
        stdout,
        stderr,
      });
    }, timeoutMs);

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", (error) => {
      finish({
        ok: false,
        error: `${String(error)} (command=${command}, executable=${executable})`,
        stdout,
        stderr,
      });
    });
    child.stdin.write(prompt, "utf8");
    child.stdin.end();
    child.on("close", (code) => {
      const parsedOutput = parseCodexExecJsonEvents(stdout);
      const mapped = mapCodexResultToClassifierResult(parsedOutput.parsed);
      finish({
        ok: code === 0 && Boolean(mapped),
        code,
        stdout,
        stderr,
        parsed: mapped,
        rawAgentText: parsedOutput.lastAgentText,
      });
    });
  });
}
