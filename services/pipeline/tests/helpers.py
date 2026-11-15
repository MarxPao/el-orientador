"""Shared test utilities — PDF creation without requiring pymupdf.

Production code falls back to pypdf when pymupdf is unavailable; tests do the same here so the
test suite runs in environments where pymupdf's native extension cannot be loaded.
"""
from __future__ import annotations

from pathlib import Path


def _escape_pdf_string(text: str) -> bytes:
    """Encode text as ISO-8859-1 and escape special characters for a PDF literal string."""
    result = bytearray()
    for char in text:
        try:
            b = char.encode("iso-8859-1")[0]
        except (UnicodeEncodeError, IndexError):
            b = ord("?")
        if b == 0x5C:  # backslash
            result.extend(b"\\\\")
        elif b == 0x28:  # (
            result.extend(b"\\(")
        elif b == 0x29:  # )
            result.extend(b"\\)")
        elif b < 0x20 or b > 0x7E:
            result.extend(f"\\{b:03o}".encode("ascii"))
        else:
            result.append(b)
    return bytes(result)


def _build_pdf(pages_text: list[str]) -> bytes:
    """Return bytes of a minimal valid PDF with extractable text (stdlib + no extra deps).

    Uses Helvetica/Type1 with /WinAnsiEncoding so pypdf can recover Unicode on extraction,
    which is what the production fallback path uses when pymupdf is unavailable.
    """
    n = len(pages_text) or 1
    CATALOG, PAGES_TREE, FONT = 1, 2, 3

    def content_num(i: int) -> int:
        return 4 + i * 2

    def page_num(i: int) -> int:
        return 5 + i * 2

    n_objects = 3 + n * 2
    objects: dict[int, bytes] = {}

    objects[CATALOG] = f"<</Type /Catalog /Pages {PAGES_TREE} 0 R>>".encode()

    kids = " ".join(f"{page_num(i)} 0 R" for i in range(n))
    objects[PAGES_TREE] = (
        f"<</Type /Pages /Kids [{kids}] /Count {n}>>".encode()
    )
    objects[FONT] = (
        b"<</Type /Font /Subtype /Type1 /BaseFont /Helvetica"
        b" /Encoding /WinAnsiEncoding>>"
    )

    for i, text in enumerate(pages_text):
        escaped = _escape_pdf_string(text or "")
        content = b"BT /F1 9 Tf 40 752 Td (" + escaped + b") Tj ET\n"
        cn, pn = content_num(i), page_num(i)
        objects[cn] = (
            f"<</Length {len(content)}>>\nstream\n".encode()
            + content
            + b"\nendstream"
        )
        objects[pn] = (
            f"<</Type /Page /Parent {PAGES_TREE} 0 R /MediaBox [0 0 612 792]"
            f" /Contents {cn} 0 R"
            f" /Resources <</Font <</F1 {FONT} 0 R>>>>>>".encode()
        )

    buf = bytearray(b"%PDF-1.4\n")
    offsets: dict[int, int] = {}
    for obj_n in range(1, n_objects + 1):
        offsets[obj_n] = len(buf)
        buf += f"{obj_n} 0 obj\n".encode()
        buf += objects[obj_n]
        buf += b"\nendobj\n"

    xref_pos = len(buf)
    buf += b"xref\n"
    buf += f"0 {n_objects + 1}\n".encode()
    buf += b"0000000000 65535 f \n"
    for obj_n in range(1, n_objects + 1):
        buf += f"{offsets[obj_n]:010d} 00000 n \n".encode()
    buf += b"trailer\n"
    buf += f"<</Size {n_objects + 1} /Root {CATALOG} 0 R>>\n".encode()
    buf += b"startxref\n"
    buf += f"{xref_pos}\n".encode()
    buf += b"%%EOF\n"

    return bytes(buf)


def make_pdf(path: Path, pages: list[str]) -> bytes:
    """Create a PDF where each element of *pages* is the text for that page.

    Uses pymupdf when available (richer layout, exact kerning), otherwise falls back to
    a minimal raw-bytes PDF that pypdf can read — the same fallback the production code uses.
    Returns the file bytes (the file is also written to *path*).
    """
    try:
        import pymupdf

        doc = pymupdf.open()
        for text in pages:
            page = doc.new_page()
            if text:
                page.insert_textbox(pymupdf.Rect(40, 40, 560, 800), text, fontsize=9)
        doc.save(str(path))
        doc.close()
    except ImportError:
        path.write_bytes(_build_pdf(pages))
    return path.read_bytes()


def make_mixed_pdf(path: Path, kinds: list[str], text: str) -> Path:
    """Create a multi-page PDF with mixed page types for pipeline-stage tests.

    *kinds*: 'text' (native text layer), 'scan' (image-only), 'blank'.
    Without pymupdf, 'scan' degrades to a blank page (OCR tests are already
    @pytest.mark.skipif when tesseract is absent, so they stay skipped).
    *text*: the sentence to embed on 'text' pages.
    """
    try:
        import pymupdf

        out = pymupdf.open()
        for kind in kinds:
            page = out.new_page()
            if kind == "text":
                page.insert_textbox(pymupdf.Rect(40, 40, 560, 800), text, fontsize=11)
            elif kind == "scan":
                tmp = pymupdf.open()
                tp = tmp.new_page()
                tp.insert_textbox(pymupdf.Rect(40, 40, 560, 800), text, fontsize=16)
                pix = tp.get_pixmap(dpi=200)
                page.insert_image(page.rect, pixmap=pix)
        out.save(str(path))
        out.close()
    except ImportError:
        pages_text = [text if k == "text" else "" for k in kinds]
        path.write_bytes(_build_pdf(pages_text))
    return path
