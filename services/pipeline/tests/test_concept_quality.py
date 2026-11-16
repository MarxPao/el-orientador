"""Qualidade dos conceitos da árvore (Sprint 9, Fase 1b, T9.10 e T9.11).

Um conceito de árvore é um termo que a fonte lista ou define, com trecho literal verificado (Regra 1).
Os 15 rótulos do projeto real que motivou esta fase são casos negativos: nasceram das duas primeiras
palavras longas de cada frase, sem que a fonte definisse nada.
"""
import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

os.environ.setdefault("JWT_SECRET", "test-secret-with-enough-length-32bytes")
sys.path.insert(0, str(Path(__file__).parent.parent))

from app.concept_quality import (
    DEFINITION_VERSION,
    KEYWORDS_VERSION,
    extract_concepts_deterministic,
    is_tree_concept,
    label_shape_ok,
    split_concepts,
)
from app.main import create_app
from app.pipeline.verify_quotes import verify_quote
from app.repo import InMemoryRepo
from app.security import create_token, hash_password

JUNK_LABELS = [
    "Acordo tensões", "Acordo tradicionalmente", "Article employs", "Citação expressa",
    "Concepção estrangeiros", "Concluded therefore", "Conclui portanto", "Conforme lovell",
    "Emprega abordagem", "Keywords opium", "Objetivo consiste", "Padrão gerou", "Palavras chave",
    "Portanto objetivo", "Sempre desse",
]

PAGE_1 = (
    "Resumo\n"
    "O objetivo consiste em mostrar o processo de transformação e ascensão da China como um dos "
    "principais atores internacionais. Conclui-se, portanto, a relevância do estudo.\n"
    "Palavras-chave: Guerras do Ópio; Século da Humilhação; China; Tratado de Nanjing; "
    "Tratado de Tianjin.\n\n"
    "Abstract\n"
    "Keywords: Opium Wars; Century of Humiliation; China; Treaty of Nanjing.\n"
)
PAGE_2 = (
    "De acordo com Wang (2012), tais tensões culminaram no que a historiografia chinesa denomina "
    "“Século da Humilhação” (bainian guochi), período no qual a China perdeu soberania. "
    "Esse padrão gerou atritos crescentes com as potências ocidentais.\n"
)


# ── Porta de qualidade ────────────────────────────────────────────────────────


class TestLabelShape:
    @pytest.mark.parametrize("label", [
        "Habitus", "Capital cultural", "Século da Humilhação", "Guerras do Ópio", "Tratado de Nanjing",
        "Reprodução social",
    ])
    def test_accepts_noun_phrases(self, label):
        assert label_shape_ok(label)

    @pytest.mark.parametrize("label", [
        "", "   ", "Portanto objetivo", "de acordo", "Conforme Lovell (2011)", "Século da",
        "Um conceito muito longo demais para um nó", "Valor: 12", "Palavras-chave; China", "2019",
    ])
    def test_rejects_fragments(self, label):
        assert not label_shape_ok(label)


class TestIsTreeConcept:
    def test_user_concept_always_enters(self):
        assert is_tree_concept({"label": "qualquer coisa estranha aqui", "created_by": "user", "sources": []})

    @pytest.mark.parametrize("label", JUNK_LABELS)
    def test_dissector_labels_are_candidates(self, label):
        assert not is_tree_concept({"label": label, "created_by": "ai", "sources": ["dissect_v1"]})

    @pytest.mark.parametrize("version", [KEYWORDS_VERSION, DEFINITION_VERSION, "extract_concepts v0.1"])
    def test_concept_grade_sources_enter(self, version):
        assert is_tree_concept({"label": "Século da Humilhação", "created_by": "ai", "sources": [version]})

    def test_concept_grade_source_still_needs_a_decent_label(self):
        assert not is_tree_concept({"label": "Portanto objetivo", "created_by": "ai", "sources": [KEYWORDS_VERSION]})

    def test_legacy_llm_concept_passes_on_shape(self):
        assert is_tree_concept({"label": "Capital cultural", "created_by": "ai", "sources": ["v0.1"]})
        assert not is_tree_concept({"label": "Portanto objetivo", "created_by": "ai", "sources": ["v0.1"]})

    def test_one_good_source_is_enough(self):
        assert is_tree_concept(
            {"label": "Século da Humilhação", "created_by": "ai", "sources": ["dissect_v1", KEYWORDS_VERSION]}
        )

    def test_concept_without_any_claim_is_a_candidate(self):
        assert not is_tree_concept({"label": "Habitus", "created_by": "ai", "sources": []})

    def test_split_keeps_every_concept_somewhere(self):
        concepts = [
            {"id": "1", "label": "Conclui portanto", "created_by": "ai", "sources": ["dissect_v1"]},
            {"id": "2", "label": "Guerras do Ópio", "created_by": "ai", "sources": [KEYWORDS_VERSION]},
        ]
        tree, candidates = split_concepts(concepts)
        assert [c["id"] for c in tree] == ["2"]
        assert [c["id"] for c in candidates] == ["1"]


