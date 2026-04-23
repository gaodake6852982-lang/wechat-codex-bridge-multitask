export function inferKickoffSkillLabel({
  routeDecision,
  userText,
  taskAttachmentPaths = [],
  selectedAttachmentKind = "none",
}) {
  if (routeDecision?.route === "gongwen_fast_path") {
    return "gongwen-paiban";
  }

  if (routeDecision?.route === "docx_fast_path") {
    return "docx";
  }

  const labels = new Set();
  const source = String(userText || "");
  const hasAttachments = taskAttachmentPaths.length > 0;

  const mentionsDocumentWork =
    /(文档|附件|word|docx|txt|markdown|排版|报告|通知|请示|纪要)/i.test(source);
  const mentionsImageWork =
    /(图片|图像|照片|截图|打码|模糊|遮挡|遮住|隐藏|image|photo|jpg|jpeg|png|webp)/i.test(
      source,
    );
  const mentionsPptWork =
    /(pptx|ppt|幻灯片|演示稿|演示文稿|汇报PPT|做PPT|制作PPT|课件)/i.test(source);

  if (/(上网|联网|最新|搜索|查一个|找资料|网页|网站|链接)/i.test(source)) {
    labels.add("web-access");
  }

  if (selectedAttachmentKind === "image" || (hasAttachments && mentionsImageWork)) {
    labels.add("imagegen");
  }

  if (
    selectedAttachmentKind === "excel" ||
    /(excel|xlsx|xls|csv|tsv|表格|报表|台账|数据表)/i.test(source)
  ) {
    labels.add("xlsx");
  }

  if (mentionsPptWork) {
    labels.add("pptx");
  }

  if (
    selectedAttachmentKind === "other" ||
    (mentionsDocumentWork && !mentionsPptWork) ||
    (
      hasAttachments &&
      selectedAttachmentKind !== "image" &&
      selectedAttachmentKind !== "excel" &&
      !mentionsImageWork &&
      !mentionsPptWork
    )
  ) {
    labels.add("docx");
  }

  if (/(公文|排版|报告|通知|请示|纪要|标准公文)/i.test(source)) {
    labels.add("gongwen-paiban");
  }

  return Array.from(labels).join(" + ");
}
