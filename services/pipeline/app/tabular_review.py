"""Book Map & Verified Tabular Literature Review (adapted from teacher-ai-app/bookMap + de-jure/revisao_tabular).

Provides:
1. `extract_book_map`: detects chapters/units/sections and printed page numbers across PDFs,
   or partitions large texts into readable page blocks when no headings exist.
2. `run_tabular_review`: runs structured literature-review questions across project documents
   in a single compact LLM pass per document (Free-Tier friendly) or deterministically without LLM.
   A cell is ONLY marked `verified` when the literal quote is deterministically confirmed in the PDF.
"""
from __future__ import annotations

import csv
import io
import re
from typing import Any

from pydantic import ValidationError

from .llm_gateway import LLMUnavailable, call_json
from .pipeline.verify_quotes import normalize_with_map, verify_quote
from .text_analysis import is_front_matter_page, select_substantive_page_indices

DEFAULT_REVIEW_QUESTIONS: list[str] = [
    "Qual é o problema de pesquisa ou objetivo central?",
    "Qual metodologia ou abordagem foi utilizada?",
    "Qual é a amostra, corpus ou objeto analisado?",
    "Quais são os principais resultados ou argumentos?",
    "Quais limitações ou lacunas o texto reconhece?",
]

_STOPWORDS_PT = frozenset({
    "qual", "quais", "como", "onde", "quando", "porque", "para", "pelo", "pela",
    "pelos", "pelas", "sobre", "entre", "com", "sem", "uma", "uns", "umas",
    "que", "dos", "das", "nos", "nas", "foi", "sao", "são", "esta", "está",
    "texto", "artigo", "estudo", "livro", "pesquisa", "principal", "principais",
    "utilizada", "utilizado", "analisado", "analisada", "reconhece",
})

_CHAPTER_WORD_RE = re.compile(
    r"^(?:cap[íi]tulo|unidade|parte|se[çc][ãa]o|m[óo]dulo)\s+"
    r"(?:\d+|[IVXLCDM]+)\b[\s:.\u2013\u2014-]*(.{0,110})$",
    re.I,
)
_NUMBERED_HEADING_RE = re.compile(
    r"^(\d{1,2}(?:\.\d{1,2})?)\s*[.\-\)]\s+([A-ZÁÉÍÓÚÂÊÔÃÕÇ][^\n]{3,95})$"
)
_TOC_DOTLINE_RE = re.compile(r".{3,80}[.\u2026·\s]{3,}\s*\d{1,4}\s*$")
_TOC_HEADER_RE = re.compile(r"\b(?:sum[áa]rio|contents|table of contents|[íi]ndice)\b", re.I)
_PRINTED_PAGE_TOP_RE = re.compile(r"^(?:p(?:[áa]g\.?)?\s*)?(\d{1,4})$", re.I)

_TABULAR_SCHEMA = {
    "type": "object",
    "required": ["answers"],
    "properties": {
        "answers": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["question", "answer"],
                "properties": {
                    "question": {"type": "string"},
                    "answer": {"type": "string"},
                    "page": {"type": ["integer", "null"]},
                    "quote": {"type": ["string", "null"]},
                },
            },
        }
    },
}


def _clean_line(line: str) -> str:
    return re.sub(r"\s+", " ", (line or "").strip())


def _is_toc_page(text: str) -> bool:
    lines = [_clean_line(ln) for ln in (text or "").splitlines() if ln.strip()]
    if not lines:
        return False
    dotted = sum(1 for ln in lines if _TOC_DOTLINE_RE.match(ln))
    has_toc_title = any(_TOC_HEADER_RE.search(ln) for ln in lines[:5])
    return dotted >= 4 or (has_toc_title and dotted >= 2)


def _detect_printed_page_number(page_text: str) -> int | None:
    lines = [_clean_line(ln) for ln in (page_text or "").splitlines() if ln.strip()]
    if not lines:
        return None
    for candidate in (lines[0], lines[-1]):
        m = _PRINTED_PAGE_TOP_RE.match(candidate)
        if m:
            val = int(m.group(1))
            if 1 <= val <= 3000:
                return val
    return None


