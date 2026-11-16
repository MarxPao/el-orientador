"""Ligações sugeridas entre conceitos (Sprint 9, T9.6 / plano B).

O código monta os pares candidatos (o nome de B aparece no trecho verificado que define A). O LLM só julga,
por par, se entender A exige B; nada que ele escreva é salvo (Regra 1). O resultado nasce `suggested`, não
bloqueia nada, e uma ligação rejeitada nunca é sugerida de novo.
"""
import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

os.environ.setdefault("JWT_SECRET", "test-secret-with-enough-length-32bytes")
sys.path.insert(0, str(Path(__file__).parent.parent))

from app.concept_links import candidate_pairs, judge_pairs, mentions
from app.concept_quality import DEFINITION_VERSION, KEYWORDS_VERSION, split_concepts
from app.concept_tree import assert_prerequisite_allowed
from app.main import create_app
from app.repo import InMemoryRepo
from app.security import create_token, hash_password

CAPITAL = "O capital cultural depende do habitus incorporado pelo indivíduo desde a infância."
HABITUS = "O habitus é um sistema de disposições duráveis adquiridas na família e na escola."
CAMPO = "No campo escolar, a distribuição do capital cultural define as posições dos agentes."


class FakeLLM:
    model = "fake-model"
    available = True

    def __init__(self, *responses):
        self.responses = list(responses)
        self.calls = 0
        self.prompts: list[str] = []

    def complete_json(self, system, user, schema, temperature=0.1):
        self.calls += 1
        self.prompts.append(user)
        r = self.responses.pop(0)
        if isinstance(r, Exception):
            raise r
        return r


def claim(concept, quote, page=1):
    return {"concept": concept, "statement": quote, "quote": quote, "page_verified": page, "char_start": 0,
            "char_end": len(quote), "verify_method": "exact", "quote_verified": True, "scope": {},
            "certainty": "desconhecido"}


@pytest.fixture
def repo():
    return InMemoryRepo()


@pytest.fixture
def project(repo):
    user = repo.create_user("aluno@test.br", "Aluno", hash_password("pass"))
    proj = repo.create_project(user["id"], {"title": "TCC", "work": "tcc"})
    doc = repo.create_document(proj["id"], {"title": "Fonte", "year": 2020})
    return proj["id"], user, doc["id"]


def seed(repo, doc_id, *items, version=DEFINITION_VERSION):
    for concept, quote in items:
        repo.add_claims(doc_id, [claim(concept, quote)], None, version)


def pairs_for(repo, pid):
    tree, _ = split_concepts(repo.list_concepts(pid))
    return candidate_pairs(tree, repo.list_project_claims(pid), repo.list_prerequisites(pid))


def cid(repo, pid, label):
    return next(c["id"] for c in repo.list_concepts(pid) if c["label"] == label)


class TestMentions:
    @pytest.mark.parametrize("label,quote", [
        ("Habitus", "O habitus é um sistema."),
        ("Século da Humilhação", "o chamado “século da humilhacao” evidencia"),
        ("tratados desiguais", "impôs o Tratado Desigual aos chineses"),
        ("Guerras do Ópio", "a Guerra do Opio terminou em 1842"),
    ])
    def test_matches_whole_words_ignoring_case_accents_and_plurals(self, label, quote):
        assert mentions(label, quote)

    @pytest.mark.parametrize("label,quote", [
        ("Sol", "a solução do problema"),
        ("China", "a Indochina colonial"),
        ("Campo", "o acampamento militar"),
        ("", "qualquer texto"),
    ])
    def test_does_not_match_inside_other_words(self, label, quote):
        assert not mentions(label, quote)


# ── Pares candidatos ──────────────────────────────────────────────────────────


