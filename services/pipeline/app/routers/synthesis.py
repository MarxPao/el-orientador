"""Rotas da Onda 3 — Raio-X em 15s, Áudio Crítico ('Banca em 4 Minutos') e Pranchas SVG."""
from __future__ import annotations

from fastapi import Depends, FastAPI, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials

from ..main_models import AudioBriefIn, SourceXRayIn, SynthesisPlateCreateIn
from ..synthesis import (
    InsufficientEvidenceError,
    build_synthesis_plate,
    generate_audio_brief,
    generate_source_xray,
)
from ..web_scanner import ExtensionOfflineError, LicenseAiBlockedError, WebReadError
from ._ctx import AppCtx


def register_routes(app: FastAPI, ctx: AppCtx) -> None:
    @app.post("/projects/{project_id}/synthesis/xray")
    def create_source_xray(
        project_id: str,
        body: SourceXRayIn,
        request: Request,
        cred: HTTPAuthorizationCredentials | None = Depends(ctx.bearer),
    ):
        user = ctx.current_user(request, cred)
        ctx.accessible_project(user, project_id)
        if not body.document_id and not body.web_source_id:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                "Informe document_id ou web_source_id para gerar o Raio-X.",
            )
        try:
            return generate_source_xray(
                ctx.repo,
                ctx.web_scanner,
                project_id,
                document_id=body.document_id,
                web_source_id=body.web_source_id,
                client=ctx.client,
            )
        except LookupError as exc:
            raise HTTPException(status.HTTP_404_NOT_FOUND, str(exc)) from exc
        except LicenseAiBlockedError as exc:
            raise HTTPException(status.HTTP_403_FORBIDDEN, str(exc)) from exc
        except ExtensionOfflineError as exc:
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from exc
        except WebReadError as exc:
            raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(exc)) from exc

    @app.post("/projects/{project_id}/synthesis/audio-brief")
    def create_audio_brief(
        project_id: str,
        body: AudioBriefIn,
        request: Request,
        cred: HTTPAuthorizationCredentials | None = Depends(ctx.bearer),
    ):
        user = ctx.current_user(request, cred)
        ctx.accessible_project(user, project_id)
        return generate_audio_brief(
            ctx.repo,
            project_id,
            focus=body.focus,
            style=body.style,
            client=ctx.client,
        )

    @app.get("/projects/{project_id}/synthesis/plates")
    def list_plates(
        project_id: str,
        request: Request,
        cred: HTTPAuthorizationCredentials | None = Depends(ctx.bearer),
    ):
        user = ctx.current_user(request, cred)
        ctx.accessible_project(user, project_id)
        return {"plates": ctx.repo.list_synthesis_plates(project_id)}

    @app.post("/projects/{project_id}/synthesis/plates", status_code=201)
    def create_plate(
        project_id: str,
        body: SynthesisPlateCreateIn,
        request: Request,
        cred: HTTPAuthorizationCredentials | None = Depends(ctx.bearer),
    ):
        user = ctx.current_user(request, cred)
        ctx.owned_project(user, project_id)
        try:
            payload = build_synthesis_plate(
                ctx.repo,
                project_id,
                kind=body.kind,
                title=body.title,
                concept_id=body.concept_id,
                citation_style=body.citation_style,
            )
        except InsufficientEvidenceError as exc:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc
        plate = ctx.repo.create_synthesis_plate(project_id, payload)
        return {"plate": plate}

    @app.delete("/projects/{project_id}/synthesis/plates/{plate_id}")
    def remove_plate(
        project_id: str,
        plate_id: str,
        request: Request,
        cred: HTTPAuthorizationCredentials | None = Depends(ctx.bearer),
    ):
        user = ctx.current_user(request, cred)
        ctx.owned_project(user, project_id)
        removed = ctx.repo.delete_synthesis_plate(project_id, plate_id)
        if not removed:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Prancha de síntese não encontrada.")
        return {"deleted": True}