def _excerpt_preview(text: str, limit: int = 160) -> str:
    cleaned = _clean_line(text)
    if len(cleaned) <= limit:
        return cleaned
    return cleaned[:limit].rstrip() + "…"


def _heading_from_page(page_text: str) -> tuple[str, str] | None:
    """Detect a clear chapter/section heading near the top of a page."""
    if not page_text or _is_toc_page(page_text):
        return None
    lines = [_clean_line(ln) for ln in page_text.splitlines() if ln.strip()]
    for ln in lines[:6]:
        if len(ln) > 120:
            continue
        if _PRINTED_PAGE_TOP_RE.match(ln):
            continue
        m_kw = _CHAPTER_WORD_RE.match(ln)
        if m_kw:
            suffix = _clean_line(m_kw.group(1))
            prefix = ln[: len(ln) - len(m_kw.group(1))].strip(" :.-\u2013\u2014")
            title = f"{prefix}: {suffix}" if suffix else prefix
            return prefix, title
        m_num = _NUMBERED_HEADING_RE.match(ln)
        if m_num:
            num, heading = m_num.group(1), _clean_line(m_num.group(2))
            if not re.search(r"[.;,]$", heading) and len(heading.split()) <= 14:
                label = f"Seção {num}" if "." in num else f"Capítulo {num}"
                return label, f"{num}. {heading}"
    return None


def _toc_entries(pages: list[str]) -> list[tuple[str, int]]:
    entries: list[tuple[str, int]] = []
    for p in pages[:15]:
        if not _is_toc_page(p):
            continue
        for raw in p.splitlines():
            ln = _clean_line(raw)
            m = re.match(r"^(.{4,90}?)[.\u2026·\s]{2,}(\d{1,4})$", ln)
            if m:
                heading = re.sub(r"[.\u2026·]+$", "", m.group(1)).strip()
                page_no = int(m.group(2))
                if 1 <= page_no <= len(pages) and not _TOC_HEADER_RE.search(heading):
                    entries.append((heading, page_no))
    deduped: list[tuple[str, int]] = []
    seen_pages: set[int] = set()
    for heading, page_no in entries:
        if page_no not in seen_pages:
            seen_pages.add(page_no)
            deduped.append((heading, page_no))
    return sorted(deduped, key=lambda x: x[1])


def extract_book_map(pages: list[str], title: str = "", block_size: int = 25) -> dict[str, Any]:
    """Build a navigable chapter/section map of a PDF (adapted from teacher-ai-app/bookMap.ts)."""
    total = len(pages)
    if total == 0:
        return {"title": title, "total_pages": 0, "has_chapters": False, "parts": []}

    detected: list[tuple[int, str, str]] = []
    for idx, text in enumerate(pages, start=1):
        hit = _heading_from_page(text)
        if hit:
            label, full_title = hit
            detected.append((idx, label, full_title))

    if len(detected) < 2:
        toc = _toc_entries(pages)
        if len(toc) >= 2:
            detected = [(p_no, f"Parte {i + 1}", hd) for i, (hd, p_no) in enumerate(toc)]

    parts: list[dict[str, Any]] = []
    has_chapters = len(detected) >= 2
    if has_chapters:
        for i, (start_p, label, full_title) in enumerate(detected):
            end_p = detected[i + 1][0] - 1 if i + 1 < len(detected) else total
            end_p = max(start_p, end_p)
            printed_p = _detect_printed_page_number(pages[start_p - 1])
            parts.append({
                "index": i + 1,
                "label": label,
                "title": full_title,
                "start_page": start_p,
                "end_page": end_p,
                "page_count": end_p - start_p + 1,
                "printed_start_page": printed_p,
                "excerpt_preview": _excerpt_preview(pages[start_p - 1]),
            })
    else:
        step = max(5, block_size)
        if total <= 12:
            step = total
        elif total <= 60:
            step = 15
        block_idx = 1
        for start_p in range(1, total + 1, step):
            end_p = min(total, start_p + step - 1)
            printed_p = _detect_printed_page_number(pages[start_p - 1])
            parts.append({
                "index": block_idx,
                "label": f"Páginas {start_p}\u2013{end_p}",
                "title": f"Bloco {block_idx} (pp. {start_p}\u2013{end_p})",
                "start_page": start_p,
                "end_page": end_p,
                "page_count": end_p - start_p + 1,
                "printed_start_page": printed_p,
                "excerpt_preview": _excerpt_preview(pages[start_p - 1]),
            })
            block_idx += 1

    return {
        "title": title,
        "total_pages": total,
        "has_chapters": has_chapters,
        "parts": parts,
    }