class TestCandidatePairs:
    def test_a_term_named_in_another_definition_is_a_candidate(self, repo, project):
        pid, _, doc = project
        seed(repo, doc, ("Capital cultural", CAPITAL), ("Habitus", HABITUS))
        result = pairs_for(repo, pid)
        assert [(p["concept"], p["requires"]) for p in result["pairs"]] == [("Capital cultural", "Habitus")]
        pair = result["pairs"][0]
        assert pair["quote"] == CAPITAL and pair["page"] == 1 and pair["claim_id"]
        assert pair["concept_id"] == cid(repo, pid, "Capital cultural")
        assert pair["requires_concept_id"] == cid(repo, pid, "Habitus")

    def test_the_author_keyword_line_is_never_evidence(self, repo, project):
        pid, _, doc = project
        seed(repo, doc, ("Habitus", "Palavras-chave: Capital cultural; Habitus; Campo escolar."),
             version=KEYWORDS_VERSION)
        seed(repo, doc, ("Capital cultural", "x" * 45 + " sem nenhum outro termo do projeto."))
        assert pairs_for(repo, pid)["pairs"] == []

    def test_a_concept_never_requires_itself(self, repo, project):
        pid, _, doc = project
        seed(repo, doc, ("Habitus", "O habitus, como diz Bourdieu, é um sistema de disposições duráveis."))
        assert pairs_for(repo, pid)["pairs"] == []

    def test_mutual_mentions_are_ambiguous_and_skipped(self, repo, project):
        pid, _, doc = project
        seed(repo, doc, ("Capital cultural", CAPITAL),
             ("Habitus", "O habitus se forma onde o capital cultural circula e é herdado."))
        result = pairs_for(repo, pid)
        assert result["pairs"] == [] and result["ambiguous"] == 1

    def test_existing_links_in_any_status_are_not_proposed_again(self, repo, project):
        pid, _, doc = project
        seed(repo, doc, ("Capital cultural", CAPITAL), ("Habitus", HABITUS))
        a, b = cid(repo, pid, "Capital cultural"), cid(repo, pid, "Habitus")
        link = repo.add_prerequisite(pid, a, b, "user")
        assert pairs_for(repo, pid)["pairs"] == []
        repo.update_prerequisite(pid, link["id"], "rejected", "não é pré-requisito")
        assert pairs_for(repo, pid)["pairs"] == []  # a rejection is remembered

    def test_a_pair_that_would_close_a_cycle_is_skipped(self, repo, project):
        pid, _, doc = project
        seed(repo, doc, ("Capital cultural", CAPITAL), ("Habitus", HABITUS))
        a, b = cid(repo, pid, "Capital cultural"), cid(repo, pid, "Habitus")
        repo.add_prerequisite(pid, b, a, "user")  # the student already decided Habitus needs Capital cultural
        assert pairs_for(repo, pid)["pairs"] == []

    def test_candidates_that_are_not_tree_concepts_are_ignored(self, repo, project):
        pid, _, doc = project
        seed(repo, doc, ("Capital cultural", CAPITAL))
        seed(repo, doc, ("Habitus", HABITUS), version="dissect_v1")  # a candidate, not a node
        assert pairs_for(repo, pid)["pairs"] == []

    def test_number_of_pairs_is_capped(self, repo, project):
        pid, _, doc = project
        names = [f"Termo{chr(97 + i)}{chr(97 + j)}" for i in range(6) for j in range(6)]
        for n in names:
            seed(repo, doc, (n, f"Este conceito é descrito sem citar ninguém, apenas {n} aqui."))
        seed(repo, doc, ("Resumo geral", " ".join(names) + " aparecem juntos no mesmo trecho de resumo."))
        assert len(candidate_pairs(split_concepts(repo.list_concepts(pid))[0],
                                   repo.list_project_claims(pid), [], limit=10)["pairs"]) == 10


# ── Juiz (LLM) ────────────────────────────────────────────────────────────────

PAIRS = [
    {"concept": "Capital cultural", "requires": "Habitus", "quote": CAPITAL, "concept_id": "a",
     "requires_concept_id": "b", "claim_id": "c1", "page": 1},
    {"concept": "Campo", "requires": "Capital cultural", "quote": CAMPO, "concept_id": "c",
     "requires_concept_id": "a", "claim_id": "c2", "page": 1},
]


class TestJudgePairs:
    def test_keeps_only_pairs_the_model_says_are_required(self):
        llm = FakeLLM({"judgments": [{"id": 1, "requires": True, "reason": "ok"},
                                     {"id": 2, "requires": False, "reason": "só menciona"}]})
        out = judge_pairs(PAIRS, llm)
        assert [p["claim_id"] for p in out["accepted"]] == ["c1"]
        assert out["prompt_version"].startswith("suggest_prerequisites")

    def test_the_model_sees_both_terms_and_the_quote_but_no_ids_of_ours(self):
        llm = FakeLLM({"judgments": []})
        judge_pairs(PAIRS, llm)
        assert "Capital cultural" in llm.prompts[0] and "Habitus" in llm.prompts[0] and CAPITAL in llm.prompts[0]
        assert "c1" not in llm.prompts[0]

    def test_ignores_unknown_ids_and_non_true_answers(self):
        llm = FakeLLM({"judgments": [{"id": 99, "requires": True}, {"id": 1, "requires": "sim"},
                                     {"id": 2, "requires": True}, {"id": 2, "requires": True}, {"nope": 1}]})
        out = judge_pairs(PAIRS, llm)
        assert [p["claim_id"] for p in out["accepted"]] == ["c2"]  # once, and only for a real `true`

    def test_a_failing_call_is_reported_not_raised(self):
        out = judge_pairs(PAIRS, FakeLLM(RuntimeError("boom")))
        assert out["accepted"] == [] and len(out["errors"]) == 1 and "boom" not in str(out["errors"])

    def test_a_malformed_answer_is_reported_not_raised(self):
        out = judge_pairs(PAIRS, FakeLLM({"unexpected": []}))
        assert out["accepted"] == [] and len(out["errors"]) == 1

    def test_no_pairs_means_no_call(self):
        llm = FakeLLM()
        assert judge_pairs([], llm)["accepted"] == [] and llm.calls == 0


