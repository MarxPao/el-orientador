"""Roteador para busca e importação direta em repositórios abertos (T7.1 + Onda 1).

Endpoints:
- GET /repositories/search: Busca federada em SciELO, CAPES/BDTD, OpenAlex e Semantic Scholar.
- GET /repositories/snowball: Descoberta por bola de neve (referências e citações) a partir de DOI.
- POST /projects/{project_id}/documents/import-repository: Importa documento e baixa PDF aberto (com fallback Unpaywall).
- POST /projects/{project_id}/documents/import-bib: Importa entradas BibTeX ou RIS em lote.
"""
from __future__ import annotations

import logging
from typing import Literal

from fastapi import Depends, FastAPI, HTTPException, Query, Request, status
from fastapi.security import HTTPAuthorizationCredentials

from .. import storage as file_store
from ..bib_parser import parse_bib_or_ris
from ..main_models import BibImportIn, RepositoryImportIn
from ..repo import DocumentExists
from ..repositories import download_open_pdf, federated_search, resolve_unpaywall_pdf, snowball_by_doi
from ._ctx import AppCtx

logger = logging.getLogger(__name__)


def register_routes(app: FastAPI, ctx: AppCtx) -> None:
    bearer = ctx.bearer

    def _current_user(
        request: Request,
        cred: HTTPAuthorizationCredentials | None = Depends(bearer),
    ) -> dict:
        return ctx.current_user(request, cred)

    @app.get("/repositories/search")
    def search_repositories(
        q: str = Query(..., min_length=2, description="Termo de pesquisa"),
        source: str = Query("all", description="scielo | bdtd | openalex | semantic_scholar | all"),
        oa_only: bool = Query(False, description="Apenas acesso aberto com PDF"),
        limit: int = Query(10, ge=1, le=25, description="Limite de resultados"),
        user: dict = Depends(_current_user),
    ):
        """Busca federada em repositórios acadêmicos abertos sem LLM."""
        fetcher = getattr(ctx, "fetch_json", None)
        kwargs = {"fetch": fetcher} if fetcher else {}
        return federated_search(
            query=q,
            source=source,
            oa_only=oa_only,
            limit=limit,
            **kwargs,
        )

    @app.get("/repositories/snowball")
    def snowball_repository(
        doi: str = Query(..., min_length=5, description="DOI semente"),
        direction: Literal["both", "references", "citations"] = Query("both"),
        limit: int = Query(8, ge=1, le=20),
        user: dict = Depends(_current_user),
    ):
        """Explora referências anteriores (backward) e artigos citantes (forward) a partir de um DOI."""
        fetcher = getattr(ctx, "fetch_json", None)
        kwargs = {"fetch": fetcher} if fetcher else {}
        res = snowball_by_doi(doi=doi, direction=direction, limit=limit, **kwargs)
        if res.get("status") == "not_found":
            raise HTTPException(status.HTTP_404_NOT_FOUND, "DOI não encontrado para exploração de citações.")
        return res

    @app.post("/projects/{project_id}/documents/import-repository", status_code=status.HTTP_201_CREATED)
    def import_from_repository(
        project_id: str,
        body: RepositoryImportIn,
        user: dict = Depends(_current_user),
    ):
        """Importa referência de repositório aberto e baixa PDF integral (inclusive via Unpaywall) caso disponível."""
        ctx.owned_project(user, project_id)

        existing = ctx.repo.list_documents(project_id)
        if body.doi and any((d.get("doi") or "").lower() == body.doi.lower() for d in existing):
            raise HTTPException(status.HTTP_409_CONFLICT, "Este DOI já está na biblioteca do projeto.")

        if any(d.get("title", "").strip().lower() == body.title.strip().lower() for d in existing):
            raise HTTPException(status.HTTP_409_CONFLICT, "Um documento com este título já está na biblioteca.")

        doc_data = {
            "doi": body.doi,
            "title": body.title.strip(),
            "authors": body.authors,
            "year": body.year,
            "venue": body.venue,
            "metadata_source": body.repository,
            "storage_path": None,
            "analysis": "abstract_only",
            "status": "pending",
        }

        try:
            doc = ctx.repo.create_document(project_id, doc_data)
        except DocumentExists:
            raise HTTPException(status.HTTP_409_CONFLICT, "Documento já existe no projeto.") from None

        download_warning = None
        if body.fetch_pdf:
            fetcher = getattr(ctx, "fetch_json", None)
            pdf_bytes: bytes | None = None
            last_err: Exception | None = None

            if body.pdf_url:
                try:
                    pdf_bytes = download_open_pdf(body.pdf_url)
                except Exception as exc:
                    last_err = exc

            if pdf_bytes is None and body.doi:
                unpaywall_url = resolve_unpaywall_pdf(
                    body.doi, **({"fetch": fetcher} if fetcher else {})
                )
                if unpaywall_url and unpaywall_url != body.pdf_url:
                    try:
                        pdf_bytes = download_open_pdf(unpaywall_url)
                        last_err = None
                    except Exception as exc:
                        last_err = exc

            if pdf_bytes is not None:
                key = f"{project_id}/{doc['id']}.pdf"
                file_store.write_atomic(ctx.storage_dir, key, pdf_bytes)
                ctx.repo.update_document(doc["id"], storage_path=key, analysis="full_text")
                if ctx.job_queue:
                    ctx.job_queue.enqueue(doc["id"])
            elif body.pdf_url or last_err:
                download_warning = f"Metadados importados, mas não foi possível baixar o PDF automaticamente: {last_err}"
                logger.warning("Falha ao baixar PDF de %s: %s", body.pdf_url or body.doi, last_err)

        saved = ctx.repo.get_document(doc["id"])
        return {
            "document": saved,
            "warning": download_warning,
            "downloaded": saved.get("storage_path") is not None,
        }

    @app.post("/projects/{project_id}/documents/import-bib", status_code=status.HTTP_201_CREATED)
    def import_bib_or_ris(
        project_id: str,
        body: BibImportIn,
        user: dict = Depends(_current_user),
    ):
        """Importa lote de referências exportadas em BibTeX (.bib) ou RIS (.ris)."""
        ctx.owned_project(user, project_id)
        entries = parse_bib_or_ris(body.content, fmt=body.format)
        if not entries:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                "Nenhuma entrada BibTeX ou RIS válida encontrada no texto enviado.",
            )

        existing = ctx.repo.list_documents(project_id)
        known_dois = {(d.get("doi") or "").lower() for d in existing if d.get("doi")}
        known_titles = {d.get("title", "").strip().lower() for d in existing if d.get("title")}

        imported: list[dict] = []
        skipped_duplicates: list[dict] = []

        for entry in entries:
            doi = (entry.get("doi") or "").lower() or None
            title = entry["title"].strip()
            title_norm = title.lower()
            if (doi and doi in known_dois) or title_norm in known_titles:
                skipped_duplicates.append({"title": title, "doi": doi})
                continue
            try:
                doc = ctx.repo.create_document(
                    project_id,
                    {
                        "doi": doi,
                        "title": title,
                        "authors": entry.get("authors") or [],
                        "year": entry.get("year"),
                        "venue": entry.get("venue"),
                        "metadata_source": entry.get("source_format") or "bibtex",
                        "storage_path": None,
                        "analysis": "abstract_only",
                        "status": "pending",
                    },
                )
            except DocumentExists:
                skipped_duplicates.append({"title": title, "doi": doi})
                continue
            if doi:
                known_dois.add(doi)
            known_titles.add(title_norm)
            imported.append(doc)

        return {
            "imported": imported,
            "skipped_duplicates": skipped_duplicates,
            "total_parsed": len(entries),
        }
