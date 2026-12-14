"""Servidor MCP Local (`el-orientador-mcp`) — Onda 4.

Expõe claims verificados, verificador determinístico de citações, Contrato + Gradiente de
Autonomia, mapa de conhecimento com memória de rejeições, Raio-X 15s, Áudio Crítico e busca
federada via JSON-RPC 2.0 (Model Context Protocol 2025-03-26).

Invariantes (`AGENTS.md`):
- Regra 1: nenhuma citação sem verificação por código; `list_verified_claims` filtra `quote_verified=True`.
- Regra 2: `get_knowledge_map` devolve `rejected` + `user_note` para o agente nunca re-sugerir vínculos rejeitados.
- Regra 6 / GP4: qualquer leitura de fonte web via MCP força `for_ai=True` (bloqueando `ai_blocked=True`).
- Regra 7: toda execução vinculada a um `project_id` é registrada em `repo.log_ai_usage`.
"""
from __future__ import annotations

import json
import re
from typing import Any

from .contract import ai_rule_max_intensity, intensity_zone
from .pipeline.verify_quotes import verify_quote
from .repositories import federated_search, snowball_by_doi
from .routers._ctx import AppCtx
from .synthesis import generate_audio_brief, generate_source_xray
from .web_scanner import (
    ExtensionOfflineError,
    LicenseAiBlockedError,
    PdfContentProvider,
    WebReadError,
    WebSourceContentProvider,
    verify_web_source_quote,
)

MCP_PROTOCOL_VERSION = "2025-03-26"
MCP_SERVER_INFO = {"name": "el-orientador-mcp", "version": "0.4.0"}
MCP_GUARDRAILS = [
    "Regra 1: apenas claims com quote_verified=true e conferência determinística de página.",
    "Regra 2: memória explícita de ligações rejected e user_note preservada no grafo.",
    "Regra 6 / GP4: fontes web com ai_blocked=true são bloqueadas para agentes MCP (for_ai=true).",
    "Regra 7: toda chamada vinculada a projeto grava log em ai_usage_log para declaração CNPq.",
]


class McpToolError(RuntimeError):
    """Erro de execução ou violação de guardrail dentro de uma ferramenta MCP."""


