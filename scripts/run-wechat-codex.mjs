import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

import { augmentPromptBlocks } from "./chatbot-prompt.mjs";
import {
  acquireBridgeInstanceLock,
  releaseBridgeInstanceLock,
} from "./bridge-instance-lock.mjs";
import { buildBatchAttachmentHints } from "./attachment-batch-hints.mjs";
import { createBridgeLogger } from "./bridge-logger.mjs";
import { buildAssistantHelpReply } from "./assistant-help.mjs";
import {
  buildLocalFileCandidateReply,
  extractAbsoluteWindowsPaths,
  extractLocalFileQuery,
  extractSearchRoots,
  isLocalFileRequestText,
  looksLikeAttachmentProcessingRequest,
  parseLocalFileCandidateSelection,
} from "./local-file-intent.mjs";
import {
  extractUserTextFromMessage,
  hasVoiceMessage,
} from "./inbound-message-text.mjs";
import {
  appendLocalFileHints,
  extractMaterializedLocalPaths,
  materializeInboundFiles,
} from "./inbound-files.mjs";
import { buildAttachmentReceiptText, resolveAttachmentState } from "./attachment-context.mjs";
import { runGongwenFastPath } from "./gongwen-fast-path.mjs";
import { runDocxFastPath } from "./docx-fast-path.mjs";
import {
  detectModeFromText,
  detectProgressEventFromToolTitle,
  formatPlanProgressMessage,
  formatProgressMessage,
  formatStatusSummary,
  isAttachmentOnlyMessage,
  labelForStage,
  progressStageMessageState,
} from "./progress-updates.mjs";
import {
  createProgressDeliveryState,
  markProgressTextBlocked,
  markProgressTextSent,
  resetProgressDeliveryState,
  shouldSendProgressText,
} from "./progress-delivery-policy.mjs";
import { hasProgressDeliveryTarget } from "./progress-send-target.mjs";
import { generateQrArtifacts } from "./render-qr.mjs";
import {
  chooseResultFiles,
  createWorkspaceSnapshot,
  filterPrimaryResultFiles,
  inferPreferredResultExtensions,
} from "./result-files.mjs";
import { formatResultDeliveryNotice } from "./result-delivery-notice.mjs";
import { createPendingDeliveryPayload } from "./pending-delivery.mjs";
import {
  collectIntegrityProbeFiles,
  inspectFilesForCorruption,
} from "./result-integrity.mjs";
import { attemptAutoRepair } from "./result-repair.mjs";
import {
  shouldAutoFlushPendingStatusQuery,
  shouldFlushPendingDelivery,
} from "./pending-delivery-intent.mjs";
import { sendFileAttachment } from "./wechat-file-send.mjs";
import { sendTextMessageWithState } from "./wechat-text-send.mjs";
import {
  fetchTypingTicket,
  sendTypingStatus,
  TYPING_STATUS,
} from "./wechat-typing.mjs";
import {
  clearCompletedTaskRecords,
  createTaskRecord,
  ensureChatRecord,
  listActiveTasks,
  listResendableTasks,
  loadTaskStore,
  markTaskCompleted,
  markInterruptedTasksFailed,
  markTaskRunning,
  recordTaskProgress,
  reopenTaskRecord,
  resetChatTasks,
  saveTaskStore,
} from "./task-registry.mjs";
import {
  materializeTaskResultReferences,
} from "./task-result-reference.mjs";
import { extractMentionedSkills } from "./task-result-question.mjs";
import {
  readTaskResultSnapshot,
  writeTaskResultSnapshot,
} from "./task-result-snapshot.mjs";
import {
  buildTaskId,
  buildTaskSessionKey,
  ensureTaskWorkspace,
} from "./task-workspace.mjs";
import { resolveTaskDispatch } from "./task-dispatch.mjs";
import {
  buildBridgeWindowTitle,
  loadWindowProfile,
  normalizeWindowLabel,
  saveWindowProfile,
} from "./window-profile.mjs";
import {
  clearTaskRuntime,
  createTaskRuntimeIndex,
  rememberTaskRuntime,
  resolveTaskRuntime,
  updateTaskRuntimeReplyMeta,
} from "./task-runtime-index.mjs";
import { inferKickoffSkillLabel } from "./kickoff-skill-label.mjs";
import { resolveLocalFileRequest } from "./local-file-search.mjs";
import { resolveIntentRoute } from "./intent-router.mjs";
import { defaultIntentConfig } from "./intent-taxonomy.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workspaceDir = path.resolve(__dirname, "..");
const configPath = path.join(workspaceDir, "wechat-acp.config.json");
const qrOutputDir = path.join(workspaceDir, "runtime");
const bridgeLogPath = path.join(workspaceDir, "runtime", "bridge.log");
const taskRegistryPath = path.join(workspaceDir, "runtime", "task-registry.json");
const windowProfilePath = path.join(workspaceDir, "runtime", "window-profile.json");
const bridgeLockPath = path.join(workspaceDir, "runtime", "bridge-instance.lock.json");
const wechatAcpBridgeModulePath = path.join(
  workspaceDir,
  "node_modules",
  "wechat-acp",
  "dist",
  "src",
  "bridge.js",
);
const wechatAcpConfigModulePath = path.join(
  workspaceDir,
  "node_modules",
  "wechat-acp",
  "dist",
  "src",
  "config.js",
);
const wechatInboundModulePath = path.join(
  workspaceDir,
  "node_modules",
  "wechat-acp",
  "dist",
  "src",
  "adapter",
  "inbound.js",
);
const wechatSessionModulePath = path.join(
  workspaceDir,
  "node_modules",
  "wechat-acp",
  "dist",
  "src",
  "acp",
  "session.js",
);
const wechatClientModulePath = path.join(
  workspaceDir,
  "node_modules",
  "wechat-acp",
  "dist",
  "src",
  "acp",
  "client.js",
);
const wechatAgentManagerModulePath = path.join(
  workspaceDir,
  "node_modules",
  "wechat-acp",
  "dist",
  "src",
  "acp",
  "agent-manager.js",
);
const MAX_RETURN_FILES = 5;
const HEARTBEAT_INTERVAL_MS = 10_000;
const HEARTBEAT_IDLE_MS = 20_000;
const LONG_WAIT_STATUS_MS = 20_000;
const TYPING_KEEPALIVE_INTERVAL_MS = 5_000;
const PENDING_DELIVERY_INTERVAL_MS = 30_000;
const TEXT_CHUNK_LIMIT = 4000;
const ACTIVE_TASK_STATUSES = new Set(["queued", "running", "waiting_user", "delivering"]);
const MODE_ONLY_PATTERNS = [
  /^请切换到详细模式$/u,
  /^请切换到简洁模式$/u,
  /^详细模式$/u,
  /^简洁模式$/u,
  /^调试模式$/u,
  /^关闭详细$/u,
  /^关闭调试$/u,
  /^安静模式$/u,
];

