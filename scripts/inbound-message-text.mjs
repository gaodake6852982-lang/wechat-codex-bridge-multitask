function normalizeText(value) {
  return String(value || "").trim();
}

function extractItemText(item) {
  const text = normalizeText(item?.text_item?.text);
  if (text) {
    return text;
  }
  return "";
}

export function extractUserTextFromMessage(msg) {
  const items = Array.isArray(msg?.item_list) ? msg.item_list : [];
  return items.map(extractItemText).filter(Boolean).join("\n").trim();
}

export function hasVoiceMessage(msg) {
  const items = Array.isArray(msg?.item_list) ? msg.item_list : [];
  return items.some((item) => item?.voice_item);
}

export function hasVoiceWithoutTranscript(msg) {
  const items = Array.isArray(msg?.item_list) ? msg.item_list : [];
  return items.some((item) => item?.voice_item && !normalizeText(item.voice_item.text));
}
