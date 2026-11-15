"""Testes dos GP Gates: GP3, GP5 e GP6.

GP3: Texto inteiro do trabalho NUNCA é gerado pela IA.
     - draft mode produz no máximo um parágrafo (< 500 palavras no scaffold sem LLM)
     - O router de Contrato não tem nenhum endpoint de geração de texto

GP5: Nota, pontuação ou probabilidade de aprovação NUNCA é apresentada como previsão.
     - Itens de Contrato não contêm campos nota/score/probabilidade
     - Coerência não emite previsão de nota
     - DOCX não contém strings de previsão de aprovação

GP6: Declaração de IA inclui TODAS as ações do ai_usage_log.
     - N entradas no log → N linhas na tabela do DOCX (+ 1 header)
     - 0 entradas → placeholder (declaração não omitida)
     - Aviso explícito quando verificação de paráfrases está indisponível
"""
from __future__ import annotations

import io
import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

os.environ.setdefault("JWT_SECRET", "test-secret-with-enough-length-32bytes")
sys.path.insert(0, str(Path(__file__).parent.parent))

from app.main import create_app
from app.repo import InMemoryRepo
from app.authorship import draft_evidence_paragraph
from app.export_docx import build_docx_manuscript
from app.security import create_token, hash_password
import docx as _docx


# ── helpers ───────────────────────────────────────────────────────────────────

def _make_app_client(repo):
    app = create_app(repo=repo, llm_factory=lambda: None)
    app.state.repo = repo
    return TestClient(app)


def _register_and_project(repo, client, email="aluno@gp@test.br"):
    repo.create_user(email, "Aluno", hash_password("pass"))
    user = repo.get_user_by_email(email)
    headers = {"Authorization": f"Bearer {create_token(user['id'])}"}
    proj = client.post(
        "/projects",
        json={"title": "TCC GP Gates", "work": "tcc"},
        headers=headers,
    )
    assert proj.status_code == 201
    return proj.json()["id"], headers, user


def _add_verified_claim(repo, project_id: str):
    doc = repo.create_document(project_id, {
        "title": "Artigo Teste", "storage_path": "test.pdf",
        "mime_type": "application/pdf", "file_size": 1,
    })
    repo.add_claims(
        doc["id"],
        [{
            "concept": "Metodologias ativas",
            "statement": "Metodologias ativas reduzem evasão.",
            "quote": "A adoção de metodologias ativas eleva a retenção escolar em 28%.",
            "page_verified": 5,
            "quote_verified": True,
            "verify_method": "exact",
        }],
        model="test",
        prompt_version="v0.1",
    )
    return doc["id"]


def _section_id(client, project_id: str, headers: dict) -> str:
    secs = client.get(f"/projects/{project_id}/sections", headers=headers).json()
    return secs[0]["id"]


# ═══════════════════════════════════════════════════════════════════════════════
# GP3 — Texto inteiro do trabalho nunca gerado pela IA
# ═══════════════════════════════════════════════════════════════════════════════

