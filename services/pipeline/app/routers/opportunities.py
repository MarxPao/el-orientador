"""Opportunities & Editais router — /opportunities/search.

Builds targeted web queries per source tab (CAPES, CNPq, state funders,
institution), runs DuckDuckGo search, and enriches results with:
- deadline extraction via regex
- opportunity-type guess via keyword matching
"""
from __future__ import annotations

import html
import re
import urllib.parse
from datetime import date
from typing import Any, Literal

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
)

OppSource = Literal["all", "capes", "cnpq", "state_funder", "institution"]
OppType = Literal["all", "ic", "mestrado", "doutorado", "pos_doc", "monitoria", "publicacao"]

STATE_FUNDERS: dict[str, str] = {
    "fapesp": "FAPESP São Paulo",
    "faperj": "FAPERJ Rio de Janeiro",
    "fapemig": "FAPEMIG Minas Gerais",
    "fapdf": "FAPDF Distrito Federal",
    "fapesc": "FAPESC Santa Catarina",
    "fapesb": "FAPESB Bahia",
    "fapergs": "FAPERGS Rio Grande do Sul",
    "fapes": "FAPES Espírito Santo",
    "fapeam": "FAPEAM Amazonas",
    "fapema": "FAPEMA Maranhão",
}

_TYPE_TERMS: dict[str, str] = {
    "ic": "iniciação científica bolsa IC PIBIC",
    "mestrado": "mestrado dissertação",
    "doutorado": "doutorado tese",
    "pos_doc": "pós-doutorado pós-doc",
    "monitoria": "monitoria",
    "publicacao": "publicação artigo periódico",
}

_TYPE_KEYWORDS: dict[str, list[str]] = {
    "ic": ["iniciação científica", "pibic", "bolsa ic", "ic/", " ic "],
    "mestrado": ["mestrado", "dissertação"],
    "doutorado": ["doutorado", "tese de dout"],
    "pos_doc": ["pós-doutorado", "pós-doc", "pos-doc", "postdoc"],
    "monitoria": ["monitoria", "monitor "],
    "publicacao": ["artigo", "publicação", "periódico", "revista científica"],
}

_DEADLINE_PATTERNS = [
    r"(?:até|prazo[:\s]+|inscri[çc][õo]es?\s+até|encerra(?:mento)?[:\s]+|limite[:\s]+)\s*"
    r"(\d{1,2})[/\-](\d{1,2})[/\-](\d{2,4})",
    r"(\d{1,2})\s+de\s+(\w+)\s+de\s+(\d{4})",
]

_MONTH_PT: dict[str, int] = {
    "janeiro": 1, "fevereiro": 2, "março": 3, "abril": 4,
    "maio": 5, "junho": 6, "julho": 7, "agosto": 8,
    "setembro": 9, "outubro": 10, "novembro": 11, "dezembro": 12,
    "jan": 1, "fev": 2, "mar": 3, "abr": 4, "mai": 5, "jun": 6,
    "jul": 7, "ago": 8, "set": 9, "out": 10, "nov": 11, "dez": 12,
}


def _extract_deadline(text: str) -> str | None:
    lower = text.lower()
    for pat in _DEADLINE_PATTERNS:
        m = re.search(pat, lower)
        if not m:
            continue
        g = m.groups()
        if len(g) == 3:
            first, second, third = g
            if second.isdigit():
                d, mo, y = int(first), int(second), int(third)
                if y < 100:
                    y += 2000
                try:
                    return date(y, mo, d).isoformat()
                except ValueError:
                    continue
            else:
                mo_num = _MONTH_PT.get(second)
                if mo_num:
                    try:
                        return date(int(third), mo_num, int(first)).isoformat()
                    except ValueError:
                        continue
    return None


def _guess_opp_type(title: str, snippet: str) -> str | None:
    combined = (title + " " + snippet).lower()
    for opp_type, keywords in _TYPE_KEYWORDS.items():
        if any(kw in combined for kw in keywords):
            return opp_type
    return None


def _build_query(
    source: OppSource,
    opp_type: OppType,
    user_query: str,
    institution: str,
    state_funder: str,
) -> str:
    type_terms = _TYPE_TERMS.get(opp_type, "bolsa edital chamada pós-graduação") if opp_type != "all" else "bolsa edital chamada pós-graduação"
    year_terms = "2025 2026"
    base = user_query.strip() or ""

    if source == "capes":
        return f"CAPES capes.gov.br {type_terms} {base} edital chamada {year_terms}".strip()
    if source == "cnpq":
        return f"CNPq cnpq.br {type_terms} {base} bolsa chamada edital {year_terms}".strip()
    if source == "state_funder":
        funder_name = STATE_FUNDERS.get(state_funder, "fundação pesquisa estadual FAPESP FAPERJ FAPEMIG")
        return f"{funder_name} {type_terms} {base} edital bolsa {year_terms}".strip()
    if source == "institution":
        inst = institution.strip() or "universidade"
        return f"{inst} {type_terms} {base} edital bolsa monitoria {year_terms}".strip()
    # default: all
    return f"{type_terms} {base} edital bolsa chamada Brasil {year_terms}".strip()


