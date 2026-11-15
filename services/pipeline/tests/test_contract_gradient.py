"""T8.4 — Gradiente de Autonomia bloqueado por ai_rule confirmada (GP4, Variante A).

Verifica que:
  - ai_rule confirmada com restriction_level='proibida' bloqueia intensidade > 15 (Zona 1)
  - ai_rule confirmada com restriction_level='auxiliar_ortografia' bloqueia > 35 (Zona 2)
  - ai_rule confirmada com restriction_level='com_declaracao' permite todo o gradiente
  - ai_rule rejected ou suggested não bloqueia
  - Projeto sem ai_rule confirmada não é afetado
  - Rejeição auditável de ai_rule (ConfirmationEvent gravado, GP4)
"""
import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

os.environ.setdefault("JWT_SECRET", "test-secret-with-enough-length-32bytes")
sys.path.insert(0, str(Path(__file__).parent.parent))

from app.main import create_app
from app.repo import InMemoryRepo
from app.contract import ai_rule_max_intensity, intensity_zone
from app.security import create_token, hash_password


# ── helpers ───────────────────────────────────────────────────────────────────

def _make_app_client(repo):
    app = create_app(repo=repo, llm_factory=lambda: None)
    app.state.repo = repo
    return TestClient(app)


def _register_and_project(client, repo, email="aluno@test.br"):
    repo.create_user(email, "Aluno", hash_password("pass"))
    user = repo.get_user_by_email(email)
    headers = {"Authorization": f"Bearer {create_token(user['id'])}"}
    proj = client.post(
        "/projects",
        json={"title": "Proposta Mestrado", "work": "pre_projeto_mestrado"},
        headers=headers,
    )
    assert proj.status_code == 201
    project_id = proj.json()["id"]
    return project_id, headers


def _seed_confirmed_ai_rule(repo, project_id: str, restriction_level: str) -> dict:
    """Cria SourceDocument → Contract → Evidence → ContractItem(ai_rule, confirmed)."""
    sd = repo.create_source_document(project_id, {
        "kind": "edital", "title": "Edital PPGE 2027", "origin": "upload",
    })
    contract = repo.create_contract(project_id, sd["id"])
    quote = "É vedado o uso de ferramentas de inteligência artificial na redação do projeto."
    ev = repo.create_evidence(sd["id"], page=1, quote=quote,
                              verified=True, verifier_version="v0.1", match_kind="exact")
    item = repo.create_contract_item(contract["id"], {
        "kind": "ai_rule",
        "key": "ai_rule.restricao",
        "label": "Restrição de IA",
        "value": {"restriction_level": restriction_level, "text": quote},
        "evidence_id": ev["id"],
    })
    # Confirm
    repo.transition_contract_item(
        item["id"], "confirmed",
        value_snapshot={"restriction_level": restriction_level},
        user_input=restriction_level,
    )
    return item


def _section_id(client, project_id: str, headers: dict) -> str:
    secs = client.get(f"/projects/{project_id}/sections", headers=headers).json()
    return secs[0]["id"]


# ── Testes de domínio ─────────────────────────────────────────────────────────

class TestAiRuleMaxIntensity:
    def test_proibida_returns_15(self):
        assert ai_rule_max_intensity({"restriction_level": "proibida"}) == 15

    def test_auxiliar_ortografia_returns_35(self):
        assert ai_rule_max_intensity({"restriction_level": "auxiliar_ortografia"}) == 35

    def test_auxiliar_coesao_returns_60(self):
        assert ai_rule_max_intensity({"restriction_level": "auxiliar_coesao"}) == 60

    def test_com_declaracao_returns_100(self):
        assert ai_rule_max_intensity({"restriction_level": "com_declaracao"}) == 100

    def test_unknown_level_returns_15(self):
        assert ai_rule_max_intensity({"restriction_level": "desconhecido"}) == 15

    def test_missing_level_returns_15(self):
        assert ai_rule_max_intensity({}) == 15

    def test_non_dict_returns_15(self):
        assert ai_rule_max_intensity(None) == 15
        assert ai_rule_max_intensity("proibida") == 15

    def test_intensity_zone_mapping(self):
        assert intensity_zone(0) == 1
        assert intensity_zone(15) == 1
        assert intensity_zone(16) == 2
        assert intensity_zone(35) == 2
        assert intensity_zone(36) == 3
        assert intensity_zone(60) == 3
        assert intensity_zone(61) == 4
        assert intensity_zone(80) == 4
        assert intensity_zone(81) == 5
        assert intensity_zone(100) == 5