class TestGP3:
    def test_draft_scaffold_without_llm_is_bounded(self):
        """GP3: scaffold sem LLM não ultrapassa palavras de um parágrafo (< 500)."""
        claims = [
            {
                "concept": "Metodologia",
                "statement": "X eleva Y.",
                "quote": "A adoção de metodologias ativas eleva a retenção escolar em 28%.",
                "document_id": "doc-1",
                "page_no": 5,
            },
            {
                "concept": "Formação docente",
                "statement": "Sem formação, o método tem limites.",
                "quote": "Sem formação continuada o método ativo enfrenta limitações severas.",
                "document_id": "doc-1",
                "page_no": 9,
            },
        ]
        docs_by_id = {"doc-1": {"authors": ["Silva"], "year": 2025}}
        text = draft_evidence_paragraph(claims, docs_by_id, "Metodologia", client=None)
        words = len(text.split())
        assert words < 500, f"GP3: scaffold gerou {words} palavras — deve ser no máximo um parágrafo"

    def test_draft_via_http_without_llm_is_bounded(self):
        """GP3: draft via HTTP sem LLM retorna texto de no máximo um parágrafo."""
        repo = InMemoryRepo()
        client = _make_app_client(repo)
        project_id, headers, _ = _register_and_project(repo, client)
        _add_verified_claim(repo, project_id)
        sec_id = _section_id(client, project_id, headers)

        res = client.post(
            f"/projects/{project_id}/sections/{sec_id}/ai-assist",
            json={"mode": "draft", "instruction": "Articular com o problema da evasão"},
            headers=headers,
        )
        assert res.status_code == 200
        words = len(res.json()["generated_text"].split())
        assert words < 500, f"GP3: draft gerou {words} palavras — deve ser no máximo um parágrafo"

    def test_contract_router_has_no_text_generation_endpoint(self):
        """GP3: o router de Contrato não tem nenhuma rota que gere texto do manuscrito."""
        import importlib, inspect
        contract_router = importlib.import_module("app.routers.contract")
        source = inspect.getsource(contract_router)
        for forbidden in ("draft_evidence_paragraph", "coauthor_with_evidence",
                          "polish_academic_text", "generate_text", "generated_text"):
            assert forbidden not in source, (
                f"GP3: router de Contrato contém referência a '{forbidden}' — "
                "o Contrato não deve gerar texto do manuscrito"
            )

    def test_draft_max_claims_used_is_three(self):
        """GP3: draft_evidence_paragraph usa no máximo 3 citações (limitador de scope)."""
        claims = [
            {"concept": f"C{i}", "statement": "X.", "quote": f"Trecho verificado de teste número {i}.",
             "document_id": "d", "page_no": i}
            for i in range(10)
        ]
        docs_by_id = {"d": {"authors": ["Autor"], "year": 2025}}
        text = draft_evidence_paragraph(claims, docs_by_id, "Seção", client=None)
        # Only 3 authors should appear (selected[:3])
        counts = text.count("Autor afirma")
        assert counts <= 3, f"GP3: draft_evidence_paragraph usou {counts} citações; máximo é 3"


# ═══════════════════════════════════════════════════════════════════════════════
# GP5 — Nota ou probabilidade de aprovação nunca apresentada como previsão
# ═══════════════════════════════════════════════════════════════════════════════

_GRADE_FIELDS = {"nota", "nota_prevista", "score", "probabilidade", "probabilidade_aprovacao",
                 "predicted_grade", "approval_probability", "grade_prediction"}
_GRADE_STRINGS = ("nota prevista", "probabilidade de aprovação", "predicted grade",
                  "approval probability", "score previsto")


