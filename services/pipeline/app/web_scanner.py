"""Scanner Web sob demanda + Bridge HTTP long-poll (portado do teacher-ai-app).

Regras de arquitetura e privacidade (AGENTS.md regras 1, 6, 11 / GP4):
- O PostgreSQL guarda APENAS o índice estrutural (`book_map`, `page_index` com `{i, p, h, loc}`,
  `ai_blocked`, `license_excerpt`).
- O texto das páginas lidas no navegador fica EXCLUSIVAMENTE em cache LRU em RAM
  (`CACHE_TTL_SEC = 1800`, `CACHE_MAX_PAGES = 400`), nunca gravado em disco ou banco.
- Citações de livros web passam pelo mesmo verificador determinístico (`verify_quotes.py`),
  preservando a numeração impressa (`printedPage`).
- Quando `ai_blocked=True`, qualquer solicitação marcada `for_ai=True` é recusada com
  `LicenseAiBlockedError` (permitindo apenas indexação e verificação humana).
"""
from __future__ import annotations

import math
import re
import threading
import time
import uuid
from collections import OrderedDict
from typing import Any, Protocol

from .pipeline.verify_quotes import verify_quote

CACHE_TTL_SEC = 30 * 60
CACHE_MAX_PAGES = 400
JOB_TIMEOUT_SEC = 90.0
EXT_ONLINE_WINDOW_SEC = 60.0
OFFER_TTL_SEC = 10 * 60
MAX_PAGES_PER_REQUEST = 16
MIN_EXT_REV = 1


class LicenseAiBlockedError(PermissionError):
    """A licença da fonte web proíbe explicitamente o envio do texto para modelos de IA."""


class ExtensionOfflineError(RuntimeError):
    """Extensão Chrome local do El Orientador não está conectada ao servidor."""


class WebReadError(RuntimeError):
    """Falha reportada pela extensão ao tentar ler o leitor web."""

    def __init__(self, code: str, detail: str | None = None) -> None:
        self.code = code
        self.detail = detail
        super().__init__(detail or code)


_PAGE_TAG_RE = re.compile(
    r"^(p[áa]g(ina)?\.?\s*)?\d{1,4}(\s*(/|de|of)\s*\d{1,4})?$",
    re.IGNORECASE,
)
_BARE_PAGE_NUM_RE = re.compile(r"^\d{1,4}$")
_AI_BAN_RE = re.compile(
    r"[^.\n]{0,160}"
    r"(?:may not|must not|cannot|shall not|is prohibited|n[ãa]o pode|n[ãa]o podem|é proibid[oa]|vedad[oa])"
    r"[^.\n]{0,200}"
    r"(?:large language model|\bLLMs?\b|generative AI|artificial intelligence|machine learning|"
    r"intelig[êe]ncia artificial|IA generativa|aprendizado de m[áa]quina)"
    r"[^.\n]{0,160}\.?",
    re.IGNORECASE,
)
_UNIT_TITLE_RE = re.compile(
    r"^(?:cap[íi]tulo|chapter|unidade|unit|parte|part|se[çc][ãa]o|section|"
    r"m[óo]dulo|module|tema|ap[êe]ndice|appendix)\b[^.\n]{0,100}"
    r"|^(?:[IVXLC]+|\d+(?:\.\d+)?)\s*[-–:.]?\s+[A-ZÀ-Ú][^\n]{3,90}$",
    re.IGNORECASE,
)


def page_label_of(page: dict[str, Any]) -> int:
    """Retorna o número impresso da página (`p`), ou `i + 1` como fallback."""
    printed = page.get("p")
    if isinstance(printed, int) and printed > 0:
        return printed
    return max(1, int(page.get("i", 0)) + 1)


def page_fingerprint(text: str) -> str:
    """Hash FNV-1a 32-bit base-36 do texto normalizado (paridade com `pageText.ts`)."""
    norm = re.sub(r"\s+", " ", (text or "").lower()).strip()
    h = 0x811C9DC5
    for ch in norm:
        h ^= ord(ch)
        h = (h * 0x01000193) & 0xFFFFFFFF
    if h == 0:
        return "0"
    alphabet = "0123456789abcdefghijklmnopqrstuvwxyz"
    digits: list[str] = []
    n = h
    while n:
        n, rem = divmod(n, 36)
        digits.append(alphabet[rem])
    return "".join(reversed(digits))