def _strip_tags(raw: str) -> str:
    text = re.sub(r"<[^>]+>", " ", raw)
    return re.sub(r"\s+", " ", html.unescape(text)).strip()


def _unwrap_ddg_url(href: str) -> str:
    if "uddg=" in href:
        parsed = urllib.parse.urlparse(href)
        qs = urllib.parse.parse_qs(parsed.query)
        if qs.get("uddg"):
            return qs["uddg"][0]
    if href.startswith("//"):
        return "https:" + href
    return href


def _search_web(query: str, limit: int = 10) -> list[dict[str, str]]:
    results: list[dict[str, str]] = []
    try:
        resp = httpx.get(
            "https://html.duckduckgo.com/html/",
            params={"q": query, "kl": "br-pt"},
            headers={"User-Agent": _USER_AGENT},
            timeout=10.0,
            follow_redirects=True,
        )
        if resp.status_code == 200:
            blocks = re.findall(
                r'<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>(.*?)</a>.*?'
                r'(?:<a[^>]*class="result__snippet"[^>]*>(.*?)</a>'
                r'|<div[^>]*class="result__snippet"[^>]*>(.*?)</div>)',
                resp.text,
                flags=re.DOTALL | re.IGNORECASE,
            )
            for href, raw_title, snip_a, snip_b in blocks[:limit]:
                title = _strip_tags(raw_title)
                snippet = _strip_tags(snip_a or snip_b)
                url = _unwrap_ddg_url(html.unescape(href))
                if title and url.startswith("http"):
                    results.append({"title": title, "url": url, "snippet": snippet})
    except Exception:
        pass
    return results


def _source_label(source: OppSource, state_funder: str) -> str:
    if source == "capes":
        return "CAPES"
    if source == "cnpq":
        return "CNPq"
    if source == "state_funder":
        return STATE_FUNDERS.get(state_funder, "Fundação Estadual").split(" ")[0]
    if source == "institution":
        return "Instituição"
    return "Web"


class OpportunitySearchRequest(BaseModel):
    source: OppSource = "all"
    query: str = Field(default="", max_length=200)
    institution: str = Field(default="", max_length=120)
    state_funder: str = Field(default="fapesp", max_length=20)
    opp_type: OppType = "all"


class OpportunityResult(BaseModel):
    id: str
    title: str
    url: str
    snippet: str
    source_label: str
    opp_type_guess: str | None
    deadline_guess: str | None
    captured_at: str


class OpportunitySearchResponse(BaseModel):
    results: list[OpportunityResult]
    query_used: str
    total: int


def register_routes(app: Any, ctx: Any) -> None:
    router = APIRouter(prefix="/opportunities", tags=["opportunities"])

    @router.post("/search", response_model=OpportunitySearchResponse)
    def search_opportunities(body: OpportunitySearchRequest) -> OpportunitySearchResponse:
        if body.source == "institution" and not body.institution.strip() and not body.query.strip():
            raise HTTPException(
                status_code=400,
                detail="Informe o nome da sua instituição para buscar editais institucionais.",
            )

        query_used = _build_query(
            source=body.source,
            opp_type=body.opp_type,
            user_query=body.query,
            institution=body.institution,
            state_funder=body.state_funder,
        )

        raw = _search_web(query_used, limit=12)
        today = date.today().isoformat()
        label = _source_label(body.source, body.state_funder)

        results: list[OpportunityResult] = []
        for i, item in enumerate(raw):
            combined_text = item["title"] + " " + item["snippet"]
            deadline = _extract_deadline(combined_text)
            opp_type_guess = _guess_opp_type(item["title"], item["snippet"])
            results.append(
                OpportunityResult(
                    id=f"{today}-{i}-{item['url'][-20:].replace('/', '_')}",
                    title=item["title"],
                    url=item["url"],
                    snippet=item["snippet"] or "Página institucional encontrada na busca.",
                    source_label=label,
                    opp_type_guess=opp_type_guess,
                    deadline_guess=deadline,
                    captured_at=today,
                )
            )

        return OpportunitySearchResponse(
            results=results,
            query_used=query_used,
            total=len(results),
        )

    app.include_router(router)