# ── Extrator determinístico (sem LLM) ─────────────────────────────────────────


@pytest.fixture
def pages():
    return [PAGE_1, PAGE_2]


class TestKeywordExtraction:
    def test_reads_the_author_keywords(self, pages):
        found = [c for c in extract_concepts_deterministic(pages, "Doc") if c["source"] == "keywords"]
        assert [c["concept"] for c in found] == [
            "Guerras do Ópio", "Século da Humilhação", "China", "Tratado de Nanjing", "Tratado de Tianjin",
        ]

    def test_uses_only_the_first_language_block(self, pages):
        labels = {c["concept"] for c in extract_concepts_deterministic(pages, "Doc")}
        assert "Opium Wars" not in labels and "Century of Humiliation" not in labels

    def test_quote_is_the_keyword_line_and_is_verified(self, pages):
        for c in (x for x in extract_concepts_deterministic(pages, "Doc") if x["source"] == "keywords"):
            assert c["quote_verified"] is True
            assert c["page_verified"] == 1
            assert len(c["quote"]) >= 20
            assert verify_quote(c["quote"], pages).found
            assert c["concept"] in c["quote"]


class TestDefinitionExtraction:
    def test_finds_a_term_the_text_names(self, pages):
        found = [c for c in extract_concepts_deterministic(pages, "Doc") if c["source"] == "definition"]
        assert [c["concept"] for c in found] == ["Século da Humilhação"]
        c = found[0]
        assert c["page_verified"] == 2
        assert "denomina" in c["quote"]
        assert verify_quote(c["quote"], pages).found

    def test_defined_by_is_definition(self):
        pages = ["Para Bourdieu, “habitus” é definido como um sistema de disposições duráveis e transponíveis."]
        found = extract_concepts_deterministic(pages, "Doc")
        assert [(c["concept"], c["source"]) for c in found] == [("habitus", "definition")]

    def test_ordinary_sentences_create_no_concept(self):
        pages = [
            "O objetivo consiste em mostrar o processo de transformação e ascensão da China. "
            "Conclui-se, portanto, a relevância do estudo sobre o tema para a compreensão do Estado. "
            "Esse padrão gerou atritos crescentes com as potências ocidentais em plena expansão."
        ]
        assert extract_concepts_deterministic(pages, "Doc") == []

    def test_every_item_is_verified_and_shaped_like_a_claim(self, pages):
        for c in extract_concepts_deterministic(pages, "Doc"):
            assert c["quote_verified"] is True
            assert c["verify_method"] in ("exact", "loose")
            assert {"concept", "statement", "quote", "page_verified", "scope", "certainty", "source"} <= c.keys()
            assert label_shape_ok(c["concept"])


# ── API: candidatos fora do mapa, nada apagado ────────────────────────────────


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
def pid(client, auth_headers):
    res = client.post("/projects", json={"title": "TCC Teste", "work": "tcc"}, headers=auth_headers)
    assert res.status_code == 201
    return res.json()["id"]


def _claim(concept, quote="Uma frase literal da fonte com mais de vinte caracteres."):
    return {"concept": concept, "statement": quote, "quote": quote, "page_verified": 1, "char_start": 0,
            "char_end": len(quote), "verify_method": "exact", "quote_verified": True, "scope": {},
            "certainty": "desconhecido"}


@pytest.fixture
def doc_id(repo, pid):
    return repo.create_document(pid, {"title": "Fonte", "year": 2020})["id"]


class TestConceptTreeCandidates:
    def test_dissector_concepts_become_candidates_and_are_not_deleted(self, client, auth_headers, repo, pid, doc_id):
        repo.add_claims(doc_id, [_claim(label) for label in JUNK_LABELS], "deterministic_dissector_v1", "dissect_v1")
        repo.add_claims(doc_id, [_claim("Guerras do Ópio")], None, KEYWORDS_VERSION)
        data = client.get(f"/projects/{pid}/concept-tree", headers=auth_headers).json()
        assert [c["label"] for c in data["concepts"]] == ["Guerras do Ópio"]
        assert sorted(c["label"] for c in data["candidates"]) == sorted(JUNK_LABELS)
        assert len(repo.list_concepts(pid)) == len(JUNK_LABELS) + 1  # nothing was deleted

    def test_counts_only_cover_tree_concepts(self, client, auth_headers, repo, pid, doc_id):
        repo.add_claims(doc_id, [_claim(label) for label in JUNK_LABELS], None, "dissect_v1")
        data = client.get(f"/projects/{pid}/concept-tree", headers=auth_headers).json()
        assert data["concepts"] == [] and data["counts"]["available"] == 0

    def test_student_created_concept_enters_the_tree(self, client, auth_headers, pid):
        res = client.post(f"/projects/{pid}/concepts", json={"label": "Habitus"}, headers=auth_headers)
        assert res.status_code == 201
        data = client.get(f"/projects/{pid}/concept-tree", headers=auth_headers).json()
        assert [c["label"] for c in data["concepts"]] == ["Habitus"]
        assert data["candidates"] == []


