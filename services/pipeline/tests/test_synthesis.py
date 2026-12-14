"""Tests for Onda 3 — Raio-X em 15s, Áudio Crítico ('Banca em 4 Minutos') e Pranchas SVG (IG1)."""
from __future__ import annotations

import os
import sys
from pathlib import Path

from fastapi.testclient import TestClient

os.environ.setdefault("JWT_SECRET", "test-secret-with-enough-length-32bytes")
sys.path.insert(0, str(Path(__file__).parent.parent))

from app.main import create_app
from app.repo import InMemoryRepo


def _setup_auth():
    repo = InMemoryRepo()
    app = create_app(repo=repo)
    client = TestClient(app)
    r = client.post(
        "/auth/register",
        json={"email": "onda3@usp.br", "name": "Beatriz", "password": "PasswordStrong1!"},
    )
    assert r.status_code == 201
    token = r.json()["token"]
    headers = {"Authorization": f"Bearer {token}"}
    proj = client.post(
        "/projects",
        headers=headers,
        json={
            "title": "Autonomia Docente e IA",
            "work": "dissertacao",
            "citation_style": "abnt",
            "research_problem": "Como preservar rigor epistemológico em dissertações com apoio de IA?",
        },
    )
    assert proj.status_code == 201
    return client, repo, headers, proj.json()["id"]


def test_source_xray_pdf_unavailable_and_web_source():
    client, repo, headers, pid = _setup_auth()

    # Document without PDF pages nor verified claims -> honest unavailable
    d_empty = repo.create_document(
        pid,
        {
            "title": "Referência Sem Texto",
            "authors": ["Costa, R."],
            "year": 2022,
            "metadata_source": "manual",
            "analysis": "abstract_only",
            "status": "pending",
        },
    )
    r_empty = client.post(
        f"/projects/{pid}/synthesis/xray",
        headers=headers,
        json={"document_id": d_empty["id"]},
    )
    assert r_empty.status_code == 200
    assert r_empty.json()["status"] == "unavailable"
    assert r_empty.json()["blocks"] == []

    # Document with real pages + dialogue edge with second document
    d1 = repo.create_document(
        pid,
        {
            "title": "Escrita Acadêmica Auditável",
            "authors": ["Maria Silva", "João Souza"],
            "year": 2024,
            "metadata_source": "crossref",
            "analysis": "full_text",
            "status": "parsed",
        },
    )
    repo.save_pages(
        d1["id"],
        [
            (
                "Este estudo investiga o efeito da verificação determinística de citações em dissertações. "
                "A metodologia combinou experimento controlado com amostra de 48 mestrandos em universidades brasileiras. "
                "Os resultados demonstram redução de 72% em alucinações bibliográficas com p < 0,01. "
                "Como limitação principal, a amostra reduzida concentra-se em programas da região Sudeste."
            )
        ],
    )
    repo.add_claims(
        d1["id"],
        [
            {
                "concept": "Verificação Determinística",
                "statement": "Verificação por código reduziu alucinações bibliográficas.",
                "quote": "Os resultados demonstram redução de 72% em alucinações bibliográficas com p < 0,01.",
                "page_verified": 1,
                "quote_verified": True,
                "verify_method": "exact",
                "certainty": "demonstra",
            }
        ],
        model="test",
        prompt_version="v1",
    )

    d2 = repo.create_document(
        pid,
        {
            "title": "Riscos de Síntese Automática",
            "authors": ["Carlos Mendes"],
            "year": 2025,
            "metadata_source": "crossref",
            "analysis": "full_text",
            "status": "parsed",
        },
    )
    repo.add_claims(
        d2["id"],
        [
            {
                "concept": "Ilusão de Síntese",
                "statement": "Resumos em áudio suavizam controvérsias empíricas.",
                "quote": "Resumos automatizados tendem a suavizar controvérsias metodológicas entre estudos.",
                "page_verified": 14,
                "quote_verified": True,
                "verify_method": "exact",
                "certainty": "sugere",
            }
        ],
        model="test",
        prompt_version="v1",
    )
    concepts = {c["label"]: c["id"] for c in repo.list_concepts(pid)}
    repo.add_edges(
        pid,
        [
            {
                "source_concept": concepts["Verificação Determinística"],
                "target_concept": concepts["Ilusão de Síntese"],
                "relation": "contrasta",
                "status": "confirmed",
                "confidence": 0.9,
                "display_by_default": True,
            }
        ],
    )

    rx = client.post(
        f"/projects/{pid}/synthesis/xray",
        headers=headers,
        json={"document_id": d1["id"]},
    )
    assert rx.status_code == 200
    body = rx.json()
    assert body["status"] == "ready"
    assert body["source_kind"] == "pdf"
    assert len(body["blocks"]) == 5
    keys = [b["key"] for b in body["blocks"]]
    assert keys == ["question_scope", "method_sample", "main_finding", "limitations", "library_dialogue"]
    assert all(b["evidences"] for b in body["blocks"][:4])
    assert body["blocks"][3]["evidences"][0]["page_no"] == 1
    assert len(body["dialogue"]) == 1
    assert body["dialogue"][0]["relation"] == "contrasta"
    assert body["dialogue"][0]["other_document_title"] == "Riscos de Síntese Automática"

    # Web source imported with printed page 89 + ai_blocked=True
    ws_imp = client.post(
        f"/projects/{pid}/web-sources/import",
        headers=headers,
        json={
            "reader_url": "https://minhabiblioteca.edu/livro/55",
            "title": "Manual de Método",
            "license": {"aiBlocked": True, "excerpt": "Uso por IA proibido."},
            "pages": [
                {
                    "i": 0,
                    "p": 89,
                    "text": (
                        "Este capítulo analisa os protocolos de triangulação qualitativa em pesquisa educacional. "
                        "A amostra envolveu 24 entrevistas semiestruturadas analisadas por codificação axial."
                    ),
                }
            ],
        },
    )
    assert ws_imp.status_code == 201
    ws_id = ws_imp.json()["web_source"]["id"]

    rx_web = client.post(
        f"/projects/{pid}/synthesis/xray",
        headers=headers,
        json={"web_source_id": ws_id},
    )
    assert rx_web.status_code == 200
    wbody = rx_web.json()
    assert wbody["status"] == "ready"
    assert wbody["ai_blocked"] is True
    assert wbody["blocks"][0]["evidences"][0]["page_no"] == 89