def _line_key(line: str) -> str:
    t = re.sub(r"\s+", " ", line.lower()).strip()
    if _PAGE_TAG_RE.match(t):
        return re.sub(r"\d+", "#", t)
    return t


def find_running_lines(pages: list[str]) -> set[str]:
    """Identifica cabeçalhos/rodapés repetitivos nas 2 primeiras e 2 últimas linhas."""
    if not pages:
        return set()
    counts: dict[str, int] = {}
    for text in pages:
        lines = [ln.strip() for ln in (text or "").splitlines() if ln.strip()]
        edge = {_line_key(ln) for ln in (lines[:2] + lines[-2:])}
        for key in edge:
            if 0 < len(key) <= 80:
                counts[key] = counts.get(key, 0) + 1
    minimum = max(3, math.ceil(len(pages) * 0.4))
    return {k for k, n in counts.items() if n >= minimum}


def clean_page_text(text: str, running: set[str] | None = None) -> str:
    """Limpa linhas de cabeçalho/rodapé e recompõe frases partidas na quebra de linha."""
    running_set = running or set()
    raw_lines = [
        re.sub(r"[ \t\u00a0]+", " ", ln).strip()
        for ln in (text or "").replace("\r", "").split("\n")
    ]
    kept: list[str] = []
    total = len(raw_lines)
    for idx, line in enumerate(raw_lines):
        if not line:
            if kept and kept[-1] != "":
                kept.append("")
            continue
        is_edge = idx < 2 or idx >= total - 2
        if is_edge and _line_key(line) in running_set:
            continue
        if is_edge and _BARE_PAGE_NUM_RE.match(line):
            continue
        kept.append(line)

    joined: list[str] = []
    for line in kept:
        prev = joined[-1] if joined else ""
        if (
            prev
            and line
            and re.search(r"[a-zà-ú,;]$", prev)
            and re.match(r"^[a-zà-ú(]", line)
        ):
            joined[-1] = f"{prev} {line}"
        else:
            joined.append(line)

    out = "\n".join(joined)
    out = re.sub(r"\n{3,}", "\n\n", out)
    return out.strip()


def detect_license_ai_block(text: str) -> tuple[bool, str | None]:
    """Detecta cláusula de licença que proíbe uso do texto por IA/LLMs."""
    norm = re.sub(r"\s+", " ", text or "").strip()
    m = _AI_BAN_RE.search(norm)
    if not m:
        return False, None
    return True, m.group(0).strip()[:400]


def _normalize_url_key(url: str | None) -> str:
    if not url:
        return ""
    return url.split("#", 1)[0].rstrip("/")


