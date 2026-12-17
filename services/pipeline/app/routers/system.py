"""System diagnostics endpoints: AI health & live probe + local Ollama window."""
from __future__ import annotations

from fastapi import Depends, FastAPI, Request
from fastapi.security import HTTPAuthorizationCredentials

from ..ai_diagnostics import build_ai_health
from ._ctx import AppCtx


def register_routes(app: FastAPI, ctx: AppCtx) -> None:
    @app.get("/system/ai-health")
    def get_system_ai_health(
        request: Request,
        cred: HTTPAuthorizationCredentials | None = Depends(ctx.bearer),
    ):
        ctx.current_user(request, cred)
        return build_ai_health(ctx.client, probe=False)

    @app.post("/system/ai-health/probe")
    def post_system_ai_health_probe(
        request: Request,
        cred: HTTPAuthorizationCredentials | None = Depends(ctx.bearer),
    ):
        ctx.current_user(request, cred)
        return build_ai_health(ctx.client, probe=True)
