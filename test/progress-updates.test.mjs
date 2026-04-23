import test from "node:test";
import assert from "node:assert/strict";

import {
  detectStatusQueryText,
  detectModeFromText,
  detectProgressEventFromToolTitle,
  formatPlanProgressMessage,
  formatStatusSummary,
  formatProgressMessage,
  isAttachmentOnlyMessage,
  progressStageMessageState,
} from "../scripts/progress-updates.mjs";

test("detectModeFromText switches between concise and detailed modes", () => {
  assert.equal(detectModeFromText("请切换到详细模式", "concise"), "detailed");
  assert.equal(detectModeFromText("现在调试模式", "concise"), "detailed");
  assert.equal(detectModeFromText("恢复简洁模式", "detailed"), "concise");
  assert.equal(detectModeFromText("普通聊天", "detailed"), "detailed");
});

test("heartbeat progress does not recursively wrap a previous heartbeat message", () => {
  assert.equal(
    formatProgressMessage({
      taskNumber: 2,
      stage: "heartbeat",
      mode: "detailed",
      currentStage: "understanding",
      lastMeaningfulProgressText:
        "\u0032\u53f7\u4efb\u52a1\uff1a\u8fd8\u5728\u5904\u7406\u4e2d\uff0c\u73b0\u5728\u5728\u505a\uff1a\u6b63\u5728\u7406\u89e3\u4efb\u52a1\u3002",
    }),
    "\u0032\u53f7\u4efb\u52a1\uff1a\u8fd8\u5728\u5904\u7406\u4e2d\uff0c\u73b0\u5728\u5728\u505a\uff1a\u6b63\u5728\u7406\u89e3\u4efb\u52a1\u3002",
  );
});

test("isAttachmentOnlyMessage identifies file-only inbound messages", () => {
  assert.equal(
    isAttachmentOnlyMessage({
      item_list: [{ type: 4, file_item: { file_name: "3.txt" } }],
    }),
    true,
  );

  assert.equal(
    isAttachmentOnlyMessage({
      item_list: [
        { type: 4, file_item: { file_name: "3.txt" } },
        { type: 1, text_item: { text: "帮我处理" } },
      ],
    }),
    false,
  );

  assert.equal(
    isAttachmentOnlyMessage({
      item_list: [{ type: 2, image_item: { image_ext: "jpg", media: { encrypt_query_param: "x" } } }],
    }),
    true,
  );
});

test("detectProgressEventFromToolTitle maps skill and generation steps", () => {
  assert.deepEqual(
    detectProgressEventFromToolTitle(
      "Run Get-Content -LiteralPath 'C:\\Users\\Admin\\.codex\\skills\\gongwen-paiban\\SKILL.md' (in_progress)",
    ),
    null,
  );

  assert.deepEqual(
    detectProgressEventFromToolTitle(
      "Run python 'C:\\Users\\Admin\\.codex\\skills\\gongwen-paiban\\scripts\\generate_official_doc.py' --spec 'x.json'",
    ),
    { stage: "gongwen_layout", skillName: "gongwen-paiban" },
  );

  assert.deepEqual(
    detectProgressEventFromToolTitle(
      "Run Get-Content -Path 'D:\\wechat-codex-workspace\\inbox\\2026-04-20T06-52-02-733Z-3.txt' -Encoding UTF8",
    ),
    { stage: "reading_attachment" },
  );

  assert.deepEqual(
    detectProgressEventFromToolTitle("Searching the Web (undefined)"),
    { stage: "researching", skillName: "web-access" },
  );

  assert.deepEqual(
    detectProgressEventFromToolTitle(
      "Run $document.ExportAsFixedFormat($pdf, 17) (in_progress)",
    ),
    { stage: "exporting_result", skillName: "pdf" },
  );

  assert.deepEqual(
    detectProgressEventFromToolTitle(
      "Run @'\nfrom pptx import Presentation\nprs = Presentation()\n'@ | python -",
    ),
    { stage: "generating_result", skillName: "pptx" },
  );
});

