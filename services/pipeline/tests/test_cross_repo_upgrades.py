"""Tests for cross-repo upgrades ported from de-jure, psi, and teacher-ai-app."""
from __future__ import annotations

import io
import os
import sys
from pathlib import Path

from docx import Document
from fastapi.testclient import TestClient

os.environ.setdefault("JWT_SECRET", "test-secret-with-enough-length-32bytes")
sys.path.insert(0, str(Path(__file__).parent.parent))

from app.ai_diagnostics import build_ai_health, estimate_local_ollama_window
from app.devils_advocate import challenge_thesis, detect_numeric_contradictions
from app.export_docx import build_docx_manuscript
from app.main import create_app
from app.pipeline.verify_quotes import verify_quote
from app.repo import InMemoryRepo
from app.report_integrity import (
    compute_integrity_seal,
    generate_ai_transparency_statement,
    validate_report_grounding,
)
from app.reports import generate_advisor_report_payload
from app.tabular_review import extract_book_map, run_tabular_review


def _register(client: TestClient, email: str = "aluna@usp.br", name: str = "Aluna") -> dict[str, str]:
    r = client.post("/auth/register", json={"email": email, "password": "password123", "name": name})
    assert r.status_code == 201
    return {"Authorization": f"Bearer {r.json()['token']}"}


# 1. Pin-Cite word boundary guard (de-jure/pincite.py)
def test_pincite_blocks_partial_word_false_positive():
    pages = [
        "O tribunal decidiu que é ilegal a cobrança de juros abusivos neste contrato bancário."
    ]
    bad = verify_quote("legal a cobrança de juros abusivos", pages)
    assert not bad.found
    good = verify_quote("ilegal a cobrança de juros abusivos", pages)
    assert good.found and good.method == "exact" and good.page == 1


# 2. Book Map & Verified Tabular Review (teacher-ai-app/bookMap + de-jure/revisao_tabular)
def test_book_map_detects_chapters_and_falls_back_to_blocks():
    chapter_pages = [
        "CAPÍTULO 1: Fundamentos Históricos\nNeste capítulo discutimos a formação institucional no século XIX.",
        "Continuação da discussão do capítulo 1 com análise documental de arquivos públicos.",
        "CAPÍTULO 2: Metodologia Empírica\nAplicamos entrevistas semiestruturadas com vinte e quatro docentes.",
        "Detalhamento dos critérios de codificação e validação dos dados empíricos.",
    ]
    bm = extract_book_map(chapter_pages, title="Manual de Pesquisa")
    assert bm["total_pages"] == 4
    assert bm["has_chapters"] is True
    assert len(bm["parts"]) == 2
    assert bm["parts"][0]["start_page"] == 1 and bm["parts"][0]["end_page"] == 2
    assert bm["parts"][1]["start_page"] == 3 and bm["parts"][1]["end_page"] == 4

    plain_pages = [f"Parágrafo contínuo de análise textual na página {i} sem título estrutural." for i in range(1, 22)]
    bm_plain = extract_book_map(plain_pages, title="Artigo Longo")
    assert bm_plain["has_chapters"] is False
    assert len(bm_plain["parts"]) == 2
    assert bm_plain["parts"][0]["start_page"] == 1 and bm_plain["parts"][1]["end_page"] == 21


class _FakeTabularLLM:
    model = "gemini-4-hydrogen"
    fast_model = "gemini-3.5-flash-lite"
    last_model_used = "gemini-3.5-flash-lite"

    def complete_json(self, system: str, user: str, schema: dict, **kwargs) -> dict:
        return {
            "answers": [
                {
                    "question": "Qual é o problema de pesquisa?",
                    "answer": "Investiga a evasão no ciclo básico de engenharia.",
                    "page": 1,
                    "quote": "este estudo investiga a evasão no ciclo básico de engenharia pública",
                },
                {
                    "question": "Qual foi a amostra analisada?",
                    "answer": "Foram entrevistados 800 estudantes em cinco anos.",
                    "page": 1,
                    "quote": "citação inventada pelo modelo que não consta em lugar algum",
                },
                {
                    "question": "Quais limitações são citadas?",
                    "answer": "nao_consta",
                    "page": 1,
                    "quote": "",
                },
            ]
        }


