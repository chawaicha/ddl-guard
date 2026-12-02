#!/usr/bin/env python3
"""把 docs/report.html 转成排版好的 DOCX（再用 office_convert 导出 PDF）。

只处理报告里实际用到的标签：h2/h3/p/ul/ol/table/figure/div.note/div.run。
"""
import os
import sys
from docx import Document
from docx.shared import Pt, Cm, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn
from docx.oxml import OxmlElement
from lxml import html as LH

HERE = os.path.dirname(os.path.abspath(__file__))
DOCS = os.path.join(HERE, "..", "docs")
HTML = os.path.join(DOCS, "report.html")
OUT = os.path.join(DOCS, "report.docx")

GREEN = RGBColor(0x14, 0x65, 0x5A)
DARK = RGBColor(0x1F, 0x4F, 0x47)
GRAY = RGBColor(0x77, 0x77, 0x77)
BODY_FONT = "微软雅黑"
MONO_FONT = "Consolas"


def set_run_font(run, size=None, bold=None, color=None, font=BODY_FONT):
    run.font.name = font
    run._element.get_or_add_rPr().rFonts.set(qn("w:eastAsia"), font)
    if size is not None:
        run.font.size = Pt(size)
    if bold is not None:
        run.bold = bold
    if color is not None:
        run.font.color.rgb = color


def shade(el, fill):
    pPr = el._p.get_or_add_pPr() if hasattr(el, "_p") else el._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), fill)
    pPr.append(shd)


def add_inline(p, node, bold=False, small=False, mono=False):
    def run(text, b=False, s=False, m=False):
        if not text:
            return
        r = p.add_run(text)
        set_run_font(r, size=8.8 if (s or small) else None, bold=b or bold,
                     color=GRAY if (s or small) else None,
                     font=MONO_FONT if (m or mono) else BODY_FONT)

    if node.text:
        run(node.text)
    for ch in node:
        tag = ch.tag.lower() if isinstance(ch.tag, str) else ""
        cls = ch.get("class") or ""
        if tag in ("b", "strong"):
            add_inline(p, ch, bold=True, small=small, mono=mono)
        elif tag == "br":
            p.add_run().add_break()
            if ch.tail:
                run(ch.tail)
        elif tag == "span":
            add_inline(p, ch, bold=bold, small=small or ("small" in cls), mono=mono)
        else:
            add_inline(p, ch, bold=bold, small=small, mono=mono)
        if ch.tail:
            run(ch.tail)


def add_para(doc, el, style=None, size=10.5, space_after=5):
    p = doc.add_paragraph(style=style) if style else doc.add_paragraph()
    pf = p.paragraph_format
    pf.space_before = Pt(0)
    pf.space_after = Pt(space_after)
    pf.line_spacing = 1.55
    p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    add_inline(p, el)
    for r in p.runs:
        if r.font.size is None:
            set_run_font(r, size=size)
    return p


def add_heading(doc, text, level):
    p = doc.add_paragraph()
    pf = p.paragraph_format
    pf.keep_with_next = True
    pf.space_before = Pt(14 if level == 2 else 9)
    pf.space_after = Pt(5)
    r = p.add_run(text)
    if level == 2:
        set_run_font(r, size=14, bold=True, color=GREEN)
        pPr = p._p.get_or_add_pPr()
        pbdr = OxmlElement("w:pBdr")
        bottom = OxmlElement("w:bottom")
        bottom.set(qn("w:val"), "single")
        bottom.set(qn("w:sz"), "10")
        bottom.set(qn("w:space"), "3")
        bottom.set(qn("w:color"), "14655A")
        pbdr.append(bottom)
        pPr.append(pbdr)
    else:
        set_run_font(r, size=11.5, bold=True, color=DARK)
    # 让标题进入 Word 导航：用大纲级别而不是内置样式，避免蓝色默认样式
    pPr = p._p.get_or_add_pPr()
    outline = OxmlElement("w:outlineLvl")
    outline.set(qn("w:val"), "0" if level == 2 else "1")
    pPr.append(outline)
    return p


def add_table(doc, table_el):
    rows = table_el.xpath("./tr|./thead/tr|./tbody/tr")
    if not rows:
        return
    ncols = max(len(r.xpath("./th|./td")) for r in rows)
    t = doc.add_table(rows=0, cols=ncols)
    t.style = "Table Grid"
    t.autofit = True
    for ri, r in enumerate(rows):
        cells = r.xpath("./th|./td")
        row = t.add_row()
        # 行内不跨页；表头在新页重复
        trPr = row._tr.get_or_add_trPr()
        cant = OxmlElement("w:cantSplit")
        trPr.append(cant)
        if ri == 0:
            th = OxmlElement("w:tblHeader")
            trPr.append(th)
        for ci, c in enumerate(cells):
            cell = row.cells[ci]
            cell.text = ""
            p = cell.paragraphs[0]
            p.paragraph_format.space_after = Pt(1)
            p.paragraph_format.line_spacing = 1.25
            add_inline(p, c)
            for run in p.runs:
                set_run_font(run, size=8.6, bold=(ri == 0))
            if ri == 0:
                shade(cell, "F1F6F4")
    # 表后留白
    sp = doc.add_paragraph()
    sp.paragraph_format.space_after = Pt(2)