def test_audio_brief_empty_and_grounded():
    client, repo, headers, pid = _setup_auth()

    # Empty project -> honest needs_evidence
    empty = client.post(
        f"/projects/{pid}/synthesis/audio-brief",
        headers=headers,
        json={"focus": "geral", "style": "estrito"},
    )
    assert empty.status_code == 200
    assert empty.json()["status"] == "needs_evidence"
    assert empty.json()["grounded_claims_count"] == 0

    # Seed verified claim + gap
    doc = repo.create_document(
        pid,
        {
            "title": "Critérios de Autoria",
            "authors": ["Lima, A."],
            "year": 2024,
            "metadata_source": "crossref",
            "analysis": "full_text",
            "status": "parsed",
        },
    )
    repo.add_claims(
        doc["id"],
        [
            {
                "concept": "Autoria Auditável",
                "statement": "Declaração explícita reduz suspeita em bancas.",
                "quote": "A rastreabilidade de citações fortalece a defesa de autoria perante a banca.",
                "page_verified": 42,
                "quote_verified": True,
                "verify_method": "exact",
                "certainty": "demonstra",
            }
        ],
        model="test",
        prompt_version="v1",
    )

    brief = client.post(
        f"/projects/{pid}/synthesis/audio-brief",
        headers=headers,
        json={"focus": "metodologia", "style": "estrito"},
    )
    assert brief.status_code == 200
    data = brief.json()
    assert data["status"] == "ready"
    assert data["grounded_claims_count"] == 1
    assert len(data["turns"]) >= 6
    assert data["turns"][0]["speaker"] == "orientador"
    assert data["turns"][1]["speaker"] == "examinador"
    assert data["turns"][0]["citations"][0]["page_no"] == 42
    assert "Banca em 4 Minutos" in data["markdown_script"]


