"""Minimal PDF report builder (reportlab)."""
from __future__ import annotations

import io
from datetime import datetime

import pandas as pd
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

MAX_ROWS = 500


def table_pdf(title: str, df: pd.DataFrame, subtitle: str = "") -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=landscape(A4), leftMargin=28, rightMargin=28, topMargin=28, bottomMargin=28)
    st = getSampleStyleSheet()
    story = [Paragraph(f"Nexora &mdash; {title}", st["Title"]),
             Paragraph(f"Generated {datetime.now():%Y-%m-%d %H:%M}. {subtitle}", st["Normal"]), Spacer(1, 12)]
    if df.empty:
        story.append(Paragraph("No rows to report.", st["Normal"]))
    else:
        shown = df.head(MAX_ROWS).astype(str)
        data = [list(shown.columns)] + shown.values.tolist()
        t = Table(data, repeatRows=1)
        t.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#4f46e5")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTSIZE", (0, 0), (-1, -1), 8),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f4f5fb")]),
            ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#d9dbe8")),
        ]))
        story.append(t)
        if len(df) > MAX_ROWS:
            story.append(Paragraph(f"Showing first {MAX_ROWS} of {len(df)} rows. Use CSV export for all rows.", st["Italic"]))
    doc.build(story)
    return buf.getvalue()