def add_figure(doc, fig):
    img = fig.xpath(".//img")
    cap = fig.xpath(".//figcaption")
    if not img:
        return
    src = img[0].get("src")
    path = os.path.join(DOCS, src.replace("/", os.sep))
    if not os.path.exists(path):
        print("missing image:", path)
        return
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(4)
    p.paragraph_format.space_after = Pt(2)
    run = p.add_run()
    # 竖图（追杀页裁剪）窄一点；横图占满版心
    width = Cm(15.2)
    try:
        from PIL import Image
        w, h = Image.open(path).size
        if h > w:
            width = Cm(10.5)
    except Exception:
        pass
    run.add_picture(path, width=width)
    if cap:
        cp = doc.add_paragraph()
        cp.alignment = WD_ALIGN_PARAGRAPH.CENTER
        cp.paragraph_format.space_after = Pt(8)
        add_inline(cp, cap[0])
        for r in cp.runs:
            set_run_font(r, size=8.8, color=GRAY)


def add_note(doc, el, mono=False):
    p = doc.add_paragraph()
    pf = p.paragraph_format
    pf.space_before = Pt(6)
    pf.space_after = Pt(8)
    pf.line_spacing = 1.45
    pf.left_indent = Cm(0.4)
    shade(p, "F4F6F5")
    add_inline(p, el, mono=mono)
    for r in p.runs:
        set_run_font(r, size=9 if not mono else 8.8,
                     color=None if not mono else RGBColor(0x33, 0x33, 0x33),
                     font=MONO_FONT if mono else BODY_FONT)


def add_cover(doc):
    for _ in range(5):
        doc.add_paragraph()
    p = doc.add_paragraph()
    r = p.add_run("课程项目报告")
    set_run_font(r, size=10, color=GREEN)

    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(10)
    r = p.add_run("DDL Guard")
    set_run_font(r, size=30, bold=True)

    p = doc.add_paragraph()
    r = p.add_run("把「看到通知」变成「现在去做」")
    set_run_font(r, size=17, color=RGBColor(0x4A, 0x4A, 0x46))
    p.paragraph_format.space_after = Pt(6)

    p = doc.add_paragraph()
    r = p.add_run("一个面向大学生的「防漏」日程管家")
    set_run_font(r, size=12, color=RGBColor(0x4A, 0x4A, 0x46))
    p = doc.add_paragraph()
    r = p.add_run("从复制一条群消息，到一次躲不掉的到点拦截")
    set_run_font(r, size=12, color=RGBColor(0x4A, 0x4A, 0x46))
    p.paragraph_format.space_after = Pt(90)

    meta = [
        ("姓名", "薛雅心"),
        ("学号", "【待填】"),
        ("项目", "DDL Guard（捏住那只虫子）"),
        ("日期", "2026 年 12 月"),
        ("仓库", "https://github.com/【待填】/ddl-guard"),
    ]
    for k, v in meta:
        p = doc.add_paragraph()
        p.paragraph_format.space_after = Pt(3)
        r = p.add_run(k + "　")
        set_run_font(r, size=10, bold=True)
        r = p.add_run(v)
        set_run_font(r, size=10, color=RGBColor(0x55, 0x55, 0x55))
    doc.add_page_break()


def add_footer(doc):
    section = doc.sections[0]
    footer = section.footer
    p = footer.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p.add_run("DDL Guard · 薛雅心　　")
    set_run_font(r, size=8.5, color=GRAY)
    r = p.add_run()
    fld1 = OxmlElement("w:fldChar")
    fld1.set(qn("w:fldCharType"), "begin")
    instr = OxmlElement("w:instrText")
    instr.set(qn("xml:space"), "preserve")
    instr.text = " PAGE "
    fld2 = OxmlElement("w:fldChar")
    fld2.set(qn("w:fldCharType"), "end")
    r._r.append(fld1)
    r._r.append(instr)
    r._r.append(fld2)
    set_run_font(r, size=8.5, color=GRAY)


def main():
    tree = LH.parse(HTML)
    body = tree.xpath("//body")[0]
    doc = Document()

    sec = doc.sections[0]
    sec.page_width = Cm(21)
    sec.page_height = Cm(29.7)
    sec.top_margin = Cm(1.9)
    sec.bottom_margin = Cm(1.8)
    sec.left_margin = Cm(1.9)
    sec.right_margin = Cm(1.9)

    normal = doc.styles["Normal"]
    normal.font.name = BODY_FONT
    normal.font.size = Pt(10.5)
    normal._element.get_or_add_rPr().rFonts.set(qn("w:eastAsia"), BODY_FONT)
    normal.paragraph_format.line_spacing = 1.55

    add_cover(doc)
    add_footer(doc)

    # 去掉封面节点，正文按顺序解析
    for el in list(body):
        cls = el.get("class") or ""
        if "cover" in cls:
            continue
        tag = el.tag.lower() if isinstance(el.tag, str) else ""
        if tag == "h2":
            add_heading(doc, el.text_content().strip(), 2)
        elif tag == "h3":
            add_heading(doc, el.text_content().strip(), 3)
        elif tag == "p":
            add_para(doc, el)
        elif tag in ("ul", "ol"):
            for li in el.xpath("./li"):
                style = "List Bullet" if tag == "ul" else "List Number"
                add_para(doc, li, style=style, size=10.2, space_after=3)
        elif tag == "table":
            add_table(doc, el)
        elif tag == "figure":
            add_figure(doc, el)
        elif tag == "div":
            if "note" in cls:
                add_note(doc, el)
            elif "run" in cls:
                add_note(doc, el, mono=True)
            elif "pb" in cls:
                doc.add_page_break()

    doc.save(OUT)
    print("saved:", OUT)


if __name__ == "__main__":
    main()