class TestGetActiveAiRule:
    def test_no_contract_returns_none(self):
        repo = InMemoryRepo()
        assert repo.get_active_ai_rule("nonexistent-project") is None

    def test_suggested_rule_not_returned(self):
        repo = InMemoryRepo()
        user = repo.create_user("u@t.br", "U", hash_password("p"))
        proj = repo.create_project(user["id"], {"title": "P", "work": "tcc"})
        sd = repo.create_source_document(proj["id"], {"kind": "edital", "title": "E", "origin": "upload"})
        contract = repo.create_contract(proj["id"], sd["id"])
        ev = repo.create_evidence(sd["id"], 1, "É vedado o uso de ferramentas de inteligência artificial.",
                                   True, "v0.1", "exact")
        repo.create_contract_item(contract["id"], {
            "kind": "ai_rule", "key": "ai_rule.1", "label": "Regra IA",
            "value": {"restriction_level": "proibida"}, "evidence_id": ev["id"],
        })
        # Still suggested — should not block
        assert repo.get_active_ai_rule(proj["id"]) is None

    def test_most_restrictive_rule_returned_when_multiple(self):
        repo = InMemoryRepo()
        user = repo.create_user("u@t.br", "U", hash_password("p"))
        proj = repo.create_project(user["id"], {"title": "P", "work": "tcc"})
        sd = repo.create_source_document(proj["id"], {"kind": "edital", "title": "E", "origin": "upload"})
        c = repo.create_contract(proj["id"], sd["id"])
        ev1 = repo.create_evidence(sd["id"], 1, "É vedado o uso de ferramentas de inteligência artificial.",
                                    True, "v0.1", "exact")
        ev2 = repo.create_evidence(sd["id"], 2, "Revisão ortográfica com IA é permitida nos textos submetidos.",
                                    True, "v0.1", "exact")
        item1 = repo.create_contract_item(c["id"], {
            "kind": "ai_rule", "key": "ai_rule.veda", "label": "Veda",
            "value": {"restriction_level": "proibida"}, "evidence_id": ev1["id"],
        })
        item2 = repo.create_contract_item(c["id"], {
            "kind": "ai_rule", "key": "ai_rule.orto", "label": "Ortografia",
            "value": {"restriction_level": "auxiliar_ortografia"}, "evidence_id": ev2["id"],
        })
        repo.transition_contract_item(item1["id"], "confirmed", {"restriction_level": "proibida"}, "proibida")
        repo.transition_contract_item(item2["id"], "confirmed", {"restriction_level": "auxiliar_ortografia"}, "auxiliar_ortografia")
        active = repo.get_active_ai_rule(proj["id"])
        # Most restrictive: proibida (max 15)
        assert active is not None
        assert active["value"]["restriction_level"] == "proibida"


# ── Testes de integração GP4 (via HTTP) ───────────────────────────────────────

