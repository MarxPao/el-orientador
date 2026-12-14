"""Federated search across open academic repositories (T7.1):
OpenAlex (global), SciELO (Latin America), and CAPES/BDTD (Brazilian theses & dissertations).

Pure code, no LLM (AGENTS.md rule 3).
"""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import io
import json
import os
import re
import urllib.error
import urllib.parse
import urllib.request
from typing import Callable

from .metadata import FetchJson, LookupFailed, NotFound, http_fetch_json

MAX_SEARCH_LIMIT = 25
DEFAULT_SEARCH_LIMIT = 10
MAX_PDF_BYTES = 50 * 1024 * 1024  # 50 MB safety ceiling
OPENALEX_SELECT = (
    "id,doi,title,display_name,publication_year,authorships,"
    "primary_location,open_access,cited_by_count,abstract_inverted_index,is_retracted"
)


def _reconstruct_abstract(inverted_index: dict | None, max_chars: int = 400) -> str | None:
    """Reconstruct plain abstract text from OpenAlex abstract_inverted_index."""
    if not inverted_index or not isinstance(inverted_index, dict):
        return None
    try:
        word_positions: list[tuple[int, str]] = []
        for word, positions in inverted_index.items():
            for pos in positions:
                word_positions.append((pos, word))
        word_positions.sort(key=lambda x: x[0])
        full = " ".join(w for _, w in word_positions)
        if len(full) > max_chars:
            return full[:max_chars].rstrip() + "..."
        return full
    except Exception:
        return None


def _format_authors(authorships: list[dict] | None) -> list[str]:
    if not authorships:
        return []
    names = []
    for a in authorships:
        author = a.get("author") or {}
        name = author.get("display_name")
        if name:
            names.append(name)
    return names


def _clean_doi(raw: str | None) -> str | None:
    if not raw:
        return None
    cleaned = re.sub(r"^(https?://)?(dx\.)?doi\.org/", "", str(raw), flags=re.IGNORECASE).strip().lower()
    return cleaned or None


def _format_openalex_work(w: dict, source_label: str = "openalex", index: int = 0) -> dict:
    prim_loc = w.get("primary_location") or {}
    src = prim_loc.get("source") or {}
    venue = src.get("display_name")
    oa = w.get("open_access") or {}
    is_oa = bool(oa.get("is_oa") or prim_loc.get("is_oa"))
    pdf_url = oa.get("oa_url") or prim_loc.get("pdf_url")
    doi = _clean_doi(w.get("doi"))

    return {
        "id": w.get("id") or f"{source_label}-{doi or index}",
        "source": source_label,
        "title": w.get("title") or w.get("display_name") or "Sem título",
        "authors": _format_authors(w.get("authorships")),
        "year": w.get("publication_year"),
        "venue": venue,
        "doi": doi,
        "abstract": _reconstruct_abstract(w.get("abstract_inverted_index")),
        "citation_count": int(w.get("cited_by_count") or 0),
        "influential_citation_count": 0,
        "is_open_access": is_oa,
        "pdf_url": pdf_url if (pdf_url and str(pdf_url).startswith("http")) else None,
        "landing_page_url": prim_loc.get("landing_page_url") or (f"https://doi.org/{doi}" if doi else None),
        "retracted": bool(w.get("is_retracted")),
    }


