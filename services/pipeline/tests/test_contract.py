"""Testes do Motor de Contrato — GP1, GP2, GP4 e state machine.

GP1: ContractItem só é criado com Evidence.verified = True.
GP2: Confirmação de deadline/ai_rule exige user_input não vazio.
GP4: Rejeição de ai_rule exige justificativa em user_input.
State machine: apenas transições permitidas funcionam.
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
from app.contract import (
    GP1Violation,
    GP2Violation,
    InvalidTransition,
    assert_evidence_verified,
    validate_transition,
    validate_rejection,
)
from app.security import create_token, hash_password


# ── fixtures ──────────────────────────────────────────────────────────────────

@pytest.fixture
def repo():
    return InMemoryRepo()


@pytest.fixture
def client(repo):
    app = create_app(repo=repo, llm_factory=lambda: None)
    app.state.repo = repo
    return TestClient(app)


@pytest.fixture
def auth_headers(repo, client):
    repo.create_user("aluno@test.br", "Aluno", hash_password("pass"))
    user = repo.get_user_by_email("aluno@test.br")
    return {"Authorization": f"Bearer {create_token(user['id'])}"}


@pytest.fixture
def project_id(client, auth_headers):
    res = client.post(
        "/projects",
        json={"title": "Proposta Mestrado", "work": "pre_projeto_mestrado"},
        headers=auth_headers,
    )
    assert res.status_code == 201
    return res.json()["id"]


# ── Testes de domínio (sem HTTP) ───────────────────────────────────────────────

class TestGP1Domain:
    def test_assert_evidence_verified_raises_on_unverified(self):
        """GP1: Evidence não verificada deve levantar GP1Violation."""
        evidence = {"id": "ev-1", "verified": False}
        with pytest.raises(GP1Violation):
            assert_evidence_verified(evidence)

    def test_assert_evidence_verified_passes_when_verified(self):
        evidence = {"id": "ev-1", "verified": True}
        assert_evidence_verified(evidence)  # não lança


class TestStateMachine:
    def _item(self, state="suggested", kind="criterion"):
        return {"id": "item-1", "state": state, "kind": kind, "value": "texto"}

    def test_suggested_to_confirmed_allowed(self):
        item = self._item("suggested", "criterion")
        validate_transition(item, "confirmed", user_input=None)

    def test_suggested_to_rejected_allowed(self):
        item = self._item("suggested", "criterion")
        validate_transition(item, "rejected", user_input=None)

    def test_confirmed_to_suggested_allowed(self):
        item = self._item("confirmed", "criterion")
        validate_transition(item, "suggested", user_input=None)

    def test_rejected_to_suggested_allowed(self):
        item = self._item("rejected", "criterion")
        validate_transition(item, "suggested", user_input=None)

    def test_suggested_to_suggested_forbidden(self):
        item = self._item("suggested", "criterion")
        with pytest.raises(InvalidTransition):
            validate_transition(item, "suggested", user_input=None)

    def test_confirmed_to_rejected_forbidden(self):
        item = self._item("confirmed", "criterion")
        with pytest.raises(InvalidTransition):
            validate_transition(item, "rejected", user_input=None)

    def test_rejected_to_confirmed_forbidden(self):
        item = self._item("rejected", "criterion")
        with pytest.raises(InvalidTransition):
            validate_transition(item, "confirmed", user_input=None)


class TestGP2Domain:
    def _deadline_item(self, state="suggested"):
        return {"id": "item-d", "state": state, "kind": "deadline", "value": "2027-03-01"}

    def _ai_rule_item(self, state="suggested"):
        return {"id": "item-ai", "state": state, "kind": "ai_rule", "value": "Proibida"}

    def test_deadline_confirm_without_user_input_raises_gp2(self):
        """GP2: confirmar deadline sem user_input deve levantar GP2Violation."""
        item = self._deadline_item()
        with pytest.raises(GP2Violation):
            validate_transition(item, "confirmed", user_input=None)

    def test_deadline_confirm_with_empty_string_raises_gp2(self):
        item = self._deadline_item()
        with pytest.raises(GP2Violation):
            validate_transition(item, "confirmed", user_input="   ")

    def test_deadline_confirm_with_user_input_passes(self):
        item = self._deadline_item()
        validate_transition(item, "confirmed", user_input="01/03/2027")  # não lança

    def test_ai_rule_confirm_without_user_input_raises_gp2(self):
        item = self._ai_rule_item()
        with pytest.raises(GP2Violation):
            validate_transition(item, "confirmed", user_input=None)

    def test_ai_rule_confirm_with_user_input_passes(self):
        item = self._ai_rule_item()
        validate_transition(item, "confirmed", user_input="Proibida")

    def test_criterion_confirm_without_user_input_passes(self):
        """GP2 não se aplica a itens do tipo 'criterion'."""
        item = {"id": "item-c", "state": "suggested", "kind": "criterion", "value": "texto"}
        validate_transition(item, "confirmed", user_input=None)


class TestGP4Domain:
    def test_ai_rule_rejection_without_justification_raises(self):
        """GP4: rejeição de ai_rule exige justificativa."""
        item = {"id": "item-ai", "state": "suggested", "kind": "ai_rule"}
        with pytest.raises(GP2Violation):
            validate_rejection(item, user_input=None)

    def test_ai_rule_rejection_with_justification_passes(self):
        item = {"id": "item-ai", "state": "suggested", "kind": "ai_rule"}
        validate_rejection(item, user_input="Verificado com orientador: IA não é proibida neste edital.")

    def test_criterion_rejection_without_justification_passes(self):
        """GP4 não se aplica a outros tipos de item."""
        item = {"id": "item-c", "state": "suggested", "kind": "criterion"}
        validate_rejection(item, user_input=None)


# ── Testes de integração (via HTTP) ───────────────────────────────────────────

class TestContractAPI:
    def test_create_contract(self, client, auth_headers, project_id):
        res = client.post(
            f"/projects/{project_id}/contracts",
            json={
                "source_doc": {
                    "kind": "edital",
                    "title": "Edital PPGE 2027",
                    "origin": "upload",
                }
            },
            headers=auth_headers,
        )
        assert res.status_code == 201
        body = res.json()
        assert "contract" in body
        assert "source_document" in body
        assert body["contract"]["project_id"] == project_id

    def test_list_contracts(self, client, auth_headers, project_id):
        client.post(
            f"/projects/{project_id}/contracts",
            json={"source_doc": {"kind": "edital", "title": "Edital PPGE", "origin": "upload"}},
            headers=auth_headers,
        )
        res = client.get(f"/projects/{project_id}/contracts", headers=auth_headers)
        assert res.status_code == 200
        assert len(res.json()) >= 1

    def test_get_contract_detail(self, client, auth_headers, project_id, repo):
        create_res = client.post(
            f"/projects/{project_id}/contracts",
            json={"source_doc": {"kind": "edital", "title": "Edital PPGE", "origin": "upload"}},
            headers=auth_headers,
        )
        contract_id = create_res.json()["contract"]["id"]
        source_doc_id = create_res.json()["source_document"]["id"]

        # Adiciona um item via repo direto (simula extração com evidência verificada)
        ev = repo.create_evidence(source_doc_id, page=1,
                                  quote="Prazo de inscrição: 01 de março de 2027.",
                                  verified=True, verifier_version="v0.1", match_kind="exact")
        repo.create_contract_item(contract_id, {
            "kind": "deadline",
            "key": "deadline.inscricao",
            "label": "Prazo de inscrição",
            "value": "2027-03-01",
            "evidence_id": ev["id"],
        })

        res = client.get(f"/projects/{project_id}/contracts/{contract_id}", headers=auth_headers)
        assert res.status_code == 200
        body = res.json()
        assert len(body["items"]) == 1
        assert body["items"][0]["state"] == "suggested"

    def test_transition_criterion_to_confirmed(self, client, auth_headers, project_id, repo):
        create_res = client.post(
            f"/projects/{project_id}/contracts",
            json={"source_doc": {"kind": "edital", "title": "Edital PPGE", "origin": "upload"}},
            headers=auth_headers,
        )
        contract_id = create_res.json()["contract"]["id"]
        source_doc_id = create_res.json()["source_document"]["id"]
        ev = repo.create_evidence(source_doc_id, 2,
                                  "O projeto deve conter revisão bibliográfica com 20 referências.",
                                  True, "v0.1", "exact")
        item = repo.create_contract_item(contract_id, {
            "kind": "criterion",
            "key": "criterion.biblio",
            "label": "Revisão bibliográfica",
            "value": "20 referências",
            "evidence_id": ev["id"],
        })

        res = client.patch(f"/contract-items/{item['id']}", json={"state": "confirmed"}, headers=auth_headers)
        assert res.status_code == 200
        assert res.json()["state"] == "confirmed"

    def test_gp2_deadline_confirm_requires_user_input(self, client, auth_headers, project_id, repo):
        """GP2 via HTTP: confirmar deadline sem user_input deve retornar 422."""
        create_res = client.post(
            f"/projects/{project_id}/contracts",
            json={"source_doc": {"kind": "edital", "title": "Edital PPGE", "origin": "upload"}},
            headers=auth_headers,
        )
        contract_id = create_res.json()["contract"]["id"]
        source_doc_id = create_res.json()["source_document"]["id"]
        ev = repo.create_evidence(source_doc_id, 1,
                                  "Prazo de inscrição: 01 de março de 2027.",
                                  True, "v0.1", "exact")
        item = repo.create_contract_item(contract_id, {
            "kind": "deadline",
            "key": "deadline.inscricao",
            "label": "Prazo de inscrição",
            "value": "2027-03-01",
            "evidence_id": ev["id"],
        })

        res = client.patch(f"/contract-items/{item['id']}", json={"state": "confirmed"}, headers=auth_headers)
        assert res.status_code == 422
        assert "GP2" in res.json()["detail"] or "user_input" in res.json()["detail"]

    def test_gp4_ai_rule_rejection_requires_justification(self, client, auth_headers, project_id, repo):
        """GP4 via HTTP: rejeitar ai_rule sem justificativa deve retornar 422."""
        create_res = client.post(
            f"/projects/{project_id}/contracts",
            json={"source_doc": {"kind": "edital", "title": "Edital PPGE", "origin": "upload"}},
            headers=auth_headers,
        )
        contract_id = create_res.json()["contract"]["id"]
        source_doc_id = create_res.json()["source_document"]["id"]
        ev = repo.create_evidence(source_doc_id, 3,
                                  "É vedado o uso de ferramentas de inteligência artificial na redação do projeto.",
                                  True, "v0.1", "exact")
        item = repo.create_contract_item(contract_id, {
            "kind": "ai_rule",
            "key": "ai_rule.veda_ia",
            "label": "Vedação de IA",
            "value": "proibida",
            "evidence_id": ev["id"],
        })

        res = client.patch(f"/contract-items/{item['id']}", json={"state": "rejected"}, headers=auth_headers)
        assert res.status_code == 422

    def test_gp4_ai_rule_rejection_with_justification_passes(self, client, auth_headers, project_id, repo):
        create_res = client.post(
            f"/projects/{project_id}/contracts",
            json={"source_doc": {"kind": "edital", "title": "Edital PPGE", "origin": "upload"}},
            headers=auth_headers,
        )
        contract_id = create_res.json()["contract"]["id"]
        source_doc_id = create_res.json()["source_document"]["id"]
        ev = repo.create_evidence(source_doc_id, 3,
                                  "É vedado o uso de ferramentas de inteligência artificial na redação do projeto.",
                                  True, "v0.1", "exact")
        item = repo.create_contract_item(contract_id, {
            "kind": "ai_rule",
            "key": "ai_rule.veda_ia",
            "label": "Vedação de IA",
            "value": "proibida",
            "evidence_id": ev["id"],
        })

        res = client.patch(
            f"/contract-items/{item['id']}",
            json={"state": "rejected", "user_input": "Orientador confirmou que restrição não se aplica ao nosso programa."},
            headers=auth_headers,
        )
        assert res.status_code == 200
        assert res.json()["state"] == "rejected"

    def test_invalid_state_transition_returns_422(self, client, auth_headers, project_id, repo):
        create_res = client.post(
            f"/projects/{project_id}/contracts",
            json={"source_doc": {"kind": "edital", "title": "Edital PPGE", "origin": "upload"}},
            headers=auth_headers,
        )
        contract_id = create_res.json()["contract"]["id"]
        source_doc_id = create_res.json()["source_document"]["id"]
        ev = repo.create_evidence(source_doc_id, 1, "Critério de avaliação: coerência teórica.", True, "v0.1", "exact")
        item = repo.create_contract_item(contract_id, {
            "kind": "criterion", "key": "crit.1", "label": "Coerência",
            "value": None, "evidence_id": ev["id"],
        })
        # Transition to confirmed first
        client.patch(f"/contract-items/{item['id']}", json={"state": "confirmed"}, headers=auth_headers)
        # confirmed → rejected is not allowed
        res = client.patch(f"/contract-items/{item['id']}", json={"state": "rejected"}, headers=auth_headers)
        assert res.status_code == 422

    def test_404_on_unknown_contract(self, client, auth_headers, project_id):
        res = client.get(f"/projects/{project_id}/contracts/nonexistent-id", headers=auth_headers)
        assert res.status_code == 404

    def test_contract_requires_auth(self, client, project_id):
        res = client.post(
            f"/projects/{project_id}/contracts",
            json={"source_doc": {"kind": "edital", "title": "Edital", "origin": "upload"}},
        )
        assert res.status_code == 401
