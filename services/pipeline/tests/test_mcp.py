"""Tests for Onda 4 — Servidor MCP Local (el-orientador-mcp)."""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

os.environ.setdefault("JWT_SECRET", "test-secret-with-enough-length-32bytes")
sys.path.insert(0, str(Path(__file__).parent.parent))

from app.main import create_app
from app.mcp_stdio import process_line
from app.repo import InMemoryRepo


def _setup_mcp():
    repo = InMemoryRepo()
    app = create_app(repo=repo)
    client = TestClient(app)

    reg = client.post(
        "/auth/register",
        json={"email": "mcp@usp.br", "name": "Rafael", "password": "PasswordStrong1!"},
    )
    assert reg.status_code == 201
    token = reg.json()["token"]
    headers = {"Authorization": f"Bearer {token}"}

    proj = client.post(
        "/projects",
        headers=headers,
        json={"title": "Projeto MCP", "work": "dissertacao", "citation_style": "abnt"},
    )
    assert proj.status_code == 201
    pid = proj.json()["id"]
    return client, repo, headers, pid


def _rpc(client: TestClient, headers: dict, method: str, params: dict | None = None, req_id=1):
    return client.post(
        "/mcp",
        headers=headers,
        json={"jsonrpc": "2.0", "id": req_id, "method": method, "params": params or {}},
    )


def test_mcp_info_and_handshake():
    client, _repo, headers, _pid = _setup_mcp()

    info = client.get("/mcp/info")
    assert info.status_code == 200
    assert info.json()["tools_count"] == 9
    assert info.json()["server_info"]["name"] == "el-orientador-mcp"

    # Auth required on POST /mcp
    unauth = client.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "initialize"})
    assert unauth.status_code == 401

    init = _rpc(client, headers, "initialize", {"protocolVersion": "2025-03-26"})
    assert init.status_code == 200
    assert init.json()["result"]["serverInfo"]["name"] == "el-orientador-mcp"

    # Notification has no id -> 202
    notif = client.post(
        "/mcp",
        headers=headers,
        json={"jsonrpc": "2.0", "method": "notifications/initialized"},
    )
    assert notif.status_code == 202

    assert _rpc(client, headers, "ping").json()["result"] == {}

    tools = _rpc(client, headers, "tools/list").json()["result"]["tools"]
    assert len(tools) == 9
    assert {t["name"] for t in tools} >= {
        "list_projects",
        "list_verified_claims",
        "verify_quote_against_source",
        "get_contract_and_ai_rules",
        "get_knowledge_map",
        "generate_source_xray",
        "search_academic_repositories",
        "snowball_citations",
        "get_audio_defense_brief",
    }


