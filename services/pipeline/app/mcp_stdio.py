"""Transporte stdio para o servidor MCP local (`el-orientador-mcp`).

Compatível com Claude Desktop, Cursor, Windsurf e Antigravity:
- Lê mensagens JSON-RPC 2.0 (1 por linha) de `sys.stdin`.
- Encaminha via HTTP Bearer JWT para `${ORIENTADOR_API_URL:-http://127.0.0.1:8000}/mcp`.
- Escreve respostas apenas em `sys.stdout`; diagnósticos vão para `sys.stderr`.
"""
from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.request
from typing import Any


def _rpc_error(req_id: Any, code: int, message: str) -> str:
    return json.dumps(
        {"jsonrpc": "2.0", "id": req_id, "error": {"code": code, "message": message}},
        ensure_ascii=False,
    )


def process_line(
    raw_line: str,
    *,
    api_url: str | None = None,
    token: str | None = None,
    timeout: float = 30.0,
) -> str | None:
    """Processa 1 linha JSON-RPC e retorna a linha de resposta (ou None para notificações)."""
    line = raw_line.strip()
    if not line:
        return None
    try:
        payload = json.loads(line)
    except json.JSONDecodeError as exc:
        return _rpc_error(None, -32700, f"JSON inválido: {exc}")

    req_id = payload.get("id") if isinstance(payload, dict) else None
    resolved_token = (token if token is not None else os.environ.get("ORIENTADOR_TOKEN", "")).strip()
    if not resolved_token:
        if req_id is None and isinstance(payload, dict) and str(payload.get("method", "")).startswith("notifications/"):
            return None
        return _rpc_error(
            req_id,
            -32000,
            "ORIENTADOR_TOKEN não configurado. Copie seu token JWT na aba Referências › Scanner Web.",
        )

    base = (api_url or os.environ.get("ORIENTADOR_API_URL") or "http://127.0.0.1:8000").rstrip("/")
    req = urllib.request.Request(
        f"{base}/mcp",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {resolved_token}",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            if resp.status == 202:
                return None
            raw = resp.read().decode("utf-8").strip()
            return raw or None
    except urllib.error.HTTPError as err:
        detail = err.read().decode("utf-8", errors="ignore")[:300]
        return _rpc_error(req_id, -32001, f"Erro HTTP {err.code} do El Orientador: {detail}")
    except Exception as exc:
        return _rpc_error(req_id, -32002, f"Falha ao conectar ao El Orientador local ({base}): {exc}")


def main() -> int:
    for line in sys.stdin:
        reply = process_line(line)
        if reply is not None:
            sys.stdout.write(reply + "\n")
            sys.stdout.flush()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
