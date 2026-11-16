"""extract_concepts (Sprint 9, T9.12): o LLM propõe termos definidos pela fonte; o código confere tudo.

O LLM nunca confirma a própria evidência: trecho literal, página, formato do termo e presença do termo
no trecho são verificados por código (Regra 1). Nada de texto gerado pelo modelo vira `statement`.
"""
import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

os.environ.setdefault("JWT_SECRET", "test-secret-with-enough-length-32bytes")
sys.path.insert(0, str(Path(__file__).parent.parent))

from app.concept_quality import is_tree_concept
from app.jobs import STAGE_EXTRACT, STAGE_SUMMARIZE, run_stage
from app.main import create_app
from app.pipeline.extract_concepts import extract_concepts
from app.pipeline.llm import LLMClient
from app.repo import InMemoryRepo
from app.security import create_token, hash_password

PAGES = [
    "O capital cultural, segundo Bourdieu, designa o conjunto de recursos simbólicos herdados da família. "
    "Este artigo tem como objetivo analisar a escola.",
    "A reprodução social é o processo pelo qual as posições de classe se perpetuam entre gerações.",
]
Q1 = "O capital cultural, segundo Bourdieu, designa o conjunto de recursos simbólicos herdados da família."
Q2 = "A reprodução social é o processo pelo qual as posições de classe se perpetuam entre gerações."


class FakeLLM:
    model = "fake-model"
    available = True

    def __init__(self, *responses):
        self.responses = list(responses)
        self.calls = 0

    def complete_json(self, system, user, schema, temperature=0.1):
        self.calls += 1
        r = self.responses.pop(0)
        if isinstance(r, Exception):
            raise r
        return r


def _c(term, quote, page=1):
    return {"term": term, "quote": quote, "page": page}


def run(*items, pages=PAGES):
    llm = FakeLLM({"concepts": list(items)})
    return extract_concepts(pages, "Fonte", 2020, llm)


class TestExtractConcepts:
    def test_accepts_a_defined_term_with_a_verified_quote(self):
        out = run(_c("Capital cultural", Q1), _c("Reprodução social", Q2, page=2))
        assert [c["concept"] for c in out["accepted"]] == ["Capital cultural", "Reprodução social"]
        first = out["accepted"][0]
        assert first["quote_verified"] is True and first["page_verified"] == 1
        assert first["statement"] == first["quote"] == Q1  # no model-written text becomes a statement
        assert out["prompt_version"].startswith("extract_concepts")

    def test_page_comes_from_code_not_from_the_model(self):
        out = run(_c("Reprodução social", Q2, page=1))  # the model gave the wrong page
        assert out["accepted"][0]["page_verified"] == 2

    def test_rejects_a_quote_that_is_not_in_the_document(self):
        out = run(_c("Capital cultural", "O capital cultural é definido como um tesouro escondido nas escolas."))
        assert out["accepted"] == [] and len(out["rejected"]) == 1

    @pytest.mark.parametrize("term", [
        "Portanto objetivo", "Este artigo tem como objetivo analisar", "capital cultural, segundo Bourdieu",
    ])
    def test_rejects_terms_that_are_not_noun_phrases(self, term):
        assert run(_c(term, Q1))["accepted"] == []

    def test_rejects_a_term_the_quote_does_not_contain(self):
        assert run(_c("Habitus", Q1))["accepted"] == []

    def test_accepts_a_canonical_form_that_differs_only_by_ending(self):
        out = run(_c("Recurso simbólico", Q1))  # the text has "recursos simbólicos"
        assert [c["concept"] for c in out["accepted"]] == ["Recurso simbólico"]

    def test_a_malformed_item_does_not_sink_the_others(self):
        out = run({"term": "X"}, _c("Capital cultural", Q1), {"quote": Q1})
        assert [c["concept"] for c in out["accepted"]] == ["Capital cultural"]

    def test_repeated_term_and_quote_is_kept_once(self):
        llm = FakeLLM({"concepts": [_c("Capital cultural", Q1)]}, {"concepts": [_c("capital cultural", Q1)]})
        pages = PAGES + ["x" * 50] * 5  # forces two chunks
        out = extract_concepts(pages, "Fonte", 2020, llm, pages_per_chunk=5)
        assert len(out["accepted"]) == 1

    def test_llm_failure_is_reported_not_raised(self):
        out = extract_concepts(PAGES, "Fonte", 2020, FakeLLM(RuntimeError("boom")))
        assert out["accepted"] == [] and len(out["errors"]) == 1 and "boom" not in str(out["errors"])

    def test_accepted_concepts_qualify_for_the_tree(self):
        out = run(_c("Capital cultural", Q1))
        concept = {"label": "Capital cultural", "created_by": "ai", "sources": [out["prompt_version"]]}
        assert is_tree_concept(concept)