# ── Rota ──────────────────────────────────────────────────────────────────────


def make_client(repo, llm):
    app = create_app(repo=repo, llm_factory=lambda: llm)
    app.state.repo = repo
    return TestClient(app)


def headers(user):
    return {"Authorization": f"Bearer {create_token(user['id'])}"}


class TestSuggestRoute:
    def _ready(self, repo, project):
        pid, user, doc = project
        seed(repo, doc, ("Capital cultural", CAPITAL), ("Habitus", HABITUS))
        return pid, user

    def test_without_a_model_it_is_refused_and_nothing_is_saved(self, repo, project):
        pid, user = self._ready(repo, project)
        res = make_client(repo, None).post(f"/projects/{pid}/prerequisites/suggest", headers=headers(user))
        assert res.status_code == 503 and repo.list_prerequisites(pid) == []

    def test_saves_a_suggested_link_with_the_verified_claim_and_logs_the_use(self, repo, project):
        pid, user = self._ready(repo, project)
        llm = FakeLLM({"judgments": [{"id": 1, "requires": True, "reason": "usa"}]})
        res = make_client(repo, llm).post(f"/projects/{pid}/prerequisites/suggest", headers=headers(user))
        assert res.status_code == 200
        assert res.json() == {"candidates": 1, "suggested": 1, "ambiguous": 0, "errors": 0}
        [link] = repo.list_prerequisites(pid)
        a, b = cid(repo, pid, "Capital cultural"), cid(repo, pid, "Habitus")
        assert (link["concept_id"], link["requires_concept_id"]) == (a, b)
        assert link["status"] == "suggested" and link["created_by"] == "ai" and link["evidence_claim_id"]
        evidence = repo.get_claim(link["evidence_claim_id"])
        assert evidence["quote"] == CAPITAL and evidence["concept_id"] == a
        assert_prerequisite_allowed([], a, b, "ai", evidence)  # passes the rule that guards every AI link
        usage = [u for u in repo.list_ai_usage(pid) if u["action"] == "suggest_prerequisites"]
        assert len(usage) == 1 and usage[0]["model"] == "fake-model"

    def test_a_suggestion_never_locks_a_concept(self, repo, project):
        pid, user = self._ready(repo, project)
        client = make_client(repo, FakeLLM({"judgments": [{"id": 1, "requires": True}]}))
        client.post(f"/projects/{pid}/prerequisites/suggest", headers=headers(user))
        tree = client.get(f"/projects/{pid}/concept-tree", headers=headers(user)).json()
        assert {c["state"] for c in tree["concepts"]} == {"available"}

    def test_running_again_does_not_call_the_model_or_duplicate(self, repo, project):
        pid, user = self._ready(repo, project)
        llm = FakeLLM({"judgments": [{"id": 1, "requires": True}]})
        client = make_client(repo, llm)
        client.post(f"/projects/{pid}/prerequisites/suggest", headers=headers(user))
        again = client.post(f"/projects/{pid}/prerequisites/suggest", headers=headers(user)).json()
        assert again["candidates"] == 0 and llm.calls == 1 and len(repo.list_prerequisites(pid)) == 1

    def test_a_rejected_suggestion_comes_back_never(self, repo, project):
        pid, user = self._ready(repo, project)
        llm = FakeLLM({"judgments": [{"id": 1, "requires": True}]})
        client = make_client(repo, llm)
        client.post(f"/projects/{pid}/prerequisites/suggest", headers=headers(user))
        [link] = repo.list_prerequisites(pid)
        res = client.patch(f"/projects/{pid}/prerequisites/{link['id']}", headers=headers(user),
                           json={"status": "rejected", "user_note": "A definição só cita o termo."})
        assert res.status_code == 200
        assert client.post(f"/projects/{pid}/prerequisites/suggest", headers=headers(user)).json()["candidates"] == 0
        assert llm.calls == 1

    def test_a_no_from_the_model_saves_nothing(self, repo, project):
        pid, user = self._ready(repo, project)
        llm = FakeLLM({"judgments": [{"id": 1, "requires": False}]})
        res = make_client(repo, llm).post(f"/projects/{pid}/prerequisites/suggest", headers=headers(user))
        assert res.json()["suggested"] == 0 and repo.list_prerequisites(pid) == []

    def test_only_the_owner_can_ask(self, repo, project):
        pid, _ = self._ready(repo, project)
        repo.create_user("outro@test.br", "Outro", hash_password("pass"))
        other = headers(repo.get_user_by_email("outro@test.br"))
        res = make_client(repo, FakeLLM()).post(f"/projects/{pid}/prerequisites/suggest", headers=other)
        assert res.status_code in (403, 404)