# ── Integração: pipeline e rota de extração ───────────────────────────────────


class _LLM:
    model = "fake-model"

    def __init__(self, *responses):
        self.responses = list(responses)

    def complete_json(self, system, user, schema, temperature=0.1):
        return self.responses.pop(0)


class TestStageExtractConcepts:
    def _doc(self, repo, pid):
        doc = repo.create_document(pid, {"title": "Fonte", "year": 2020, "status": "indexed"})
        repo.save_pages(doc["id"], [PAGE_1, PAGE_2])
        return doc["id"]

    def test_without_llm_the_author_keywords_still_become_concepts(self, repo, pid, tmp_path):
        from app.jobs import STAGE_EXTRACT, run_stage

        doc_id = self._doc(repo, pid)
        assert run_stage(repo, tmp_path, doc_id, STAGE_EXTRACT, lambda: None) is None
        labels = {c["label"] for c in repo.list_concepts(pid)}
        assert {"Guerras do Ópio", "Século da Humilhação", "Tratado de Nanjing"} <= labels
        assert all(c["sources"] for c in repo.list_concepts(pid))

    def test_running_twice_does_not_duplicate(self, repo, pid, tmp_path):
        from app.jobs import STAGE_EXTRACT, run_stage

        doc_id = self._doc(repo, pid)
        run_stage(repo, tmp_path, doc_id, STAGE_EXTRACT, lambda: None)
        n = len(repo.list_claims(doc_id))
        run_stage(repo, tmp_path, doc_id, STAGE_EXTRACT, lambda: None)
        assert len(repo.list_claims(doc_id)) == n

    def test_concept_claims_do_not_stop_a_later_llm_extraction(self, repo, pid, tmp_path):
        from app.jobs import STAGE_EXTRACT, STAGE_SUMMARIZE, run_stage

        doc_id = self._doc(repo, pid)
        run_stage(repo, tmp_path, doc_id, STAGE_EXTRACT, lambda: None)  # no key yet
        quote = "O objetivo consiste em mostrar o processo de transformação e ascensão da China"
        llm = _LLM({"claims": [{"concept": "Ascensão da China", "statement": "A China ascendeu.", "quote": quote,
                                "page": 1, "scope": {}, "certainty": "sugere"}]})
        assert run_stage(repo, tmp_path, doc_id, STAGE_EXTRACT, lambda: llm) == STAGE_SUMMARIZE
        assert any(c["concept"] == "Ascensão da China" for c in repo.list_claims(doc_id))


class TestExtractEndpoint:
    def test_adds_concepts_for_existing_documents_and_keeps_old_ones_as_candidates(
        self, client, auth_headers, repo, pid
    ):
        doc = repo.create_document(pid, {"title": "Fonte", "year": 2020})
        repo.save_pages(doc["id"], [PAGE_1, PAGE_2])
        repo.add_claims(doc["id"], [_claim(label) for label in JUNK_LABELS], None, "dissect_v1")

        res = client.post(f"/projects/{pid}/concepts/extract", headers=auth_headers)
        assert res.status_code == 200
        assert res.json()["documents_read"] == 1 and res.json()["concept_claims_added"] >= 5

        data = client.get(f"/projects/{pid}/concept-tree", headers=auth_headers).json()
        assert {"Guerras do Ópio", "Século da Humilhação"} <= {c["label"] for c in data["concepts"]}
        assert {c["label"] for c in data["candidates"]} == set(JUNK_LABELS)

        again = client.post(f"/projects/{pid}/concepts/extract", headers=auth_headers).json()
        assert again["concept_claims_added"] == 0

    def test_only_the_owner_can_extract(self, client, repo, pid):
        repo.create_user("outro@test.br", "Outro", hash_password("pass"))
        other = {"Authorization": f"Bearer {create_token(repo.get_user_by_email('outro@test.br')['id'])}"}
        assert client.post(f"/projects/{pid}/concepts/extract", headers=other).status_code in (403, 404)


