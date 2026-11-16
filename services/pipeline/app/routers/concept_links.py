"""Ligações sugeridas entre conceitos (Sprint 9, T9.6).

  POST /projects/{id}/prerequisites/suggest — o LLM julga pares candidatos; salva `suggested` com trecho verificado
"""
from __future__ import annotations

from fastapi import Depends, FastAPI, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials

from ._ctx import AppCtx
from ..concept_links import suggest_prerequisites


def register_routes(app: FastAPI, ctx: AppCtx) -> None:
    bearer = ctx.bearer

    def _current_user(
        request: Request,
        cred: HTTPAuthorizationCredentials | None = Depends(bearer),
    ) -> dict:
        return ctx.current_user(request, cred)

    @app.post("/projects/{project_id}/prerequisites/suggest")
    def suggest(project_id: str, user: dict = Depends(_current_user)):
        ctx.owned_project(user, project_id)
        client = ctx.client
        if client is None or not getattr(client, "available", True):
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE,
                                "Nenhum modelo de IA está configurado. Você ainda pode ligar conceitos à mão.")
        return suggest_prerequisites(ctx.repo, project_id, client)
