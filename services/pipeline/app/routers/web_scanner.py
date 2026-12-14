"""Rotas do Scanner Web no Chrome e Clipper Acadêmico (Onda 2)."""
from __future__ import annotations

import uuid
from fastapi import Depends, FastAPI, HTTPException, Request, Response, status
from fastapi.security import HTTPAuthorizationCredentials

from ..main_models import (
    WebClipIn,
    WebJobCompleteIn,
    WebOfferIn,
    WebReadPagesIn,
    WebSourceImportIn,
    WebVerifyQuoteIn,
)
from ..repo import DocumentExists
from ..web_scanner import (
    ExtensionOfflineError,
    LicenseAiBlockedError,
    MAX_PAGES_PER_REQUEST,
    MIN_EXT_REV,
    WebReadError,
    WebSourceContentProvider,
    build_book_map,
    clean_page_text,
    detect_license_ai_block,
    find_running_lines,
    page_fingerprint,
    verify_web_source_quote,
)
from ._ctx import AppCtx


def _is_extension(request: Request) -> bool:
    return request.headers.get("x-orientador-extension") == "1"


def _ext_rev_header(request: Request) -> int | None:
    raw = request.headers.get("x-orientador-ext-rev")
    if raw and raw.isdigit():
        return int(raw)
    return None


def _require_http_url(url: str) -> str:
    clean = url.strip()
    if not (clean.startswith("http://") or clean.startswith("https://")):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "URL da fonte web deve começar com http:// ou https://.",
        )
    return clean


def _find_or_create_doc_for_web(
    ctx: AppCtx,
    project_id: str,
    *,
    title: str,
    authors: list[str],
    year: int | None,
    doi: str | None,
    venue: str | None,
    metadata_source: str,
    status_val: str,
) -> tuple[dict, bool]:
    docs = ctx.repo.list_documents(project_id)
    if doi:
        norm_doi = doi.strip().lower()
        found = next((d for d in docs if (d.get("doi") or "").strip().lower() == norm_doi), None)
        if found:
            return found, True
    norm_title = " ".join(title.lower().split())
    found = next(
        (d for d in docs if " ".join((d.get("title") or "").lower().split()) == norm_title),
        None,
    )
    if found:
        return found, True
    try:
        doc = ctx.repo.create_document(
            project_id,
            {
                "doi": doi.strip() if doi else None,
                "title": title.strip()[:500],
                "authors": authors[:30],
                "year": year,
                "venue": venue.strip()[:255] if venue else None,
                "metadata_source": metadata_source,
                "retracted": False,
                "storage_path": None,
                "analysis": "abstract_only",
                "status": status_val,
            },
        )
        return doc, False
    except DocumentExists:
        docs = ctx.repo.list_documents(project_id)
        if doi:
            found = next((d for d in docs if (d.get("doi") or "").strip().lower() == doi.strip().lower()), None)
            if found:
                return found, True
        raise


