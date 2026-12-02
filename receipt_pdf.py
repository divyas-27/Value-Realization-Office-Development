import io
import os

from reportlab.graphics import renderPDF
from reportlab.graphics.barcode import qr
from reportlab.graphics.shapes import Drawing
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib.utils import simpleSplit
from reportlab.pdfgen import canvas

FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:5173")


def amount_text(value, benefit):
    """Amounts for the PDF (the standard PDF font has no rupee sign, so Rs. is used)."""
    value = float(value or 0)
    number = f"{value:,.0f}" if value.is_integer() else f"{value:,.2f}"
    return f"{number} hrs" if benefit == "Intangible" else f"Rs. {number}"


def build_receipt_pdf(d: dict) -> bytes:
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    width, height = A4
    left = 20 * mm
    right = width - 20 * mm
    dark = (0.12, 0.16, 0.22)
    grey = (0.42, 0.45, 0.50)
    blue = (0.31, 0.27, 0.90)
    benefit = d["benefit_type"]

    # header band
    c.setFillColorRGB(*blue)
    c.rect(0, height - 32 * mm, width, 32 * mm, fill=1, stroke=0)
    c.setFillColorRGB(1, 1, 1)
    c.setFont("Helvetica-Bold", 20)
    c.drawString(left, height - 16 * mm, "Value Realization Receipt")
    c.setFont("Helvetica", 10)
    c.drawString(left, height - 24 * mm, "Value Realization Office (VRO)")
    c.setFont("Helvetica-Bold", 11)
    c.drawRightString(right, height - 16 * mm, d["code"])
    c.setFont("Helvetica", 9)
    c.drawRightString(right, height - 24 * mm, "Issued: " + d["issued_at"])

    def heading(title, y):
        c.setFont("Helvetica-Bold", 12)
        c.setFillColorRGB(*blue)
        c.drawString(left, y, title)
        c.setStrokeColorRGB(0.85, 0.87, 0.95)
        c.line(left, y - 2 * mm, right, y - 2 * mm)
        return y - 9 * mm

    def row(label, value, y):
        c.setFont("Helvetica", 10)
        c.setFillColorRGB(*grey)
        c.drawString(left, y, label)
        c.setFont("Helvetica-Bold", 10)
        c.setFillColorRGB(*dark)
        lines = simpleSplit(str(value), "Helvetica-Bold", 10, right - left - 50 * mm) or [""]
        for i, line in enumerate(lines):
            c.drawString(left + 50 * mm, y - i * 5 * mm, line)
        return y - len(lines) * 5 * mm - 2 * mm

    y = height - 46 * mm

    y = heading("Project", y)
    y = row("Title", d["title"], y)
    y = row("Department", d["department"], y)
    y = row("Owner", d["owner"], y)
    y = row("KPI", d["kpi"], y)
    y = row("Benefit type", "Intangible (time saved)" if benefit == "Intangible" else "Tangible (money)", y)
    y = row("Target date", d["target_date"], y)

    y -= 4 * mm
    y = heading("Value", y)
    y = row("Baseline", amount_text(d["baseline_value"], benefit), y)
    y = row("Target", amount_text(d["target_value"], benefit), y)
    y = row("Planned", amount_text(d["planned_value"], benefit), y)
    y = row("Realized", amount_text(d["realized_value"], benefit), y)
    y = row("Achievement", f"{d['achievement']}%", y)

    y -= 4 * mm
    y = heading("Approval trail", y)
    for i, s in enumerate(d["steps"], start=1):
        who = f"{s['by']} ({s['role']})" if s["by"] else "-"
        y = row(f"{i}. {s['step']}", f"{s['status']} by {who}, {s['at']}", y)
        if s["comment"]:
            y = row("    Comment", s["comment"], y)

    # QR code
    url = f"{FRONTEND_URL}/verify/{d['code']}"
    size = 38 * mm
    widget = qr.QrCodeWidget(url)
    x1, y1, x2, y2 = widget.getBounds()
    drawing = Drawing(size, size, transform=[size / (x2 - x1), 0, 0, size / (y2 - y1), 0, 0])
    drawing.add(widget)
    renderPDF.draw(drawing, c, right - size, 24 * mm)

    c.setFillColorRGB(*dark)
    c.setFont("Helvetica-Bold", 11)
    c.drawString(left, 52 * mm, "Scan the QR code to verify this receipt")
    c.setFillColorRGB(*grey)
    c.setFont("Helvetica", 9)
    c.drawString(left, 46 * mm, "Or open this link:")
    c.drawString(left, 41 * mm, url)

    c.setFont("Helvetica-Oblique", 8)
    c.drawString(left, 14 * mm, "Generated from approved records in VRO. It is valid only if the receipt number matches the verification page.")

    c.showPage()
    c.save()
    return buf.getvalue()