"""Generic AI + Web Search Assistant router (`/assistant/chat`).

Provides an always-available research chat that queries the live web and
synthesizes answers via the configured LLM (or returns raw web snippets
if no LLM key is configured).
"""
from __future__ import annotations

import html
import re
import urllib.parse
from typing import Any

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import BaseModel, Field

from ..llm_gateway import LLMUnavailable
from ._ctx import AppCtx

_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
)


class ChatMessage(BaseModel):
    role: str = Field(..., pattern="^(user|assistant)$")
    content: str = Field(..., min_length=1, max_length=6000)


class AssistantChatRequest(BaseModel):
    messages: list[ChatMessage] = Field(..., min_length=1, max_length=24)
    use_web: bool = True


class WebSource(BaseModel):
    title: str
    url: str
    snippet: str


class AssistantChatResponse(BaseModel):
    reply: str
    sources: list[WebSource] = []
    used_web: bool = False
    used_llm: bool = False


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


def _search_web(query: str, limit: int = 5) -> list[WebSource]:
    """Lightweight web search via DuckDuckGo HTML, with Wikipedia API fallback."""
    results: list[WebSource] = []
    try:
        resp = httpx.get(
            "https://html.duckduckgo.com/html/",
            params={"q": query, "kl": "br-pt"},
            headers={"User-Agent": _USER_AGENT},
            timeout=8.0,
            follow_redirects=True,
        )
        if resp.status_code == 200:
            blocks = re.findall(
                r'<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>(.*?)</a>.*?'
                r'(?:<a[^>]*class="result__snippet"[^>]*>(.*?)</a>|<div[^>]*class="result__snippet"[^>]*>(.*?)</div>)',
                resp.text,
                flags=re.DOTALL | re.IGNORECASE,
            )
            for href, raw_title, snip_a, snip_b in blocks[:limit]:
                title = _strip_tags(raw_title)
                snippet = _strip_tags(snip_a or snip_b)
                url = _unwrap_ddg_url(html.unescape(href))
                if title and url.startswith("http"):
                    results.append(WebSource(title=title, url=url, snippet=snippet))
    except Exception:
        pass

    if results:
        return results

    # Fallback: Wikipedia PT search API
    try:
        wp = httpx.get(
            "https://pt.wikipedia.org/w/api.php",
            params={
                "action": "query",
                "list": "search",
                "srsearch": query,
                "srlimit": limit,
                "format": "json",
                "utf8": 1,
            },
            headers={"User-Agent": _USER_AGENT},
            timeout=6.0,
        )
        if wp.status_code == 200:
            for item in wp.json().get("query", {}).get("search", [])[:limit]:
                title = str(item.get("title", "")).strip()
                snippet = _strip_tags(str(item.get("snippet", "")))
                if title:
                    url = "https://pt.wikipedia.org/wiki/" + urllib.parse.quote(title.replace(" ", "_"))
                    results.append(WebSource(title=title, url=url, snippet=snippet))
    except Exception:
        pass

    return results


def register_routes(app: Any, ctx: AppCtx) -> None:
    router = APIRouter(prefix="/assistant", tags=["assistant"])

    @router.post("/chat", response_model=AssistantChatResponse)
    def assistant_chat(
        body: AssistantChatRequest,
    ) -> AssistantChatResponse:
        last_user = next(
            (m.content.strip() for m in reversed(body.messages) if m.role == "user"),
            "",
        )
        if not last_user:
            raise HTTPException(status_code=400, detail="Envie uma pergunta para continuar.")

        sources: list[WebSource] = _search_web(last_user) if body.use_web else []

        history_text = "\n".join(
            f"{'Usuário' if m.role == 'user' else 'Assistente'}: {m.content.strip()}"
            for m in body.messages[-8:]
        )
        sources_block = (
            "\n".join(
                f"[{i + 1}] {s.title} ({s.url})\n    {s.snippet}"
                for i, s in enumerate(sources)
            )
            if sources
            else "Nenhum resultado web encontrado."
        )

        system = (
            "Você é um assistente de pesquisa rápido e direto em português. "
            "Responda à pergunta do usuário de forma clara, objetiva e útil, usando "
            "os resultados da web quando disponíveis (cite como [1], [2], etc.). "
            "Nunca invente estatísticas ou URLs que não estejam nos resultados."
        )
        user_prompt = (
            f"HISTÓRICO RECENTE:\n{history_text}\n\n"
            f"RESULTADOS DA WEB:\n{sources_block}\n\n"
            'Responda em JSON estrito no formato: {"reply": "sua resposta em português"}'
        )

        used_llm = False
        reply = ""
        if ctx.client is not None:
            try:
                out = ctx.client.complete_json(
                    system,
                    user_prompt,
                    {
                        "type": "object",
                        "required": ["reply"],
                        "properties": {"reply": {"type": "string"}},
                    },
                    temperature=0.3,
                )
                reply = str(out.get("reply") or "").strip()
                used_llm = bool(reply)
            except (LLMUnavailable, Exception):
                used_llm = False

        if not reply:
            if sources:
                lines = [
                    "Resultados encontrados na web (sem síntese de IA configurada):"
                ]
                for i, s in enumerate(sources, 1):
                    lines.append(f"[{i}] {s.title} — {s.snippet or s.url}")
                reply = "\n\n".join(lines)
            else:
                reply = (
                    "Não foi possível consultar a IA nem obter resultados web para essa busca agora. "
                    "Tente reformular com termos mais específicos."
                )

        return AssistantChatResponse(
            reply=reply,
            sources=sources,
            used_web=bool(sources),
            used_llm=used_llm,
        )

    app.include_router(router)