TOOLS_SCHEMA: list[dict[str, Any]] = [
    {
        "name": "list_projects",
        "description": "Lista os projetos acadêmicos pertencentes ao estudante autenticado.",
        "inputSchema": {
            "type": "object",
            "properties": {},
            "additionalProperties": False,
        },
    },
    {
        "name": "list_verified_claims",
        "description": "Lista exclusivamente fichamentos (claims) cuja citação literal e página foram verificadas por código (Regra 1).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "project_id": {"type": "string", "description": "UUID do projeto."},
                "concept": {"type": "string", "description": "Filtro opcional pelo nome do conceito."},
                "limit": {"type": "integer", "minimum": 1, "maximum": 100, "default": 30},
            },
            "required": ["project_id"],
            "additionalProperties": False,
        },
    },
    {
        "name": "verify_quote_against_source",
        "description": (
            "Confere deterministicamente via verify_quotes.py se um trecho literal existe em um PDF "
            "ou fonte web indexada, preservando a página impressa real. Recusa fontes web com ai_blocked=true."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "project_id": {"type": "string", "description": "UUID do projeto."},
                "quote": {"type": "string", "description": "Trecho literal (mínimo 20 caracteres)."},
                "document_id": {"type": "string", "description": "UUID de documento PDF da biblioteca."},
                "web_source_id": {"type": "string", "description": "UUID de fonte web indexada no Scanner."},
                "expected_page": {"type": "integer", "description": "Página esperada opcional (impressa)."},
            },
            "required": ["project_id", "quote"],
            "additionalProperties": False,
        },
    },
    {
        "name": "get_contract_and_ai_rules",
        "description": "Retorna os contratos do edital, itens confirmados e o teto do Gradiente de Autonomia (GP4).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "project_id": {"type": "string", "description": "UUID do projeto."},
            },
            "required": ["project_id"],
            "additionalProperties": False,
        },
    },
    {
        "name": "get_knowledge_map",
        "description": (
            "Retorna conceitos, arestas (inclusive rejeitadas com user_note, Regra 2) e lacunas abertas do projeto."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "project_id": {"type": "string", "description": "UUID do projeto."},
                "status": {
                    "type": "string",
                    "enum": ["confirmed", "suggested", "rejected"],
                    "description": "Filtro opcional pelo status da ligação.",
                },
            },
            "required": ["project_id"],
            "additionalProperties": False,
        },
    },
    {
        "name": "generate_source_xray",
        "description": "Gera o Raio-X estruturado em 5 blocos de um PDF ou fonte web (bloqueado se ai_blocked=true).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "project_id": {"type": "string", "description": "UUID do projeto."},
                "document_id": {"type": "string"},
                "web_source_id": {"type": "string"},
            },
            "required": ["project_id"],
            "additionalProperties": False,
        },
    },
    {
        "name": "search_academic_repositories",
        "description": "Busca paralela em repositórios acadêmicos abertos (SciELO, BDTD/CAPES, OpenAlex, Semantic Scholar).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "Termos de busca acadêmica."},
                "source": {
                    "type": "string",
                    "enum": ["all", "scielo", "bdtd", "openalex", "semantic_scholar"],
                    "default": "all",
                },
                "oa_only": {"type": "boolean", "default": False},
                "limit": {"type": "integer", "minimum": 1, "maximum": 20, "default": 8},
            },
            "required": ["query"],
            "additionalProperties": False,
        },
    },
    {
        "name": "snowball_citations",
        "description": "Explora artigos que citam ou são citados por um DOI (Semantic Scholar / OpenAlex).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "doi": {"type": "string", "description": "DOI semente (ex.: 10.1590/exemplo)."},
                "direction": {
                    "type": "string",
                    "enum": ["citations", "references"],
                    "default": "citations",
                },
                "limit": {"type": "integer", "minimum": 1, "maximum": 20, "default": 8},
            },
            "required": ["doi"],
            "additionalProperties": False,
        },
    },
    {
        "name": "get_audio_defense_brief",
        "description": "Gera o roteiro estruturado Orientador x Examinador ('Banca em 4 Minutos') ancorado em claims verificados.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "project_id": {"type": "string", "description": "UUID do projeto."},
                "focus": {"type": "string", "enum": ["geral", "metodologia", "tensoes"], "default": "geral"},
                "style": {"type": "string", "enum": ["estrito", "construtivo"], "default": "estrito"},
            },
            "required": ["project_id"],
            "additionalProperties": False,
        },
    },
]


def _require_project(ctx: AppCtx, user: dict, project_id: Any) -> dict:
    if not isinstance(project_id, str) or not project_id.strip():
        raise McpToolError("Parâmetro obrigatório 'project_id' ausente.")
    try:
        return ctx.accessible_project(user, project_id.strip())
    except Exception as exc:
        raise McpToolError(f"Projeto não encontrado ou sem permissão: {project_id}") from exc


def _audit_tool(ctx: AppCtx, project_id: str | None, tool_name: str, target_ref: str | None = None) -> None:
    if not project_id:
        return
    try:
        ctx.repo.log_ai_usage(
            project_id,
            f"mcp:{tool_name}",
            target_ref,
            "external-mcp",
            MCP_SERVER_INFO["version"],
        )
    except Exception:
        pass


def _build_contract_payload(ctx: AppCtx, project_id: str) -> dict[str, Any]:
    contracts = ctx.repo.list_contracts(project_id) if hasattr(ctx.repo, "list_contracts") else []
    enriched = []
    for ct in contracts:
        items = ctx.repo.list_contract_items(ct["id"]) if hasattr(ctx.repo, "list_contract_items") else []
        gaps = ctx.repo.list_gaps_contract(ct["id"]) if hasattr(ctx.repo, "list_gaps_contract") else []
        enriched.append(
            {
                "id": ct["id"],
                "source_doc_id": ct.get("source_doc_id"),
                "status": ct.get("status"),
                "items": items,
                "gaps": gaps,
            }
        )
    active_rule = ctx.repo.get_active_ai_rule(project_id) if hasattr(ctx.repo, "get_active_ai_rule") else None
    max_intensity = ai_rule_max_intensity(active_rule.get("value") if active_rule else None)
    return {
        "project_id": project_id,
        "active_ai_rule": active_rule,
        "max_intensity": max_intensity,
        "intensity_zone": intensity_zone(max_intensity),
        "contracts": enriched,
    }


