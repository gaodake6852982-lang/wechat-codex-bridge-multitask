const DETAILED_MODE_PATTERNS = [
  /\u8be6\u7ec6\u6a21\u5f0f/,
  /\u8c03\u8bd5\u6a21\u5f0f/,
  /\u8fdb\u5ea6\u6a21\u5f0f/,
];

const CONCISE_MODE_PATTERNS = [
  /\u7b80\u6d01\u6a21\u5f0f/,
  /\u5173\u95ed\u8be6\u7ec6/,
  /\u5173\u95ed\u8c03\u8bd5/,
  /\u5b89\u9759\u6a21\u5f0f/,
];

const STATUS_QUERY_PATTERNS = [
  /\u5230\u54ea(\u4e00?\u6b65|\u91cc|\u4e86)/,
  /\u54ea\u4e00\u6b65/,
  /\u8fdb\u5ea6/,
  /\u8fd8\u8981.*\u591a\u4e45/,
  /\u641c\u7d22.*\u591a\u4e45/,
  /\u5904\u7406.*\u600e\u4e48\u6837/,
  /\u600e\u4e48\u6837\u4e86/,
  /\u5728\u5e72\u561b/,
  /\u5728\u505a\u4ec0\u4e48/,
  /\u5e72\u4ec0\u4e48/,
  /\u751f\u6210\u7ed3\u675f\u4e86\u5417/,
  /\u597d\u4e86\u6ca1\u6709/,
  /(?:\u73b0\u5728|\u5f53\u524d).*(?:\u8c03\u7528|\u5728\u7528).*(?:skill|\u6280\u80fd)/i,
  /(?:\u5728\u8c03\u7528|\u5728\u7528).*(?:\u4ec0\u4e48|which).*(?:skill|\u6280\u80fd)/i,
  /(?:\u5f53\u524d|\u73b0\u5728).*(?:skill|\u6280\u80fd).*(?:\u662f\u4ec0\u4e48|\u6709\u54ea\u4e9b)/i,
];

function hasSkill(skillName, target) {
  return String(skillName || "").split(/\s*\+\s*/).includes(target);
}