def search_openalex(
    query: str,
    limit: int = DEFAULT_SEARCH_LIMIT,
    oa_only: bool = False,
    extra_filter: str | None = None,
    source_label: str = "openalex",
    fetch: FetchJson = http_fetch_json,
) -> dict:
    """Query OpenAlex works API with optional filters."""
    limit = min(max(1, limit), MAX_SEARCH_LIMIT)
    q = urllib.parse.quote(query.strip())

    filters = []
    if oa_only:
        filters.append("is_oa:true")
    if extra_filter:
        filters.append(extra_filter)

    filter_param = f"&filter={','.join(filters)}" if filters else ""
    url = (
        f"https://api.openalex.org/works?search={q}{filter_param}&per-page={limit}"
        f"&select={OPENALEX_SELECT}"
    )

    try:
        data = fetch(url)
    except Exception as exc:
        return {
            "source": source_label,
            "query": query,
            "total": 0,
            "results": [],
            "status": "failed",
            "error": str(exc),
        }

    meta = data.get("meta") or {}
    total = int(meta.get("count", 0))
    raw_results = data.get("results") or []
    formatted = [_format_openalex_work(w, source_label=source_label, index=idx) for idx, w in enumerate(raw_results)]

    return {
        "source": source_label,
        "query": query,
        "total": total,
        "results": formatted,
        "status": "ok",
    }


def search_scielo(
    query: str,
    limit: int = DEFAULT_SEARCH_LIMIT,
    fetch: FetchJson = http_fetch_json,
) -> dict:
    """Search SciELO articles via CrossRef with prefix 10.1590 (SciELO exclusive DOI prefix)."""
    limit = min(max(1, limit), MAX_SEARCH_LIMIT)
    q = urllib.parse.quote(query.strip())
    url = f"https://api.crossref.org/works?query={q}&filter=prefix:10.1590&rows={limit}"

    try:
        data = fetch(url)
    except Exception:
        # Fallback to OpenAlex scielo search
        return search_openalex(
            query,
            limit=limit,
            extra_filter="primary_location.source.display_name.search:scielo",
            source_label="scielo",
            fetch=fetch,
        )

    msg = data.get("message") or {}
    total = int(msg.get("total-results", 0))
    items = msg.get("items") or []

    results = []
    for item in items:
        doi = (item.get("DOI") or "").lower().strip()
        authors = []
        for a in item.get("author", []):
            name = " ".join(p for p in (a.get("given"), a.get("family")) if p) or a.get("name")
            if name:
                authors.append(name)
        parts = (item.get("issued") or {}).get("date-parts") or [[None]]
        year = parts[0][0] if parts and parts[0] else None
        venue = (item.get("container-title") or [None])[0]

        link_list = item.get("link") or []
        pdf_url = None
        for l in link_list:
            if "pdf" in (l.get("content-type") or "").lower():
                pdf_url = l.get("URL")
                break
        if not pdf_url and doi:
            pdf_url = f"https://doi.org/{doi}"

        abstract = item.get("abstract") or None
        if abstract:
            abstract = re.sub(r"<[^>]+>", "", str(abstract)).strip()

        results.append({
            "id": f"scielo-{doi or len(results)}",
            "source": "scielo",
            "title": (item.get("title") or ["Sem título"])[0],
            "authors": authors,
            "year": year,
            "venue": venue or "SciELO",
            "doi": doi,
            "abstract": abstract,
            "citation_count": int(item.get("is-referenced-by-count") or 0),
            "is_open_access": True,
            "pdf_url": pdf_url,
            "landing_page_url": f"https://doi.org/{doi}" if doi else None,
        })

    return {
        "source": "scielo",
        "query": query,
        "total": total,
        "results": results,
        "status": "ok",
    }


def search_bdtd(
    query: str,
    limit: int = DEFAULT_SEARCH_LIMIT,
    fetch: FetchJson = http_fetch_json,
) -> dict:
    """Search Brazilian Dissertations and Theses (CAPES/BDTD)."""
    return search_openalex(
        query=query,
        limit=limit,
        extra_filter="type:dissertation,institutions.country_code:BR",
        source_label="bdtd",
        fetch=fetch,
    )