class TestGP5:
    def test_contract_item_response_has_no_grade_fields(self):
        """GP5: a resposta do endpoint de Contrato não contém campos de previsão de nota."""
        repo = InMemoryRepo()
        client = _make_app_client(repo)
        project_id, headers, _ = _register_and_project(repo, client)

        create_res = client.post(
            f"/projects/{project_id}/contracts",
            json={"source_doc": {"kind": "edital", "title": "Edital", "origin": "upload"}},
            headers=headers,
        )
        assert create_res.status_code == 201
        contract_id = create_res.json()["contract"]["id"]
        source_doc_id = create_res.json()["source_document"]["id"]

        ev = repo.create_evidence(source_doc_id, 1,
                                   "O projeto deve ter no mínimo 20 páginas de desenvolvimento.",
                                   True, "v0.1", "exact")
        repo.create_contract_item(contract_id, {
            "kind": "criterion", "key": "crit.tamanho", "label": "Tamanho mínimo",
            "value": {"min_pages": 20}, "evidence_id": ev["id"],
        })

        res = client.get(f"/projects/{project_id}/contracts/{contract_id}", headers=headers)
        assert res.status_code == 200
        body = res.json()

        for item in body.get("items", []):
            item_keys = set(item.keys())
            assert not (item_keys & _GRADE_FIELDS), (
                f"GP5: item de Contrato contém campos de previsão: {item_keys & _GRADE_FIELDS}"
            )
            if isinstance(item.get("value"), dict):
                val_keys = set(item["value"].keys())
                assert not (val_keys & _GRADE_FIELDS), (
                    f"GP5: value do item contém campos de previsão: {val_keys & _GRADE_FIELDS}"
                )

    def test_coherence_check_has_no_grade_predictions(self):
        """GP5: a verificação de coerência não contém previsão de nota."""
        repo = InMemoryRepo()
        client = _make_app_client(repo)
        project_id, headers, _ = _register_and_project(repo, client)

        res = client.get(f"/projects/{project_id}/coherence", headers=headers)
        assert res.status_code == 200
        alerts = res.json()
        for alert in alerts:
            alert_keys = set(alert.keys())
            assert not (alert_keys & _GRADE_FIELDS), (
                f"GP5: alerta de coerência contém campos de previsão: {alert_keys & _GRADE_FIELDS}"
            )
            msg = str(alert.get("message", "")).lower()
            for s in _GRADE_STRINGS:
                assert s not in msg, f"GP5: coerência contém string proibida: {s!r}"

    def test_docx_has_no_grade_prediction_strings(self):
        """GP5: o DOCX exportado não contém strings de previsão de nota ou aprovação."""
        repo = InMemoryRepo()
        user = repo.create_user("u@gp5.br", "U", hash_password("p"))
        project = repo.create_project(user["id"], {"title": "TCC", "work": "tcc"})
        project["owner_name"] = "U"
        repo.create_section(project["id"], "Introdução", None, 0, content={
            "type": "doc",
            "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Texto."}]}]
        })

        buf = build_docx_manuscript(repo, project["id"], project,
                                    omit_ai_declaration=False, unreviewed_paraphrases=0)
        doc = _docx.Document(buf)
        all_text = " ".join(p.text for p in doc.paragraphs).lower()
        for s in _GRADE_STRINGS:
            assert s not in all_text, f"GP5: DOCX contém string proibida: {s!r}"

    def test_patch_contract_item_response_has_no_grade_fields(self):
        """GP5: PATCH /contract-items/{id} não retorna previsão de nota."""
        repo = InMemoryRepo()
        client = _make_app_client(repo)
        project_id, headers, _ = _register_and_project(repo, client)
        create_res = client.post(
            f"/projects/{project_id}/contracts",
            json={"source_doc": {"kind": "edital", "title": "E", "origin": "upload"}},
            headers=headers,
        )
        contract_id = create_res.json()["contract"]["id"]
        source_doc_id = create_res.json()["source_document"]["id"]
        ev = repo.create_evidence(source_doc_id, 1,
                                   "O candidato deve apresentar currículo com publicações anteriores.",
                                   True, "v0.1", "exact")
        item = repo.create_contract_item(contract_id, {
            "kind": "criterion", "key": "crit.curriculo", "label": "Currículo",
            "value": None, "evidence_id": ev["id"],
        })

        res = client.patch(f"/contract-items/{item['id']}",
                           json={"state": "confirmed"}, headers=headers)
        assert res.status_code == 200
        response_keys = set(res.json().keys())
        assert not (response_keys & _GRADE_FIELDS), (
            f"GP5: PATCH retornou campos de previsão: {response_keys & _GRADE_FIELDS}"
        )


# ═══════════════════════════════════════════════════════════════════════════════
# GP6 — Declaração de IA inclui TODAS as ações do ai_usage_log
# ═══════════════════════════════════════════════════════════════════════════════

def _build_project_with_logs(n_logs: int):
    """Monta repo+project com n_logs entradas no ai_usage_log."""
    repo = InMemoryRepo()
    user = repo.create_user("u@gp6.br", "U", hash_password("p"))
    project = repo.create_project(user["id"], {"title": "TCC GP6", "work": "tcc"})
    project["owner_name"] = "U"
    repo.create_section(project["id"], "Introdução", None, 0, content={
        "type": "doc",
        "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Texto."}]}]
    })
    for i in range(n_logs):
        repo.log_ai_usage(project["id"], f"acao_{i}", f"sec-{i}", f"model-{i}", f"prompt-v{i}")
    return repo, project