_DOMAIN_SYNONYMS: dict[str, tuple[str, ...]] = {
    "problema": ("investiga", "objetiv", "propoe", "questao", "hipotese", "explica", "busca"),
    "objetivo": ("investiga", "objetiva", "finalidade", "proposito", "analisa"),
    "metodologia": ("metodo", "procedimento", "delineamento", "entrevista", "questionario", "experimento", "regressao"),
    "abordagem": ("qualitativ", "quantitativ", "misto", "estudo de caso", "etnograf"),
    "amostra": ("participante", "estudante", "aluno", "corpus", "sujeito", "coleta", "n="),
    "resultados": ("achado", "evidencia", "demonstra", "indica", "observou", "verificou", "conclui"),
    "limitacoes": ("limite", "limitacao", "ressalva", "entretanto", "contudo", "vies", "futuros"),
    "lacunas": ("lacuna", "ausencia", "poucos estudos", "carece", "insuficiente"),
}


def _keywords(question: str) -> list[str]:
    norm, _ = normalize_with_map(question)
    base = [w for w in re.findall(r"[a-z0-9]{3,}", norm) if w not in _STOPWORDS_PT]
    expanded = list(base)
    for w in base:
        for key, syns in _DOMAIN_SYNONYMS.items():
            if key in w or w in key:
                for s in syns:
                    if s not in expanded:
                        expanded.append(s)
    return expanded[:18]


def _best_sentence_match(pages: list[str], keywords: list[str], claims: list[dict]) -> tuple[str, int, str] | None:
    """Deterministic fallback: score verified claims first, then PDF sentences by question keywords."""
    if not keywords:
        return None
    best_claim: tuple[int, dict] | None = None
    for c in claims:
        blob, _ = normalize_with_map(f"{c.get('statement', '')} {c.get('quote', '')}")
        score = sum(1 for kw in keywords if kw in blob)
        if score > 0 and (best_claim is None or score > best_claim[0]):
            best_claim = (score, c)
    if best_claim:
        c = best_claim[1]
        quote = str(c.get("quote") or "").strip()
        page_no = int(c.get("page_no") or 1)
        if pages:
            res = verify_quote(quote, pages, expected_page=page_no, whole_word=True)
            if res.found and res.page:
                return str(c.get("statement") or quote), res.page, quote
        elif quote:
            return str(c.get("statement") or quote), page_no, quote

    best_sent: tuple[int, int, str] | None = None
    skip_front = len(pages) > 3
    for p_idx, page_text in enumerate(pages, start=1):
        if skip_front and is_front_matter_page(page_text):
            continue
        for sent in re.split(r"(?<=[.!?])\s+|\n{2,}", page_text):
            cleaned = _clean_line(sent)
            if len(cleaned) < 28 or len(cleaned) > 450:
                continue
            norm_s, _ = normalize_with_map(cleaned)
            score = sum(1 for kw in keywords if kw in norm_s)
            if score > 0 and (best_sent is None or score > best_sent[0]):
                best_sent = (score, p_idx, cleaned)
    if best_sent:
        _, page_no, sent_text = best_sent
        res = verify_quote(sent_text, pages, expected_page=page_no, whole_word=True)
        if res.found and res.page:
            return sent_text, res.page, sent_text
    return None


def _build_doc_excerpt(pages: list[str], max_chars: int = 24000) -> str:
    indices = select_substantive_page_indices(pages, max_pages=18)
    blocks: list[str] = []
    used = 0
    for idx in indices:
        block = f"[Página {idx + 1}]\n{(pages[idx] or '').strip()}"
        if used + len(block) > max_chars and blocks:
            break
        blocks.append(block[: max_chars - used])
        used += len(block)
    return "\n\n".join(blocks)