def _format_s2_paper(p: dict, index: int = 0) -> dict:
    ext = p.get("externalIds") or {}
    doi = _clean_doi(ext.get("DOI"))
    oa_pdf = p.get("openAccessPdf") or {}
    pdf_url = oa_pdf.get("url")
    authors = [a.get("name") for a in (p.get("authors") or []) if a.get("name")]
    return {
        "id": p.get("paperId") or f"s2-{doi or index}",
        "source": "semantic_scholar",
        "title": p.get("title") or "Sem título",
        "authors": authors,
        "year": p.get("year"),
        "venue": p.get("venue") or None,
        "doi": doi,
        "abstract": p.get("abstract") or None,
        "citation_count": int(p.get("citationCount") or 0),
        "influential_citation_count": int(p.get("influentialCitationCount") or 0),
        "is_open_access": bool(p.get("isOpenAccess") or pdf_url),
        "pdf_url": pdf_url if (pdf_url and str(pdf_url).startswith("http")) else None,
        "landing_page_url": p.get("url") or (f"https://doi.org/{doi}" if doi else None),
        "retracted": False,
    }


def search_semantic_scholar(
    query: str,
    limit: int = DEFAULT_SEARCH_LIMIT,
    oa_only: bool = False,
    fetch: FetchJson = http_fetch_json,
) -> dict:
    """Query Semantic Scholar Graph API v1 without LLM."""
    limit = min(max(1, limit), MAX_SEARCH_LIMIT)
    q = urllib.parse.quote(query.strip())
    fields = (
        "paperId,title,authors,year,venue,externalIds,abstract,"
        "citationCount,influentialCitationCount,isOpenAccess,openAccessPdf,url"
    )
    oa_param = "&openAccessPdf" if oa_only else ""
    url = f"https://api.semanticscholar.org/graph/v1/paper/search?query={q}&limit={limit}&fields={fields}{oa_param}"

    try:
        data = fetch(url)
    except Exception as exc:
        return {
            "source": "semantic_scholar",
            "query": query,
            "total": 0,
            "results": [],
            "status": "failed",
            "error": str(exc),
        }

    raw_items = data.get("data") or []
    formatted = [_format_s2_paper(p, index=idx) for idx, p in enumerate(raw_items)]
    return {
        "source": "semantic_scholar",
        "query": query,
        "total": int(data.get("total") or len(formatted)),
        "results": formatted,
        "status": "ok",
    }


def resolve_unpaywall_pdf(
    doi: str,
    fetch: FetchJson = http_fetch_json,
    email: str | None = None,
) -> str | None:
    """Resolve an open-access PDF URL via Unpaywall for a DOI."""
    clean_doi = _clean_doi(doi)
    if not clean_doi:
        return None
    contact = email or os.environ.get("UNPAYWALL_EMAIL") or "orientador@example.org"
    url = f"https://api.unpaywall.org/v2/{urllib.parse.quote(clean_doi, safe='')}?email={urllib.parse.quote(contact)}"
    try:
        data = fetch(url)
    except Exception:
        return None
    if not isinstance(data, dict):
        return None
    best = data.get("best_oa_location") or {}
    if isinstance(best, dict):
        pdf = best.get("url_for_pdf")
        if pdf and str(pdf).startswith("http"):
            return str(pdf)
    for loc in data.get("oa_locations") or []:
        if isinstance(loc, dict):
            pdf = loc.get("url_for_pdf")
            if pdf and str(pdf).startswith("http"):
                return str(pdf)
    return None


def _pick_richer(existing: dict, candidate: dict) -> dict:
    existing_score = (1 if existing.get("pdf_url") else 0, int(existing.get("citation_count") or 0))
    cand_score = (1 if candidate.get("pdf_url") else 0, int(candidate.get("citation_count") or 0))
    return candidate if cand_score > existing_score else existing