def test_tabular_review_verifies_quotes_deterministically_and_exports_csv():
    docs = [
        {
            "id": "doc-1",
            "title": "Evasão na Engenharia",
            "authors": ["Silva, A."],
            "year": 2023,
            "pages": [
                "Introdução: este estudo investiga a evasão no ciclo básico de engenharia pública no Brasil.",
            ],
            "claims": [],
        }
    ]
    questions = [
        "Qual é o problema de pesquisa?",
        "Qual foi a amostra analisada?",
        "Quais limitações são citadas?",
    ]
    res = run_tabular_review(docs, questions=questions, client=_FakeTabularLLM())
    assert res["summary"]["mode"] == "llm_verified"
    assert res["summary"]["verified_count"] == 1
    assert res["summary"]["unverified_count"] == 1
    assert res["summary"]["not_found_count"] == 1

    cells = res["rows"][0]["cells"]
    assert cells[0]["status"] == "verified" and cells[0]["verified"] is True and cells[0]["page"] == 1
    assert cells[1]["status"] == "unverified" and cells[1]["verified"] is False
    assert cells[2]["status"] == "not_found" and cells[2]["verified"] is False
    assert "Evasão na Engenharia" in res["csv"]

    # Deterministic mode without LLM: returns literal hint for human review, never green verified
    det = run_tabular_review(docs, questions=["Qual é o problema de pesquisa?"], client=None)
    assert det["summary"]["mode"] == "deterministic"
    assert det["rows"][0]["cells"][0]["status"] == "unverified"
    assert det["rows"][0]["cells"][0]["verified"] is False
    assert det["rows"][0]["cells"][0]["method"] == "keyword_hint"
    assert det["rows"][0]["cells"][0]["quote"]


# 3. Devil's Advocate & Numeric Contradictions (de-jure/advogado_do_diabo + contradicoes)
def test_devils_advocate_contradictions_and_route():
    repo = InMemoryRepo()
    app = create_app(repo=repo, client=None)
    client = TestClient(app)
    headers = _register(client)

    proj = client.post("/projects", json={"title": "Evasão Universitária", "work": "tcc"}, headers=headers).json()
    pid = proj["id"]
    doc = repo.create_document(pid, {"title": "Censo Discente", "authors": ["Costa, R."], "year": 2022})
    repo.save_pages(doc["id"], [
        "Entretanto, os dados da pesquisa sobre evasão universitária indicam que apenas 18% dos alunos abandonaram no primeiro ano.",
    ])
    repo.add_claims(
        doc["id"],
        [
            {
                "concept": "Evasão",
                "statement": "Entretanto, a taxa observada foi menor que a hipótese inicial.",
                "quote": "Entretanto, os dados da pesquisa sobre evasão universitária indicam que apenas 18% dos alunos abandonaram no primeiro ano.",
                "page_no": 1,
                "page_verified": 1,
                "quote_verified": True,
                "verify_method": "exact",
            }
        ],
        model="test",
        prompt_version="extract_v1",
    )

    contradictions = detect_numeric_contradictions(
        "A evasão universitária atinge 45% dos ingressantes no primeiro ano.",
        [{"id": doc["id"], "title": doc["title"], "pages": repo.get_pages(doc["id"])}],
    )
    assert len(contradictions) == 1
    assert contradictions[0]["kind"] == "percentual"
    assert "45%" in contradictions[0]["thesis_value"]

    r = client.post(
        f"/projects/{pid}/devils-advocate",
        json={"thesis": "A evasão universitária atinge 45% dos ingressantes no primeiro ano.", "limit": 5},
        headers=headers,
    )
    assert r.status_code == 200
    body = r.json()
    assert body["mode"] == "deterministic"
    assert len(body["attacks"]) == 1
    assert len(body["numeric_contradictions"]) == 1
    assert "18%" in body["examiner_challenge"]


