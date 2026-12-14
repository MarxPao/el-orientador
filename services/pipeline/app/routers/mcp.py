"""Rotas HTTP para o Servidor MCP Local (`el-orientador-mcp`) — Onda 4."""
from __future__ import annotations

from fastapi import Body, Depends, FastAPI, Request, Response
from fastapi.security import HTTPAuthorizationCredentials

from ..mcp_server import (
    MCP_GUARDRAILS,
    MCP_PROTOCOL_VERSION,
    MCP_SERVER_INFO,
    TOOLS_SCHEMA,
    handle_mcp_request,
)
from ._ctx import AppCtx


def register_routes(app: FastAPI, ctx: AppCtx) -> None:
    @app.get("/mcp/info")
    def mcp_info():
        return {
            "online": True,
            "server_info": MCP_SERVER_INFO,
            "protocol_version": MCP_PROTOCOL_VERSION,
            "endpoint": "/api/mcp",
            "tools_count": len(TOOLS_SCHEMA),
            "tool_names": [t["name"] for t in TOOLS_SCHEMA],
            "guardrails": MCP_GUARDRAILS,
        }

    @app.post("/mcp")
    def mcp_rpc(
        request: Request,
        payload: dict | list = Body(...),
        cred: HTTPAuthorizationCredentials | None = Depends(ctx.bearer),
    ):
        user = ctx.current_user(request, cred)
        if isinstance(payload, list):
            responses = [
                r
                for item in payload
                if (r := handle_mcp_request(ctx, user, item)) is not None
            ]
            if not responses:
                return Response(status_code=202)
            return responses
        reply = handle_mcp_request(ctx, user, payload)
        if reply is None:
            return Response(status_code=202)
        return reply