# ── Pipeline e rota ───────────────────────────────────────────────────────────

CLAIMS_OK = {"claims": [{"concept": "Aprendizagem escolar", "statement": "A escola é analisada.",
                         "quote": "Este artigo tem como objetivo analisar a escola.", "page": 1, "scope": {},
                         "certainty": "sugere"}]}


@pytest.fixture
def repo():
    return InMemoryRepo()


@pytest.fixture
def project(repo):
    user = repo.create_user("aluno@test.br", "Aluno", hash_password("pass"))
    return repo.create_project(user["id"], {"title": "TCC", "work": "tcc"}), user


def _doc(repo, project_id):
    doc = repo.create_document(project_id, {"title": "Fonte", "year": 2020, "status": "indexed"})
    repo.save_pages(doc["id"], PAGES)
    return doc["id"]


class TestStageExtractWithConcepts:
    def test_llm_concepts_are_saved_and_logged(self, repo, project, tmp_path):
        proj, _ = project
        doc_id = _doc(repo, proj["id"])
        llm = FakeLLM(CLAIMS_OK, {"concepts": [_c("Capital cultural", Q1)]})
        assert run_stage(repo, tmp_path, doc_id, STAGE_EXTRACT, lambda: llm) == STAGE_SUMMARIZE
        claims = repo.list_claims(doc_id)
        assert any(c["concept"] == "Capital cultural" and c["prompt_version"].startswith("extract_concepts")
                   for c in claims)
        actions = [a["action"] for a in repo.list_ai_usage(proj["id"])]
        assert "extract" in actions and "extract_concepts" in actions

    def test_a_failing_concept_call_does_not_fail_the_extraction(self, repo, project, tmp_path):
        proj, _ = project
        doc_id = _doc(repo, proj["id"])
        llm = FakeLLM(CLAIMS_OK, RuntimeError("down"))
        assert run_stage(repo, tmp_path, doc_id, STAGE_EXTRACT, lambda: llm) == STAGE_SUMMARIZE
        assert any(c["concept"] == "Aprendizagem escolar" for c in repo.list_claims(doc_id))


class TestExtractRouteWithLLM:
    def _client(self, repo, llm):
        app = create_app(repo=repo, llm_factory=lambda: llm)
        app.state.repo = repo
        return TestClient(app)

    def _headers(self, user):
        return {"Authorization": f"Bearer {create_token(user['id'])}"}

    def test_use_llm_without_a_configured_model_is_refused(self, repo, project):
        proj, user = project
        _doc(repo, proj["id"])
        res = self._client(repo, None).post(f"/projects/{proj['id']}/concepts/extract?use_llm=true",
                                            headers=self._headers(user))
        assert res.status_code == 503

    def test_use_llm_adds_concepts_once_and_logs_usage(self, repo, project):
        proj, user = project
        doc_id = _doc(repo, proj["id"])
        llm = FakeLLM({"concepts": [_c("Capital cultural", Q1)]})
        client = self._client(repo, llm)
        res = client.post(f"/projects/{proj['id']}/concepts/extract?use_llm=true", headers=self._headers(user))
        assert res.status_code == 200 and res.json()["llm_concepts_added"] == 1
        assert [a["action"] for a in repo.list_ai_usage(proj["id"])].count("extract_concepts") == 1
        again = client.post(f"/projects/{proj['id']}/concepts/extract?use_llm=true", headers=self._headers(user))
        assert again.json()["llm_concepts_added"] == 0 and llm.calls == 1  # already done: no second LLM call
        assert any(c["concept"] == "Capital cultural" for c in repo.list_claims(doc_id))

    def test_default_stays_local_and_never_calls_the_model(self, repo, project):
        proj, user = project
        _doc(repo, proj["id"])
        llm = FakeLLM()
        res = self._client(repo, llm).post(f"/projects/{proj['id']}/concepts/extract", headers=self._headers(user))
        assert res.status_code == 200 and llm.calls == 0 and res.json()["llm_concepts_added"] == 0