def _build_claims_payload(ctx: AppCtx, project_id: str, concept: str | None = None, limit: int = 30) -> dict[str, Any]:
    docs = {d["id"]: d for d in ctx.repo.list_documents(project_id)}
    claims = [c for c in ctx.repo.list_project_claims(project_id) if c.get("quote_verified")]
    if concept and concept.strip():
        needle = concept.strip().casefold()
        claims = [c for c in claims if needle in str(c.get("concept") or "").casefold()]
    items = []
    for cl in claims[: max(1, min(int(limit), 100))]:
        doc = docs.get(cl.get("document_id")) or {}
        items.append(
            {
                "claim_id": cl["id"],
                "document_id": cl.get("document_id"),
                "document_title": doc.get("title"),
                "authors": doc.get("authors") or [],
                "year": doc.get("year"),
                "concept_id": cl.get("concept_id"),
                "concept": cl.get("concept"),
                "statement": cl.get("statement"),
                "quote": cl.get("quote"),
                "page_no": int(cl.get("page_no") or 1),
                "certainty": cl.get("certainty") or "desconhecido",
                "verify_method": cl.get("verify_method") or "exact",
                "quote_verified": True,
            }
        )
    return {"project_id": project_id, "count": len(items), "claims": items}


def _exec_tool(ctx: AppCtx, user: dict, name: str, args: dict[str, Any]) -> dict[str, Any]:
    if name == "list_projects":
        projects = ctx.repo.list_projects(user["id"])
        return {
            "projects": [
                {
                    "id": p["id"],
                    "title": p.get("title"),
                    "work": p.get("work"),
                    "citation_style": p.get("citation_style"),
                    "deadline": p.get("deadline"),
                    "research_problem": p.get("research_problem"),
                }
                for p in projects
            ]
        }

    if name == "list_verified_claims":
        pid = str(args.get("project_id") or "")
        _require_project(ctx, user, pid)
        _audit_tool(ctx, pid, name)
        return _build_claims_payload(
            ctx,
            pid,
            concept=args.get("concept"),
            limit=int(args.get("limit") or 30),
        )

    if name == "verify_quote_against_source":
        pid = str(args.get("project_id") or "")
        _require_project(ctx, user, pid)
        quote = str(args.get("quote") or "").strip()
        if len(quote) < 20:
            raise McpToolError("Informe um trecho literal com pelo menos 20 caracteres.")
        doc_id = args.get("document_id")
        ws_id = args.get("web_source_id")
        expected_page = args.get("expected_page")
        if not doc_id and not ws_id:
            raise McpToolError("Informe document_id ou web_source_id.")

        _audit_tool(ctx, pid, name, str(ws_id or doc_id))

        if ws_id:
            ws = ctx.repo.get_web_source(pid, str(ws_id))
            if not ws:
                raise McpToolError("Fonte web não encontrada no projeto.")
            if ws.get("ai_blocked"):
                raise McpToolError(
                    f"Acesso via MCP bloqueado pela licença da editora ({ws.get('license_excerpt') or 'ai_blocked=true'})."
                )
            pages = ctx.web_scanner.get_cached_pages(ws["id"])
            if not pages and ws.get("page_index"):
                try:
                    pages = WebSourceContentProvider(ctx.web_scanner, ws).read_pages(
                        ws["page_index"][:16],
                        for_ai=True,
                    )
                except (LicenseAiBlockedError, ExtensionOfflineError, WebReadError) as exc:
                    raise McpToolError(str(exc)) from exc
            return verify_web_source_quote(
                quote,
                pages,
                expected_page=int(expected_page) if expected_page is not None else None,
                ai_blocked=bool(ws.get("ai_blocked")),
                for_ai=True,
            )

        doc = ctx.repo.get_document(str(doc_id))
        if not doc or doc.get("project_id") != pid:
            raise McpToolError("Documento não encontrado no projeto.")
        pdf_pages = PdfContentProvider(ctx.repo, doc["id"]).read_pages()
        if not pdf_pages:
            raise McpToolError("O documento não possui texto extraído para verificação.")
        texts = [p["text"] for p in pdf_pages]
        res = verify_quote(
            quote,
            texts,
            expected_page=int(expected_page) if expected_page is not None else None,
        )
        matched_quote = (
            texts[res.page - 1][res.start : res.end]
            if res.found and res.page is not None and res.start is not None and res.end is not None
            else None
        )
        return {
            "found": res.found,
            "method": res.method,
            "printed_page": res.page,
            "start": res.start,
            "end": res.end,
            "verified_quote": matched_quote,
        }

    if name == "get_contract_and_ai_rules":
        pid = str(args.get("project_id") or "")
        _require_project(ctx, user, pid)
        _audit_tool(ctx, pid, name)
        return _build_contract_payload(ctx, pid)

    if name == "get_knowledge_map":
        pid = str(args.get("project_id") or "")
        _require_project(ctx, user, pid)
        _audit_tool(ctx, pid, name)
        concepts = ctx.repo.list_concepts(pid)
        labels = {c["id"]: c["label"] for c in concepts}
        edges = ctx.repo.list_edges(pid)
        status_filter = args.get("status")
        if status_filter:
            edges = [e for e in edges if e.get("status") == status_filter]
        gaps = ctx.repo.list_gaps(pid)
        return {
            "project_id": pid,
            "concepts": concepts,
            "edges": [
                {
                    "id": e.get("id"),
                    "source_concept": e.get("source_concept"),
                    "source_label": labels.get(e.get("source_concept"), ""),
                    "target_concept": e.get("target_concept"),
                    "target_label": labels.get(e.get("target_concept"), ""),
                    "relation": e.get("relation"),
                    "status": e.get("status"),
                    "user_note": e.get("user_note"),
                }
                for e in edges
            ],
            "gaps": gaps,
        }

    if name == "generate_source_xray":
        pid = str(args.get("project_id") or "")
        _require_project(ctx, user, pid)
        doc_id = args.get("document_id")
        ws_id = args.get("web_source_id")
        if not doc_id and not ws_id:
            raise McpToolError("Informe document_id ou web_source_id.")
        if ws_id:
            ws = ctx.repo.get_web_source(pid, str(ws_id))
            if not ws:
                raise McpToolError("Fonte web não encontrada no projeto.")
            if ws.get("ai_blocked"):
                raise McpToolError(
                    f"Raio-X via MCP bloqueado pela licença da editora ({ws.get('license_excerpt') or 'ai_blocked=true'})."
                )
        _audit_tool(ctx, pid, name, str(ws_id or doc_id))
        try:
            return generate_source_xray(
                ctx.repo,
                ctx.web_scanner,
                pid,
                document_id=str(doc_id) if doc_id else None,
                web_source_id=str(ws_id) if ws_id else None,
                client=ctx.client,
            )
        except (LookupError, ExtensionOfflineError, WebReadError) as exc:
            raise McpToolError(str(exc)) from exc

    if name == "search_academic_repositories":
        query = str(args.get("query") or "").strip()
        if len(query) < 2:
            raise McpToolError("Informe ao menos 2 caracteres em 'query'.")
        return federated_search(
            query=query,
            source=str(args.get("source") or "all"),
            oa_only=bool(args.get("oa_only", False)),
            limit=max(1, min(int(args.get("limit") or 8), 20)),
        )

    if name == "snowball_citations":
        doi = str(args.get("doi") or "").strip()
        if not doi:
            raise McpToolError("Parâmetro 'doi' obrigatório.")
        return snowball_by_doi(
            doi=doi,
            direction=str(args.get("direction") or "citations"),
            limit=max(1, min(int(args.get("limit") or 8), 20)),
        )

    if name == "get_audio_defense_brief":
        pid = str(args.get("project_id") or "")
        _require_project(ctx, user, pid)
        _audit_tool(ctx, pid, name)
        focus = str(args.get("focus") or "geral")
        style = str(args.get("style") or "estrito")
        return generate_audio_brief(ctx.repo, pid, focus=focus, style=style, client=ctx.client)

    raise McpToolError(f"Ferramenta desconhecida: {name}")