function normalizeSkillList(skillName) {
  return String(skillName || "")
    .split(/\s*\+\s*/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function uniqueSkills(skills) {
  const seen = new Set();
  return (Array.isArray(skills) ? skills : []).filter((skill) => {
    const key = String(skill || "").trim().toLowerCase();
    if (!key || seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function formatSkillLabel(skillName) {
  const skills = uniqueSkills(normalizeSkillList(skillName));
  if (skills.length === 0) {
    return "";
  }
  return skills.map((skill) => `\`${skill}\``).join(" + ");
}

function pickStageSkillLabel(stage, skillName, taskContext = {}) {
  const available = uniqueSkills([
    ...normalizeSkillList(taskContext.skillLabel),
    ...normalizeSkillList(skillName),
  ]);
  const pick = (...candidates) => candidates.find((candidate) => available.includes(candidate));

  switch (stage) {
    case "skill_detected":
    case "plan_update": {
      const picked = [];
      if (taskContext.wantsResearch) {
        picked.push(pick("web-access") || "web-access");
      }
      if (taskContext.wantsPpt) {
        picked.push(pick("pptx") || "pptx");
      }
      if (taskContext.wantsGongwen) {
        picked.push(pick("gongwen-paiban") || "gongwen-paiban");
      }
      return formatSkillLabel(picked.join(" + ") || available.join(" + "));
    }
    case "reading_attachment":
      return formatSkillLabel(
        pick("docx") || (taskContext.wantsWord ? "docx" : available.join(" + ")),
      );
    case "researching":
      return formatSkillLabel(
        pick("web-access") || (taskContext.wantsResearch ? "web-access" : available.join(" + ")),
      );
    case "gongwen_layout":
      return formatSkillLabel(
        pick("gongwen-paiban") ||
          (taskContext.wantsGongwen ? "gongwen-paiban" : available.join(" + ")),
      );
    case "generating_result":
      return formatSkillLabel(
        pick("pptx", "gongwen-paiban", "docx") ||
          (taskContext.wantsPpt
            ? "pptx"
            : taskContext.wantsGongwen
              ? "gongwen-paiban"
              : available.join(" + ")),
      );
    case "exporting_result":
      return formatSkillLabel(
        pick("pdf", "pptx", "docx") ||
          (taskContext.wantsPdf
            ? "pdf"
            : taskContext.wantsPpt
              ? "pptx"
              : available.join(" + ")),
      );
    default:
      return formatSkillLabel(available.join(" + "));
  }
}

function withSkillPrefix(stage, message, skillName, taskContext = {}) {
  const skillLabel = pickStageSkillLabel(stage, skillName, taskContext);
  if (!skillLabel || !message) {
    return message;
  }
  return `SKILL：${skillLabel}。${message}`;
}

function formatTaskPrefix(taskNumber) {
  return taskNumber ? `${taskNumber}\u53f7\u4efb\u52a1\uff1a` : "";
}

function normalizePlanContent(text) {
  return String(text || "").replace(/\s+/g, " ").trim().replace(/[。；;]+$/u, "");
}

function stripTaskPrefix(text) {
  return String(text || "").replace(/^\d+\u53f7\u4efb\u52a1\uff1a/u, "").trim();
}

const HEARTBEAT_ACTIVITY_PREFIX = "\u8fd8\u5728\u5904\u7406\u4e2d\uff0c\u73b0\u5728\u5728\u505a\uff1a";

function normalizeHeartbeatSourceText(text) {
  let normalized = stripTaskPrefix(text).trim();
  while (normalized.startsWith(HEARTBEAT_ACTIVITY_PREFIX)) {
    normalized = normalized.slice(HEARTBEAT_ACTIVITY_PREFIX.length).trim();
  }
  return normalized;
}

function buildHeartbeatActivityText({ currentStage, skillName, lastMeaningfulProgressText }) {
  const latest = normalizeHeartbeatSourceText(lastMeaningfulProgressText);
  if (latest) {
    return `${HEARTBEAT_ACTIVITY_PREFIX}${latest}`;
  }

  if (currentStage && skillName) {
    return `\u8fd8\u5728\u5904\u7406\u4e2d\uff0c\u5f53\u524d\u9636\u6bb5\uff1a${labelForStage(currentStage)}\uff1b\u5f53\u524d SKILL\uff1a${formatSkillLabel(skillName)}\u3002`;
  }

  if (currentStage) {
    return `\u8fd8\u5728\u5904\u7406\u4e2d\uff0c\u5f53\u524d\u9636\u6bb5\uff1a${labelForStage(currentStage)}\u3002`;
  }

  return "\u8fd8\u5728\u5904\u7406\u4e2d\uff0c\u8bf7\u7a0d\u7b49\u3002";
}

export function detectModeFromText(text, currentMode = "concise") {
  const source = String(text || "");
  if (DETAILED_MODE_PATTERNS.some((pattern) => pattern.test(source))) {
    return "detailed";
  }
  if (CONCISE_MODE_PATTERNS.some((pattern) => pattern.test(source))) {
    return "concise";
  }
  return currentMode;
}

export function detectStatusQueryText(text) {
  const source = String(text || "").trim();
  if (!source) {
    return false;
  }
  return STATUS_QUERY_PATTERNS.some((pattern) => pattern.test(source));
}

export function isAttachmentOnlyMessage(msg) {
  const items = msg?.item_list ?? [];
  const hasAttachment = items.some((item) => item.type === 4 || item.type === 2);
  const hasText = items.some((item) => item.type === 1 && item.text_item?.text?.trim());
  return hasAttachment && !hasText;
}

export function detectProgressEventFromToolTitle(title) {
  const text = String(title || "");

  if (
    /Searching the Web/i.test(text) ||
    /Opening a webpage/i.test(text) ||
    /Clicking a link/i.test(text) ||
    /Finding in page/i.test(text)
  ) {
    return {
      stage: "researching",
      skillName: "web-access",
    };
  }

  if (/\\inbox\\.*\.(txt|md|json|csv|log)/i.test(text) && /Get-Content/i.test(text)) {
    return { stage: "reading_attachment" };
  }

  if (/\\skills\\([^\\]+)\\SKILL\.md/i.test(text)) {
    return null;
  }

  const scriptSkillMatch = text.match(/\\skills\\([^\\]+)\\scripts\\/i);
  if (scriptSkillMatch && /generate_official_doc\.py/i.test(text)) {
    return {
      stage: "gongwen_layout",
      skillName: scriptSkillMatch[1],
    };
  }

  if (/ExportAsFixedFormat|docx2pdf|soffice|libreoffice/i.test(text)) {
    return { stage: "exporting_result", skillName: "pdf" };
  }

  if (
    /Edit\s+.*\.(pptx|ppt)/i.test(text) ||
    /python.*(pptx|presentation|slide|slides|powerpoint)/i.test(text) ||
    /Presentation\(/i.test(text)
  ) {
    return { stage: "generating_result", skillName: "pptx" };
  }

  if (/Edit\s+.*\.(json|docx|md|txt)/i.test(text)) {
    return { stage: "generating_result" };
  }

  if (/python\s+.*generate/i.test(text)) {
    return { stage: "generating_result" };
  }

  return null;
}

export function formatPlanProgressMessage(entries, options = {}) {
  const list = Array.isArray(entries) ? entries : [];
  if (list.length === 0) {
    return "";
  }

  const current = list.find((entry) => entry.status === "in_progress");
  const nextItems = list
    .filter((entry) => entry.status === "pending")
    .slice(0, 2)
    .map((entry) => normalizePlanContent(entry.content))
    .filter(Boolean);

  const currentText = normalizePlanContent(current?.content);
  if (!currentText) {
    return "";
  }

  if (nextItems.length === 0) {
    return withSkillPrefix(
      "plan_update",
      `\u5f53\u524d\u5728\u505a\uff1a${currentText}\u3002`,
      options.skillName,
      options.taskContext,
    );
  }

  return withSkillPrefix(
    "plan_update",
    `\u5f53\u524d\u5728\u505a\uff1a${currentText}\u3002\u4e0b\u4e00\u6b65\uff1a${nextItems.join("\uff1b")}\u3002`,
    options.skillName,
    options.taskContext,
  );
}

export function formatProgressMessage({
  taskNumber,
  stage,
  mode = "concise",
  skillName,
  fileName,
  currentStage,
  taskContext = {},
  lastMeaningfulProgressText = "",
}) {
  const message = formatProgressBody({
    stage,
    mode,
    skillName,
    fileName,
    currentStage,
    taskContext,
    lastMeaningfulProgressText,
  });
  return message ? `${formatTaskPrefix(taskNumber)}${message}` : "";
}

function formatProgressBody({
  stage,
  mode = "concise",
  skillName,
  fileName,
  currentStage,
  taskContext = {},
  lastMeaningfulProgressText = "",
}) {
  switch (stage) {
    case "mode_detailed":
      return "\u5df2\u5207\u6362\u5230\u8be6\u7ec6\u8fdb\u5ea6\u6a21\u5f0f\uff0c\u540e\u7eed\u4f1a\u591a\u544a\u8bc9\u4f60\u5f53\u524d\u5728\u505a\u4ec0\u4e48\u3002";
    case "mode_concise":
      return "\u5df2\u5207\u6362\u5230\u7b80\u6d01\u6a21\u5f0f\uff0c\u540e\u7eed\u53ea\u64ad\u62a5\u5173\u952e\u8fdb\u5ea6\u3002";
    case "file_received":
      return fileName
        ? `\u5df2\u6536\u5230\u6587\u4ef6\u300a${fileName}\u300b\uff0c\u5148\u5b58\u597d\uff0c\u7b49\u4f60\u7684\u5904\u7406\u6307\u4ee4\u3002`
        : "\u5df2\u6536\u5230\u6587\u4ef6\uff0c\u5148\u5b58\u597d\uff0c\u7b49\u4f60\u7684\u5904\u7406\u6307\u4ee4\u3002";
    case "received":
      return "\u5df2\u6536\u5230\u8bf7\u6c42\uff0c\u5f00\u59cb\u5904\u7406\u3002";
    case "understanding":
      return mode === "detailed"
        ? "\u6b63\u5728\u7406\u89e3\u4f60\u7684\u8981\u6c42\u5e76\u6574\u7406\u5904\u7406\u6b65\u9aa4\u3002"
        : "\u6b63\u5728\u7406\u89e3\u4efb\u52a1\u3002";
    case "reading_attachment":
      return mode === "detailed"
        ? "\u6b63\u5728\u8bfb\u53d6\u4f60\u521a\u53d1\u6765\u7684\u9644\u4ef6\u5185\u5bb9\u3002"
        : "\u6b63\u5728\u8bfb\u53d6\u9644\u4ef6\u5185\u5bb9\u3002";
    case "skill_detected":
      if (taskContext.wantsResearch && taskContext.wantsGongwen && hasSkill(skillName, "web-access")) {
        return withSkillPrefix(
          stage,
          "\u6211\u5148\u7528 `web-access` \u67e5\u8d44\u6599\uff0c\u518d\u6309 `gongwen-paiban` \u6574\u7406\u6210\u6807\u51c6\u516c\u6587\u7248\u5f0f\u7684 Word \u6587\u6863\uff1b\u5f15\u7528\u6765\u6e90\u4f1a\u63a7\u5236\u5728\u5c11\u91cf\uff0c\u4e0d\u4f1a\u94fa\u592a\u591a\u6587\u7ae0\u3002",
          skillName,
          taskContext,
        );
      }
      if (taskContext.wantsGongwen) {
        return withSkillPrefix(
          stage,
          "\u6211\u5148\u6309\u516c\u6587\u4efb\u52a1\u6765\u6536\u6750\u5e76\u6574\u7406\u7ed3\u6784\uff0c\u63a5\u4e0b\u6765\u76f4\u63a5\u843d\u6210\u6700\u7ec8 Word \u6210\u54c1\u3002",
          skillName,
          taskContext,
        );
      }
      return skillName
        ? withSkillPrefix(
            stage,
            "\u5df2\u8bc6\u522b\u5904\u7406\u8def\u5f84\uff0c\u5f00\u59cb\u8fdb\u5165\u5904\u7406\u3002",
            skillName,
            taskContext,
          )
        : "\u5df2\u8bc6\u522b\u5904\u7406\u8def\u5f84\uff0c\u5f00\u59cb\u8fdb\u5165\u5904\u7406\u3002";
    case "researching":
      return taskContext.wantsResearch
        ? withSkillPrefix(
            stage,
            "\u8d44\u6599\u6b63\u5728\u8865\u9f50\uff0c\u6211\u4f1a\u53ea\u7559\u5c11\u91cf\u53ef\u9760\u6765\u6e90\uff0c\u4e0d\u4f1a\u5806\u592a\u591a\u6587\u7ae0\uff0c\u8d44\u6599\u591f\u4e86\u5c31\u76f4\u63a5\u6536\u675f\u6210\u6b63\u5f0f\u6750\u6599\u3002",
            skillName,
            taskContext,
          )
        : withSkillPrefix(
            stage,
            "\u6b63\u5728\u8865\u5145\u5fc5\u8981\u8d44\u6599\uff0c\u7a0d\u540e\u76f4\u63a5\u8f6c\u5165\u6210\u7a3f\u3002",
            skillName,
            taskContext,
          );
    case "plan_update":
      return taskContext.planMessage || "";
    case "executing":
      return "\u6b63\u5728\u6267\u884c\u5904\u7406\u6b65\u9aa4\u3002";
    case "gongwen_layout":
      return withSkillPrefix(
        stage,
        "\u7248\u5f0f\u6309\u6807\u51c6\u516c\u6587\u505a A4 \u7eb5\u5411\uff0c\u6807\u9898\u5c0f\u6807\u5b8b\uff0c\u6b63\u6587\u4eff\u5b8b\uff0c\u56fa\u5b9a\u503c 28 \u78c5\uff0c\u9996\u884c\u7f29\u8fdb 2 \u5b57\u3002\u968f\u540e\u76f4\u63a5\u751f\u6210 Word \u6210\u54c1\u3002",
        skillName,
        taskContext,
      );
    case "generating_result":
      if (taskContext.wantsPpt) {
        return withSkillPrefix(
          stage,
          "\u5185\u5bb9\u7ed3\u6784\u5df2\u7ecf\u5b9a\u4e86\uff0c\u73b0\u5728\u76f4\u63a5\u751f\u6210\u6700\u7ec8 PPT \u6210\u54c1\u3002",
          skillName,
          taskContext,
        );
      }
      return withSkillPrefix(
        stage,
        "\u8d44\u6599\u548c\u7ed3\u6784\u90fd\u5b9a\u4e86\uff0c\u73b0\u5728\u76f4\u63a5\u751f\u6210\u6700\u7ec8\u6210\u54c1\u6587\u4ef6\u3002",
        skillName,
        taskContext,
      );
    case "exporting_result":
      return taskContext.wantsPdf
        ? withSkillPrefix(
            stage,
            "\u6b63\u6587\u548c\u7248\u5f0f\u90fd\u5b9a\u4e86\uff0c\u73b0\u5728\u5f00\u59cb\u5bfc\u51fa\u6700\u7ec8 PDF\u3002",
            skillName,
            taskContext,
          )
        : taskContext.wantsPpt
          ? withSkillPrefix(
              stage,
              "\u5185\u5bb9\u5df2\u7ecf\u843d\u7248\uff0c\u73b0\u5728\u5f00\u59cb\u5bfc\u51fa\u6700\u7ec8 PPT\u3002",
              skillName,
              taskContext,
            )
          : withSkillPrefix(
              stage,
              "\u6210\u54c1\u5df2\u7ecf\u786e\u5b9a\uff0c\u73b0\u5728\u5f00\u59cb\u5bfc\u51fa\u6700\u7ec8\u6587\u4ef6\u3002",
              skillName,
              taskContext,
            );
    case "uploading_result":
      return "";
    case "completed":
      return "\u5904\u7406\u5b8c\u6210\u3002";
    case "completed_with_file":
      return "\u6587\u4ef6\u5df2\u53d1\u56de\u5fae\u4fe1\uff0c\u8bf7\u67e5\u6536\u3002";
    case "failed":
      return currentStage
        ? `\u5904\u7406\u5931\u8d25\uff0c\u5361\u5728\u201c${labelForStage(currentStage)}\u201d\u9636\u6bb5\u3002`
        : "\u5904\u7406\u5931\u8d25\u3002";
    case "heartbeat":
      return buildHeartbeatActivityText({
        currentStage,
        skillName,
        lastMeaningfulProgressText,
      });
    default:
      return "";
  }
}

export function formatStatusSummary({
  active,
  stage,
  skillName,
  activeTasks = [],
}) {
  if (!active) {
    return "\u5f53\u524d\u6ca1\u6709\u6b63\u5728\u5904\u7406\u7684\u4efb\u52a1\u3002";
  }

  if (activeTasks.length > 1) {
    const summary = activeTasks
      .map((task) => `${task.taskNumber}\u53f7\u4efb\u52a1\uff1a${labelForStage(task.stage)}`)
      .join("\uff1b");
    return `\u5f53\u524d\u6709 ${activeTasks.length} \u4e2a\u8fdb\u884c\u4e2d\u7684\u4efb\u52a1\uff1a${summary}\u3002`;
  }

  const effectiveTaskNumber = activeTasks[0]?.taskNumber;
  const effectiveStage = stage || activeTasks[0]?.stage || "";
  const segments = [];
  if (effectiveStage) {
    segments.push(`\u5f53\u524d\u9636\u6bb5\uff1a${labelForStage(effectiveStage)}`);
  } else {
    segments.push("\u5df2\u63a5\u6536\u8bf7\u6c42\uff0c\u6b63\u5728\u51c6\u5907");
  }

  if (skillName) {
    segments.push(`\u5f53\u524d SKILL\uff1a${formatSkillLabel(skillName)}`);
  }

  return `${formatTaskPrefix(effectiveTaskNumber)}\u8fd8\u5728\u5904\u7406\u4e2d\uff0c${segments.join("\uff1b")}\u3002`;
}

export function progressStageMessageState(stage) {
  switch (stage) {
    case "mode_detailed":
    case "mode_concise":
      return "finish";
    case "uploading_result":
      return "skip";
    case "completed":
    case "completed_with_file":
      return "finish";
    default:
      return "generating";
  }
}

export function labelForStage(stage) {
  switch (stage) {
    case "received":
      return "\u5df2\u63a5\u6536\u8bf7\u6c42";
    case "understanding":
      return "\u7406\u89e3\u4efb\u52a1";
    case "reading_attachment":
      return "\u8bfb\u53d6\u9644\u4ef6";
    case "skill_detected":
      return "\u51c6\u5907\u5904\u7406";
    case "researching":
      return "\u67e5\u8d44\u6599";
    case "plan_update":
      return "\u66f4\u65b0\u8ba1\u5212";
    case "executing":
      return "\u6267\u884c\u6b65\u9aa4";
    case "gongwen_layout":
      return "\u516c\u6587\u6392\u7248";
    case "generating_result":
      return "\u751f\u6210\u6210\u54c1";
    case "exporting_result":
      return "\u5bfc\u51fa\u6210\u54c1";
    case "uploading_result":
      return "\u56de\u4f20\u5fae\u4fe1";
    case "completed":
      return "\u5b8c\u6210";
    case "failed":
      return "\u5931\u8d25";
    default:
      return "\u5904\u7406\u4e2d";
  }
}
