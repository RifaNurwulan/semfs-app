from app.reporting import csv_line, render_pdf


def test_csv_line_escapes_delimiters_and_pdf_has_valid_xref_offsets():
    assert csv_line(["device,1", "line\n2"]).startswith('"device,1"')
    pdf = render_pdf(["Laporan Energi", "(data)"])
    assert pdf.startswith(b"%PDF-1.4")
    start = int(pdf.split(b"startxref\n")[1].splitlines()[0])
    assert pdf[start:start + 4] == b"xref"
    assert pdf.endswith(b"%%EOF\n")