def federated_search(
    query: str,
    source: str = "all",
    oa_only: bool = False,
    limit: int = DEFAULT_SEARCH_LIMIT,
    fetch: FetchJson = http_fetch_json,
) -> dict:
    """Federated search across configured open repositories in parallel."""
    source = (source or "all").lower().strip()
    if source == "scielo":
        return search_scielo(query, limit=limit, fetch=fetch)
    if source == "bdtd":
        return search_bdtd(query, limit=limit, fetch=fetch)
    if source == "openalex":
        return search_openalex(query, limit=limit, oa_only=oa_only, source_label="openalex", fetch=fetch)
    if source == "semantic_scholar":
        return search_semantic_scholar(query, limit=limit, oa_only=oa_only, fetch=fetch)

    with ThreadPoolExecutor(max_workers=4) as pool:
        f_scielo = pool.submit(search_scielo, query, min(limit, 5), fetch)
        f_bdtd = pool.submit(search_bdtd, query, min(limit, 5), fetch)
        f_openalex = pool.submit(search_openalex, query, min(limit, 8), oa_only, None, "openalex", fetch)
        f_s2 = pool.submit(search_semantic_scholar, query, min(limit, 8), oa_only, fetch)
        scielo_res = f_scielo.result()
        bdtd_res = f_bdtd.result()
        openalex_res = f_openalex.result()
        s2_res = f_s2.result()

    by_doi: dict[str, dict] = {}
    by_title: dict[str, dict] = {}
    ordered_keys: list[tuple[str, str]] = []

    raw_pool = (
        scielo_res.get("results", [])
        + bdtd_res.get("results", [])
        + openalex_res.get("results", [])
        + s2_res.get("results", [])
    )

    for r in raw_pool:
        d = _clean_doi(r.get("doi"))
        title_key = re.sub(r"\W+", " ", (r.get("title") or "").casefold()).strip()
        if d:
            if d in by_doi:
                by_doi[d] = _pick_richer(by_doi[d], r)
            else:
                by_doi[d] = r
                ordered_keys.append(("doi", d))
        elif title_key:
            if title_key in by_title:
                by_title[title_key] = _pick_richer(by_title[title_key], r)
            else:
                by_title[title_key] = r
                ordered_keys.append(("title", title_key))

    combined: list[dict] = []
    seen_titles: set[str] = set()
    for kind, key in ordered_keys:
        item = by_doi[key] if kind == "doi" else by_title[key]
        t_norm = re.sub(r"\W+", " ", (item.get("title") or "").casefold()).strip()
        if t_norm and t_norm in seen_titles:
            continue
        if t_norm:
            seen_titles.add(t_norm)
        combined.append(item)
        if len(combined) >= limit:
            break

    total = (
        (scielo_res.get("total") or 0)
        + (openalex_res.get("total") or 0)
        + (bdtd_res.get("total") or 0)
        + (s2_res.get("total") or 0)
    )
    return {
        "source": "all",
        "query": query,
        "total": total,
        "results": combined,
        "status": "ok",
        "sources_searched": ["scielo", "bdtd", "openalex", "semantic_scholar"],
    }


