function normalizeText(text) {
  return String(text || "").trim();
}

function parseChineseNumberToken(token) {
  const source = normalizeText(token);
  if (!source) {
    return null;
  }

  if (/^\d+$/.test(source)) {
    return Number(source);
  }

  const digitMap = new Map([
    ["零", 0],
    ["一", 1],
    ["二", 2],
    ["两", 2],
    ["三", 3],
    ["四", 4],
    ["五", 5],
    ["六", 6],
    ["七", 7],
    ["八", 8],
    ["九", 9],
  ]);

  if (source === "十") {
    return 10;
  }

  if (source.includes("十")) {
    const [left, right] = source.split("十");
    const tens = left ? digitMap.get(left) : 1;
    const ones = right ? digitMap.get(right) : 0;
    if (tens == null || ones == null) {
      return null;
    }
    return tens * 10 + ones;
  }

  if (source.length === 1 && digitMap.has(source)) {
    return digitMap.get(source);
  }

  return null;
}

function parseExplicitTaskNumber(text, knownTaskNumbers = []) {
  const source = normalizeText(text);
  const known = new Set((knownTaskNumbers || []).map(Number));
  const matches = [
    ...source.matchAll(/(\d+|[零一二两三四五六七八九十]+)\s*号(?:任务)?/gu),
  ];

  for (const match of matches) {
    const parsed = parseChineseNumberToken(match[1]);
    if (parsed == null) {
      continue;
    }
    if (known.size === 0 || known.has(parsed)) {
      return parsed;
    }
  }

  return null;
}

function parseSkillOrdinal(text) {
  const source = normalizeText(text);
  const match = source.match(/第\s*(\d+|[零一二两三四五六七八九十]+)\s*个?(?:skill|技能)?/iu);
  if (!match) {
    return null;
  }
  const parsed = parseChineseNumberToken(match[1]);
  return parsed && parsed > 0 ? parsed : null;
}

function isInstallTimeQuestion(text) {
  return /(什么时候|何时|啥时候).*(安装|装的)|安装.*(时间|日期)|何时装的/u.test(
    normalizeText(text),
  );
}

function referencesHistoricalResult(text) {
  const source = normalizeText(text);
  return /(任务.*结果|结果中|结果里|回复中|回复里|答复中|答复里|上条结果|上一条结果)/u.test(source);
}

function pickFallbackTaskNumber(tasks = []) {
  const list = Array.isArray(tasks) ? [...tasks] : [];
  const terminal = list
    .filter((task) => ["completed", "failed"].includes(task.status))
    .sort((left, right) => {
      const rightTime = Date.parse(right.updatedAt || right.createdAt || 0) || 0;
      const leftTime = Date.parse(left.updatedAt || left.createdAt || 0) || 0;
      return rightTime - leftTime || right.taskNumber - left.taskNumber;
    });
  return terminal[0]?.taskNumber ?? null;
}

export function parseTaskResultQuestion({ text, knownTaskNumbers = [], tasks = [] }) {
  const source = normalizeText(text);
  if (!source || !isInstallTimeQuestion(source)) {
    return null;
  }

  const skillOrdinal = parseSkillOrdinal(source);
  if (!skillOrdinal) {
    return null;
  }

  const explicitTaskNumber = parseExplicitTaskNumber(source, knownTaskNumbers);
  if (explicitTaskNumber != null) {
    return {
      kind: "task_result_question",
      questionType: "skill_install_time",
      taskNumber: explicitTaskNumber,
      skillOrdinal,
      source: "explicit_task_reference",
    };
  }

  if (referencesHistoricalResult(source) || /^第\s*(\d+|[零一二两三四五六七八九十]+)\s*个/u.test(source)) {
    const fallbackTaskNumber = pickFallbackTaskNumber(tasks);
    if (fallbackTaskNumber != null) {
      return {
        kind: "task_result_question",
        questionType: "skill_install_time",
        taskNumber: fallbackTaskNumber,
        skillOrdinal,
        source: "latest_terminal_task",
      };
    }
  }

  return null;
}

export function extractMentionedSkills(text, installedSkillNames = []) {
  const source = String(text || "");
  const installed = Array.isArray(installedSkillNames) ? installedSkillNames : [];
  const aliases = new Map();

  for (const skillName of installed) {
    const name = normalizeText(skillName);
    if (!name) {
      continue;
    }
    aliases.set(name.toLowerCase(), name);
    aliases.set(name.toLowerCase().replace(/-skill$/i, ""), name);
  }

  const found = [];
  const seen = new Set();
  const push = (value) => {
    const normalized = normalizeText(value);
    if (!normalized) {
      return;
    }
    const resolved =
      aliases.get(normalized.toLowerCase()) ||
      aliases.get(normalized.toLowerCase().replace(/-skill$/i, "")) ||
      normalized;
    const key = resolved.toLowerCase();
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    found.push(resolved);
  };

  for (const match of source.matchAll(/`([^`]+)`/g)) {
    push(match[1]);
  }

  for (const skillName of installed.sort((left, right) => right.length - left.length)) {
    const alias = skillName.replace(/-skill$/i, "");
    const patterns = [skillName, alias].filter(Boolean);
    if (
      patterns.some((pattern) => source.toLowerCase().includes(String(pattern).toLowerCase()))
    ) {
      push(skillName);
    }
  }

  return found;
}