class TestGP6:
    def _docx_table_data_rows(self, repo, project):
        buf = build_docx_manuscript(
            repo, project["id"], project,
            omit_ai_declaration=False, unreviewed_paraphrases=0,
        )
        doc = _docx.Document(buf)
        ai_table = None
        for t in doc.tables:
            if t.rows and t.rows[0].cells[0].text == "Ação":
                ai_table = t
                break
        assert ai_table is not None, "GP6: tabela de IA não encontrada no DOCX"
        return len(ai_table.rows) - 1  # subtract header row

    def test_all_log_entries_appear_in_docx_table(self):
        """GP6: N entradas no ai_usage_log → N linhas de dados na tabela do DOCX."""
        for n in [1, 3, 5]:
            repo, project = _build_project_with_logs(n)
            data_rows = self._docx_table_data_rows(repo, project)
            assert data_rows == n, (
                f"GP6: {n} entradas no log, mas tabela tem {data_rows} linhas de dados"
            )

    def test_zero_log_entries_uses_placeholder_row(self):
        """GP6: 0 entradas → 1 linha placeholder (declaração não é omitida)."""
        repo, project = _build_project_with_logs(0)
        data_rows = self._docx_table_data_rows(repo, project)
        assert data_rows == 1, (
            f"GP6: sem entradas no log, tabela deveria ter 1 linha placeholder; tem {data_rows}"
        )

    def test_docx_declaration_included_when_requires_disclosure(self):
        """GP6: declaração obrigatória aparece no DOCX quando requires_disclosure=True."""
        repo = InMemoryRepo()
        user = repo.create_user("u@gp6b.br", "U", hash_password("p"))
        project = repo.create_project(user["id"], {"title": "TCC", "work": "tcc"})
        project["owner_name"] = "U"
        repo.create_section(project["id"], "Introdução", None, 0, content={
            "type": "doc",
            "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Texto."}]}]
        })
        repo.log_ai_usage(project["id"], "draft_section", "sec-1", "gemini", "draft_v1")

        buf = build_docx_manuscript(
            repo, project["id"], project,
            omit_ai_declaration=False, unreviewed_paraphrases=0,
        )
        doc = _docx.Document(buf)
        all_text = " ".join(p.text for p in doc.paragraphs)
        assert "DECLARAÇÃO DE USO DE FERRAMENTAS DE INTELIGÊNCIA ARTIFICIAL" in all_text, (
            "GP6: declaração de uso de IA ausente no DOCX"
        )

    def test_unavailable_paraphrase_verification_signals_in_docx(self):
        """GP6: quando verificação de paráfrases está indisponível, DOCX deve avisar explicitamente."""
        repo = InMemoryRepo()
        user = repo.create_user("u@gp6c.br", "U", hash_password("p"))
        project = repo.create_project(user["id"], {"title": "TCC", "work": "tcc"})
        project["owner_name"] = "U"
        repo.create_section(project["id"], "Introdução", None, 0, content={
            "type": "doc",
            "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Texto."}]}]
        })

        buf = build_docx_manuscript(
            repo, project["id"], project,
            omit_ai_declaration=False,
            unreviewed_paraphrases=None,  # indisponível
        )
        doc = _docx.Document(buf)
        all_text = " ".join(p.text for p in doc.paragraphs)
        assert "verificação automatizada de paráfrases de IA estava indisponível" in all_text, (
            "GP6: aviso de verificação indisponível ausente no DOCX"
        )

    def test_docx_log_table_contains_action_names(self):
        """GP6: a tabela do DOCX contém os nomes das ações reais do log."""
        repo = InMemoryRepo()
        user = repo.create_user("u@gp6d.br", "U", hash_password("p"))
        project = repo.create_project(user["id"], {"title": "TCC", "work": "tcc"})
        project["owner_name"] = "U"
        repo.create_section(project["id"], "Introdução", None, 0, content={
            "type": "doc",
            "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Texto."}]}]
        })
        repo.log_ai_usage(project["id"], "draft_section", "sec-1", "gemini", "draft_v1")
        repo.log_ai_usage(project["id"], "polish_text", "sec-1", "gemini", "polish_v1")

        buf = build_docx_manuscript(
            repo, project["id"], project,
            omit_ai_declaration=False, unreviewed_paraphrases=0,
        )
        doc = _docx.Document(buf)
        ai_table = next(
            (t for t in doc.tables if t.rows and t.rows[0].cells[0].text == "Ação"), None
        )
        assert ai_table is not None
        action_cells = [ai_table.rows[i].cells[0].text for i in range(1, len(ai_table.rows))]
        assert "draft_section" in action_cells, "GP6: 'draft_section' ausente na tabela do DOCX"
        assert "polish_text" in action_cells, "GP6: 'polish_text' ausente na tabela do DOCX"