function formatWindowTimestamp(date = new Date()) {
  const pad = (value) => String(value).padStart(2, "0");
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
  ].join("-") + ` ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function setConsoleTitle(title) {
  const safeTitle = String(title || "").replace(/\u0007/g, "");
  if (!safeTitle) {
    return;
  }
  if (process.platform === "win32") {
    try {
      const child = spawn(
        "powershell",
        [
          "-NoProfile",
          "-ExecutionPolicy",
          "Bypass",
          "-Command",
          "[Console]::Title = $args[0]",
          safeTitle,
        ],
        {
          detached: false,
          stdio: "ignore",
          windowsHide: true,
        },
      );
      child.unref();
    } catch {
      process.stdout.write(`\u001b]0;${safeTitle}\u0007`);
    }
    return;
  }
  process.stdout.write(`\u001b]0;${safeTitle}\u0007`);
}

async function persistWindowProfileAndRefreshTitle({
  profilePath,
  label,
  botId = "",
  startedAt = "",
  isQrLogin = false,
}) {
  const normalizedLabel = normalizeWindowLabel(label || "");
  let savedProfile = null;
  if (normalizedLabel) {
    savedProfile = await saveWindowProfile(profilePath, {
      label: normalizedLabel,
      botId,
      updatedAt: startedAt || formatWindowTimestamp(new Date()),
    });
  }

  const title = buildBridgeWindowTitle({
    label: savedProfile?.label || normalizedLabel,
    botId,
    startedAt,
    isQrLogin,
  });
  setConsoleTitle(title);
  return savedProfile;
}

function parseArgs(argv) {
  return {
    forceLogin: argv.includes("--login"),
  };
}

function loadConfig() {
  const { defaultConfig, resolveAgentSelection } = globalThis.__wechatAcpModules;
  const config = defaultConfig();
  const fileConfig = JSON.parse(fs.readFileSync(configPath, "utf-8"));

  Object.assign(config.wechat, fileConfig.wechat ?? {});
  Object.assign(config.agent, fileConfig.agent ?? {});
  Object.assign(config.agents, fileConfig.agents ?? {});
  Object.assign(config.session, fileConfig.session ?? {});
  Object.assign(config.daemon, fileConfig.daemon ?? {});
  Object.assign(config.storage, fileConfig.storage ?? {});
  config.intent = {
    ...defaultIntentConfig(),
    ...(fileConfig.intent ?? {}),
    classifier: {
      ...defaultIntentConfig().classifier,
      ...(fileConfig.intent?.classifier ?? {}),
    },
  };

  const agentSelection = config.agent.preset;
  if (!agentSelection) {
    throw new Error("Missing agent.preset in wechat-acp.config.json");
  }

  const resolvedAgent = resolveAgentSelection(agentSelection, config.agents);
  config.agent.preset = resolvedAgent.id;
  config.agent.command = resolvedAgent.command;
  config.agent.args = resolvedAgent.args;

  if (resolvedAgent.env) {
    config.agent.env = { ...(config.agent.env ?? {}), ...resolvedAgent.env };
  }

  return config;
}

function openFile(filePath) {
  if (process.platform !== "win32") {
    return;
  }

  spawn("cmd", ["/c", "start", "", filePath], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  }).unref();
}

function splitTextSegments(text, maxLen = TEXT_CHUNK_LIMIT) {
  const source = String(text || "");
  if (!source) {
    return [];
  }
  if (source.length <= maxLen) {
    return [source];
  }

  const segments = [];
  let remaining = source;
  while (remaining.length > 0) {
    if (remaining.length <= maxLen) {
      segments.push(remaining);
      break;
    }
    let breakAt = remaining.lastIndexOf("\n", maxLen);
    if (breakAt <= 0) {
      breakAt = maxLen;
    }
    segments.push(remaining.slice(0, breakAt));
    remaining = remaining.slice(breakAt).replace(/^\n/, "");
  }
  return segments;
}

function normalizePendingLocalFileSelection(selection, now = Date.now()) {
  if (!selection?.candidates?.length) {
    return null;
  }
  const createdAt = Number(selection.createdAt || 0);
  if (!createdAt || now - createdAt > 30 * 60 * 1000) {
    return null;
  }
  return {
    query: String(selection.query || ""),
    candidates: selection.candidates.filter(Boolean),
    createdAt,
  };
}

async function renderQrUrl(content) {
  const { pngPath, textPath, terminalQr } = await generateQrArtifacts(
    content,
    qrOutputDir,
  );

  console.log("");
  console.log(terminalQr);
  console.log("");
  console.log(`QR image saved to: ${pngPath}`);
  console.log(`QR raw text saved to: ${textPath}`);
  console.log("Opening the QR image with the default viewer...");
  console.log("");

  openFile(pngPath);
}

function isModeOnlyCommand(text) {
  const source = String(text || "").trim();
  if (!source) {
    return false;
  }
  return MODE_ONLY_PATTERNS.some((pattern) => pattern.test(source));
}

let releaseBridgeProcessLock = async () => {};

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const instanceLock = await acquireBridgeInstanceLock(bridgeLockPath, {
    workspaceDir,
    entry: __filename,
  });
  if (!instanceLock.acquired) {
    fs.mkdirSync(qrOutputDir, { recursive: true });
    const message =
      `Another WeChat multitask bridge instance is already running ` +
      `(pid=${instanceLock.lock?.pid ?? "unknown"}). Exiting duplicate startup.`;
    fs.appendFileSync(
      bridgeLogPath,
      `[${new Date().toISOString()}] ${message}\n`,
      "utf8",
    );
    console.log(message);
    return;
  }
  let lockReleased = false;
  async function releaseInstanceLock() {
    if (lockReleased) {
      return;
    }
    lockReleased = true;
    await releaseBridgeInstanceLock(bridgeLockPath);
  }
  releaseBridgeProcessLock = releaseInstanceLock;
  process.once("exit", () => {
    if (!lockReleased) {
      try {
        const existing = fs.existsSync(bridgeLockPath)
          ? JSON.parse(fs.readFileSync(bridgeLockPath, "utf8"))
          : null;
        if (Number(existing?.pid) === process.pid) {
          fs.rmSync(bridgeLockPath, { force: true });
        }
      } catch {
        // Best-effort cleanup only; the next startup can replace stale locks.
      }
    }
  });

  const startedAtLabel = formatWindowTimestamp(new Date());
  const savedWindowProfile = await loadWindowProfile(windowProfilePath);
  const requestedWindowLabel = normalizeWindowLabel(process.env.CODEX_WINDOW_LABEL || "");
  const effectiveWindowLabel = requestedWindowLabel || savedWindowProfile?.label || "";
  await persistWindowProfileAndRefreshTitle({
    profilePath: windowProfilePath,
    label: effectiveWindowLabel,
    botId: savedWindowProfile?.botId || "",
    startedAt: startedAtLabel,
    isQrLogin: args.forceLogin,
  });
  const [
    { WeChatAcpBridge },
    wechatAcpConfig,
    inboundModule,
    sessionModule,
    clientModule,
  ] = await Promise.all([
    import(pathToFileURL(wechatAcpBridgeModulePath).href),
    import(pathToFileURL(wechatAcpConfigModulePath).href),
    import(pathToFileURL(wechatInboundModulePath).href),
    import(pathToFileURL(wechatSessionModulePath).href),
    import(pathToFileURL(wechatClientModulePath).href),
  ]);
  const { SessionManager } = sessionModule;
  const { WeChatAcpClient } = clientModule;
  globalThis.__wechatAcpModules = wechatAcpConfig;
  const config = loadConfig();
  config.agent.cwd = workspaceDir;

  const log = createBridgeLogger(bridgeLogPath);
  const taskStore = await loadTaskStore(taskRegistryPath);
  if (
    markInterruptedTasksFailed(taskStore, {
      now: new Date().toISOString(),
      reason: "bridge restarted before task completion",
    })
  ) {
    await saveTaskStore(taskRegistryPath, taskStore);
  }

  const pendingTurnSnapshots = new Map();
  const taskProgress = new Map();
  const chatTyping = new Map();
  const pendingDeliveryUsersInFlight = new Set();
  const taskRuntimeIndex = createTaskRuntimeIndex();
  let bridge = null;

  function getChatRecord(userId) {
    return ensureChatRecord(taskStore, userId);
  }

  function getTaskRecord(userId, taskNumber) {
    return getChatRecord(userId).tasks[String(taskNumber)] ?? null;
  }

  function rememberInboundReplyContext(userId, msg, contextToken) {
    const chat = getChatRecord(userId);
    let changed = false;

    if (contextToken && chat.latestContextToken !== contextToken) {
      chat.latestContextToken = contextToken;
      changed = true;
    }
    if (msg?.session_id && chat.latestSessionId !== msg.session_id) {
      chat.latestSessionId = msg.session_id;
      changed = true;
    }

    return changed;
  }

  async function persistTaskSnapshot(task, patch = {}) {
    const previous = await readTaskResultSnapshot(task.workspaceDir);
    return writeTaskResultSnapshot(task.workspaceDir, {
      taskId: task.taskId,
      taskNumber: task.taskNumber,
      requestText: task.requestText,
      finalReplyText:
        patch.finalReplyText ?? previous?.finalReplyText ?? "",
      resultFiles:
        patch.resultFiles ??
        previous?.resultFiles ??
        task.resultFiles ??
        task.pendingDelivery?.files ??
        [],
      status: patch.status ?? task.status,
      summary:
        patch.summary ??
        previous?.summary ??
        task.pendingDelivery?.summary ??
        "",
      failureReason:
        patch.failureReason ??
        task.failureReason ??
        previous?.failureReason ??
        "",
      updatedAt: patch.updatedAt ?? task.updatedAt ?? new Date().toISOString(),
    });
  }

  function getTaskProgress(sessionKey, userId = "") {
    let state = taskProgress.get(sessionKey);
    if (!state) {
      state = {
        userId,
        active: false,
        contextToken: "",
        sessionId: "",
        stage: "",
        skillName: "",
        lastSentStage: "",
        lastSentSkill: "",
        lastSentText: "",
        lastProgressAt: 0,
        lastHeartbeatAt: 0,
        taskContext: null,
        lastMeaningfulProgressText: "",
        lastPlanSignature: "",
        progressDelivery: createProgressDeliveryState(),
      };
      taskProgress.set(sessionKey, state);
    } else if (userId && !state.userId) {
      state.userId = userId;
    }
    return state;
  }

  function getChatTypingState(userId) {
    let state = chatTyping.get(userId);
    if (!state) {
      state = {
        typingTicket: "",
        typingTimer: null,
      };
      chatTyping.set(userId, state);
    }
    return state;
  }

  function clearTypingTimer(userId) {
    const state = getChatTypingState(userId);
    if (state.typingTimer) {
      clearInterval(state.typingTimer);
      state.typingTimer = null;
    }
  }

  function hasActiveTaskProgressForUser(userId) {
    for (const state of taskProgress.values()) {
      if (state.userId === userId && state.active) {
        return true;
      }
    }
    return false;
  }

  async function ensureTypingTicket(userId, contextToken) {
    if (!bridge?.tokenData || !contextToken) {
      return "";
    }

    const state = getChatTypingState(userId);
    if (state.typingTicket) {
      return state.typingTicket;
    }

    try {
      state.typingTicket = await fetchTypingTicket({
        toUserId: userId,
        contextToken,
        baseUrl: bridge.tokenData.baseUrl,
        token: bridge.tokenData.token,
      });
    } catch (error) {
      log(`Failed to fetch typing ticket for ${userId}: ${String(error)}`);
      state.typingTicket = "";
    }

    return state.typingTicket;
  }

  async function pushTypingStatus(userId, status) {
    if (!bridge?.tokenData) {
      return;
    }

    const state = getChatTypingState(userId);
    if (!state.typingTicket) {
      return;
    }

    try {
      await sendTypingStatus({
        toUserId: userId,
        typingTicket: state.typingTicket,
        status,
        baseUrl: bridge.tokenData.baseUrl,
        token: bridge.tokenData.token,
      });
    } catch (error) {
      log(`Typing status send failed for ${userId}: ${String(error)}`);
    }
  }

  async function startTypingKeepalive(userId, contextToken) {
    clearTypingTimer(userId);
    const state = getChatTypingState(userId);
    await ensureTypingTicket(userId, contextToken);
    if (!state.typingTicket) {
      return;
    }

    await pushTypingStatus(userId, TYPING_STATUS.TYPING);
    const timer = setInterval(() => {
      void pushTypingStatus(userId, TYPING_STATUS.TYPING);
    }, TYPING_KEEPALIVE_INTERVAL_MS);
    timer.unref();
    state.typingTimer = timer;
  }

  async function stopTypingKeepaliveIfIdle(userId) {
    if (hasActiveTaskProgressForUser(userId)) {
      return;
    }
    clearTypingTimer(userId);
    await pushTypingStatus(userId, TYPING_STATUS.CANCEL);
  }

  function buildOutboundMeta({ userId, sessionId, contextToken }) {
    const chat = userId ? getChatRecord(userId) : null;
    return {
      toUserId: userId,
      fromUserId: bridge?.tokenData?.accountId || "",
      // Reuse the freshest chat-level reply context so older tasks can deliver
      // results after any newer inbound message refreshes the WeChat session.
      sessionId: chat?.latestSessionId || sessionId || undefined,
      contextToken: chat?.latestContextToken || contextToken || "",
    };
  }

  function buildTaskContext({ userText, routeDecision, kickoffSkillLabel }) {
    const source = String(userText || "");
    return {
      route: routeDecision?.route || "general_agent",
      reason: routeDecision?.reason || "",
      skillLabel: kickoffSkillLabel || "",
      wantsResearch: /(涓婄綉|鑱旂綉|鎼滅储|鎼滀竴涓媩鏌ヤ竴涓媩鏌ユ壘|鎵句竴涓媩鏀堕泦|璧勬枡)/i.test(source),
      wantsGongwen: /(鍏枃|鎺掔増|鎶ュ憡|閫氱煡|璇风ず|绾|鏍囧噯鍏枃)/i.test(source),
      wantsPdf: /pdf/i.test(source),
      wantsPpt: /(pptx|ppt|骞荤伅鐗?|婕旂ず绋?稿|婕旂ず鏂囩?稿|姹囨姤ppt|鍋歱pt|鍒朵綔ppt|璇句欢)/i.test(
        source,
      ),
      wantsWord:
        /(word|docx|word 鏂囨。|鏂囨。|姝ｆ枃)/i.test(source) ||
        /(鍏枃|鎺掔増|鎶ュ憡|閫氱煡|璇风ず|绾|鏍囧噯鍏枃)/i.test(source),
      expectsChineseOutput: /[\u3400-\u9fff]/u.test(source),
      planMessage: "",
    };
  }

  function rememberProgressState(sessionKey, state, payload, text) {
    let taskChanged = false;

    if (payload.stage !== "heartbeat") {
      state.stage = payload.stage;
    }
    if (payload.skillName) {
      state.skillName = payload.skillName;
    }
    if (
      text &&
      !new Set([
        "mode_detailed",
        "mode_concise",
        "file_received",
        "completed_with_file",
        "heartbeat",
      ]).has(payload.stage)
    ) {
      state.lastMeaningfulProgressText = text;
    }
    state.lastProgressAt = Date.now();
    if (payload.stage === "heartbeat") {
      state.lastHeartbeatAt = Date.now();
    }

    const runtime = resolveTaskRuntime(taskRuntimeIndex, sessionKey);
    if (!runtime) {
      return;
    }

    const task = getTaskRecord(runtime.userId, runtime.taskNumber);
    if (!task) {
      return false;
    }

    if (payload.stage !== "heartbeat") {
      taskChanged =
        recordTaskProgress(task, {
          stage: payload.stage,
          progressText:
            text &&
            !new Set(["mode_detailed", "mode_concise", "file_received", "completed_with_file"]).has(
              payload.stage,
            )
              ? text
              : "",
          now: new Date().toISOString(),
        }) || taskChanged;
    }

    return taskChanged;
  }

  async function sendTextReply({ userId, sessionId, contextToken, text, state = "finish" }) {
    if (!bridge?.tokenData) {
      return;
    }

    const outboundMeta = buildOutboundMeta({ userId, sessionId, contextToken });
    for (const segment of splitTextSegments(text)) {
      await sendTextMessageWithState({
        toUserId: outboundMeta.toUserId,
        fromUserId: outboundMeta.fromUserId,
        sessionId: outboundMeta.sessionId,
        contextToken: outboundMeta.contextToken,
        text: segment,
        baseUrl: bridge.tokenData.baseUrl,
        token: bridge.tokenData.token,
        state,
      });
    }
  }

  async function sendProgressMessage(sessionKey, contextToken, payload) {
    if (!bridge?.tokenData) {
      return;
    }

    const runtime = resolveTaskRuntime(taskRuntimeIndex, sessionKey);
    if (!runtime) {
      return;
    }

    const state = getTaskProgress(sessionKey, runtime.userId);
    const chat = getChatRecord(runtime.userId);
    const nextSkill = payload.skillName ?? state.skillName;
    const text =
      payload.text ||
      formatProgressMessage({
        taskNumber: runtime.taskNumber,
        stage: payload.stage,
        mode: chat.progressMode,
        skillName: nextSkill,
        fileName: payload.fileName,
        currentStage: payload.currentStage ?? state.stage,
        taskContext: state.taskContext ?? {},
        lastMeaningfulProgressText: state.lastMeaningfulProgressText,
      });

    if (!text) {
      return;
    }

    const taskChanged = rememberProgressState(
      sessionKey,
      state,
      { ...payload, skillName: nextSkill },
      text,
    );
    if (taskChanged) {
      await saveTaskStore(taskRegistryPath, taskStore);
    }

    if (!payload.force && !shouldSendProgressText(state.progressDelivery, payload.stage)) {
      return;
    }

    const outboundMeta = buildOutboundMeta({
      userId: runtime.userId,
      sessionId: state.sessionId || runtime.sessionId,
      contextToken: state.contextToken || contextToken || runtime.contextToken,
    });
    if (!hasProgressDeliveryTarget(outboundMeta)) {
      log(
        `Skipping progress message for ${sessionKey} at stage ${payload.stage}: no context/session target`,
      );
      return;
    }

    const skipDuplicate =
      !payload.force &&
      payload.stage !== "heartbeat" &&
      payload.stage === state.lastSentStage &&
      nextSkill === state.lastSentSkill &&
      text === state.lastSentText;

    if (skipDuplicate) {
      return;
    }

    const messageState = progressStageMessageState(payload.stage);
    if (messageState === "skip") {
      return;
    }

    try {
      await sendTextReply({
        userId: runtime.userId,
        sessionId: outboundMeta.sessionId,
        contextToken: outboundMeta.contextToken,
        text,
        state: messageState,
      });
      log(
        `Progress message sent for ${sessionKey} at stage ${payload.stage} (context=${outboundMeta.contextToken ? "yes" : "no"}, session=${outboundMeta.sessionId ? "yes" : "no"})`,
      );
    } catch (error) {
      markProgressTextBlocked(state.progressDelivery);
      log(
        `Progress message send failed for ${sessionKey} at stage ${payload.stage}: ${String(error)}`,
      );
      return;
    }

    markProgressTextSent(state.progressDelivery, payload.stage);
    if (payload.stage !== "heartbeat") {
      state.lastSentStage = payload.stage;
    }
    if (nextSkill) {
      state.lastSentSkill = nextSkill;
    }
    state.lastSentText = text;
    state.contextToken = outboundMeta.contextToken || state.contextToken;
    state.sessionId = outboundMeta.sessionId || state.sessionId;
    state.lastHeartbeatAt = Date.now();
  }

  async function sendStandaloneProgressMessage({ userId, sessionId, contextToken, payload }) {
    const text =
      payload.text ||
      formatProgressMessage({
        stage: payload.stage,
        mode: getChatRecord(userId).progressMode,
        skillName: payload.skillName,
        fileName: payload.fileName,
        currentStage: payload.currentStage,
        taskContext: payload.taskContext ?? {},
      });

    if (!text) {
      return;
    }

    const messageState = progressStageMessageState(payload.stage);
    if (messageState === "skip") {
      return;
    }

    await sendTextReply({
      userId,
      sessionId,
      contextToken,
      text,
      state: messageState,
    });
  }

  function startProgressTurn(sessionKey, turn) {
    const state = getTaskProgress(sessionKey, turn.userId);
    state.userId = turn.userId;
    state.active = true;
    state.contextToken = turn.contextToken;
    state.sessionId = turn.sessionId || "";
    state.stage = "";
    state.skillName = "";
    state.lastSentStage = "";
    state.lastSentSkill = "";
    state.lastSentText = "";
    state.lastProgressAt = Date.now();
    state.lastHeartbeatAt = 0;
    state.taskContext = turn.taskContext ?? null;
    state.lastMeaningfulProgressText = "";
    state.lastPlanSignature = "";
    resetProgressDeliveryState(state.progressDelivery);

    const task = getTaskRecord(turn.userId, turn.taskNumber);
    if (task && ACTIVE_TASK_STATUSES.has(task.status)) {
      markTaskRunning(task, { now: new Date().toISOString() });
      return true;
    }

    return false;
  }

  async function finishProgressTurn(sessionKey) {
    const state = taskProgress.get(sessionKey);
    if (!state) {
      return;
    }
    const userId = state.userId;
    taskProgress.delete(sessionKey);
    await stopTypingKeepaliveIfIdle(userId);
  }

  function getTaskTurnQueue(sessionKey) {
    let queue = pendingTurnSnapshots.get(sessionKey);
    if (!queue) {
      queue = [];
      pendingTurnSnapshots.set(sessionKey, queue);
    }
    return queue;
  }

  async function activateTaskTurn(sessionKey, turn) {
    const taskChanged = startProgressTurn(sessionKey, turn);
    if (taskChanged) {
      await saveTaskStore(taskRegistryPath, taskStore);
    }
    updateTaskRuntimeReplyMeta(taskRuntimeIndex, sessionKey, {
      contextToken: turn.contextToken,
      sessionId: turn.sessionId || "",
    });
    await startTypingKeepalive(turn.userId, turn.contextToken);
    if (turn.initialProgressPayload) {
      const initialProgressPayload = turn.initialProgressPayload;
      turn.initialProgressPayload = null;
      await sendProgressMessage(sessionKey, turn.contextToken, initialProgressPayload);
    }
  }

  async function queueTaskTurn(sessionKey, turn) {
    const queue = getTaskTurnQueue(sessionKey);
    const entry = { ...turn, started: false };
    queue.push(entry);
    if (queue.length === 1) {
      entry.started = true;
      await activateTaskTurn(sessionKey, entry);
    }
    return entry;
  }

  function consumeTaskTurn(sessionKey) {
    const queue = getTaskTurnQueue(sessionKey);
    const turn = queue.shift() ?? null;
    const nextTurn = queue[0] ?? null;
    if (queue.length === 0) {
      pendingTurnSnapshots.delete(sessionKey);
    }
    return { turn, nextTurn };
  }

  async function finalizeConsumedTurn(sessionKey, nextTurn) {
    if (nextTurn && !nextTurn.started) {
      nextTurn.started = true;
      await activateTaskTurn(sessionKey, nextTurn);
      return;
    }
    clearTaskRuntime(taskRuntimeIndex, sessionKey);
    await finishProgressTurn(sessionKey);
  }

  function formatTaskStatusLabel(task) {
    switch (task.status) {
      case "queued":
        return "排队中";
      case "running":
      case "waiting_user":
        return labelForStage(task.latestStage || "received");
      case "delivering":
        return "回传结果";
      case "completed":
        return task.resultFiles?.length ? "已完成并已回传" : "已完成";
      case "failed":
        return task.pendingDelivery ? "待补发" : "失败";
      case "cancelled":
        return "已取消";
      default:
        return "处理中";
    }
  }

  function formatTaskListText(chat) {
    const tasks = Object.values(chat.tasks).sort((left, right) => left.taskNumber - right.taskNumber);
    if (tasks.length === 0) {
      return "当前还没有任务。";
    }
    return `当前任务：${tasks
      .map((task) => `${task.taskNumber}号任务：${formatTaskStatusLabel(task)}`)
      .join("；")}。`;
  }

  function formatTaskNotFoundText(chat, taskNumber) {
    const listText = formatTaskListText(chat);
    return taskNumber ? `${taskNumber}号任务不存在。${listText}` : `没有找到对应任务。${listText}`;
  }

  function formatReadableTimestamp(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      return "";
    }
    const pad = (part) => String(part).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  }

  async function listInstalledSkillsWithTimestamp() {
    const skillsRoot = path.join(process.env.USERPROFILE || "C:\\Users\\Admin", ".codex", "skills");
    const dirents = await fs.promises.readdir(skillsRoot, { withFileTypes: true });
    const result = [];

    for (const dirent of dirents) {
      if (!dirent.isDirectory() || dirent.name.startsWith(".")) {
        continue;
      }
      const skillDir = path.join(skillsRoot, dirent.name);
      const stat = await fs.promises.stat(skillDir);
      result.push({
        name: dirent.name,
        path: skillDir,
        installedAt: stat.mtime.toISOString(),
      });
    }

    return result.sort((left, right) => left.name.localeCompare(right.name));
  }

  async function buildTaskResultQuestionReply(chat, command) {
    const task = chat.tasks[String(command.taskNumber)];
    if (!task) {
      return formatTaskNotFoundText(chat, command.taskNumber);
    }

    const snapshot = await readTaskResultSnapshot(task.workspaceDir);
    const replyText = snapshot?.finalReplyText || task.latestProgressText || "";
    const installedSkills = await listInstalledSkillsWithTimestamp();
    const mentionedSkills = extractMentionedSkills(
      replyText,
      installedSkills.map((entry) => entry.name),
    );

    if (command.questionType === "skill_install_time") {
      const targetSkill = mentionedSkills[command.skillOrdinal - 1];
      if (!targetSkill) {
        return `${command.taskNumber}号任务的结果里我没能稳定识别出第${command.skillOrdinal}个 skill。当前识别到的 skill 有：${mentionedSkills.length > 0 ? mentionedSkills.map((skill) => `\`${skill}\``).join("、") : "无"}。`;
      }

      const skillEntry = installedSkills.find(
        (entry) => entry.name.toLowerCase() === targetSkill.toLowerCase(),
      );

      if (!skillEntry) {
        return `${command.taskNumber}号任务结果里的第${command.skillOrdinal}个 skill 是 \`${targetSkill}\`，但我暂时没在本机技能目录里找到对应安装项，所以还不能确认安装时间。`;
      }

      const readableInstalledAt = formatReadableTimestamp(skillEntry.installedAt);
      return `${command.taskNumber}号任务结果里的第${command.skillOrdinal}个 skill 是 \`${skillEntry.name}\`。本机技能目录记录时间是 ${readableInstalledAt || skillEntry.installedAt}。这里我按技能目录最后写入时间近似当作安装时间。`;
    }

    return `${command.taskNumber}号任务的历史结果追问我已经识别到了，但当前这类问题还没接上具体回答器。`;
  }

  function buildSpecificTaskStatusText(task) {
    const state = taskProgress.get(task.sessionKey);
    if (ACTIVE_TASK_STATUSES.has(task.status)) {
      if (state?.lastMeaningfulProgressText) {
        return state.lastMeaningfulProgressText;
      }
      return formatStatusSummary({
        active: true,
        stage: state?.stage || task.latestStage,
        skillName: state?.skillName || state?.lastSentSkill || "",
        activeTasks: [
          {
            taskNumber: task.taskNumber,
            stage: state?.stage || task.latestStage || "received",
          },
        ],
      });
    }

    if (task.pendingDelivery) {
      return `${task.taskNumber}号任务结果已生成，但还在待补发队列中。你可以发送“补发上次结果”或“补发${task.taskNumber}号”。`;
    }

    switch (task.status) {
      case "completed":
        return task.resultFiles?.length
          ? `${task.taskNumber}号任务已完成，结果文件已经发回微信。`
          : `${task.taskNumber}号任务已完成。`;
      case "failed":
        return task.failureReason
          ? `${task.taskNumber}号任务失败：${task.failureReason}`
          : `${task.taskNumber}号任务失败。`;
      case "cancelled":
        return `${task.taskNumber}号任务已取消。`;
      default:
        return `${task.taskNumber}号任务当前状态：${formatTaskStatusLabel(task)}。`;
    }
  }

  async function copyPendingAttachmentsToTaskWorkspace(filePaths, taskWorkspaceDir) {
    const copiedPaths = [];
    const inboxDir = path.join(taskWorkspaceDir, "inbox");
    await fs.promises.mkdir(inboxDir, { recursive: true });

    for (const sourcePath of filePaths) {
      if (!fs.existsSync(sourcePath)) {
        continue;
      }
      const targetPath = path.join(inboxDir, path.basename(sourcePath));
      await fs.promises.copyFile(sourcePath, targetPath);
      copiedPaths.push(targetPath);
    }

    return copiedPaths;
  }

  async function clearAllTasksForChat(chat, userId, sessionManager) {
    const reset = resetChatTasks(chat);

    for (const sessionKey of reset.sessionKeys) {
      pendingTurnSnapshots.delete(sessionKey);
      clearTaskRuntime(taskRuntimeIndex, sessionKey);
      taskProgress.delete(sessionKey);

      const session = sessionManager.getSession(sessionKey);
      if (session?.agentInfo?.process && !session.agentInfo.process.killed) {
        session.queue.length = 0;
        session.agentInfo.process.kill();
      }
      sessionManager.sessions.delete(sessionKey);
    }

    for (const workspaceDir of reset.workspaceDirs) {
      if (!workspaceDir) {
        continue;
      }
      await fs.promises.rm(workspaceDir, { recursive: true, force: true });
    }

    await stopTypingKeepaliveIfIdle(userId);
    return reset;
  }

  async function deliverTaskResult(
    task,
    { userId, sessionId, contextToken, allowResultFilesFallback = false },
  ) {
    const pending = task.pendingDelivery ?? null;
    const fileCandidates = pending?.files?.length
      ? pending.files
      : allowResultFilesFallback
        ? task.resultFiles ?? []
        : [];
    const summary = String(pending?.summary || "").trim();
    const failureReason = String(pending?.failureReason || task.failureReason || "").trim();

    if (fileCandidates.length === 0 && !summary) {
      return {
        hadPending: false,
        delivered: false,
        hadFiles: false,
        failureReason,
      };
    }

    const existingFiles = fileCandidates.filter((filePath) => fs.existsSync(filePath));
    if (existingFiles.length === 0 && !summary) {
      return {
        hadPending: false,
        delivered: false,
        hadFiles: false,
        failureReason: "result file no longer exists",
      };
    }

    const outboundMeta = buildOutboundMeta({ userId, sessionId, contextToken });
    let deliveryFiles = [...existingFiles];
    const sentFiles = [];
    const remainingFiles = [];
    let deliveryFailureReason = failureReason;

    const integrity = await inspectFilesForCorruption({
      filePaths: collectIntegrityProbeFiles({
        taskWorkspaceDir: task.workspaceDir,
        resultFiles: deliveryFiles,
      }).filter((value, index, array) => value && array.indexOf(value) === index && fs.existsSync(value)),
      expectChinese: /[\u3400-\u9fff]/u.test(String(task.requestText || "")),
      logger: (message) => log(message),
    });

    if (integrity.corrupted) {
      const autoRepair = await attemptAutoRepair({
        filePaths: deliveryFiles,
        workspaceDir: task.workspaceDir,
        logger: (message) => log(message),
      });
      if (autoRepair.repaired) {
        deliveryFiles = autoRepair.repairedFiles.filter((filePath) => fs.existsSync(filePath));
      } else {
        deliveryFailureReason ||= `generated content appears corrupted: ${integrity.filePath}`;
      }
    }

    for (const filePath of deliveryFiles) {
      try {
        const sent = await sendFileAttachment({
          filePath,
          toUserId: outboundMeta.toUserId,
          fromUserId: outboundMeta.fromUserId,
          sessionId: outboundMeta.sessionId,
          contextToken: outboundMeta.contextToken,
          baseUrl: bridge.tokenData.baseUrl,
          token: bridge.tokenData.token,
          cdnBaseUrl: bridge.config.wechat.cdnBaseUrl,
        });
        sentFiles.push(sent.filePath);
      } catch (error) {
        remainingFiles.push(filePath);
        deliveryFailureReason ||= String(error);
      }
    }

    let summaryDelivered = false;
    if (existingFiles.length === 0 && summary) {
      try {
        await sendTextReply({
          userId,
          sessionId,
          contextToken,
          text: summary,
        });
        summaryDelivered = true;
      } catch (error) {
        deliveryFailureReason ||= String(error);
      }
    }

    if (remainingFiles.length === 0 && (deliveryFiles.length > 0 || !summary || summaryDelivered)) {
      if (pending) {
        task.pendingDelivery = null;
      }
      task.resultFiles = sentFiles.length > 0 ? sentFiles : task.resultFiles ?? [];
      if (task.status !== "cancelled") {
        markTaskCompleted(task, {
          resultFiles: task.resultFiles,
          latestProgressText:
            existingFiles.length > 0
              ? `task ${task.taskNumber} result file delivered`
              : "task result delivered",
          now: new Date().toISOString(),
        });
      }
      task.failureReason = "";
      task.updatedAt = new Date().toISOString();
      await persistTaskSnapshot(task, {
        status: task.status,
        resultFiles: task.resultFiles,
        summary,
        failureReason: "",
        updatedAt: task.updatedAt,
      });
      await saveTaskStore(taskRegistryPath, taskStore);
        return {
          hadPending: true,
          delivered: true,
          hadFiles: deliveryFiles.length > 0,
          failureReason: "",
        };
    }

    task.pendingDelivery = createPendingDeliveryPayload(task.pendingDelivery ?? {}, {
      files: remainingFiles,
      summary: deliveryFiles.length > 0 ? "结果文件已生成，待自动补发。" : summary,
      failureReason: deliveryFailureReason,
      updatedAt: new Date().toISOString(),
    });
    task.status = "failed";
    task.failureReason = deliveryFailureReason;
    task.latestStage = "failed";
    task.updatedAt = new Date().toISOString();
    await persistTaskSnapshot(task, {
      status: task.status,
      resultFiles: remainingFiles,
      summary: task.pendingDelivery?.summary || summary,
      failureReason: task.failureReason,
      updatedAt: task.updatedAt,
    });
    await saveTaskStore(taskRegistryPath, taskStore);

    return {
      hadPending: true,
      delivered: false,
      hadFiles: deliveryFiles.length > 0,
      failureReason: deliveryFailureReason,
    };
  }

  function formatDeliveryFollowup(task, result) {
    if (!result?.hadPending) {
      return `${task.taskNumber}号任务当前没有可回传的结果。`;
    }

    if (result.delivered) {
      if (result.hadFiles) {
        return `${task.taskNumber}号任务已发回微信，请查收。`;
      }
      return `${task.taskNumber}号任务结果已发送。`;
    }

    if (result.failureReason) {
      return `${task.taskNumber}号任务结果仍在待补发队列中，发送失败原因：${result.failureReason}`;
    }

    return `${task.taskNumber}号任务结果仍在待补发队列中，我会继续保留并等待下次自动补发。`;
  }

  const heartbeatTimer = setInterval(() => {
    const now = Date.now();
    for (const [sessionKey, state] of taskProgress.entries()) {
      if (!state.active || !state.contextToken || !state.stage) {
        continue;
      }
      if (now - state.lastProgressAt < HEARTBEAT_IDLE_MS) {
        continue;
      }
      if (now - state.lastHeartbeatAt < HEARTBEAT_IDLE_MS) {
        continue;
      }
      void sendProgressMessage(sessionKey, state.contextToken, {
        stage: "heartbeat",
        currentStage: state.stage,
        force: true,
      });
    }
  }, HEARTBEAT_INTERVAL_MS);
  heartbeatTimer.unref();

  const pendingDeliveryTimer = setInterval(() => {
    if (!bridge?.tokenData) {
      return;
    }

    for (const [userId, chat] of Object.entries(taskStore.chats)) {
      if (pendingDeliveryUsersInFlight.has(userId)) {
        continue;
      }

      const activeTasks = listActiveTasks(chat);
      if (activeTasks.length > 0) {
        continue;
      }

      const resendableTasks = listResendableTasks(chat).sort(
        (left, right) => left.taskNumber - right.taskNumber,
      );
      if (resendableTasks.length === 0) {
        continue;
      }

      pendingDeliveryUsersInFlight.add(userId);
      void (async () => {
        try {
          for (const task of resendableTasks) {
            log(
              `Attempting automatic pending delivery for ${userId} task ${task.taskNumber}: files=${task.pendingDelivery?.files?.length ?? 0}`,
            );
            const result = await deliverTaskResult(task, {
              userId,
            });
            if (result.delivered) {
              log(`Automatic pending delivery succeeded for ${userId} task ${task.taskNumber}`);
            } else if (result.hadPending) {
              log(
                `Automatic pending delivery still pending for ${userId} task ${task.taskNumber}: ${result.failureReason || "unknown failure"}`,
              );
            }
          }
        } catch (error) {
          log(`Automatic pending delivery crashed for ${userId}: ${String(error)}`);
        } finally {
          pendingDeliveryUsersInFlight.delete(userId);
        }
      })();
    }
  }, PENDING_DELIVERY_INTERVAL_MS);
  pendingDeliveryTimer.unref();

  SessionManager.prototype.createSession = async function (sessionKey, contextToken) {
    const runtime = resolveTaskRuntime(taskRuntimeIndex, sessionKey);
    if (!runtime) {
      throw new Error(`Missing runtime for ${sessionKey}`);
    }

    this.opts.log(`Creating new session for ${sessionKey}`);
    const { spawnAgent } = await import(pathToFileURL(wechatAgentManagerModulePath).href);
    const client = new WeChatAcpClient({
      sendTyping: () => this.opts.sendTyping(sessionKey, contextToken),
      onThoughtFlush: (text) => this.opts.onReply(sessionKey, contextToken, text),
      log: (msg) => this.opts.log(`[${sessionKey}] ${msg}`),
      showThoughts: this.opts.showThoughts,
    });
    client.__wechatProgressSessionKey = sessionKey;

    const agentInfo = await spawnAgent({
      command: this.opts.agentCommand,
      args: this.opts.agentArgs,
      cwd: runtime.workspaceDir,
      env: this.opts.agentEnv,
      client,
      log: (msg) => this.opts.log(`[${sessionKey}] ${msg}`),
    });

    agentInfo.process.on("exit", () => {
      const session = this.sessions.get(sessionKey);
      if (session && session.agentInfo.process === agentInfo.process) {
        this.opts.log(`Agent process for ${sessionKey} exited, removing session`);
        this.sessions.delete(sessionKey);
      }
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

  const originalSessionUpdate = WeChatAcpClient.prototype.sessionUpdate;
  WeChatAcpClient.prototype.sessionUpdate = async function (params) {
    const update = params?.update;
    const sessionKey = this.__wechatProgressSessionKey;
    if (sessionKey && update?.sessionUpdate === "plan" && Array.isArray(update.entries)) {
      const state = getTaskProgress(sessionKey);
      const signature = JSON.stringify(update.entries.map((entry) => [entry.status, entry.content]));
      if (signature !== state.lastPlanSignature) {
        state.lastPlanSignature = signature;
        const planMessage = formatPlanProgressMessage(update.entries, {
          skillName: state.skillName || state.taskContext?.skillLabel,
          taskContext: state.taskContext ?? {},
        });
        if (planMessage) {
          state.taskContext = {
            ...(state.taskContext ?? {}),
            planMessage,
          };
          void sendProgressMessage(sessionKey, state.contextToken, {
            stage: "plan_update",
            text: planMessage,
            force: true,
          });
        }
      }
    }
    if (sessionKey && update?.sessionUpdate === "tool_call") {
      const state = getTaskProgress(sessionKey);
      const event = detectProgressEventFromToolTitle(`${update.title} (${update.status})`);
      if (event) {
        void sendProgressMessage(sessionKey, state.contextToken, event);
      } else if (!state.stage || state.stage === "received") {
        void sendProgressMessage(sessionKey, state.contextToken, {
          stage: "understanding",
        });
      } else if (state.stage === "skill_detected") {
        void sendProgressMessage(sessionKey, state.contextToken, {
          stage: "executing",
        });
      }
    }
    return originalSessionUpdate.call(this, params);
  };

  WeChatAcpBridge.prototype.enqueueMessage = async function (msg, userId, contextToken) {
    const userText = extractUserTextFromMessage(msg);
    const hasVoice = hasVoiceMessage(msg);
    const sessionId = msg?.session_id || "";
    const chat = getChatRecord(userId);
    if (rememberInboundReplyContext(userId, msg, contextToken)) {
      await saveTaskStore(taskRegistryPath, taskStore);
    }

    if (hasVoice) {
      await sendTextReply({
        userId,
        sessionId,
        contextToken,
        text: "暂不支持把语音消息直接作为任务。请改发文字；如果有附件，请先发附件，再补一条文字要求。",
      });
      return;
    }

    const prompt = await inboundModule.weixinMessageToPrompt(
      msg,
      this.config.wechat.cdnBaseUrl,
      this.log,
    );

    const nextMode = detectModeFromText(userText, chat.progressMode);
    if (nextMode !== chat.progressMode) {
      chat.progressMode = nextMode;
      await saveTaskStore(taskRegistryPath, taskStore);
      await sendStandaloneProgressMessage({
        userId,
        sessionId,
        contextToken,
        payload: {
          stage: nextMode === "detailed" ? "mode_detailed" : "mode_concise",
        },
      });
      if (isModeOnlyCommand(userText)) {
        return;
      }
    }

    if (isAttachmentOnlyMessage(msg)) {
      const stagedPrompt = await materializeInboundFiles(prompt, workspaceDir, {
        messageItems: msg.item_list,
        cdnBaseUrl: this.config.wechat.cdnBaseUrl,
      });
      const stagedPaths = extractMaterializedLocalPaths(stagedPrompt, workspaceDir);
      const attachmentState = resolveAttachmentState({
        isAttachmentOnly: true,
        currentAttachmentPaths: stagedPaths,
        pendingAttachmentContext: chat.pendingAttachmentContext,
        now: Date.now(),
      });
      chat.pendingAttachmentContext = attachmentState.nextPendingAttachmentContext;
      await saveTaskStore(taskRegistryPath, taskStore);
      const fileName = msg.item_list?.find((item) => item.type === 4)?.file_item?.file_name;
      await sendStandaloneProgressMessage({
        userId,
        sessionId,
        contextToken,
        payload: {
          stage: "file_received",
          fileName,
        },
      });
      return;
    }

    if (!userText) {
      await sendTextReply({
        userId,
        sessionId,
        contextToken,
        text: "这条消息里没有识别到可执行文本，所以我先不新建任务。请直接发文字指令，或先发附件再补一条处理要求。",
      });
      return;
    }

    const activeTasks = listActiveTasks(chat);
    const resendableTasks = listResendableTasks(chat);
    chat.pendingLocalFileSelection = normalizePendingLocalFileSelection(
      chat.pendingLocalFileSelection,
      Date.now(),
    );

    // Delivery is a hard guarantee: any fresh inbound message gives us a new
    // WeChat context, so use it to flush pending results before other routing.
    if (activeTasks.length === 0 && resendableTasks.length === 1) {
      const task = resendableTasks[0];
      const result = await deliverTaskResult(task, {
        userId,
        sessionId,
        contextToken,
        allowResultFilesFallback: true,
      });
      if (result.delivered) {
        if (shouldFlushPendingDelivery(userText) || detectStatusQueryText(userText)) {
          await sendTextReply({
            userId,
            sessionId,
            contextToken,
            text: formatDeliveryFollowup(task, result),
          });
          return;
        }
      }
      this.log(
        `Fresh-context automatic pending delivery still pending for ${userId} task ${task.taskNumber}: ${result.failureReason || "unknown failure"}`,
      );
    }

    const localFileSelection = parseLocalFileCandidateSelection(
      userText,
      chat.pendingLocalFileSelection,
    );
    if (localFileSelection) {
      if (localFileSelection.kind === "out_of_range") {
        this.log(
          `Local file pick out of range from ${userId}: requested ${localFileSelection.selectedNumber}, available ${chat.pendingLocalFileSelection.candidates.length}`,
        );
        await sendTextReply({
          userId,
          sessionId,
          contextToken,
          text: `我这里只记着 ${chat.pendingLocalFileSelection.candidates.length} 个候选，请回复“发1”到“发${chat.pendingLocalFileSelection.candidates.length}”。`,
        });
        return;
      }

      try {
        this.log(
          `Local file candidate selected by ${userId}: #${localFileSelection.selectedNumber} -> ${localFileSelection.selectedPath}`,
        );
        const outboundMeta = buildOutboundMeta({ userId, sessionId, contextToken });
        const sent = await sendFileAttachment({
          filePath: localFileSelection.selectedPath,
          toUserId: outboundMeta.toUserId,
          fromUserId: outboundMeta.fromUserId,
          sessionId: outboundMeta.sessionId,
          contextToken: outboundMeta.contextToken,
          baseUrl: this.tokenData.baseUrl,
          token: this.tokenData.token,
          cdnBaseUrl: this.config.wechat.cdnBaseUrl,
        });
        chat.pendingLocalFileSelection = null;
        await saveTaskStore(taskRegistryPath, taskStore);
        this.log(`Local file sent back to WeChat: ${sent.filePath}`);
        await sendTextReply({
          userId,
          sessionId,
          contextToken,
          text: `已发回微信：${sent.fileName}`,
          state: "generating",
        });
      } catch (error) {
        this.log(`Local file candidate send failed for ${userId}: ${String(error)}`);
        await sendTextReply({
          userId,
          sessionId,
          contextToken,
          text: `文件回传失败：${String(error)}`,
        });
      }
      return;
    }

    const hasPendingAttachmentContext = Boolean(chat.pendingAttachmentContext?.paths?.length);
    const shouldBypassLocalFileFlow =
      hasPendingAttachmentContext && looksLikeAttachmentProcessingRequest(userText);
    this.log(`Intent routing start for ${userId}: ${userText}`);
    let intentDecision;
    let intentRoutingStatusTimer = null;
    try {
      intentRoutingStatusTimer = setTimeout(() => {
        void sendStandaloneProgressMessage({
          userId,
          sessionId,
          contextToken,
          payload: {
            stage: "understanding",
            text: "这条消息我还在判断是新任务、查进度、结果追问还是找本机文件；一判断完就继续往下处理。",
          },
        });
      }, LONG_WAIT_STATUS_MS);
      intentRoutingStatusTimer.unref?.();

      intentDecision = await resolveIntentRoute({
        workspaceDir,
        text: userText,
        tasks: Object.values(chat.tasks),
        knownTaskNumbers: Object.keys(chat.tasks).map(Number),
        activeTaskNumbers: activeTasks.map((task) => task.taskNumber),
        intentConfig: this.config.intent,
      });
    } finally {
      if (intentRoutingStatusTimer) {
        clearTimeout(intentRoutingStatusTimer);
      }
    }
    if (this.config.intent?.classifier?.logTelemetry !== false) {
      this.log(intentDecision.diagnostics.telemetryText);
    }

    const canEnterLocalFileFlow =
      intentDecision.command?.kind === "new_task" &&
      !shouldBypassLocalFileFlow &&
      isLocalFileRequestText(userText);

    if (canEnterLocalFileFlow) {
      const requestedPaths = extractAbsoluteWindowsPaths(userText);
      const searchRoots = extractSearchRoots(userText);
      const query = extractLocalFileQuery(userText);
      this.log(
        `Local file request from ${userId}: query="${query}" paths=${requestedPaths.length > 0 ? requestedPaths.join(" | ") : "none"} roots=${searchRoots.length > 0 ? searchRoots.join(" | ") : "default"}`,
      );
      const searchResult = await resolveLocalFileRequest({
        requestedPaths,
        searchRoots,
        query,
        maxResults: 10,
      });
      this.log(
        `Local file search result for ${userId}: kind=${searchResult.kind}, backend=${searchResult.searchBackend}, candidates=${searchResult.candidates.length}`,
      );

      if (searchResult.kind === "direct" || searchResult.candidates.length === 1) {
        const targetPath = searchResult.candidates[0];
        try {
          this.log(`Local file direct send for ${userId}: ${targetPath}`);
          const outboundMeta = buildOutboundMeta({ userId, sessionId, contextToken });
          const sent = await sendFileAttachment({
            filePath: targetPath,
            toUserId: outboundMeta.toUserId,
            fromUserId: outboundMeta.fromUserId,
            sessionId: outboundMeta.sessionId,
            contextToken: outboundMeta.contextToken,
            baseUrl: this.tokenData.baseUrl,
            token: this.tokenData.token,
            cdnBaseUrl: this.config.wechat.cdnBaseUrl,
          });
          chat.pendingLocalFileSelection = null;
          await saveTaskStore(taskRegistryPath, taskStore);
          this.log(`Local file sent back to WeChat: ${sent.filePath}`);
          await sendTextReply({
            userId,
            sessionId,
            contextToken,
            text: `已从本机找到并发回微信：${sent.fileName}`,
            state: "generating",
          });
        } catch (error) {
          this.log(`Local file direct send failed for ${userId}: ${String(error)}`);
          await sendTextReply({
            userId,
            sessionId,
            contextToken,
            text: `本机文件回传失败：${String(error)}`,
          });
        }
        return;
      }

      if (searchResult.candidates.length > 1) {
        chat.pendingLocalFileSelection = {
          query: searchResult.query,
          candidates: searchResult.candidates,
          createdAt: Date.now(),
        };
        await saveTaskStore(taskRegistryPath, taskStore);
        this.log(
          `Local file candidates stored for ${userId}: ${searchResult.candidates.join(" | ")}`,
        );
        await sendTextReply({
          userId,
          sessionId,
          contextToken,
          text: buildLocalFileCandidateReply({
            query: searchResult.query,
            candidates: searchResult.candidates,
          }),
        });
        return;
      }

      this.log(`Local file search found no match for ${userId}`);
      await sendTextReply({
        userId,
        sessionId,
        contextToken,
        text:
          requestedPaths.length > 0
            ? "我没有在本机找到你给的这个文件路径。你可以重发更完整的路径，或者直接说文件名让我模糊查找。"
            : "我暂时没在本机找到相符文件。你可以发更完整的文件名、后缀名，或者直接发绝对路径。",
      });
      return;
    }

    const dispatch = resolveTaskDispatch({
      text: userText,
      commandOverride: intentDecision.command,
      tasks: Object.values(chat.tasks),
      knownTaskNumbers: Object.keys(chat.tasks).map(Number),
      activeTaskNumbers: activeTasks.map((task) => task.taskNumber),
      currentAttachmentPaths: (msg.item_list ?? [])
        .filter((item) => item.type === 4 || item.type === 2)
        .map((item, index) => {
          if (item.type === 4) {
            return item.file_item?.file_name || "attachment";
          }
          const ext = item.image_item?.image_ext || "jpg";
          return `image-${index + 1}.${ext}`;
        }),
      pendingAttachmentContext: chat.pendingAttachmentContext,
      now: Date.now(),
    });

    if (
      shouldAutoFlushPendingStatusQuery({
        text: userText,
        activeTaskCount: activeTasks.length,
        resendableTaskNumbers: resendableTasks.map((task) => task.taskNumber),
      })
    ) {
      const task = resendableTasks[0];
      const result = await deliverTaskResult(task, {
        userId,
        sessionId,
        contextToken,
      });
      await sendTextReply({
        userId,
        sessionId,
        contextToken,
        text: formatDeliveryFollowup(task, result),
      });
      return;
    }

    if (
      dispatch.kind === "start_task" &&
      dispatch.command.kind === "new_task" &&
      shouldFlushPendingDelivery(userText)
    ) {
      if (activeTasks.length === 0 && resendableTasks.length === 1) {
        const task = resendableTasks[0];
        const result = await deliverTaskResult(task, {
          userId,
          sessionId,
          contextToken,
          allowResultFilesFallback: true,
        });
        await sendTextReply({
          userId,
          sessionId,
          contextToken,
          text: formatDeliveryFollowup(task, result),
        });
        return;
      }

      if (resendableTasks.length > 1) {
        await sendTextReply({
          userId,
          sessionId,
          contextToken,
          text: `当前有多个待补发结果，请发送“补发X号”。\n${formatTaskListText(chat)}`,
        });
        return;
      }
    }

    if (dispatch.kind === "list") {
      await sendTextReply({
        userId,
        sessionId,
        contextToken,
        text: formatTaskListText(chat),
      });
      return;
    }

    if (dispatch.kind === "help") {
      await sendTextReply({
        userId,
        sessionId,
        contextToken,
        text: buildAssistantHelpReply(dispatch.command.topic),
      });
      return;
    }

    if (dispatch.kind === "task_result_question") {
      await sendTextReply({
        userId,
        sessionId,
        contextToken,
        text: await buildTaskResultQuestionReply(chat, dispatch.command),
      });
      return;
    }

    if (dispatch.kind === "empty") {
      await sendTextReply({
        userId,
        sessionId,
        contextToken,
        text: "这条消息里没有识别到可执行文本，所以我先不新建任务。请直接发文字指令，或先发附件再补一条处理要求。",
      });
      return;
    }

    if (dispatch.kind === "cleanup_completed") {
      const removedTaskNumbers = clearCompletedTaskRecords(chat);
      await saveTaskStore(taskRegistryPath, taskStore);
      await sendTextReply({
        userId,
        sessionId,
        contextToken,
        text:
          removedTaskNumbers.length > 0
            ? `已清理任务：${removedTaskNumbers.map((taskNumber) => `${taskNumber}号`).join("、")}。`
            : "当前没有可清理的已结束任务。",
      });
      return;
    }

    if (dispatch.kind === "clear_all") {
      const reset = await clearAllTasksForChat(chat, userId, this.sessionManager);
      await saveTaskStore(taskRegistryPath, taskStore);
      await sendTextReply({
        userId,
        sessionId,
        contextToken,
        text:
          reset.taskNumbers.length > 0
            ? `已清空当前聊天的全部任务，共取消 ${reset.taskNumbers.length} 个任务。编号已重置，下一条新任务会从1号开始。`
            : "当前没有任务，编号已重置。下一条新任务会从1号开始。",
      });
      return;
    }

    if (dispatch.kind === "ambiguous_target") {
      await sendTextReply({
        userId,
        sessionId,
        contextToken,
        text: `当前有多个任务同时在处理，请直接发送“查N号进度”“继续N号”“取消N号”或“补发N号”。\n${formatTaskListText(chat)}`,
      });
      return;
    }

    if (dispatch.kind === "unknown_target") {
      await sendTextReply({
        userId,
        sessionId,
        contextToken,
        text: formatTaskNotFoundText(chat),
      });
      return;
    }

    if (dispatch.kind === "cancel") {
      const task = getTaskRecord(userId, dispatch.taskNumber);
      if (!task) {
        await sendTextReply({
          userId,
          sessionId,
          contextToken,
          text: formatTaskNotFoundText(chat, dispatch.taskNumber),
        });
        return;
      }

      if (task.status === "completed") {
        await sendTextReply({
          userId,
          sessionId,
          contextToken,
          text: `${dispatch.taskNumber}号任务已经完成，无需取消。`,
        });
        return;
      }

      if (task.status === "cancelled") {
        await sendTextReply({
          userId,
          sessionId,
          contextToken,
          text: `${dispatch.taskNumber}号任务已经取消过了。`,
        });
        return;
      }

      task.status = "cancelled";
      task.failureReason = "cancelled by user";
      task.updatedAt = new Date().toISOString();
      pendingTurnSnapshots.delete(task.sessionKey);
      clearTaskRuntime(taskRuntimeIndex, task.sessionKey);
      taskProgress.delete(task.sessionKey);
      await stopTypingKeepaliveIfIdle(userId);

      const session = this.sessionManager.getSession(task.sessionKey);
      if (session?.agentInfo?.process && !session.agentInfo.process.killed) {
        session.queue.length = 0;
        session.agentInfo.process.kill();
        this.sessionManager.sessions.delete(task.sessionKey);
      }

      await saveTaskStore(taskRegistryPath, taskStore);
      await sendTextReply({
        userId,
        sessionId,
        contextToken,
        text: `${dispatch.taskNumber}号任务已取消。`,
      });
      return;
    }

    if (dispatch.kind === "resend") {
      const task = getTaskRecord(userId, dispatch.taskNumber);
      if (!task) {
        await sendTextReply({
          userId,
          sessionId,
          contextToken,
          text: formatTaskNotFoundText(chat, dispatch.taskNumber),
        });
        return;
      }

      const result = await deliverTaskResult(task, {
        userId,
        sessionId,
        contextToken,
        allowResultFilesFallback: true,
      });
      await sendTextReply({
        userId,
        sessionId,
        contextToken,
        text: formatDeliveryFollowup(task, result),
      });
      return;
    }

    if (dispatch.kind === "status") {
      const task = getTaskRecord(userId, dispatch.taskNumber);
      if (!task) {
        await sendTextReply({
          userId,
          sessionId,
          contextToken,
          text: formatTaskNotFoundText(chat, dispatch.taskNumber),
        });
        return;
      }

      if (!ACTIVE_TASK_STATUSES.has(task.status) && task.pendingDelivery && activeTasks.length === 0) {
        const result = await deliverTaskResult(task, {
          userId,
          sessionId,
          contextToken,
        });
        await sendTextReply({
          userId,
          sessionId,
          contextToken,
          text: formatDeliveryFollowup(task, result),
        });
        return;
      }

      await sendTextReply({
        userId,
        sessionId,
        contextToken,
        text: buildSpecificTaskStatusText(task),
      });
      return;
    }

    if (dispatch.command.kind === "followup" && !chat.tasks[String(dispatch.taskNumber)]) {
      await sendTextReply({
        userId,
        sessionId,
        contextToken,
        text: formatTaskNotFoundText(chat, dispatch.taskNumber),
      });
      return;
    }

    let task;
    if (dispatch.command.kind === "followup" && chat.tasks[String(dispatch.taskNumber)]) {
      task = reopenTaskRecord(chat, dispatch.taskNumber, {
        requestText: userText,
        now: new Date().toISOString(),
      });
    } else {
      const nextTaskNumber = chat.nextTaskNumber;
      const taskWorkspaceDir = await ensureTaskWorkspace(workspaceDir, nextTaskNumber);
      task = createTaskRecord(chat, {
        requestText: userText,
        taskId: buildTaskId(nextTaskNumber),
        sessionKey: buildTaskSessionKey(userId, nextTaskNumber),
        workspaceDir: taskWorkspaceDir,
        now: new Date().toISOString(),
      });
    }

    chat.pendingAttachmentContext = dispatch.nextPendingAttachmentContext;

    rememberTaskRuntime(taskRuntimeIndex, {
      sessionKey: task.sessionKey,
      userId,
      taskNumber: task.taskNumber,
      workspaceDir: task.workspaceDir,
      contextToken,
      sessionId,
    });
    await saveTaskStore(taskRegistryPath, taskStore);

    let preparedPrompt = await materializeInboundFiles(prompt, task.workspaceDir, {
      messageItems: msg.item_list,
      cdnBaseUrl: this.config.wechat.cdnBaseUrl,
    });
    let taskAttachmentPaths = [];
    if (dispatch.attachmentSelectionSource === "current") {
      taskAttachmentPaths = extractMaterializedLocalPaths(preparedPrompt, task.workspaceDir);
    } else if (dispatch.attachmentSelectionSource === "pending") {
      taskAttachmentPaths = await copyPendingAttachmentsToTaskWorkspace(
        dispatch.selectedAttachmentPaths,
        task.workspaceDir,
      );
      if (taskAttachmentPaths.length > 0) {
        preparedPrompt = appendLocalFileHints(preparedPrompt, taskAttachmentPaths, task.workspaceDir);
      }
    }
    preparedPrompt = [
      ...preparedPrompt,
      ...buildBatchAttachmentHints({
        attachmentKind: dispatch.selectedAttachmentKind,
        attachmentPaths: taskAttachmentPaths,
      }),
    ];

    const referencedTaskResults = await materializeTaskResultReferences({
      text: userText,
      tasks: Object.values(chat.tasks).filter(
        (candidateTask) => candidateTask.taskNumber !== task.taskNumber,
      ),
      taskWorkspaceDir: task.workspaceDir,
    });
    if (referencedTaskResults.blocks.length > 0) {
      preparedPrompt = [...preparedPrompt, ...referencedTaskResults.blocks];
      this.log(
        `Injected referenced task results for task ${task.taskNumber}: ${referencedTaskResults.taskNumbers.join(", ")}`,
      );
    }

    const routeDecision = dispatch.routeDecision;
    this.log(
      `Route decision: ${routeDecision.route} (${routeDecision.reason}, attachment_source=${dispatch.attachmentSelectionSource}, attachment_count=${taskAttachmentPaths.length})`,
    );

    const beforeSnapshot = await createWorkspaceSnapshot(task.workspaceDir);
    const kickoffSkillLabel = inferKickoffSkillLabel({
      routeDecision,
      userText,
      taskAttachmentPaths,
      selectedAttachmentKind: dispatch.selectedAttachmentKind,
    });
    const taskContext = buildTaskContext({
      userText,
      routeDecision,
      kickoffSkillLabel,
    });
    const initialProgressPayload = kickoffSkillLabel
      ? {
          stage: "skill_detected",
          skillName: kickoffSkillLabel,
          force: true,
        }
      : {
          stage: "received",
          force: true,
        };

    await queueTaskTurn(task.sessionKey, {
      userId,
      taskNumber: task.taskNumber,
      contextToken,
      sessionId,
      beforeSnapshot,
      taskContext,
      initialProgressPayload,
    });

    const attachmentReceiptText = buildAttachmentReceiptText(taskAttachmentPaths);
    if (attachmentReceiptText) {
      await sendTextReply({
        userId,
        sessionId,
        contextToken,
        text: attachmentReceiptText,
        state: "generating",
      });
    }

    if (routeDecision.route === "gongwen_fast_path") {
      try {
        const targetAttachmentPath = taskAttachmentPaths[taskAttachmentPaths.length - 1];
        const result = await runGongwenFastPath({
          workspaceDir: task.workspaceDir,
          attachmentPath: targetAttachmentPath,
          requestText: userText,
        });
        this.log(`Fast path generated gongwen file: ${result.outputPath}`);
        await this.sendReply(task.sessionKey, contextToken, "");
      } catch (error) {
        const { nextTurn } = consumeTaskTurn(task.sessionKey);
        const progressState = getTaskProgress(task.sessionKey, userId);
        await sendProgressMessage(task.sessionKey, contextToken, {
          stage: "failed",
          currentStage: progressState.stage,
          force: true,
        });

        task.status = "failed";
        task.latestStage = "failed";
        task.failureReason = `gongwen fast path failed: ${String(error)}`;
        task.updatedAt = new Date().toISOString();

        const errorText = `公文直通处理失败：${String(error)}`;
        try {
          await sendTextReply({
            userId,
            sessionId,
            contextToken,
            text: errorText,
          });
        } catch (replyError) {
          task.pendingDelivery = createPendingDeliveryPayload(task.pendingDelivery ?? {}, {
            files: [],
            summary: errorText,
            failureReason: String(replyError),
            updatedAt: new Date().toISOString(),
          });
        }

        await persistTaskSnapshot(task, {
          finalReplyText: errorText,
          resultFiles: task.pendingDelivery?.files ?? [],
          summary: task.pendingDelivery?.summary || errorText,
          failureReason: task.failureReason,
          updatedAt: task.updatedAt,
        });
        await saveTaskStore(taskRegistryPath, taskStore);
        await finalizeConsumedTurn(task.sessionKey, nextTurn);
      }
      return;
    }

    if (routeDecision.route === "docx_fast_path") {
      try {
        const targetAttachmentPath = taskAttachmentPaths[taskAttachmentPaths.length - 1];
        const result = await runDocxFastPath({
          workspaceDir: task.workspaceDir,
          attachmentPath: targetAttachmentPath,
          requestText: userText,
        });
        this.log(`Fast path generated docx file: ${result.outputPath}`);
        await this.sendReply(task.sessionKey, contextToken, "");
      } catch (error) {
        const { nextTurn } = consumeTaskTurn(task.sessionKey);
        const progressState = getTaskProgress(task.sessionKey, userId);
        await sendProgressMessage(task.sessionKey, contextToken, {
          stage: "failed",
          currentStage: progressState.stage,
          force: true,
        });

        task.status = "failed";
        task.latestStage = "failed";
        task.failureReason = `docx fast path failed: ${String(error)}`;
        task.updatedAt = new Date().toISOString();

        const errorText = `文档直通处理失败：${String(error)}`;
        try {
          await sendTextReply({
            userId,
            sessionId,
            contextToken,
            text: errorText,
          });
        } catch (replyError) {
          task.pendingDelivery = createPendingDeliveryPayload(task.pendingDelivery ?? {}, {
            files: [],
            summary: errorText,
            failureReason: String(replyError),
            updatedAt: new Date().toISOString(),
          });
        }

        await persistTaskSnapshot(task, {
          finalReplyText: errorText,
          resultFiles: task.pendingDelivery?.files ?? [],
          summary: task.pendingDelivery?.summary || errorText,
          failureReason: task.failureReason,
          updatedAt: task.updatedAt,
        });
        await saveTaskStore(taskRegistryPath, taskStore);
        await finalizeConsumedTurn(task.sessionKey, nextTurn);
      }
      return;
    }

    try {
      await this.sessionManager.enqueue(task.sessionKey, {
        prompt: augmentPromptBlocks(preparedPrompt),
        contextToken,
      });
    } catch (error) {
      const { nextTurn } = consumeTaskTurn(task.sessionKey);
      const progressState = getTaskProgress(task.sessionKey, userId);
      await sendProgressMessage(task.sessionKey, contextToken, {
        stage: "failed",
        currentStage: progressState.stage,
        force: true,
      });
      task.status = "failed";
      task.latestStage = "failed";
      task.failureReason = String(error);
      task.updatedAt = new Date().toISOString();

      const errorText = `任务启动失败：${String(error)}`;
      try {
        await sendTextReply({
          userId,
          sessionId,
          contextToken,
          text: errorText,
        });
      } catch (replyError) {
        task.pendingDelivery = createPendingDeliveryPayload(task.pendingDelivery ?? {}, {
          files: [],
          summary: errorText,
          failureReason: String(replyError),
          updatedAt: new Date().toISOString(),
        });
      }

      await persistTaskSnapshot(task, {
        finalReplyText: errorText,
        resultFiles: task.pendingDelivery?.files ?? [],
        summary: task.pendingDelivery?.summary || errorText,
        failureReason: task.failureReason,
        updatedAt: task.updatedAt,
      });
      await saveTaskStore(taskRegistryPath, taskStore);
      await finalizeConsumedTurn(task.sessionKey, nextTurn);
    }
  };

  WeChatAcpBridge.prototype.sendReply = async function (sessionKey, contextToken, text) {
    const runtime = resolveTaskRuntime(taskRuntimeIndex, sessionKey);
    const { turn, nextTurn } = consumeTaskTurn(sessionKey);
    if (!runtime || !turn) {
      await finalizeConsumedTurn(sessionKey, nextTurn);
      return;
    }

    const task = getTaskRecord(runtime.userId, runtime.taskNumber);
    if (!task) {
      await finalizeConsumedTurn(sessionKey, nextTurn);
      return;
    }

    if (task.status === "cancelled") {
      await finalizeConsumedTurn(sessionKey, nextTurn);
      return;
    }

    const outboundMeta = buildOutboundMeta({
      userId: runtime.userId,
      sessionId: turn.sessionId || runtime.sessionId,
      contextToken: turn.contextToken || contextToken || runtime.contextToken,
    });
    const sentFiles = [];
    const undeliveredFiles = [];
    let generatedResultFiles = [];
    let fileDeliveryFailureReason = "";
    let integrityFailureSummary = "";
    let autoRepairSummary = "";

    task.status = "delivering";
    task.latestStage = "uploading_result";
    task.updatedAt = new Date().toISOString();

    if (turn.beforeSnapshot) {
      const afterSnapshot = await createWorkspaceSnapshot(task.workspaceDir);
      const preferredExtensions = inferPreferredResultExtensions(task.requestText);
      const candidates = filterPrimaryResultFiles(
        chooseResultFiles(turn.beforeSnapshot, afterSnapshot, task.workspaceDir, {
          preferredExtensions,
        }),
        {
          preferredExtensions,
        },
      ).slice(0, MAX_RETURN_FILES);
      generatedResultFiles = candidates.map((candidate) => candidate.path);

      const integrityProbeFiles = collectIntegrityProbeFiles({
        taskWorkspaceDir: task.workspaceDir,
        resultFiles: generatedResultFiles,
      }).filter((value, index, array) => array.indexOf(value) === index && fs.existsSync(value));

      const integrity = await inspectFilesForCorruption({
        filePaths: integrityProbeFiles,
        expectChinese: Boolean(turn.taskContext?.expectsChineseOutput),
        logger: (message) => this.log(message),
      });

      if (integrity.corrupted) {
        this.log(`Detected corrupted generated file for task ${task.taskNumber}: ${integrity.filePath}`);
        const autoRepair = await attemptAutoRepair({
          filePaths: generatedResultFiles,
          workspaceDir: task.workspaceDir,
          logger: (message) => this.log(message),
        });
        if (autoRepair.repaired) {
          generatedResultFiles = autoRepair.repairedFiles;
          autoRepairSummary = `检测到结果文件编码异常，已自动修复并改为回传修复版文件：${autoRepair.repairedFiles
            .map((filePath) => path.basename(filePath))
            .join("、")}。`;
          this.log(
            `Auto repaired result files for task ${task.taskNumber}: ${autoRepair.repairedFiles.join(", ")}`,
          );
        } else {
          fileDeliveryFailureReason = `generated content appears corrupted: ${integrity.filePath}`;
          integrityFailureSummary = `检测到生成结果存在乱码或损坏，自动修复未成功。问题文件：${path.basename(integrity.filePath)}。我会保留任务记录，等待补发或重新生成。`;
          this.log(`Blocked corrupted result delivery for task ${task.taskNumber}: ${integrity.filePath}`);
        }
      }

      if (!integrityFailureSummary) {
        const deliveryCandidates = generatedResultFiles
          .map((candidatePath) => {
            const relativePath = path.relative(task.workspaceDir, candidatePath).replace(/\\/g, "/");
            return { path: candidatePath, relativePath };
          })
          .filter((candidate) => fs.existsSync(candidate.path));

        for (const candidate of deliveryCandidates) {
          try {
            const sent = await sendFileAttachment({
              filePath: candidate.path,
              toUserId: outboundMeta.toUserId,
              fromUserId: outboundMeta.fromUserId,
              sessionId: outboundMeta.sessionId,
              contextToken: outboundMeta.contextToken,
              baseUrl: this.tokenData.baseUrl,
              token: this.tokenData.token,
              cdnBaseUrl: this.config.wechat.cdnBaseUrl,
            });
            sentFiles.push(sent.filePath);
            this.log(`Sent file back to WeChat: ${candidate.relativePath}`);
            try {
              await sendTextReply({
                userId: runtime.userId,
                sessionId: outboundMeta.sessionId,
                contextToken: outboundMeta.contextToken,
                text: formatResultDeliveryNotice({
                  taskNumber: task.taskNumber,
                  fileIndex: sentFiles.length,
                  totalFiles: deliveryCandidates.length,
                  filePath: sent.filePath,
                }),
                state: "generating",
              });
            } catch (noticeError) {
              this.log(
                `Result delivery notice failed for ${candidate.relativePath}: ${String(noticeError)}`,
              );
            }
          } catch (error) {
            undeliveredFiles.push(candidate.path);
            fileDeliveryFailureReason ||= String(error);
            this.log(
              `Failed to send file back to WeChat: ${candidate.relativePath} -> ${String(error)}`,
            );
          }
        }
      }
    }

    const progressState = getTaskProgress(sessionKey, runtime.userId);
    const agentErrored = String(text || "").includes("Agent error:");
    if (agentErrored || integrityFailureSummary) {
      await sendProgressMessage(sessionKey, outboundMeta.contextToken, {
        stage: "failed",
        currentStage: progressState.stage,
        force: true,
      });
    }

    if (sentFiles.length > 0) {
      await sendProgressMessage(sessionKey, outboundMeta.contextToken, {
        stage: "completed_with_file",
        force: true,
      });
    }

    let replyText = integrityFailureSummary || autoRepairSummary || String(text || "");
    let pendingText = "";
    if (sentFiles.length > 0) {
      replyText = "";
    }

    if (replyText.trim()) {
      try {
        await sendTextReply({
          userId: runtime.userId,
          sessionId: outboundMeta.sessionId,
          contextToken: outboundMeta.contextToken,
          text: replyText,
        });
      } catch (error) {
        if (sentFiles.length === 0) {
          pendingText = replyText;
        }
        this.log(`Final reply text delivery failed for ${sessionKey}: ${String(error)}`);
      }
    }

    task.resultFiles = sentFiles.length > 0 ? sentFiles : generatedResultFiles;
    if (agentErrored) {
      task.status = "failed";
      task.latestStage = "failed";
      task.failureReason = String(text || "");
      task.pendingDelivery = pendingText
        ? createPendingDeliveryPayload(task.pendingDelivery ?? {}, {
            files: [],
            summary: pendingText,
            failureReason: "final text delivery failed",
            updatedAt: new Date().toISOString(),
          })
        : null;
    } else if (integrityFailureSummary) {
      task.status = "failed";
      task.latestStage = "failed";
      task.failureReason = fileDeliveryFailureReason;
      task.pendingDelivery = pendingText
        ? createPendingDeliveryPayload(task.pendingDelivery ?? {}, {
            files: [],
            summary: pendingText,
            failureReason: fileDeliveryFailureReason || "final text delivery failed",
            updatedAt: new Date().toISOString(),
          })
        : null;
    } else if (undeliveredFiles.length > 0 || pendingText) {
      task.pendingDelivery = createPendingDeliveryPayload(task.pendingDelivery ?? {}, {
        files: undeliveredFiles,
        summary: undeliveredFiles.length > 0 ? "结果文件已生成，待自动补发。" : pendingText,
        failureReason:
          fileDeliveryFailureReason || (pendingText ? "final text delivery failed" : ""),
        updatedAt: new Date().toISOString(),
      });
      task.status = "failed";
      task.latestStage = "failed";
      task.failureReason =
        fileDeliveryFailureReason || (pendingText ? "final text delivery failed" : "");
    } else {
      task.pendingDelivery = null;
      markTaskCompleted(task, {
        resultFiles: sentFiles,
        latestProgressText:
          sentFiles.length > 0
            ? `task ${task.taskNumber} completed and returned ${sentFiles.length} file(s)`
            : "task completed",
        now: new Date().toISOString(),
      });
      task.failureReason = "";
    }
    task.updatedAt = new Date().toISOString();
    await persistTaskSnapshot(task, {
      finalReplyText: String(text || ""),
      resultFiles:
        generatedResultFiles.length > 0
          ? generatedResultFiles
          : sentFiles.length > 0
            ? sentFiles
            : undeliveredFiles,
      summary: task.pendingDelivery?.summary || integrityFailureSummary || pendingText,
      failureReason: task.failureReason,
      updatedAt: task.updatedAt,
    });
    await saveTaskStore(taskRegistryPath, taskStore);

    await finalizeConsumedTurn(sessionKey, nextTurn);
  };

  bridge = new WeChatAcpBridge(config, log);

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    clearInterval(heartbeatTimer);
    clearInterval(pendingDeliveryTimer);
    try {
      if (bridge) {
        await bridge.stop();
      }
    } finally {
      await releaseInstanceLock();
      process.exit(0);
    }
  };

  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());

  await bridge.start({
    forceLogin: args.forceLogin,
    renderQrUrl: (content) => {
      void renderQrUrl(content);
    },
  });

  await persistWindowProfileAndRefreshTitle({
    profilePath: windowProfilePath,
    label: effectiveWindowLabel,
    botId: bridge?.tokenData?.accountId || savedWindowProfile?.botId || "",
    startedAt: startedAtLabel,
    isQrLogin: false,
  });
}

main().catch(async (err) => {
  try {
    await releaseBridgeProcessLock();
  } catch {
    // Best-effort cleanup only.
  }
  console.error(`Fatal: ${String(err)}`);
  process.exit(1);
});