def snowball_by_doi(
    doi: str,
    direction: str = "both",
    limit: int = 8,
    fetch: FetchJson = http_fetch_json,
) -> dict:
    """Backward (references) and forward (citations) citation snowballing from a seed DOI."""
    clean_doi = _clean_doi(doi)
    limit = min(max(1, limit), 20)
    if not clean_doi:
        return {"seed": None, "references": [], "citations": [], "direction": direction, "status": "not_found"}

    seed: dict | None = None
    references: list[dict] = []
    citations: list[dict] = []

    seed_url = (
        f"https://api.openalex.org/works/https://doi.org/{urllib.parse.quote(clean_doi, safe='/')}"
        f"?select={OPENALEX_SELECT},referenced_works"
    )
    oa_seed = None
    try:
        oa_seed = fetch(seed_url)
    except Exception:
        oa_seed = None

    if isinstance(oa_seed, dict) and oa_seed.get("id"):
        seed = _format_openalex_work(oa_seed, source_label="openalex", index=0)
        oa_id = str(oa_seed["id"]).split("/")[-1]

        if direction in ("both", "references"):
            ref_ids = [
                str(rid).split("/")[-1]
                for rid in (oa_seed.get("referenced_works") or [])
                if rid
            ][:limit]
            if ref_ids:
                ref_url = (
                    f"https://api.openalex.org/works?filter=openalex:{'|'.join(ref_ids)}"
                    f"&sort=cited_by_count:desc&per-page={limit}&select={OPENALEX_SELECT}"
                )
                try:
                    ref_data = fetch(ref_url)
                    references = [
                        _format_openalex_work(w, source_label="openalex", index=i)
                        for i, w in enumerate(ref_data.get("results") or [])
                    ]
                except Exception:
                    references = []

        if direction in ("both", "citations"):
            cit_url = (
                f"https://api.openalex.org/works?filter=cites:{urllib.parse.quote(oa_id)}"
                f"&sort=cited_by_count:desc&per-page={limit}&select={OPENALEX_SELECT}"
            )
            try:
                cit_data = fetch(cit_url)
                citations = [
                    _format_openalex_work(w, source_label="openalex", index=i)
                    for i, w in enumerate(cit_data.get("results") or [])
                ]
            except Exception:
                citations = []

        return {
            "seed": seed,
            "references": references,
            "citations": citations,
            "direction": direction,
            "status": "ok",
        }

    # Semantic Scholar fallback when OpenAlex does not resolve the seed DOI
    s2_fields = "paperId,title,authors,year,venue,externalIds,abstract,citationCount,influentialCitationCount,isOpenAccess,openAccessPdf,url"
    s2_seed_url = f"https://api.semanticscholar.org/graph/v1/paper/DOI:{urllib.parse.quote(clean_doi, safe='')}?fields={s2_fields}"
    try:
        s2_seed = fetch(s2_seed_url)
    except Exception:
        s2_seed = None

    if not isinstance(s2_seed, dict) or not s2_seed.get("title"):
        return {"seed": None, "references": [], "citations": [], "direction": direction, "status": "not_found"}

    seed = _format_s2_paper(s2_seed, index=0)
    if direction in ("both", "references"):
        try:
            ref_s2 = fetch(
                f"https://api.semanticscholar.org/graph/v1/paper/DOI:{urllib.parse.quote(clean_doi, safe='')}/references?fields={s2_fields}&limit={limit}"
            )
            references = [
                _format_s2_paper(item["citedPaper"], index=i)
                for i, item in enumerate(ref_s2.get("data") or [])
                if isinstance(item, dict) and isinstance(item.get("citedPaper"), dict) and item["citedPaper"].get("title")
            ]
        except Exception:
            references = []

    if direction in ("both", "citations"):
        try:
            cit_s2 = fetch(
                f"https://api.semanticscholar.org/graph/v1/paper/DOI:{urllib.parse.quote(clean_doi, safe='')}/citations?fields={s2_fields}&limit={limit}"
            )
            citations = [
                _format_s2_paper(item["citingPaper"], index=i)
                for i, item in enumerate(cit_s2.get("data") or [])
                if isinstance(item, dict) and isinstance(item.get("citingPaper"), dict) and item["citingPaper"].get("title")
            ]
        except Exception:
            citations = []

    return {
        "seed": seed,
        "references": references,
        "citations": citations,
        "direction": direction,
        "status": "ok",
    }


def download_open_pdf(url: str, max_bytes: int = MAX_PDF_BYTES, timeout: int = 25) -> bytes:
    """Download an open-access PDF directly from its public repository URL with security checks."""
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "ElOrientador/0.1 (Academic Open Access Client)",
            "Accept": "application/pdf,application/octet-stream,*/*",
        },
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        data = resp.read(max_bytes + 1)
        if len(data) > max_bytes:
            raise ValueError("Arquivo excede o tamanho máximo permitido de 50 MB.")

        if not data.startswith(b"%PDF-"):
            if b"<html" in data[:500].lower() or b"<!doctype html" in data[:500].lower():
                raise ValueError("O repositório retornou página HTML ao invés do PDF direto.")
            raise ValueError("O arquivo baixado não é um documento PDF válido.")

        return data