def test_synthesis_plates_ig1_and_all_four_kinds():
    client, repo, headers, pid = _setup_auth()

    # IG1 guard: fails with 422 when project has no verified evidence
    no_ev = client.post(
        f"/projects/{pid}/synthesis/plates",
        headers=headers,
        json={"kind": "controversy_matrix", "citation_style": "abnt"},
    )
    assert no_ev.status_code == 422

    d1 = repo.create_document(
        pid,
        {
            "title": "Estudo A",
            "authors": ["Julia Lovell"],
            "year": 2011,
            "metadata_source": "crossref",
            "analysis": "full_text",
            "status": "parsed",
        },
    )
    d2 = repo.create_document(
        pid,
        {
            "title": "Estudo B",
            "authors": ["Kissinger, Henry"],
            "year": 2014,
            "metadata_source": "crossref",
            "analysis": "full_text",
            "status": "parsed",
        },
    )
    repo.add_claims(
        d1["id"],
        [
            {
                "concept": "Soberania",
                "statement": "Pressões comerciais moldaram o tratado.",
                "quote": "Commercial pressures reshaped diplomatic negotiation boundaries in 1842.",
                "page_verified": 18,
                "quote_verified": True,
                "verify_method": "exact",
                "certainty": "demonstra",
            }
        ],
        model="test",
        prompt_version="v1",
    )
    repo.add_claims(
        d2["id"],
        [
            {
                "concept": "Diplomacia",
                "statement": "Normas culturais mediaram a resposta imperial.",
                "quote": "Imperial court norms conditioned diplomatic adaptation over decades.",
                "page_verified": 42,
                "quote_verified": True,
                "verify_method": "exact",
                "certainty": "sugere",
            }
        ],
        model="test",
        prompt_version="v1",
    )
    concepts = {c["label"]: c["id"] for c in repo.list_concepts(pid)}
    repo.add_edges(
        pid,
        [
            {
                "source_concept": concepts["Soberania"],
                "target_concept": concepts["Diplomacia"],
                "relation": "contrasta",
                "status": "confirmed",
                "confidence": 0.88,
                "display_by_default": True,
            }
        ],
    )
    repo.add_gaps(
        pid,
        [
            {
                "concept_a": concepts["Soberania"],
                "concept_b": concepts["Diplomacia"],
                "searches": [],
                "found_links": 0,
                "note": "Faltam fontes primárias chinesas traduzidas",
                "status": "open",
            }
        ],
    )

    for idx, (kind, style) in enumerate(
        [
            ("controversy_matrix", "abnt"),
            ("concept_timeline", "apa"),
            ("method_pipeline", "abnt"),
            ("evidence_gap_map", "apa"),
        ]
    ):
        res = client.post(
            f"/projects/{pid}/synthesis/plates",
            headers=headers,
            json={"kind": kind, "citation_style": style},
        )
        assert res.status_code == 201, res.text
        plate = res.json()["plate"]
        assert plate["kind"] == kind
        assert len(plate["source_claim_ids"]) >= 1
        if style == "abnt":
            assert plate["citation_footer"].startswith("Fonte:")
            assert "KISSINGER" in plate["citation_footer"] or "LOVELL" in plate["citation_footer"]
        else:
            assert plate["citation_footer"].startswith("Nota.")
            assert "Kissinger" in plate["citation_footer"] or "Lovell" in plate["citation_footer"]
        if idx == 0:
            first_id = plate["id"]

    listed = client.get(f"/projects/{pid}/synthesis/plates", headers=headers)
    assert listed.status_code == 200
    assert len(listed.json()["plates"]) == 4

    deleted = client.delete(f"/projects/{pid}/synthesis/plates/{first_id}", headers=headers)
    assert deleted.status_code == 200
    assert len(client.get(f"/projects/{pid}/synthesis/plates", headers=headers).json()["plates"]) == 3
