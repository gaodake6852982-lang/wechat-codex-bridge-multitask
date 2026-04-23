function chineseDigitsToNumber(token) {
  const source = String(token || "").trim();
  if (!source) {
    return source;
  }
  if (/^\d+$/.test(source)) {
    return source;
  }

  const map = new Map([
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
    return "10";
  }
  if (source.includes("十")) {
    const [left, right] = source.split("十");
    const tens = left ? map.get(left) : 1;
    const ones = right ? map.get(right) : 0;
    if (tens != null && ones != null) {
      return String(tens * 10 + ones);
    }
  }
  if (source.length === 1 && map.has(source)) {
    return String(map.get(source));
  }

  return source;
}

export function normalizeIntentText(text) {
  let source = String(text || "").trim();
  if (!source) {
    return "";
  }

  source = source
    .replace(/[？?！!。；;,，]+$/gu, "")
    .replace(/\s+/g, " ")
    .replace(/技能/gu, "skill")
    .replace(/第\s*([零一二两三四五六七八九十\d]+)\s*个/gu, (_, token) => `第${chineseDigitsToNumber(token)}个`)
    .replace(/([零一二两三四五六七八九十\d]+)\s*号(?:任务)?/gu, (_, token) => `${chineseDigitsToNumber(token)}号任务`);

  return source;
}