def _question_match(candidate: str, expected_questions: list[str]) -> str | None:
    cand_norm, _ = normalize_with_map(candidate)
    for q in expected_questions:
        qn, _ = normalize_with_map(q)
        if cand_norm == qn:
            return q
    for q in expected_questions:
        qn, _ = normalize_with_map(q)
        if qn and (qn in cand_norm or cand_norm in qn):
            return q
    return None


def _verify_llm_cell(question: str, raw_cell: dict[str, Any], pages: list[str]) -> dict[str, Any]:
    answer = _clean_line(str(raw_cell.get("answer") or ""))
    quote = _clean_line(str(raw_cell.get("quote") or ""))
    raw_page = raw_cell.get("page")
    try:
        page_num = int(raw_page) if raw_page is not None else None
    except (TypeError, ValueError):
        page_num = None

    if not answer or answer.casefold() in {"nao_consta", "não consta", "n/a", "nao informado", "não informado"}:
        return {
            "question": question,
            "answer": "Não consta no texto.",
            "status": "not_found",
            "verified": False,
            "page": None,
            "quote": "",
            "method": None,
            "reason": "Informação não localizada nas páginas analisadas.",
        }

    if quote and pages:
        res = verify_quote(quote, pages, expected_page=page_num, whole_word=True)
        if res.found and res.page is not None:
            literal = pages[res.page - 1][res.start : res.end] if (res.start is not None and res.end is not None) else quote
            return {
                "question": question,
                "answer": answer,
                "status": "verified",
                "verified": True,
                "page": res.page,
                "quote": _clean_line(literal),
                "method": res.method,
                "reason": None,
            }

    return {
        "question": question,
        "answer": answer,
        "status": "unverified",
        "verified": False,
        "page": page_num,
        "quote": quote,
        "method": "none",
        "reason": "Trecho literal não encontrado no PDF — requer conferência manual.",
    }


def _review_document_with_llm(doc: dict[str, Any], questions: list[str], client: Any) -> list[dict[str, Any]] | None:
    pages: list[str] = doc.get("pages") or []
    excerpt = _build_doc_excerpt(pages)
    if not excerpt.strip():
        return None
    q_list = "\n".join(f"{i + 1}. {q}" for i, q in enumerate(questions))
    system = (
        "Você realiza revisão sistemática rigorosa de um documento acadêmico.\n"
        "Responda SOMENTE em JSON válido no formato:\n"
        '{"answers": [{"question": str, "answer": str, "page": int | null, "quote": str}]}\n'
        "Regras obrigatórias:\n"
        "- Responda cada pergunta exatamente com o mesmo texto em `question`.\n"
        "- `quote` deve ser uma cópia LITERAL (mínimo 20 caracteres, sem elipses '...') retirada da página indicada em `[Página N]`.\n"
        "- Se o texto não responder à pergunta, use `answer`: \"nao_consta\", `page`: null, `quote`: \"\".\n"
        "- Nunca invente citação nem extrapole fora do texto."
    )
    user = (
        f"Documento: {doc.get('title') or 'Sem título'}\n\n"
        f"Perguntas de revisão:\n{q_list}\n\n"
        f"Trechos do documento:\n{excerpt}"
    )
    fast_model = getattr(client, "fast_model", None)
    try:
        data = call_json(
            client,
            system,
            user,
            _TABULAR_SCHEMA,
            temperature=0.05,
            operation="tabular_review",
            model_override=fast_model,
        )
    except (LLMUnavailable, ValidationError, RuntimeError):
        return None

    raw_answers = data.get("answers") if isinstance(data, dict) else None
    if not isinstance(raw_answers, list):
        return None

    by_question: dict[str, dict[str, Any]] = {}
    for item in raw_answers:
        if not isinstance(item, dict):
            continue
        matched = _question_match(str(item.get("question") or ""), questions)
        if matched and matched not in by_question:
            by_question[matched] = item

    cells: list[dict[str, Any]] = []
    for idx, q in enumerate(questions):
        raw_cell = by_question.get(q)
        if raw_cell is None and idx < len(raw_answers) and isinstance(raw_answers[idx], dict):
            raw_cell = raw_answers[idx]
        if raw_cell is None:
            cells.append(_verify_llm_cell(q, {"answer": "nao_consta"}, pages))
        else:
            cells.append(_verify_llm_cell(q, raw_cell, pages))
    return cells