def _list_resources(ctx: AppCtx, user: dict) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for p in ctx.repo.list_projects(user["id"]):
        pid = p["id"]
        title = p.get("title") or pid
        out.append(
            {
                "uri": f"orientador://projects/{pid}/claims",
                "name": f"Claims verificados — {title}",
                "description": "Lista JSON de citações literalmente verificadas por código.",
                "mimeType": "application/json",
            }
        )
        out.append(
            {
                "uri": f"orientador://projects/{pid}/contract",
                "name": f"Contrato & Regras de IA — {title}",
                "description": "Requisitos de edital confirmados e teto do Gradiente de Autonomia.",
                "mimeType": "application/json",
            }
        )
    return out


_RESOURCE_RE = re.compile(r"^orientador://projects/([^/]+)/(claims|contract)$")


def _read_resource(ctx: AppCtx, user: dict, uri: str) -> dict[str, Any]:
    m = _RESOURCE_RE.match(uri.strip())
    if not m:
        raise McpToolError(f"Recurso MCP não encontrado: {uri}")
    pid, kind = m.group(1), m.group(2)
    _require_project(ctx, user, pid)
    _audit_tool(ctx, pid, f"resource:{kind}")
    payload = _build_claims_payload(ctx, pid, limit=100) if kind == "claims" else _build_contract_payload(ctx, pid)
    return {
        "contents": [
            {
                "uri": uri,
                "mimeType": "application/json",
                "text": json.dumps(payload, ensure_ascii=False, indent=2),
            }
        ]
    }