# 4. Report Integrity, Grounding Validator & DOCX SHA-256 Seal
def test_report_integrity_seal_grounding_and_docx_footer():
    repo = InMemoryRepo()
    user = repo.create_user("a@usp.br", "Autora", "hash")
    proj = repo.create_project(user["id"], {"title": "Tese de Mestrado", "work": "dissertacao"})
    pid = proj["id"]
    repo.save_progress_nodes(pid, [{"node_key": "tema_delimitacao", "status": "available"}])
    repo.log_ai_usage(pid, "gate", "tema_delimitacao", "gemini-4-hydrogen", "v1")

    payload = generate_advisor_report_payload(repo, pid, proj)
    # Rule 9: 0 words -> human_pct must NOT be 100
    assert payload["manuscript"]["authorship_prism"]["total_words"] == 0
    assert payload["manuscript"]["authorship_prism"]["human_pct"] is None
    assert payload["grounding_check"]["is_valid"] is True
    assert payload["integrity_seal"]["algorithm"] == "SHA-256"
    assert len(payload["integrity_seal"]["sha256"]) == 64
    assert "DECLARAÇÃO FORMAL DE TRANSPARÊNCIA" in payload["ai_declaration_text"]

    # Tampered count fails grounding check
    tampered = {**payload, "knowledge_map": {**payload["knowledge_map"], "documents_count": 99}}
    check = validate_report_grounding(tampered, repo, pid)
    assert check["is_valid"] is False
    assert any(v["field"] == "documents_count" for v in check["violations"])

    # Empty AI usage statement states zero AI calls
    p2 = repo.create_project(user["id"], {"title": "Projeto Manual", "work": "tcc"})
    decl_empty = generate_ai_transparency_statement(repo, p2["id"], p2)
    assert "não foram registradas interações" in decl_empty

    # Exported DOCX contains SHA-256 audit footer
    buf = build_docx_manuscript(repo, pid, proj)
    doc = Document(io.BytesIO(buf.read()))
    footer_text = "\n".join(p.text for p in doc.sections[0].footer.paragraphs)
    assert "Auditoria de Integridade SHA-256:" in footer_text


# 5. AI Diagnostics & Ollama RAM Window (de-jure/janela_local + teacher-ai-app/byokValidator)
class _QuotaLLM:
    model = "gemini-4-hydrogen"
    fast_model = "gemini-3.5-flash-lite"

    def complete_json(self, system: str, user: str, schema: dict, **kwargs) -> dict:
        raise RuntimeError("HTTP 429 RESOURCE_EXHAUSTED quota exceeded")


class _HealthyLLM:
    model = "gemini-4-hydrogen"
    fast_model = "gemini-3.5-flash-lite"
    last_model_used = "gemini-3.5-flash-lite"

    def complete_json(self, system: str, user: str, schema: dict, **kwargs) -> dict:
        return {"ok": True}


def test_ai_diagnostics_and_ollama_window():
    low_ram = estimate_local_ollama_window(ram_available_bytes=2 * 1024**3)
    assert low_ram["fits_minimum"] is False and low_ram["safe_window"] == 0

    plenty_ram = estimate_local_ollama_window(ram_available_bytes=16 * 1024**3)
    assert plenty_ram["fits_minimum"] is True and plenty_ram["safe_window"] >= 4096

    quota_health = build_ai_health(_QuotaLLM(), probe=True)
    assert quota_health["configured"] is True
    assert quota_health["status_code"] == "quota_exceeded"

    app = create_app(repo=InMemoryRepo(), client=None)
    client = TestClient(app)
    headers = _register(client, email="diag@usp.br")
    r_none = client.get("/system/ai-health", headers=headers)
    assert r_none.status_code == 200
    assert r_none.json()["status_code"] == "not_configured"

    app_ok = create_app(repo=InMemoryRepo(), client=_HealthyLLM())
    client_ok = TestClient(app_ok)
    headers_ok = _register(client_ok, email="diag2@usp.br")
    r_probe = client_ok.post("/system/ai-health/probe", headers=headers_ok)
    assert r_probe.status_code == 200
    assert r_probe.json()["status_code"] == "ready"
    assert isinstance(r_probe.json()["latency_ms"], int)
