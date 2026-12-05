from datetime import datetime
from typing import Iterable


def _display(value) -> str:
    if value is None:
        return "-"
    if isinstance(value, float):
        return f"{value:.3f}"
    if isinstance(value, datetime):
        return value.isoformat()
    return str(value)


def csv_line(values: Iterable[object]) -> str:
    import csv
    import io

    buffer = io.StringIO(newline="")
    csv.writer(buffer, lineterminator="\r\n").writerow([_display(value) for value in values])
    return buffer.getvalue()


def render_pdf(lines: list[str]) -> bytes:
    pages = [lines[index:index + 48] for index in range(0, len(lines), 48)] or [[]]
    objects: list[bytes] = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [" + b" ".join(
            f"{4 + 2 * index} 0 R".encode("ascii") for index in range(len(pages))
        ) + b"] /Count " + str(len(pages)).encode("ascii") + b" >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    for index, page_lines in enumerate(pages):
        page_id = 4 + 2 * index
        content_id = page_id + 1
        commands = ["BT", "/F1 9 Tf", "50 760 Td", "12 TL"]
        for line in page_lines:
            text = " ".join(line.split()).encode("ascii", "replace").decode("ascii")
            text = text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
            commands.extend((f"({text[:180]}) Tj", "T*"))
        commands.append("ET")
        stream = "\n".join(commands).encode("ascii")
        objects.extend((
            (
                f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
                f"/Resources << /Font << /F1 3 0 R >> >> /Contents {content_id} 0 R >>"
            ).encode("ascii"),
            b"<< /Length " + str(len(stream)).encode("ascii") + b" >>\nstream\n"
            + stream + b"\nendstream",
        ))

    output = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for index, obj in enumerate(objects, start=1):
        offsets.append(len(output))
        output.extend(f"{index} 0 obj\n".encode("ascii"))
        output.extend(obj)
        output.extend(b"\nendobj\n")
    xref_offset = len(output)
    output.extend(f"xref\n0 {len(offsets)}\n".encode("ascii"))
    output.extend(b"0000000000 65535 f \n")
    for offset in offsets[1:]:
        output.extend(f"{offset:010d} 00000 n \n".encode("ascii"))
    output.extend(
        f"trailer\n<< /Size {len(offsets)} /Root 1 0 R >>\n"
        f"startxref\n{xref_offset}\n%%EOF\n".encode("ascii")
    )
    return bytes(output)