def build_book_map(
    pages: list[dict[str, Any]],
    toc: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Constrói o sumário estrutural (`book_map`) a partir do TOC do leitor ou de títulos."""
    ordered = sorted(pages, key=lambda p: int(p.get("i", 0)))
    loc_to_page = {
        _normalize_url_key(p.get("loc")): p for p in ordered if p.get("loc")
    }

    parts: list[dict[str, Any]] = []
    if toc:
        for idx, item in enumerate(toc):
            title = str(item.get("title") or "").strip()
            if not title:
                continue
            loc = _normalize_url_key(item.get("url"))
            matched = loc_to_page.get(loc)
            entry: dict[str, Any] = {
                "id": f"part_{idx + 1}",
                "title": title[:160],
                "url": item.get("url"),
            }
            if matched is not None:
                entry["start_i"] = int(matched.get("i", 0))
                entry["printed_start"] = page_label_of(matched)
            parts.append(entry)

        # Preenche end_i / printed_end quando há start_i ordenados
        positioned = [p for p in parts if "start_i" in p]
        positioned.sort(key=lambda p: p["start_i"])
        last_i = int(ordered[-1].get("i", 0)) if ordered else None
        last_p = page_label_of(ordered[-1]) if ordered else None
        for k, entry in enumerate(positioned):
            if k + 1 < len(positioned):
                nxt = positioned[k + 1]
                entry["end_i"] = max(entry["start_i"], nxt["start_i"] - 1)
                entry["printed_end"] = max(entry["printed_start"], nxt["printed_start"] - 1)
            elif last_i is not None and last_p is not None:
                entry["end_i"] = max(entry["start_i"], last_i)
                entry["printed_end"] = max(entry["printed_start"], last_p)
        if parts:
            return {"parts": parts}

    if not ordered:
        return {"parts": []}

    running = find_running_lines([str(p.get("text", "")) for p in ordered])
    current: dict[str, Any] | None = None
    for page in ordered:
        i = int(page.get("i", 0))
        lbl = page_label_of(page)
        cleaned = clean_page_text(str(page.get("text", "")), running)
        head_lines = [ln.strip() for ln in cleaned.splitlines() if ln.strip()][:3]
        detected_title = next(
            (ln for ln in head_lines if 4 <= len(ln) <= 110 and _UNIT_TITLE_RE.match(ln)),
            None,
        )
        if detected_title and (not current or current["title"] != detected_title):
            if current is not None:
                current["end_i"] = max(current["start_i"], i - 1)
                current["printed_end"] = max(current["printed_start"], lbl - 1)
                parts.append(current)
            current = {
                "id": f"part_{len(parts) + 1}",
                "title": detected_title[:160],
                "url": page.get("loc"),
                "start_i": i,
                "end_i": i,
                "printed_start": lbl,
                "printed_end": lbl,
            }
        elif current is not None:
            current["end_i"] = i
            current["printed_end"] = lbl

    if current is not None:
        parts.append(current)

    if not parts:
        first, last = ordered[0], ordered[-1]
        parts.append(
            {
                "id": "part_1",
                "title": "Conteúdo completo",
                "url": first.get("loc"),
                "start_i": int(first.get("i", 0)),
                "end_i": int(last.get("i", 0)),
                "printed_start": page_label_of(first),
                "printed_end": page_label_of(last),
            }
        )

    return {"parts": parts}


class WebScannerBridge:
    """Fila long-poll thread-safe e cache LRU em RAM para o Scanner Web no Chrome."""

    def __init__(
        self,
        cache_ttl_sec: float = CACHE_TTL_SEC,
        cache_max_pages: int = CACHE_MAX_PAGES,
    ) -> None:
        self.cache_ttl_sec = cache_ttl_sec
        self.cache_max_pages = cache_max_pages
        self._cond = threading.Condition()
        self._last_seen: float = 0.0
        self._last_rev: int | None = None
        self._offers: dict[str, dict[str, Any]] = {}
        self._queue: list[dict[str, Any]] = []
        self._waiters: dict[str, dict[str, Any]] = {}
        self._cache: OrderedDict[tuple[str, int], tuple[dict[str, Any], float]] = OrderedDict()

    # ── Status & Heartbeat ────────────────────────────────────────────

    def heartbeat(self, ext_rev: int | None = None) -> None:
        with self._cond:
            self._last_seen = time.monotonic()
            if ext_rev is not None:
                self._last_rev = ext_rev

    def is_extension_online(self) -> bool:
        with self._cond:
            return bool(
                self._last_seen
                and (time.monotonic() - self._last_seen) < EXT_ONLINE_WINDOW_SEC
            )

    def _prune_locked(self, now: float) -> None:
        expired_keys = [k for k, (_, exp) in self._cache.items() if exp <= now]
        for k in expired_keys:
            self._cache.pop(k, None)
        expired_offers = [
            url for url, off in self._offers.items() if off.get("_exp", 0.0) <= now
        ]
        for url in expired_offers:
            self._offers.pop(url, None)

    def status(self) -> dict[str, Any]:
        with self._cond:
            now = time.monotonic()
            self._prune_locked(now)
            online = bool(
                self._last_seen and (now - self._last_seen) < EXT_ONLINE_WINDOW_SEC
            )
            last_ago = round(now - self._last_seen, 1) if self._last_seen else None
            return {
                "online": online,
                "last_seen_ago_sec": last_ago,
                "ext_rev": self._last_rev,
                "min_ext_rev": MIN_EXT_REV,
                "cached_pages": len(self._cache),
                "cache_max_pages": self.cache_max_pages,
                "cache_ttl_sec": int(self.cache_ttl_sec),
                "offers_count": len(self._offers),
                "pending_jobs": len(self._queue),
            }

    # ── Cache LRU em RAM (nunca persistido em disco) ──────────────────

    def cache_pages(self, source_key: str, pages: list[dict[str, Any]]) -> int:
        if not pages:
            return 0
        with self._cond:
            now = time.monotonic()
            self._prune_locked(now)
            exp = now + self.cache_ttl_sec
            stored = 0
            for raw in pages:
                i = int(raw.get("i", 0))
                entry = {
                    "i": i,
                    "p": raw.get("p"),
                    "text": str(raw.get("text") or ""),
                    "loc": raw.get("loc"),
                    "heading": raw.get("heading"),
                }
                key = (source_key, i)
                self._cache.pop(key, None)
                self._cache[key] = (entry, exp)
                stored += 1
            while len(self._cache) > self.cache_max_pages:
                self._cache.popitem(last=False)
            return stored

    def get_cached_page(self, source_key: str, page_i: int) -> dict[str, Any] | None:
        with self._cond:
            now = time.monotonic()
            self._prune_locked(now)
            item = self._cache.get((source_key, int(page_i)))
            if not item:
                return None
            page, _ = item
            self._cache.move_to_end((source_key, int(page_i)))
            return dict(page)

    def get_cached_pages(self, source_key: str) -> list[dict[str, Any]]:
        with self._cond:
            now = time.monotonic()
            self._prune_locked(now)
            out = [
                dict(page)
                for (sk, _), (page, _) in self._cache.items()
                if sk == source_key
            ]
            out.sort(key=lambda p: int(p["i"]))
            return out

    def count_cached_pages(self, source_key: str) -> int:
        with self._cond:
            now = time.monotonic()
            self._prune_locked(now)
            return sum(1 for (sk, _) in self._cache.keys() if sk == source_key)

    def clear_cache(self, source_key: str | None = None) -> None:
        with self._cond:
            if source_key is None:
                self._cache.clear()
                return
            for key in [k for k in self._cache.keys() if k[0] == source_key]:
                self._cache.pop(key, None)

    # ── Ofertas de livros abertos no Chrome ───────────────────────────

    def add_offer(self, offer: dict[str, Any]) -> dict[str, Any]:
        reader_url = str(offer.get("reader_url") or offer.get("readerUrl") or "").strip()
        if not reader_url:
            raise ValueError("reader_url obrigatório")
        record = {
            "reader_url": reader_url,
            "title": str(offer.get("title") or "Livro web sem título").strip()[:300],
            "platform": str(offer.get("platform") or "generic-html").strip()[:60],
            "page_count": offer.get("page_count") or offer.get("pageCount"),
            "offered_at": time.time(),
            "_exp": time.monotonic() + OFFER_TTL_SEC,
        }
        with self._cond:
            self._prune_locked(time.monotonic())
            self._offers[reader_url] = record
            self._cond.notify_all()
        return {k: v for k, v in record.items() if not k.startswith("_")}

    def list_offers(self) -> list[dict[str, Any]]:
        with self._cond:
            self._prune_locked(time.monotonic())
            items = [
                {k: v for k, v in off.items() if not k.startswith("_")}
                for off in self._offers.values()
            ]
            items.sort(key=lambda o: o["offered_at"], reverse=True)
            return items

    def dismiss_offer(self, reader_url: str) -> bool:
        with self._cond:
            return self._offers.pop(reader_url, None) is not None

    # ── Fila Long-Poll para Extensão Chrome ───────────────────────────

    def take_next_job(self, wait_sec: float = 20.0, ext_rev: int | None = None) -> dict[str, Any] | None:
        deadline = time.monotonic() + max(0.0, min(wait_sec, 25.0))
        with self._cond:
            self._last_seen = time.monotonic()
            if ext_rev is not None:
                self._last_rev = ext_rev
            while not self._queue:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    return None
                self._cond.wait(timeout=min(remaining, 1.0))
                self._last_seen = time.monotonic()
            return self._queue.pop(0)

    def complete_job(self, job_id: str, result: dict[str, Any]) -> bool:
        with self._cond:
            waiter = self._waiters.get(job_id)
            if not waiter:
                return False
            waiter["result"] = result
            waiter["event"].set()
            return True

    def _enqueue_and_wait(
        self,
        job_payload: dict[str, Any],
        timeout_sec: float = JOB_TIMEOUT_SEC,
        require_online: bool = False,
    ) -> dict[str, Any]:
        job_id = str(uuid.uuid4())
        job = {"id": job_id, **job_payload}
        event = threading.Event()
        with self._cond:
            if require_online and not (
                self._last_seen
                and (time.monotonic() - self._last_seen) < EXT_ONLINE_WINDOW_SEC
            ):
                raise ExtensionOfflineError(
                    "Extensão Chrome do El Orientador offline. Abra o Chrome com o livro carregado e tente novamente."
                )
            self._waiters[job_id] = {"event": event, "result": None}
            self._queue.append(job)
            self._cond.notify_all()

        finished = event.wait(timeout=timeout_sec)
        with self._cond:
            waiter = self._waiters.pop(job_id, None)
            if job in self._queue:
                self._queue.remove(job)

        if not finished or not waiter or waiter["result"] is None:
            raise WebReadError(
                "timeout",
                "Tempo esgotado aguardando a extensão Chrome ler a aba do livro.",
            )
        result = waiter["result"]
        if result.get("error"):
            raise WebReadError(str(result["error"]), result.get("detail"))
        return result

    def request_toc(
        self,
        source_key: str,
        reader_url: str,
        timeout_sec: float = JOB_TIMEOUT_SEC,
    ) -> dict[str, Any]:
        return self._enqueue_and_wait(
            {"readerUrl": reader_url, "toc": True},
            timeout_sec=timeout_sec,
            require_online=True,
        )

    def request_range(
        self,
        source_key: str,
        reader_url: str,
        from_i: int,
        count: int,
        timeout_sec: float = JOB_TIMEOUT_SEC,
    ) -> dict[str, Any]:
        safe_count = max(1, min(int(count), MAX_PAGES_PER_REQUEST))
        result = self._enqueue_and_wait(
            {"readerUrl": reader_url, "range": {"from": int(from_i), "count": safe_count}},
            timeout_sec=timeout_sec,
            require_online=True,
        )
        pages = result.get("pages") or []
        if pages:
            self.cache_pages(source_key, pages)
        return result

    def request_pages(
        self,
        source_key: str,
        reader_url: str,
        page_refs: list[dict[str, Any]],
        timeout_sec: float = JOB_TIMEOUT_SEC,
    ) -> list[dict[str, Any]]:
        if len(page_refs) > MAX_PAGES_PER_REQUEST:
            raise ValueError(
                f"Máximo de {MAX_PAGES_PER_REQUEST} páginas por solicitação."
            )
        resolved: dict[int, dict[str, Any]] = {}
        missing: list[dict[str, Any]] = []
        for ref in page_refs:
            i = int(ref.get("i", 0))
            cached = self.get_cached_page(source_key, i)
            if cached and cached.get("text"):
                resolved[i] = cached
            else:
                missing.append(
                    {
                        "i": i,
                        "p": ref.get("p"),
                        "loc": ref.get("loc"),
                    }
                )

        if missing:
            res = self._enqueue_and_wait(
                {"readerUrl": reader_url, "pages": missing},
                timeout_sec=timeout_sec,
                require_online=True,
            )
            fetched = res.get("pages") or []
            if fetched:
                self.cache_pages(source_key, fetched)
            for pg in fetched:
                resolved[int(pg.get("i", 0))] = pg

        ordered = [resolved[int(ref.get("i", 0))] for ref in page_refs if int(ref.get("i", 0)) in resolved]
        return ordered


# ── Provedores Unificados (PDF & Livro Web) ───────────────────────────────────


class SourceContentProvider(Protocol):
    def read_pages(
        self,
        page_refs: list[dict[str, Any]] | None = None,
        for_ai: bool = False,
    ) -> list[dict[str, Any]]: ...


class PdfContentProvider:
    """Lê páginas extraídas de um PDF persistido no repositório."""

    def __init__(self, repo: Any, document_id: str) -> None:
        self.repo = repo
        self.document_id = document_id

    def read_pages(
        self,
        page_refs: list[dict[str, Any]] | None = None,
        for_ai: bool = False,
    ) -> list[dict[str, Any]]:
        del for_ai  # PDFs enviados pelo aluno não possuem cláusula ai_blocked web
        raw_pages = self.repo.get_pages(self.document_id) or []
        all_pages = [{"i": idx, "p": idx + 1, "text": txt} for idx, txt in enumerate(raw_pages)]
        if not page_refs:
            return all_pages
        wanted = {int(r.get("i", 0)) for r in page_refs}
        return [pg for pg in all_pages if pg["i"] in wanted]


class WebSourceContentProvider:
    """Lê páginas sob demanda da RAM ou da extensão Chrome respeitando `ai_blocked`."""

    def __init__(self, bridge: WebScannerBridge, web_source: dict[str, Any]) -> None:
        self.bridge = bridge
        self.web_source = web_source

    def read_pages(
        self,
        page_refs: list[dict[str, Any]] | None = None,
        for_ai: bool = False,
    ) -> list[dict[str, Any]]:
        if for_ai and self.web_source.get("ai_blocked"):
            excerpt = self.web_source.get("license_excerpt") or "cláusula de licença da editora"
            raise LicenseAiBlockedError(
                f"Uso por IA bloqueado pela licença da editora ({excerpt})."
            )
        source_key = self.web_source["id"]
        if not page_refs:
            cached = self.bridge.get_cached_pages(source_key)
            if cached:
                return cached
            indexed = self.web_source.get("page_index") or []
            if not indexed:
                return []
            page_refs = indexed[:MAX_PAGES_PER_REQUEST]

        pages = self.bridge.request_pages(
            source_key=source_key,
            reader_url=self.web_source["reader_url"],
            page_refs=page_refs,
        )
        hash_by_i = {
            int(item["i"]): item.get("h")
            for item in (self.web_source.get("page_index") or [])
            if "i" in item
        }
        enriched: list[dict[str, Any]] = []
        for pg in pages:
            idx = int(pg.get("i", 0))
            cleaned = clean_page_text(str(pg.get("text", "")))
            cur_hash = page_fingerprint(cleaned)
            prev_hash = hash_by_i.get(idx)
            out = dict(pg)
            out["edition_changed"] = bool(prev_hash and prev_hash != cur_hash)
            enriched.append(out)
        return enriched


def verify_web_source_quote(
    quote: str,
    pages: list[dict[str, Any]],
    expected_page: int | None = None,
    ai_blocked: bool = False,
    for_ai: bool = False,
) -> dict[str, Any]:
    """Verifica uma citação literal contra páginas em RAM preservando a página impressa."""
    if for_ai and ai_blocked:
        raise LicenseAiBlockedError(
            "Verificação automatizada por IA bloqueada pela licença desta fonte web."
        )
    ordered = sorted(pages, key=lambda p: int(p.get("i", 0)))
    if not ordered:
        return {
            "found": False,
            "method": "none",
            "printed_page": None,
            "page_index": None,
            "start": None,
            "end": None,
            "verified_quote": None,
            "edition_changed": False,
        }

    running = find_running_lines([str(p.get("text", "")) for p in ordered])
    cleaned_pages = [clean_page_text(str(p.get("text", "")), running) for p in ordered]

    expected_idx_1based: int | None = None
    if expected_page is not None:
        for pos, pg in enumerate(ordered, start=1):
            if page_label_of(pg) == expected_page or int(pg.get("i", -1)) == expected_page:
                expected_idx_1based = pos
                break

    res = verify_quote(quote, cleaned_pages, expected_page=expected_idx_1based)
    if not res.found or res.page is None:
        return {
            "found": False,
            "method": res.method,
            "printed_page": None,
            "page_index": None,
            "start": None,
            "end": None,
            "verified_quote": None,
            "edition_changed": False,
        }

    matched = ordered[res.page - 1]
    matched_text = cleaned_pages[res.page - 1]
    excerpt = (
        matched_text[res.start : res.end]
        if res.start is not None and res.end is not None
        else quote
    )
    return {
        "found": True,
        "method": res.method,
        "printed_page": page_label_of(matched),
        "page_index": int(matched.get("i", res.page - 1)),
        "start": res.start,
        "end": res.end,
        "verified_quote": excerpt,
        "edition_changed": bool(matched.get("edition_changed", False)),
    }