class TestGP4Gradient:
    def test_no_ai_rule_allows_any_intensity(self):
        """Sem ai_rule confirmada, qualquer intensidade é permitida."""
        repo = InMemoryRepo()
        client = _make_app_client(repo)
        project_id, headers = _register_and_project(client, repo)
        sec_id = _section_id(client, project_id, headers)
        # Request intensity=70 (coauthor) — without evidence it returns 422 for a different reason,
        # but NOT 403 from GP4
        res = client.post(
            f"/projects/{project_id}/sections/{sec_id}/ai-assist",
            json={"mode": "coauthor", "intensity": 70, "instruction": "expandir"},
            headers=headers,
        )
        assert res.status_code != 403

    def test_proibida_blocks_intensity_above_15(self):
        """ai_rule proibida: intensidade > 15 retorna 403."""
        repo = InMemoryRepo()
        client = _make_app_client(repo)
        project_id, headers = _register_and_project(client, repo)
        _seed_confirmed_ai_rule(repo, project_id, "proibida")
        sec_id = _section_id(client, project_id, headers)

        for intensity in [16, 35, 50, 70, 90]:
            res = client.post(
                f"/projects/{project_id}/sections/{sec_id}/ai-assist",
                json={"intensity": intensity, "instruction": "teste"},
                headers=headers,
            )
            assert res.status_code == 403, f"intensity={intensity} should be blocked"
            assert "GP4" in res.json()["detail"]

    def test_proibida_allows_intensity_15_or_below(self):
        """ai_rule proibida: intensidade <= 15 não é bloqueada por GP4 (pode falhar por outra razão)."""
        repo = InMemoryRepo()
        client = _make_app_client(repo)
        project_id, headers = _register_and_project(client, repo)
        _seed_confirmed_ai_rule(repo, project_id, "proibida")
        sec_id = _section_id(client, project_id, headers)

        # intensity=15 with explicit mode=polish is in Zona 1 (teto da regra)
        # The endpoint also blocks intensity <= 15 with no mode (422), but mode=polish is explicit
        res = client.post(
            f"/projects/{project_id}/sections/{sec_id}/ai-assist",
            json={"mode": "polish", "intensity": 15, "instruction": "teste"},
            headers=headers,
        )
        # GP4 should NOT block (intensity == max_allowed). May still fail for other reasons (no content).
        assert res.status_code != 403

    def test_auxiliar_ortografia_blocks_above_35(self):
        """ai_rule auxiliar_ortografia: intensidade > 35 retorna 403."""
        repo = InMemoryRepo()
        client = _make_app_client(repo)
        project_id, headers = _register_and_project(client, repo)
        _seed_confirmed_ai_rule(repo, project_id, "auxiliar_ortografia")
        sec_id = _section_id(client, project_id, headers)

        for intensity in [36, 60, 70, 100]:
            res = client.post(
                f"/projects/{project_id}/sections/{sec_id}/ai-assist",
                json={"intensity": intensity, "instruction": "teste"},
                headers=headers,
            )
            assert res.status_code == 403, f"intensity={intensity} should be blocked"

    def test_auxiliar_ortografia_allows_up_to_35(self):
        """ai_rule auxiliar_ortografia: intensidade <= 35 passa o GP4."""
        repo = InMemoryRepo()
        client = _make_app_client(repo)
        project_id, headers = _register_and_project(client, repo)
        _seed_confirmed_ai_rule(repo, project_id, "auxiliar_ortografia")
        sec_id = _section_id(client, project_id, headers)

        res = client.post(
            f"/projects/{project_id}/sections/{sec_id}/ai-assist",
            json={"mode": "polish", "intensity": 30, "instruction": "teste"},
            headers=headers,
        )
        assert res.status_code != 403

    def test_com_declaracao_allows_full_gradient(self):
        """ai_rule com_declaracao: qualquer intensidade é permitida."""
        repo = InMemoryRepo()
        client = _make_app_client(repo)
        project_id, headers = _register_and_project(client, repo)
        _seed_confirmed_ai_rule(repo, project_id, "com_declaracao")
        sec_id = _section_id(client, project_id, headers)

        res = client.post(
            f"/projects/{project_id}/sections/{sec_id}/ai-assist",
            json={"intensity": 90, "instruction": "redigir"},
            headers=headers,
        )
        assert res.status_code != 403

    def test_suggested_rule_does_not_block(self):
        """ai_rule ainda em 'suggested' não bloqueia (apenas confirmada bloqueia)."""
        repo = InMemoryRepo()
        client = _make_app_client(repo)
        project_id, headers = _register_and_project(client, repo)
        # Seed but do NOT confirm
        sd = repo.create_source_document(project_id, {"kind": "edital", "title": "E", "origin": "upload"})
        contract = repo.create_contract(project_id, sd["id"])
        ev = repo.create_evidence(sd["id"], 1,
                                   "É vedado o uso de ferramentas de inteligência artificial na redação.",
                                   True, "v0.1", "exact")
        repo.create_contract_item(contract["id"], {
            "kind": "ai_rule", "key": "ai_rule.1", "label": "Regra IA",
            "value": {"restriction_level": "proibida"}, "evidence_id": ev["id"],
        })
        sec_id = _section_id(client, project_id, headers)
        res = client.post(
            f"/projects/{project_id}/sections/{sec_id}/ai-assist",
            json={"intensity": 70, "instruction": "expandir"},
            headers=headers,
        )
        assert res.status_code != 403

    def test_rejected_rule_does_not_block_and_logs_event(self):
        """ai_rule rejeitada não bloqueia, e ConfirmationEvent foi gravado (GP4 auditável)."""
        repo = InMemoryRepo()
        client = _make_app_client(repo)
        project_id, headers = _register_and_project(client, repo)

        sd = repo.create_source_document(project_id, {"kind": "edital", "title": "E", "origin": "upload"})
        contract = repo.create_contract(project_id, sd["id"])
        ev = repo.create_evidence(sd["id"], 1,
                                   "É vedado o uso de ferramentas de inteligência artificial na redação.",
                                   True, "v0.1", "exact")
        item = repo.create_contract_item(contract["id"], {
            "kind": "ai_rule", "key": "ai_rule.1", "label": "Regra IA",
            "value": {"restriction_level": "proibida"}, "evidence_id": ev["id"],
        })
        # Reject with justification (GP4 requirement)
        res = client.patch(
            f"/contract-items/{item['id']}",
            json={"state": "rejected", "user_input": "Orientador confirmou que restrição não se aplica."},
            headers=headers,
        )
        assert res.status_code == 200

        # Confirm ConfirmationEvent was recorded
        events = repo.list_confirmation_events(item["id"])
        assert len(events) == 1
        assert events[0]["from_state"] == "suggested"
        assert events[0]["to_state"] == "rejected"
        assert events[0]["user_input"] is not None

        # ai-assist at any intensity must NOT be blocked (rule is rejected)
        sec_id = _section_id(client, project_id, headers)
        res = client.post(
            f"/projects/{project_id}/sections/{sec_id}/ai-assist",
            json={"intensity": 70, "instruction": "expandir"},
            headers=headers,
        )
        assert res.status_code != 403