def _jsonrpc_ok(req_id: Any, result: Any) -> dict[str, Any]:
    return {"jsonrpc": "2.0", "id": req_id, "result": result}


def _jsonrpc_err(req_id: Any, code: int, message: str) -> dict[str, Any]:
    return {"jsonrpc": "2.0", "id": req_id, "error": {"code": code, "message": message}}


def handle_mcp_request(ctx: AppCtx, user: dict, payload: Any) -> dict[str, Any] | None:
    """Despacha uma mensagem JSON-RPC 2.0 MCP; retorna None para notificações."""
    if not isinstance(payload, dict) or payload.get("jsonrpc") != "2.0" or not isinstance(payload.get("method"), str):
        req_id = payload.get("id") if isinstance(payload, dict) else None
        return _jsonrpc_err(req_id, -32600, "Requisição JSON-RPC 2.0 inválida.")

    req_id = payload.get("id")
    method = payload["method"]
    params = payload.get("params") or {}

    if method.startswith("notifications/") and req_id is None:
        return None

    if method == "initialize":
        return _jsonrpc_ok(
            req_id,
            {
                "protocolVersion": MCP_PROTOCOL_VERSION,
                "capabilities": {
                    "tools": {"listChanged": False},
                    "resources": {"subscribe": False, "listChanged": False},
                },
                "serverInfo": MCP_SERVER_INFO,
                "instructions": (
                    "Servidor local do El Orientador. Toda afirmação deve referenciar claims verificados "
                    "(quote_verified=true) e respeitar o teto do Contrato e bloqueios ai_blocked."
                ),
            },
        )

    if method == "ping":
        return _jsonrpc_ok(req_id, {})

    if method == "tools/list":
        return _jsonrpc_ok(req_id, {"tools": TOOLS_SCHEMA})

    if method == "tools/call":
        if not isinstance(params, dict) or not isinstance(params.get("name"), str):
            return _jsonrpc_err(req_id, -32602, "Parâmetro 'name' obrigatório em tools/call.")
        tool_name = params["name"]
        tool_args = params.get("arguments") or {}
        if not isinstance(tool_args, dict):
            return _jsonrpc_err(req_id, -32602, "Parâmetro 'arguments' deve ser um objeto JSON.")
        try:
            result = _exec_tool(ctx, user, tool_name, tool_args)
            return _jsonrpc_ok(
                req_id,
                {
                    "content": [{"type": "text", "text": json.dumps(result, ensure_ascii=False, indent=2)}],
                    "structuredContent": result,
                    "isError": False,
                },
            )
        except McpToolError as exc:
            return _jsonrpc_ok(
                req_id,
                {
                    "content": [{"type": "text", "text": str(exc)}],
                    "isError": True,
                },
            )

    if method == "resources/list":
        return _jsonrpc_ok(req_id, {"resources": _list_resources(ctx, user)})

    if method == "resources/read":
        if not isinstance(params, dict) or not isinstance(params.get("uri"), str):
            return _jsonrpc_err(req_id, -32602, "Parâmetro 'uri' obrigatório em resources/read.")
        try:
            return _jsonrpc_ok(req_id, _read_resource(ctx, user, params["uri"]))
        except McpToolError as exc:
            return _jsonrpc_err(req_id, -32004, str(exc))

    if req_id is None:
        return None
    return _jsonrpc_err(req_id, -32601, f"Método MCP não suportado: {method}")