def test_mcp_tools_enforce_guardrails_and_audit():
    client, repo, headers, pid = _setup_mcp()

    doc = repo.create_document(
        pid,
        {
            "title": "Artigo Base",
            "authors": ["Maria Silva"],
            "year": 2024,
            "metadata_source": "crossref",
            "analysis": "full_text",
            "status": "parsed",
        },
    )
    repo.save_pages(
        doc["id"],
        ["Este estudo investiga a auditoria de fontes acadêmicas com verificação literal por código."],
    )
    repo.add_claims(
        doc["id"],
        [
            {
                "concept": "Auditoria Epistêmica",
                "statement": "Verificação literal reduz erros de atribuição.",
                "quote": "auditoria de fontes acadêmicas com verificação literal por código",
                "page_verified": 1,
                "quote_verified": True,
                "verify_method": "exact",
                "certainty": "demonstra",
            }
        ],
        model="test",
        prompt_version="v1",
    )

    # Rejected edge memory (Regra 2)
    c2 = repo.create_concept(pid, "Plágio", "user")
    c1 = next(c["id"] for c in repo.list_concepts(pid) if c["label"] == "Auditoria Epistêmica")
    added = repo.add_edges(
        pid,
        [
            {
                "source_concept": c1,
                "target_concept": c2["id"],
                "relation": "contrasta",
                "status": "rejected",
                "confidence": 0.4,
                "display_by_default": False,
                "user_note": "Não são opostos no meu recorte.",
            }
        ],
    )
    assert len(added) == 1

    # Confirmed Contract ai_rule (GP4)
    sdoc = repo.create_source_document(pid, {"kind": "edital", "title": "Edital PPG", "origin": "upload"})
    ct = repo.create_contract(pid, sdoc["id"])
    ev = repo.create_evidence(sdoc["id"], 3, "Permitido apenas apoio de coesão textual.", True, "v1", "exact")
    item = repo.create_contract_item(
        ct["id"],
        {
            "kind": "ai_rule",
            "key": "uso_ia",
            "label": "Limite de IA",
            "value": {"restriction_level": "auxiliar_coesao"},
            "evidence_id": ev["id"],
        },
    )
    repo.transition_contract_item(item["id"], "confirmed", item["value"], "Confirmado conforme edital")

    # 1. list_verified_claims + Regra 7 audit log
    claims_call = _rpc(client, headers, "tools/call", {"name": "list_verified_claims", "arguments": {"project_id": pid}})
    claims_res = claims_call.json()["result"]["structuredContent"]
    assert claims_res["count"] == 1
    assert claims_res["claims"][0]["quote_verified"] is True
    assert any(u["action"] == "mcp:list_verified_claims" for u in repo.list_ai_usage(pid))

    # 2. verify_quote_against_source on PDF
    vq_pdf = _rpc(
        client,
        headers,
        "tools/call",
        {
            "name": "verify_quote_against_source",
            "arguments": {
                "project_id": pid,
                "document_id": doc["id"],
                "quote": "auditoria de fontes acadêmicas com verificação literal",
            },
        },
    ).json()["result"]["structuredContent"]
    assert vq_pdf["found"] is True and vq_pdf["printed_page"] == 1

    # 3. ai_blocked web_source is rejected for MCP clients (for_ai=True / GP4)
    ws_imp = client.post(
        f"/projects/{pid}/web-sources/import",
        headers=headers,
        json={
            "reader_url": "https://minhabiblioteca.edu/mcp-test",
            "title": "Livro Protegido",
            "license": {"aiBlocked": True, "excerpt": "Proibido em LLMs"},
            "pages": [{"i": 0, "p": 89, "text": "Trecho protegido que não pode ir para agentes externos."}],
        },
    )
    ws_id = ws_imp.json()["web_source"]["id"]

    blocked_vq = _rpc(
        client,
        headers,
        "tools/call",
        {
            "name": "verify_quote_against_source",
            "arguments": {
                "project_id": pid,
                "web_source_id": ws_id,
                "quote": "Trecho protegido que não pode ir para agentes",
            },
        },
    ).json()["result"]
    assert blocked_vq["isError"] is True
    assert "ai_blocked" in blocked_vq["content"][0]["text"].lower() or "bloqueado" in blocked_vq["content"][0]["text"].lower()

    blocked_xray = _rpc(
        client,
        headers,
        "tools/call",
        {"name": "generate_source_xray", "arguments": {"project_id": pid, "web_source_id": ws_id}},
    ).json()["result"]
    assert blocked_xray["isError"] is True

    # 4. get_contract_and_ai_rules exposes max_intensity=60, zone=3
    ct_res = _rpc(
        client, headers, "tools/call", {"name": "get_contract_and_ai_rules", "arguments": {"project_id": pid}}
    ).json()["result"]["structuredContent"]
    assert ct_res["max_intensity"] == 60
    assert ct_res["intensity_zone"] == 3

    # 5. get_knowledge_map preserves rejected edge + user_note
    km_res = _rpc(
        client, headers, "tools/call", {"name": "get_knowledge_map", "arguments": {"project_id": pid, "status": "rejected"}}
    ).json()["result"]["structuredContent"]
    assert len(km_res["edges"]) == 1
    assert km_res["edges"][0]["user_note"] == "Não são opostos no meu recorte."

    # 6. get_audio_defense_brief works through MCP
    ab_res = _rpc(
        client, headers, "tools/call", {"name": "get_audio_defense_brief", "arguments": {"project_id": pid}}
    ).json()["result"]["structuredContent"]
    assert ab_res["status"] == "ready"
    assert ab_res["grounded_claims_count"] == 1

    # 7. Resources list and read
    resources = _rpc(client, headers, "resources/list").json()["result"]["resources"]
    assert len(resources) == 2
    read_claims = _rpc(
        client, headers, "resources/read", {"uri": f"orientador://projects/{pid}/claims"}
    ).json()["result"]["contents"]
    parsed_claims = json.loads(read_claims[0]["text"])
    assert parsed_claims["count"] == 1


def test_mcp_stdio_bridge_line_processing():
    # Without token returns clear JSON-RPC error
    err = json.loads(
        process_line('{"jsonrpc":"2.0","id":7,"method":"tools/list"}', token="")
    )
    assert err["id"] == 7
    assert "ORIENTADOR_TOKEN" in err["error"]["message"]

    # Notifications without id return None even if token missing
    assert process_line('{"jsonrpc":"2.0","method":"notifications/initialized"}', token="") is None

    # Mocked HTTP forward returns body verbatim
    class _FakeResp:
        status = 200
        def read(self):
            return b'{"jsonrpc":"2.0","id":1,"result":{"ok":true}}'
        def __enter__(self):
            return self
        def __exit__(self, *args):
            return False

    with patch("app.mcp_stdio.urllib.request.urlopen", return_value=_FakeResp()):
        out = process_line('{"jsonrpc":"2.0","id":1,"method":"ping"}', token="jwt_abc")
    assert json.loads(out)["result"] == {"ok": True}
