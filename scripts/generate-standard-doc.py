from __future__ import annotations

import argparse
import json
from pathlib import Path

from docx import Document
from docx.enum.section import WD_ORIENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt


DEFAULT_STYLE = {
    "margins_cm": {"top": 2.8, "bottom": 2.6, "left": 3.0, "right": 2.6},
    "title_font": "微软雅黑",
    "body_font": "宋体",
    "heading1_font": "微软雅黑",
    "heading2_font": "黑体",
    "heading3_font": "楷体_GB2312",
    "font_size_pt": 12,
    "title_size_pt": 18,
    "heading1_size_pt": 15,
    "heading2_size_pt": 14,
    "heading3_size_pt": 12,
    "line_spacing_pt": 22,
    "first_line_chars": 2,
}


def set_run_font(run, font_name: str, size_pt: float, bold: bool = False) -> None:
    run.font.name = font_name
    run.font.size = Pt(size_pt)
    run.font.bold = bold
    rpr = run._element.get_or_add_rPr()
    rfonts = rpr.rFonts
    if rfonts is None:
        rfonts = OxmlElement("w:rFonts")
        rpr.insert(0, rfonts)
    for key in ("w:ascii", "w:hAnsi", "w:eastAsia", "w:cs"):
        rfonts.set(qn(key), font_name)


def set_first_line_chars(paragraph, first_line_chars: int) -> None:
    paragraph.paragraph_format.first_line_indent = Pt(0)
    ppr = paragraph._element.get_or_add_pPr()
    ind = ppr.ind
    if ind is None:
        ind = OxmlElement("w:ind")
        ppr.append(ind)
    ind.set(qn("w:firstLineChars"), str(max(first_line_chars, 0) * 100))
    ind.set(qn("w:firstLine"), "0")


def set_body_paragraph_format(paragraph, style: dict, first_line_chars: int | None = None) -> None:
    fmt = paragraph.paragraph_format
    fmt.line_spacing_rule = WD_LINE_SPACING.EXACTLY
    fmt.line_spacing = Pt(style["line_spacing_pt"])
    fmt.space_before = Pt(0)
    fmt.space_after = Pt(0)
    set_first_line_chars(paragraph, style["first_line_chars"] if first_line_chars is None else first_line_chars)


def clear_paragraph_indentation(paragraph) -> None:
    paragraph.paragraph_format.first_line_indent = Pt(0)
    ppr = paragraph._element.get_or_add_pPr()
    ind = ppr.ind
    if ind is None:
      ind = OxmlElement("w:ind")
      ppr.append(ind)
    ind.set(qn("w:firstLine"), "0")
    ind.set(qn("w:firstLineChars"), "0")


def add_text_paragraph(
    doc: Document,
    text: str,
    font_name: str,
    size_pt: float,
    bold: bool,
    align,
    style: dict,
    first_line_chars: int | None = None,
):
    paragraph = doc.add_paragraph()
    paragraph.alignment = align
    set_body_paragraph_format(paragraph, style, first_line_chars)
    run = paragraph.add_run(text)
    set_run_font(run, font_name, size_pt, bold)
    return paragraph


def add_title(doc: Document, text: str, style: dict) -> None:
    paragraph = doc.add_paragraph()
    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    paragraph.paragraph_format.space_before = Pt(0)
    paragraph.paragraph_format.space_after = Pt(10)
    paragraph.paragraph_format.line_spacing_rule = WD_LINE_SPACING.EXACTLY
    paragraph.paragraph_format.line_spacing = Pt(style["line_spacing_pt"])
    clear_paragraph_indentation(paragraph)
    run = paragraph.add_run(text)
    set_run_font(run, style["title_font"], style["title_size_pt"], True)


def hide_table_borders(table) -> None:
    tbl = table._tbl
    tbl_pr = tbl.tblPr
    borders = tbl_pr.first_child_found_in("w:tblBorders")
    if borders is None:
        borders = OxmlElement("w:tblBorders")
        tbl_pr.append(borders)

    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        tag = qn(f"w:{edge}")
        element = borders.find(tag)
        if element is None:
            element = OxmlElement(f"w:{edge}")
            borders.append(element)
        element.set(qn("w:val"), "nil")


