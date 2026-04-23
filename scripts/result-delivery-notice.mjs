import path from "node:path";

function classifyResultLabel(filePath) {
  const ext = path.extname(String(filePath || "")).toLowerCase();
  if ([".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"].includes(ext)) {
    return "图片";
  }
  if (ext === ".pdf") {
    return "PDF";
  }
  if (ext === ".docx" || ext === ".doc") {
    return "Word文档";
  }
  if (ext === ".xlsx" || ext === ".xls" || ext === ".csv") {
    return "表格文件";
  }
  return "结果文件";
}

export function formatResultDeliveryNotice({
  taskNumber,
  fileIndex,
  totalFiles,
  filePath,
}) {
  const label = classifyResultLabel(filePath);
  const ordinal = totalFiles > 1 ? `第${fileIndex}个` : "";
  return `${taskNumber}号任务${ordinal}${label}处理完成，已发回微信，请查收！`;
}