# ── T9.13: promover candidato e validar o conceito central ────────────────────


def _concept_id(repo, pid, label):
    return next(c["id"] for c in repo.list_concepts(pid) if c["label"] == label)


class TestPromoteCandidate:
    def test_promoting_moves_a_candidate_into_the_tree(self, client, auth_headers, repo, pid, doc_id):
        repo.add_claims(doc_id, [_claim("Citação expressa")], None, "dissect_v1")
        cid = _concept_id(repo, pid, "Citação expressa")
        res = client.post(f"/projects/{pid}/concepts/{cid}/promote", headers=auth_headers)
        assert res.status_code == 200 and res.json()["created_by"] == "user"
        data = client.get(f"/projects/{pid}/concept-tree", headers=auth_headers).json()
        assert [c["label"] for c in data["concepts"]] == ["Citação expressa"] and data["candidates"] == []

    def test_promoting_twice_is_harmless(self, client, auth_headers, repo, pid, doc_id):
        repo.add_claims(doc_id, [_claim("Citação expressa")], None, "dissect_v1")
        cid = _concept_id(repo, pid, "Citação expressa")
        assert client.post(f"/projects/{pid}/concepts/{cid}/promote", headers=auth_headers).status_code == 200
        assert client.post(f"/projects/{pid}/concepts/{cid}/promote", headers=auth_headers).status_code == 200

    def test_unknown_concept_is_404(self, client, auth_headers, pid):
        res = client.post(f"/projects/{pid}/concepts/{'0' * 8}-0000-0000-0000-{'0' * 12}/promote",
                          headers=auth_headers)
        assert res.status_code == 404

    def test_a_concept_of_another_project_is_404(self, client, auth_headers, repo, pid):
        other = client.post("/projects", json={"title": "Outro", "work": "tcc"}, headers=auth_headers).json()["id"]
        foreign = repo.create_concept(other, "Habitus", "ai")["id"]
        assert client.post(f"/projects/{pid}/concepts/{foreign}/promote", headers=auth_headers).status_code == 404

    def test_only_the_owner_can_promote(self, client, repo, pid, doc_id):
        repo.add_claims(doc_id, [_claim("Citação expressa")], None, "dissect_v1")
        cid = _concept_id(repo, pid, "Citação expressa")
        repo.create_user("outro@test.br", "Outro", hash_password("pass"))
        other = {"Authorization": f"Bearer {create_token(repo.get_user_by_email('outro@test.br')['id'])}"}
        assert client.post(f"/projects/{pid}/concepts/{cid}/promote", headers=other).status_code in (403, 404)


class TestCentralConceptChecks:
    def _theme(self, client, headers, pid, label, central):
        return client.post(f"/projects/{pid}/branches", headers=headers,
                           json={"kind": "theme", "label": label, "position": 0, "central_concept_id": central})

    def test_central_must_exist_in_the_project(self, client, auth_headers, pid):
        res = self._theme(client, auth_headers, pid, "Campo", "00000000-0000-0000-0000-000000000000")
        assert res.status_code == 422

    def test_central_must_be_in_the_tree_not_a_candidate(self, client, auth_headers, repo, pid, doc_id):
        repo.add_claims(doc_id, [_claim("Citação expressa")], None, "dissect_v1")
        cid = _concept_id(repo, pid, "Citação expressa")
        assert self._theme(client, auth_headers, pid, "X", cid).status_code == 422

    def test_a_concept_cannot_be_central_of_two_branches(self, client, auth_headers, pid):
        cid = client.post(f"/projects/{pid}/concepts", json={"label": "Habitus"}, headers=auth_headers).json()["id"]
        assert self._theme(client, auth_headers, pid, "Habitus", cid).status_code == 201
        assert self._theme(client, auth_headers, pid, "Habitus 2", cid).status_code == 409

    def test_patching_the_central_is_checked_too(self, client, auth_headers, pid):
        a = client.post(f"/projects/{pid}/concepts", json={"label": "Habitus"}, headers=auth_headers).json()["id"]
        b = client.post(f"/projects/{pid}/concepts", json={"label": "Campo"}, headers=auth_headers).json()["id"]
        self._theme(client, auth_headers, pid, "Habitus", a)
        branch = self._theme(client, auth_headers, pid, "Campo", b).json()
        res = client.patch(f"/projects/{pid}/branches/{branch['id']}", json={"central_concept_id": a},
                           headers=auth_headers)
        assert res.status_code == 409

    def test_branch_without_central_is_still_allowed(self, client, auth_headers, pid):
        assert self._theme(client, auth_headers, pid, "Livre", None).status_code == 201