def add_image_block(
    doc: Document,
    image_path: str,
    width_cm: float,
    caption: str,
    source: str,
    style: dict,
) -> None:
    table = doc.add_table(rows=1, cols=1)
    table.autofit = True
    hide_table_borders(table)
    cell = table.cell(0, 0)
    cell.width = Cm(21 - style["margins_cm"]["left"] - style["margins_cm"]["right"])

    picture_paragraph = cell.paragraphs[0]
    picture_paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    picture_paragraph.paragraph_format.space_before = Pt(6)
    picture_paragraph.paragraph_format.space_after = Pt(0)
    picture_paragraph.paragraph_format.line_spacing_rule = None
    picture_paragraph.paragraph_format.line_spacing = None
    clear_paragraph_indentation(picture_paragraph)
    picture_paragraph.add_run().add_picture(str(image_path), width=Cm(width_cm))

    if caption:
        caption_paragraph = cell.add_paragraph()
        caption_paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
        set_body_paragraph_format(caption_paragraph, style, 0)
        caption_run = caption_paragraph.add_run(caption)
        set_run_font(caption_run, style["body_font"], 11, False)

    if source:
        source_paragraph = cell.add_paragraph()
        source_paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
        set_body_paragraph_format(source_paragraph, style, 0)
        source_run = source_paragraph.add_run(source)
        set_run_font(source_run, style["body_font"], 10.5, False)

    spacer = doc.add_paragraph()
    set_body_paragraph_format(spacer, style, 0)
    clear_paragraph_indentation(spacer)


def apply_page_setup(doc: Document, style: dict) -> None:
    section = doc.sections[0]
    section.orientation = WD_ORIENT.PORTRAIT
    section.page_width = Cm(21)
    section.page_height = Cm(29.7)
    section.top_margin = Cm(style["margins_cm"]["top"])
    section.bottom_margin = Cm(style["margins_cm"]["bottom"])
    section.left_margin = Cm(style["margins_cm"]["left"])
    section.right_margin = Cm(style["margins_cm"]["right"])

    normal = doc.styles["Normal"]
    normal.font.name = style["body_font"]
    normal.font.size = Pt(style["font_size_pt"])
    normal_rpr = normal._element.get_or_add_rPr()
    normal_rfonts = normal_rpr.rFonts
    if normal_rfonts is None:
        normal_rfonts = OxmlElement("w:rFonts")
        normal_rpr.insert(0, normal_rfonts)
    for key in ("w:ascii", "w:hAnsi", "w:eastAsia", "w:cs"):
        normal_rfonts.set(qn(key), style["body_font"])


def build_document(spec: dict, output_path: Path) -> None:
    style = DEFAULT_STYLE.copy()
    style.update(spec.get("style", {}))

    doc = Document()
    apply_page_setup(doc, style)

    if spec.get("title"):
        add_title(doc, spec["title"], style)

    for item in spec.get("body", []):
        kind = item["type"]
        text = item.get("text", "")
        if kind == "paragraph":
            add_text_paragraph(
                doc,
                text,
                style["body_font"],
                style["font_size_pt"],
                False,
                WD_ALIGN_PARAGRAPH.JUSTIFY,
                style,
            )
        elif kind == "heading1":
            add_text_paragraph(
                doc,
                text,
                style["heading1_font"],
                style["heading1_size_pt"],
                True,
                WD_ALIGN_PARAGRAPH.LEFT,
                style,
                0,
            )
        elif kind == "heading2":
            add_text_paragraph(
                doc,
                text,
                style["heading2_font"],
                style["heading2_size_pt"],
                True,
                WD_ALIGN_PARAGRAPH.LEFT,
                style,
                0,
            )
        elif kind == "heading3":
            add_text_paragraph(
                doc,
                text,
                style["heading3_font"],
                style["heading3_size_pt"],
                True,
                WD_ALIGN_PARAGRAPH.LEFT,
                style,
                0,
            )
        elif kind == "image":
            image_id = item["image_id"]
            image_meta = spec["images"][image_id]
            add_image_block(
                doc,
                image_path=image_meta["path"],
                width_cm=image_meta.get("width_cm", 12.5),
                caption=item.get("caption", ""),
                source=item.get("source", ""),
                style=style,
            )
        else:
            raise ValueError(f"Unsupported body type: {kind}")

    doc.save(output_path)


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate a stable general-purpose Chinese Word document.")
    parser.add_argument("--spec", required=True, help="Path to the JSON spec file.")
    parser.add_argument("--output", required=True, help="Path to the output .docx file.")
    args = parser.parse_args()

    spec_path = Path(args.spec).resolve()
    output_path = Path(args.output).resolve()

    spec = json.loads(spec_path.read_text(encoding="utf-8-sig"))
    build_document(spec, output_path)
    print(str(output_path))


if __name__ == "__main__":
    main()