def _review_document_deterministic(doc: dict[str, Any], questions: list[str]) -> list[dict[str, Any]]:
    pages: list[str] = doc.get("pages") or []
    claims: list[dict] = doc.get("claims") or []
    cells: list[dict[str, Any]] = []
    for q in questions:
        hit = _best_sentence_match(pages, _keywords(q), claims)
        if hit:
            answer, page_no, quote = hit
            cells.append({
                "question": q,
                "answer": answer,
                "status": "unverified",
                "verified": False,
                "page": page_no,
                "quote": quote,
                "method": "keyword_hint",
                "reason": "Trecho localizado apenas por palavras-chave sem análise semântica da IA — confirme se responde à pergunta.",
            })
        else:
            cells.append({
                "question": q,
                "answer": "Não consta no recorte analisado.",
                "status": "not_found",
                "verified": False,
                "page": None,
                "quote": "",
                "method": None,
                "reason": "Nenhum trecho correspondente localizado sem IA.",
            })
    return cells


def tabular_review_to_csv(questions: list[str], rows: list[dict[str, Any]]) -> str:
    buf = io.StringIO()
    writer = csv.writer(buf)
    header = ["Documento", "Autores", "Ano"]
    for q in questions:
        header.extend([q, "Status", "Página", "Citação literal"])
    writer.writerow(header)
    for row in rows:
        authors = "; ".join(row.get("authors") or [])
        line = [row.get("title") or "Documento", authors, str(row.get("year") or "")]
        for cell in row.get("cells") or []:
            line.extend([
                cell.get("answer") or "",
                cell.get("status") or "",
                str(cell.get("page") or ""),
                cell.get("quote") or "",
            ])
        writer.writerow(line)
    return "\ufeff" + buf.getvalue()


def run_tabular_review(
    documents: list[dict[str, Any]],
    questions: list[str] | None = None,
    client: Any = None,
    max_docs: int = 12,
) -> dict[str, Any]:
    """Run literature review matrix across documents and deterministically verify every cell quote."""
    cleaned_questions = [_clean_line(q) for q in (questions or DEFAULT_REVIEW_QUESTIONS) if _clean_line(q)][:8]
    if not cleaned_questions:
        cleaned_questions = list(DEFAULT_REVIEW_QUESTIONS)

    eligible_docs = [
        d for d in documents
        if (d.get("pages") and any((p or "").strip() for p in d["pages"])) or d.get("claims")
    ][:max(1, max_docs)]

    llm_active = client is not None and getattr(client, "available", True)
    used_llm = False
    model_used: str | None = None
    rows: list[dict[str, Any]] = []

    for doc in eligible_docs:
        pages = doc.get("pages") or []
        cells = None
        if llm_active and pages:
            cells = _review_document_with_llm(doc, cleaned_questions, client)
            if cells is not None:
                used_llm = True
                model_used = str(
                    getattr(client, "last_model_used", None)
                    or getattr(client, "fast_model", None)
                    or getattr(client, "model", None)
                    or "llm"
                )
        if cells is None:
            cells = _review_document_deterministic(doc, cleaned_questions)

        rows.append({
            "document_id": doc["id"],
            "title": doc.get("title") or "Documento sem título",
            "authors": doc.get("authors") or [],
            "year": doc.get("year"),
            "has_pdf": bool(pages),
            "cells": cells,
        })

    all_cells = [c for r in rows for c in r["cells"]]
    verified_count = sum(1 for c in all_cells if c["status"] == "verified")
    unverified_count = sum(1 for c in all_cells if c["status"] == "unverified")
    not_found_count = sum(1 for c in all_cells if c["status"] == "not_found")
    mode = "llm_verified" if used_llm else "deterministic"

    return {
        "questions": cleaned_questions,
        "rows": rows,
        "summary": {
            "documents_evaluated": len(rows),
            "total_cells": len(all_cells),
            "verified_count": verified_count,
            "unverified_count": unverified_count,
            "not_found_count": not_found_count,
            "mode": mode,
            "model": model_used or "deterministic_pin_cite_v1",
        },
        "csv": tabular_review_to_csv(cleaned_questions, rows),
    }