def register_routes(app: FastAPI, ctx: AppCtx) -> None:
    # ── Bridge da Extensão Chrome ─────────────────────────────────────

    @app.get("/web-scanner/status")
    def web_scanner_status():
        return ctx.web_scanner.status()

    @app.get("/web-scanner/offers")
    def list_web_offers(
        request: Request,
        cred: HTTPAuthorizationCredentials | None = Depends(ctx.bearer),
    ):
        if not _is_extension(request):
            ctx.current_user(request, cred)
        return {"offers": ctx.web_scanner.list_offers()}

    @app.post("/web-scanner/offers", status_code=201)
    def post_web_offer(
        body: WebOfferIn,
        request: Request,
        cred: HTTPAuthorizationCredentials | None = Depends(ctx.bearer),
    ):
        if not _is_extension(request):
            ctx.current_user(request, cred)
        url = _require_http_url(body.reader_url)
        offer = ctx.web_scanner.add_offer(
            {
                "reader_url": url,
                "title": body.title,
                "platform": body.platform,
                "page_count": body.page_count,
            }
        )
        return {"offer": offer}

    @app.delete("/web-scanner/offers")
    def delete_web_offer(
        reader_url: str,
        request: Request,
        cred: HTTPAuthorizationCredentials | None = Depends(ctx.bearer),
    ):
        if not _is_extension(request):
            ctx.current_user(request, cred)
        removed = ctx.web_scanner.dismiss_offer(reader_url)
        return {"removed": removed}

    @app.get("/web-scanner/jobs")
    def poll_web_jobs(request: Request, wait: int = 20000):
        if not _is_extension(request):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Acesso exclusivo da extensão Chrome.")
        ext_rev = _ext_rev_header(request)
        if ext_rev is not None and ext_rev < MIN_EXT_REV:
            raise HTTPException(
                status.HTTP_426_UPGRADE_REQUIRED,
                "Extensão desatualizada. Recarregue a extensão do El Orientador em chrome://extensions.",
            )
        ctx.web_scanner.heartbeat(ext_rev)
        job = ctx.web_scanner.take_next_job(wait_sec=max(0, wait) / 1000.0, ext_rev=ext_rev)
        if not job:
            return Response(status_code=status.HTTP_204_NO_CONTENT)
        return {"job": job}

    @app.post("/web-scanner/jobs/{job_id}")
    def complete_web_job(job_id: str, body: WebJobCompleteIn, request: Request):
        if not _is_extension(request):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Acesso exclusivo da extensão Chrome.")
        accepted = ctx.web_scanner.complete_job(job_id, body.model_dump())
        if not accepted:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Job expirado ou desconhecido.")
        return {"ok": True}

    # ── Clipper Acadêmico de 1 Clique (Google Scholar / CAPES / SciELO) ──

    @app.post("/web-scanner/clip", status_code=201)
    def clip_reference(
        body: WebClipIn,
        request: Request,
        cred: HTTPAuthorizationCredentials | None = Depends(ctx.bearer),
    ):
        user = ctx.current_user(request, cred)
        ctx.owned_project(user, body.project_id)
        doc, duplicate = _find_or_create_doc_for_web(
            ctx,
            body.project_id,
            title=body.title,
            authors=body.authors,
            year=body.year,
            doi=body.doi,
            venue=body.venue,
            metadata_source=body.source or "chrome_clipper",
            status_val="pending",
        )
        return {"document": doc, "duplicate": duplicate}

    # ── Fontes Web Indexadas por Projeto (Apenas Índice no Banco) ─────

    @app.get("/projects/{project_id}/web-sources")
    def list_project_web_sources(
        project_id: str,
        request: Request,
        cred: HTTPAuthorizationCredentials | None = Depends(ctx.bearer),
    ):
        user = ctx.current_user(request, cred)
        ctx.owned_project(user, project_id)
        sources = ctx.repo.list_web_sources(project_id)
        for ws in sources:
            ws["cached_pages"] = ctx.web_scanner.count_cached_pages(ws["id"])
        return {"web_sources": sources}

    @app.post("/projects/{project_id}/web-sources/import", status_code=201)
    def import_web_source(
        project_id: str,
        body: WebSourceImportIn,
        request: Request,
        cred: HTTPAuthorizationCredentials | None = Depends(ctx.bearer),
    ):
        user = ctx.current_user(request, cred)
        ctx.owned_project(user, project_id)
        reader_url = _require_http_url(body.reader_url)

        toc = list(body.toc or [])
        pages = [p.model_dump() for p in body.pages]
        license_info = dict(body.license or {})
        page_count = body.page_count
        title = body.title.strip()

        source_key = f"pending:{uuid.uuid4()}"
        if not pages and not toc:
            try:
                toc_res = ctx.web_scanner.request_toc(source_key, reader_url)
                toc = list(toc_res.get("toc") or [])
                if toc_res.get("license"):
                    license_info = dict(toc_res["license"])
                if toc_res.get("title"):
                    title = str(toc_res["title"]).strip() or title
            except ExtensionOfflineError as exc:
                raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from exc
            except WebReadError as exc:
                raise HTTPException(status.HTTP_502_BAD_GATEWAY, f"Erro no scanner Chrome ({exc.code}): {exc}") from exc

            if body.scan_pages or not toc:
                from_i = 0
                remaining = body.max_pages
                while remaining > 0:
                    batch_n = min(remaining, MAX_PAGES_PER_REQUEST)
                    try:
                        rng = ctx.web_scanner.request_range(source_key, reader_url, from_i, batch_n)
                    except ExtensionOfflineError as exc:
                        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from exc
                    except WebReadError as exc:
                        if pages:
                            break
                        raise HTTPException(
                            status.HTTP_502_BAD_GATEWAY,
                            f"Erro ao ler páginas no Chrome ({exc.code}): {exc}",
                        ) from exc
                    batch_pages = rng.get("pages") or []
                    if rng.get("pageCount"):
                        page_count = int(rng["pageCount"])
                    if not batch_pages:
                        break
                    pages.extend(batch_pages)
                    from_i += len(batch_pages)
                    remaining -= len(batch_pages)
                    if rng.get("done") or len(batch_pages) < batch_n:
                        break

        ai_blocked = bool(license_info.get("aiBlocked", False))
        license_excerpt = license_info.get("excerpt")
        if not ai_blocked and pages:
            for pg in pages[:5]:
                blocked, excerpt = detect_license_ai_block(str(pg.get("text", "")))
                if blocked:
                    ai_blocked = True
                    license_excerpt = excerpt
                    break

        running = find_running_lines([str(p.get("text", "")) for p in pages]) if pages else set()
        page_index = []
        for pg in sorted(pages, key=lambda x: int(x.get("i", 0))):
            cleaned = clean_page_text(str(pg.get("text", "")), running)
            item = {
                "i": int(pg.get("i", 0)),
                "h": page_fingerprint(cleaned),
            }
            if isinstance(pg.get("p"), int) and pg["p"] > 0:
                item["p"] = pg["p"]
            if pg.get("loc"):
                item["loc"] = pg["loc"]
            page_index.append(item)

        book_map = build_book_map(pages, toc)
        computed_count = page_count or (len(page_index) if page_index else None) or (len(toc) if toc else None)

        doc, _ = _find_or_create_doc_for_web(
            ctx,
            project_id,
            title=title,
            authors=body.authors,
            year=body.year,
            doi=body.doi,
            venue=body.platform,
            metadata_source="web_scanner",
            status_val="parsed",
        )

        # Persiste APENAS metadados estruturais + page_index sem texto integral (Regra 6)
        ws = ctx.repo.upsert_web_source(
            project_id,
            {
                "document_id": doc["id"],
                "reader_url": reader_url,
                "platform": body.platform,
                "title": title,
                "authors": body.authors,
                "year": body.year,
                "doi": body.doi,
                "page_count": computed_count,
                "book_map": book_map,
                "page_index": page_index,
                "ai_blocked": ai_blocked,
                "license_excerpt": license_excerpt,
            },
        )
        # Guarda páginas lidas SOMENTE em RAM (TTL = 30 min, máx. 400 págs)
        ctx.web_scanner.clear_cache(source_key)
        cached = ctx.web_scanner.cache_pages(ws["id"], pages) if pages else 0
        ctx.web_scanner.dismiss_offer(reader_url)
        ws["cached_pages"] = cached
        return {"web_source": ws, "document": doc, "cached_pages": cached}

    @app.post("/projects/{project_id}/web-sources/{ws_id}/read-pages")
    def read_web_source_pages(
        project_id: str,
        ws_id: str,
        body: WebReadPagesIn,
        request: Request,
        cred: HTTPAuthorizationCredentials | None = Depends(ctx.bearer),
    ):
        user = ctx.current_user(request, cred)
        ctx.owned_project(user, project_id)
        ws = ctx.repo.get_web_source(project_id, ws_id)
        if not ws:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Fonte web não encontrada.")
        if len(body.pages) > MAX_PAGES_PER_REQUEST:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                f"Solicite no máximo {MAX_PAGES_PER_REQUEST} páginas por leitura sob demanda.",
            )
        provider = WebSourceContentProvider(ctx.web_scanner, ws)
        try:
            pages = provider.read_pages([p.model_dump() for p in body.pages], for_ai=body.for_ai)
        except LicenseAiBlockedError as exc:
            raise HTTPException(status.HTTP_403_FORBIDDEN, str(exc)) from exc
        except ExtensionOfflineError as exc:
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from exc
        except WebReadError as exc:
            raise HTTPException(status.HTTP_502_BAD_GATEWAY, f"Erro no scanner Chrome ({exc.code}): {exc}") from exc

        running = find_running_lines([str(p.get("text", "")) for p in pages])
        cleaned_out = [
            {
                "i": int(pg.get("i", 0)),
                "p": pg.get("p"),
                "loc": pg.get("loc"),
                "edition_changed": bool(pg.get("edition_changed", False)),
                "text": clean_page_text(str(pg.get("text", "")), running),
            }
            for pg in pages
        ]
        return {"pages": cleaned_out, "cached_pages": ctx.web_scanner.count_cached_pages(ws_id)}

    @app.post("/projects/{project_id}/web-sources/{ws_id}/verify-quote")
    def verify_quote_on_web_source(
        project_id: str,
        ws_id: str,
        body: WebVerifyQuoteIn,
        request: Request,
        cred: HTTPAuthorizationCredentials | None = Depends(ctx.bearer),
    ):
        user = ctx.current_user(request, cred)
        ctx.owned_project(user, project_id)
        ws = ctx.repo.get_web_source(project_id, ws_id)
        if not ws:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Fonte web não encontrada.")
        if body.for_ai and ws.get("ai_blocked"):
            raise HTTPException(
                status.HTTP_403_FORBIDDEN,
                f"Uso por IA bloqueado pela licença desta fonte ({ws.get('license_excerpt') or 'restrição de editora'}).",
            )
        if body.page_refs:
            refs = [p.model_dump() for p in body.page_refs][:MAX_PAGES_PER_REQUEST]
            provider = WebSourceContentProvider(ctx.web_scanner, ws)
            try:
                pages = provider.read_pages(refs, for_ai=body.for_ai)
            except LicenseAiBlockedError as exc:
                raise HTTPException(status.HTTP_403_FORBIDDEN, str(exc)) from exc
            except ExtensionOfflineError as exc:
                raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from exc
            except WebReadError as exc:
                raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(exc)) from exc
        else:
            pages = ctx.web_scanner.get_cached_pages(ws_id)
            if not pages and ws.get("page_index"):
                provider = WebSourceContentProvider(ctx.web_scanner, ws)
                try:
                    pages = provider.read_pages(ws["page_index"][:MAX_PAGES_PER_REQUEST], for_ai=body.for_ai)
                except (ExtensionOfflineError, WebReadError) as exc:
                    raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from exc

        result = verify_web_source_quote(
            body.quote,
            pages,
            expected_page=body.expected_page,
            ai_blocked=bool(ws.get("ai_blocked")),
            for_ai=body.for_ai,
        )

        saved_claim = False
        if body.save_claim and result.get("found") and ws.get("document_id"):
            concept = (body.concept or ws["title"][:80]).strip()
            statement = (body.statement or result.get("verified_quote") or body.quote)[:500]
            ctx.repo.add_claims(
                ws["document_id"],
                [
                    {
                        "concept": concept,
                        "statement": statement,
                        "quote": result["verified_quote"] or body.quote,
                        "page_verified": int(result["printed_page"] or 1),
                        "char_start": result.get("start"),
                        "char_end": result.get("end"),
                        "quote_verified": True,
                        "verify_method": result["method"],
                        "certainty": "demonstra",
                    }
                ],
                model="web_scanner",
                prompt_version="web_scanner_v1",
            )
            saved_claim = True

        result["saved_claim"] = saved_claim
        return result

    @app.delete("/projects/{project_id}/web-sources/{ws_id}")
    def delete_project_web_source(
        project_id: str,
        ws_id: str,
        request: Request,
        cred: HTTPAuthorizationCredentials | None = Depends(ctx.bearer),
    ):
        user = ctx.current_user(request, cred)
        ctx.owned_project(user, project_id)
        ctx.web_scanner.clear_cache(ws_id)
        removed = ctx.repo.delete_web_source(project_id, ws_id)
        if not removed:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Fonte web não encontrada.")
        return {"deleted": True}