test("formatProgressMessage renders concise and detailed user-facing text", () => {
  assert.equal(
    formatProgressMessage({ stage: "received", mode: "concise" }),
    "已收到请求，开始处理。",
  );

  assert.equal(
    formatProgressMessage({
      stage: "skill_detected",
      mode: "concise",
      skillName: "web-access + docx + gongwen-paiban",
      taskContext: { wantsResearch: true, wantsGongwen: true, wantsWord: true },
    }),
    "SKILL：`web-access` + `gongwen-paiban`。我先用 `web-access` 查资料，再按 `gongwen-paiban` 整理成标准公文版式的 Word 文档；引用来源会控制在少量，不会铺太多文章。",
  );

  assert.equal(
    formatProgressMessage({
      stage: "skill_detected",
      mode: "concise",
      skillName: "pptx + docx",
      taskContext: { wantsPpt: true },
    }),
    "SKILL：`pptx`。已识别处理路径，开始进入处理。",
  );

  assert.equal(
    formatProgressMessage({
      stage: "researching",
      mode: "concise",
      skillName: "web-access + gongwen-paiban",
      taskContext: { wantsResearch: true, wantsGongwen: true },
    }),
    "SKILL：`web-access`。资料正在补齐，我会只留少量可靠来源，不会堆太多文章，资料够了就直接收束成正式材料。",
  );

  assert.equal(
    formatProgressMessage({
      stage: "gongwen_layout",
      mode: "concise",
      skillName: "gongwen-paiban",
      taskContext: { wantsGongwen: true, wantsWord: true },
    }),
    "SKILL：`gongwen-paiban`。版式按标准公文做 A4 纵向，标题小标宋，正文仿宋，固定值 28 磅，首行缩进 2 字。随后直接生成 Word 成品。",
  );

  assert.equal(
    formatProgressMessage({
      stage: "generating_result",
      mode: "concise",
      skillName: "pptx + docx",
      taskContext: { wantsPpt: true },
    }),
    "SKILL：`pptx`。内容结构已经定了，现在直接生成最终 PPT 成品。",
  );

  assert.equal(
    formatProgressMessage({
      stage: "exporting_result",
      mode: "concise",
      skillName: "pdf",
      taskContext: { wantsPdf: true },
    }),
    "SKILL：`pdf`。正文和版式都定了，现在开始导出最终 PDF。",
  );

  assert.equal(
    formatProgressMessage({
      stage: "exporting_result",
      mode: "concise",
      skillName: "pptx",
      taskContext: { wantsPpt: true },
    }),
    "SKILL：`pptx`。内容已经落版，现在开始导出最终 PPT。",
  );

  assert.equal(
    formatProgressMessage({
      stage: "heartbeat",
      mode: "detailed",
      currentStage: "generating_result",
      skillName: "gongwen-paiban",
    }),
    "还在处理中，当前阶段：生成成品；当前 SKILL：`gongwen-paiban`。",
  );

  assert.equal(
    formatProgressMessage({
      stage: "heartbeat",
      mode: "detailed",
      currentStage: "gongwen_layout",
      skillName: "gongwen-paiban",
      lastMeaningfulProgressText:
        "2号任务：SKILL：`gongwen-paiban`。版式按标准公文做 A4 纵向，标题小标宋，正文仿宋，固定值 28 磅，首行缩进 2 字。随后直接生成 Word 成品。",
    }),
    "还在处理中，现在在做：SKILL：`gongwen-paiban`。版式按标准公文做 A4 纵向，标题小标宋，正文仿宋，固定值 28 磅，首行缩进 2 字。随后直接生成 Word 成品。",
  );

  assert.equal(
    formatProgressMessage({
      stage: "completed_with_file",
      mode: "concise",
    }),
    "文件已发回微信，请查收。",
  );
});

test("formatPlanProgressMessage turns plan entries into human-meaningful progress", () => {
  assert.equal(
    formatPlanProgressMessage(
      [
        { status: "in_progress", content: "查《紫川》资料与插图" },
        { status: "pending", content: "生成标准公文版 Word" },
        { status: "pending", content: "导出 PDF 并交付" },
      ],
      { skillName: "web-access + gongwen-paiban" },
    ),
    "SKILL：`web-access` + `gongwen-paiban`。当前在做：查《紫川》资料与插图。下一步：生成标准公文版 Word；导出 PDF 并交付。",
  );
});

test("detectStatusQueryText matches mid-task progress questions without stealing new tasks", () => {
  assert.equal(detectStatusQueryText("到哪一步了"), true);
  assert.equal(detectStatusQueryText("现在在调用什么skill"), true);
  assert.equal(detectStatusQueryText("还要搜索多久啊"), true);
  assert.equal(detectStatusQueryText("帮我查一下汕尾美食"), false);
});

test("formatStatusSummary reports active stage and skill clearly", () => {
  assert.equal(
    formatStatusSummary({
      active: true,
      stage: "generating_result",
      skillName: "gongwen-paiban",
    }),
    "还在处理中，当前阶段：生成成品；当前 SKILL：`gongwen-paiban`。",
  );

  assert.equal(
    formatStatusSummary({
      active: false,
      stage: "",
      skillName: "",
    }),
    "当前没有正在处理的任务。",
  );
});

test("progressStageMessageState keeps progress updates non-final until completion", () => {
  assert.equal(progressStageMessageState("received"), "generating");
  assert.equal(progressStageMessageState("file_received"), "generating");
  assert.equal(progressStageMessageState("uploading_result"), "skip");
  assert.equal(progressStageMessageState("failed"), "generating");
  assert.equal(progressStageMessageState("completed_with_file"), "finish");
});

test("formatProgressMessage prefixes progress with a task number", () => {
  assert.equal(
    formatProgressMessage({
      taskNumber: 2,
      stage: "skill_detected",
      mode: "concise",
      skillName: "web-access + gongwen-paiban",
      taskContext: { wantsResearch: true, wantsGongwen: true },
    }),
    "2号任务：SKILL：`web-access` + `gongwen-paiban`。我先用 `web-access` 查资料，再按 `gongwen-paiban` 整理成标准公文版式的 Word 文档；引用来源会控制在少量，不会铺太多文章。",
  );
});

test("formatStatusSummary returns a compact task list when multiple tasks are active", () => {
  assert.equal(
    formatStatusSummary({
      active: true,
      activeTasks: [
        { taskNumber: 1, stage: "researching" },
        { taskNumber: 2, stage: "generating_result" },
      ],
      skillName: "",
    }),
    "当前有 2 个进行中的任务：1号任务：查资料；2号任务：生成成品。",
  );
});
