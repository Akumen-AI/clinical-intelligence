"""Render report rows (``[{"label", "count"}]``) as CSV, XLSX or PDF."""
import csv
import io
from copy import copy
from datetime import datetime, timezone
from typing import Any, Dict, List

from openpyxl import Workbook
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

FORMATS = {"csv": "text/csv", "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
           "pdf": "application/pdf"}


def _filter_lines(filters: Dict[str, Any]) -> List[List[str]]:
    return [[k.replace("_", " ").capitalize(), str(v)] for k, v in sorted((filters or {}).items()) if v not in (None, "")]


def build_report(rows: List[Dict[str, Any]], filters: Dict[str, Any], title: str, fmt: str) -> bytes:
    generated = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    table = [["Group", "Patients"]] + [[str(r.get("label")), int(r.get("count", 0))] for r in rows]

    if fmt == "csv":
        out = io.StringIO(newline="")
        w = csv.writer(out)
        w.writerow(["Report", title])
        w.writerow(["Generated", generated])
        w.writerows(_filter_lines(filters))
        w.writerow([])
        w.writerows(table)
        return out.getvalue().encode("utf-8-sig")

    if fmt == "xlsx":
        wb = Workbook()
        ws = wb.active
        ws.title = "Report"
        ws.append(["Report", title])
        ws.append(["Generated", generated])
        for line in _filter_lines(filters):
            ws.append(line)
        ws.append([])
        header_row = ws.max_row + 1
        for line in table:
            ws.append(line)
        for cell in ws[header_row]:
            font = copy(cell.font)
            font.bold = True
            cell.font = font
        ws.column_dimensions["A"].width = 40
        ws.column_dimensions["B"].width = 12
        out = io.BytesIO()
        wb.save(out)
        return out.getvalue()

    if fmt == "pdf":
        out = io.BytesIO()
        doc = SimpleDocTemplate(out, pagesize=letter, leftMargin=0.6 * inch, rightMargin=0.6 * inch)
        styles = getSampleStyleSheet()
        elements = [Paragraph(title, styles["Title"]), Paragraph(f"Generated {generated}", styles["Normal"])]
        for label, value in _filter_lines(filters):
            elements.append(Paragraph(f"{label}: {value}", styles["Normal"]))
        elements.append(Spacer(1, 0.2 * inch))
        t = Table([[str(c) for c in row] for row in table], colWidths=[4.5 * inch, 1.2 * inch])
        t.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1f4e79")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("GRID", (0, 0), (-1, -1), 0.5, colors.grey),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ]))
        elements.append(t)
        if not rows:
            elements.append(Paragraph("No matching records for this period.", styles["Italic"]))
        doc.build(elements)
        return out.getvalue()

    raise ValueError(f"Unsupported report format: {fmt}")
