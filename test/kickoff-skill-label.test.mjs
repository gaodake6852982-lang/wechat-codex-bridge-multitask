import test from "node:test";
import assert from "node:assert/strict";

import { inferKickoffSkillLabel } from "../scripts/kickoff-skill-label.mjs";

test("inferKickoffSkillLabel prefers imagegen for image redaction tasks", () => {
  assert.equal(
    inferKickoffSkillLabel({
      routeDecision: { route: "general_agent" },
      userText: "把这两张图片里的姓名都打码",
      taskAttachmentPaths: ["D:\\x\\a.jpg", "D:\\x\\b.jpg"],
      selectedAttachmentKind: "image",
    }),
    "imagegen",
  );
});

test("inferKickoffSkillLabel maps docx fast path to docx", () => {
  assert.equal(
    inferKickoffSkillLabel({
      routeDecision: { route: "docx_fast_path" },
      userText: "\u5e2e\u6211\u6574\u7406\u6210Word",
      taskAttachmentPaths: ["D:\\x\\a.txt"],
      selectedAttachmentKind: "other",
    }),
    "docx",
  );
});

test("inferKickoffSkillLabel keeps docx for document tasks", () => {
  assert.equal(
    inferKickoffSkillLabel({
      routeDecision: { route: "general_agent" },
      userText: "把这个文档整理成Word再发回给我",
      taskAttachmentPaths: ["D:\\x\\a.txt"],
      selectedAttachmentKind: "other",
    }),
    "docx",
  );
});

test("inferKickoffSkillLabel combines web-access with gongwen document work", () => {
  assert.equal(
    inferKickoffSkillLabel({
      routeDecision: { route: "general_agent" },
      userText: "上网查资料后按公文格式排版成Word",
      taskAttachmentPaths: [],
      selectedAttachmentKind: "none",
    }),
    "web-access + docx + gongwen-paiban",
  );
});

test("inferKickoffSkillLabel marks ppt tasks as pptx", () => {
  assert.equal(
    inferKickoffSkillLabel({
      routeDecision: { route: "general_agent" },
      userText: "根据这个文件做一个PPT发回给我，蓝白色系",
      taskAttachmentPaths: ["D:\\x\\source.docx"],
      selectedAttachmentKind: "other",
    }),
    "pptx + docx",
  );
});
