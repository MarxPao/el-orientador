"""Candidatos a conceito da Árvore (Sprint 9, T9.12 e T9.13).

  POST /projects/{id}/concepts/extract          — lê palavras-chave e definições das fontes (?use_llm=true: + LLM)
  POST /projects/{id}/concepts/{cid}/promote    — o aluno adiciona um candidato à árvore
"""
from __future__ import annotations

from fastapi import Depends, FastAPI, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials

from ._ctx import AppCtx
from ..concept_quality import store_deterministic_concepts
from ..pipeline.extract_concepts import store_llm_concepts


def register_routes(app: FastAPI, ctx: AppCtx) -> None:
    bearer = ctx.bearer

    def _current_user(
        request: Request,
        cred: HTTPAuthorizationCredentials | None = Depends(bearer),
    ) -> dict:
        return ctx.current_user(request, cred)

    # ── POST /projects/{id}/concepts/{cid}/promote ───────────────────────────
    # The student adds a candidate to the tree (their choice, recorded as created_by = user).

    @app.post("/projects/{project_id}/concepts/{concept_id}/promote")
    def promote_concept(project_id: str, concept_id: str, user: dict = Depends(_current_user)):
        ctx.owned_project(user, project_id)
        if not ctx.repo.promote_concept(project_id, concept_id):
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Conceito não encontrado.")
        return next(c for c in ctx.repo.list_concepts(project_id) if c["id"] == concept_id)

    # ── POST /projects/{id}/concepts/extract ─────────────────────────────────
    # Reads what each source already lists (author keywords) or defines. Local and deterministic: no LLM.

    # With ?use_llm=true it also asks the configured model for terms each source defines (each call is
    # recorded in ai_usage_log). The default never calls a model.

    @app.post("/projects/{project_id}/concepts/extract")
    def extract_concepts(project_id: str, use_llm: bool = False, user: dict = Depends(_current_user)):
        ctx.owned_project(user, project_id)
        client = ctx.client
        if use_llm and (client is None or not getattr(client, "available", True)):
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE,
                                "Nenhum modelo de IA está configurado. A leitura local continua disponível.")
        added = llm_added = read = 0
        for doc in ctx.repo.list_documents(project_id):
            pages = ctx.repo.get_pages(doc["id"])
            if not pages:
                continue
            read += 1
            added += store_deterministic_concepts(ctx.repo, doc["id"], pages, doc.get("title") or "")
            if use_llm:
                llm_added += store_llm_concepts(ctx.repo, doc, pages, client)
        return {"documents_read": read, "concept_claims_added": added, "llm_concepts_added": llm_added}
