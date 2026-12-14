"""Deterministic BibTeX and RIS parser (Onda 1 — Descoberta Global).

Pure stdlib parser, no LLM calls (AGENTS.md rule 3).
Supports imports exported from Google Scholar, Zotero, Mendeley, Elicit, and SciELO.
"""
from __future__ import annotations

import re
from typing import Literal


def _clean_doi(raw: str | None) -> str | None:
    if not raw:
        return None
    val = re.sub(r"^(https?://)?(dx\.)?doi\.org/", "", raw.strip(), flags=re.IGNORECASE)
    val = val.strip().rstrip(".,;}").lower()
    return val or None


def _clean_tex(text: str) -> str:
    # Unwrap outer BibTeX braces while preserving inner characters
    out = re.sub(r"\s+", " ", text).strip()
    while len(out) >= 2 and ((out.startswith("{") and out.endswith("}")) or (out.startswith('"') and out.endswith('"'))):
        out = out[1:-1].strip()
    out = out.replace("{", "").replace("}", "")
    return out


def _parse_year(raw: str | None) -> int | None:
    if not raw:
        return None
    m = re.search(r"\b(1[89]\d{2}|20\d{2}|2100)\b", raw)
    return int(m.group(1)) if m else None


def _split_bibtex_authors(raw: str) -> list[str]:
    cleaned = _clean_tex(raw)
    if not cleaned:
        return []
    parts = [p.strip() for p in re.split(r"\s+and\s+", cleaned, flags=re.IGNORECASE) if p.strip()]
    return parts


def _read_braced(text: str, pos: int) -> tuple[str, int]:
    """Read {...} supporting balanced nested braces."""
    assert text[pos] == "{"
    depth = 0
    start = pos + 1
    i = pos
    n = len(text)
    while i < n:
        ch = text[i]
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                return text[start:i], i + 1
        i += 1
    return text[start:], n


def _read_quoted(text: str, pos: int) -> tuple[str, int]:
    """Read "..." supporting escaped quotes and braced segments."""
    assert text[pos] == '"'
    i = pos + 1
    n = len(text)
    start = i
    depth = 0
    while i < n:
        ch = text[i]
        if ch == "\\" and i + 1 < n:
            i += 2
            continue
        if ch == "{":
            depth += 1
        elif ch == "}" and depth > 0:
            depth -= 1
        elif ch == '"' and depth == 0:
            return text[start:i], i + 1
        i += 1
    return text[start:], n


def parse_bibtex(content: str) -> list[dict]:
    """Parse one or more BibTeX entries into normalized metadata dictionaries."""
    entries: list[dict] = []
    i = 0
    n = len(content)

    while i < n:
        at = content.find("@", i)
        if at == -1:
            break
        m = re.match(r"@([a-zA-Z]+)\s*([{(])", content[at:])
        if not m:
            i = at + 1
            continue
        entry_type = m.group(1).lower()
        open_ch = m.group(2)
        body_start = at + m.end() - 1

        if open_ch == "{":
            body, next_i = _read_braced(content, body_start)
        else:
            close_paren = content.find(")", body_start)
            if close_paren == -1:
                body, next_i = content[body_start + 1 :], n
            else:
                body, next_i = content[body_start + 1 : close_paren], close_paren + 1

        i = next_i
        if entry_type in ("string", "preamble", "comment"):
            continue

        # Skip citation key up to first comma
        comma = body.find(",")
        if comma == -1:
            continue
        fields_str = body[comma + 1 :]

        fields: dict[str, str] = {}
        fi = 0
        fn = len(fields_str)
        while fi < fn:
            while fi < fn and fields_str[fi] in " \t\r\n,":
                fi += 1
            if fi >= fn:
                break
            km = re.match(r"([a-zA-Z0-9_\-]+)\s*=\s*", fields_str[fi:])
            if not km:
                break
            key = km.group(1).lower()
            fi += km.end()
            if fi >= fn:
                break
            if fields_str[fi] == "{":
                val, fi = _read_braced(fields_str, fi)
            elif fields_str[fi] == '"':
                val, fi = _read_quoted(fields_str, fi)
            else:
                end_v = fi
                while end_v < fn and fields_str[end_v] not in ",\r\n":
                    end_v += 1
                val = fields_str[fi:end_v].strip()
                fi = end_v
            fields[key] = val

        title = _clean_tex(fields.get("title") or "")
        if not title:
            continue
        authors = _split_bibtex_authors(fields.get("author") or fields.get("editor") or "")
        year = _parse_year(fields.get("year") or fields.get("date"))
        venue = _clean_tex(
            fields.get("journal")
            or fields.get("journaltitle")
            or fields.get("booktitle")
            or fields.get("publisher")
            or ""
        ) or None
        doi = _clean_doi(fields.get("doi"))
        abstract = _clean_tex(fields.get("abstract") or "") or None

        entries.append({
            "title": title,
            "authors": authors,
            "year": year,
            "venue": venue,
            "doi": doi,
            "abstract": abstract,
            "source_format": "bibtex",
        })

    return entries


def parse_ris(content: str) -> list[dict]:
    """Parse one or more RIS records into normalized metadata dictionaries."""
    entries: list[dict] = []
    current: dict[str, list[str]] | None = None
    last_tag: str | None = None

    for raw_line in content.splitlines():
        line = raw_line.rstrip("\r\n")
        m = re.match(r"^([A-Z0-9]{2})\s{1,2}-\s?(.*)$", line)
        if m:
            tag, val = m.group(1), m.group(2).strip()
            if tag == "TY":
                current = {}
                last_tag = tag
                continue
            if tag == "ER":
                if current is not None:
                    title = " ".join(current.get("TI") or current.get("T1") or []).strip()
                    if title:
                        authors = [a.strip() for a in (current.get("AU") or current.get("A1") or []) if a.strip()]
                        year_raw = (current.get("PY") or current.get("Y1") or current.get("DA") or [None])[0]
                        venue_list = current.get("JO") or current.get("T2") or current.get("JF") or current.get("PB") or []
                        venue = " ".join(venue_list).strip() or None
                        doi = _clean_doi((current.get("DO") or [None])[0])
                        abstract = " ".join(current.get("AB") or current.get("N2") or []).strip() or None
                        entries.append({
                            "title": title,
                            "authors": authors,
                            "year": _parse_year(year_raw),
                            "venue": venue,
                            "doi": doi,
                            "abstract": abstract,
                            "source_format": "ris",
                        })
                current = None
                last_tag = None
                continue
            if current is not None:
                current.setdefault(tag, []).append(val)
                last_tag = tag
        elif current is not None and last_tag and line.strip():
            # Continuation line for previous RIS tag
            if current.get(last_tag):
                current[last_tag][-1] = f"{current[last_tag][-1]} {line.strip()}".strip()

    return entries


def parse_bib_or_ris(content: str, fmt: Literal["auto", "bibtex", "ris"] = "auto") -> list[dict]:
    """Auto-detect or parse the requested bibliography export format."""
    if fmt == "bibtex":
        return parse_bibtex(content)
    if fmt == "ris":
        return parse_ris(content)
    stripped = content.lstrip()
    if re.search(r"(^|\n)TY\s{1,2}-", stripped) and not stripped.startswith("@"):
        return parse_ris(content)
    if "@" in stripped:
        bib = parse_bibtex(content)
        if bib:
            return bib
    return parse_ris(content)
