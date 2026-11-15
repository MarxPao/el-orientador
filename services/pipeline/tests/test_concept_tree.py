"""Árvore de conceitos — testes de domínio puro + testes de API (Sprint 9, Fase 1).

Domain tests: computed states, cycle detection, AI-evidence rules, tiers, branches,
section paths, gate enforcement, skip-needs-reason, match_search_points.
HTTP tests: CRUD concepts/branches/prerequisites/mastery/search-points, all gates enforced.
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
from app.concept_tree import (
    ConceptLocked,
    GateRequired,
    PrerequisiteCycle,
    SkipNeedsReason,
    TreeRuleViolation,
    UnverifiedPrerequisite,
    ancestors,
    assign_branches,
    compute_states,
    compute_tiers,
    count_states,
    creates_cycle,
    gate_required_concepts,
    match_search_points,
    normalize_term,
    section_paths,
    validate_mastery_change,
    assert_prerequisite_allowed,
)
from app.security import create_token, hash_password


# ── helpers ───────────────────────────────────────────────────────────────────

def _prereq(cid, rid, status="confirmed", created_by="user", evidence_claim_id=None):
    return {"concept_id": cid, "requires_concept_id": rid, "status": status,
            "created_by": created_by, "evidence_claim_id": evidence_claim_id}


def _claim(cid, verified=True):
    return {"id": "cl-1", "concept_id": cid, "quote_verified": verified}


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
def pid(client, auth_headers):
    res = client.post(
        "/projects",
        json={"title": "TCC Teste", "work": "tcc"},
        headers=auth_headers,
    )
    assert res.status_code == 201
    return res.json()["id"]


# ── Domain: normalize_term ─────────────────────────────────────────────────────

class TestNormalizeTerm:
    def test_strips_accents(self):
        assert normalize_term("Epistemológico") == "epistemologico"

    def test_casefolds_and_collapses(self):
        assert normalize_term("  Redes  Neurais  ") == "redes neurais"

    def test_ligatures(self):
        assert normalize_term("Coëfficiënt") == "coefficient"


# ── Domain: compute_states ─────────────────────────────────────────────────────

class TestComputeStates:
    def test_locked_when_confirmed_prereq_unmet(self):
        prereqs = [_prereq("b", "a")]
        states = compute_states(["a", "b"], prereqs, {})
        assert states["b"] == "locked"
        assert states["a"] == "available"

    def test_suggested_prereq_does_not_lock(self):
        prereqs = [_prereq("b", "a", status="suggested")]
        states = compute_states(["a", "b"], prereqs, {})
        assert states["b"] == "available"

    def test_understood_when_prereqs_satisfied(self):
        prereqs = [_prereq("b", "a")]
        mastery = {"a": {"status": "understood"}, "b": {"status": "understood"}}
        states = compute_states(["a", "b"], prereqs, mastery)
        assert states["b"] == "understood"

    def test_skipped(self):
        states = compute_states(["a"], [], {"a": {"status": "skipped"}})
        assert states["a"] == "skipped"

    def test_needs_review_when_understood_but_new_prereq_unmet(self):
        prereqs = [_prereq("b", "a")]
        mastery = {"b": {"status": "understood"}}
        states = compute_states(["a", "b"], prereqs, mastery)
        assert states["b"] == "needs_review"

    def test_available_when_prereq_skipped(self):
        prereqs = [_prereq("b", "a")]
        mastery = {"a": {"status": "skipped"}}
        states = compute_states(["a", "b"], prereqs, mastery)
        assert states["b"] == "available"


# ── Domain: creates_cycle / ancestors ─────────────────────────────────────────

class TestCycleDetection:
    def test_self_reference(self):
        assert creates_cycle([], "a", "a") is True

    def test_direct_cycle(self):
        prereqs = [_prereq("b", "a")]
        assert creates_cycle(prereqs, "a", "b") is True

    def test_transitive_cycle(self):
        prereqs = [_prereq("b", "a"), _prereq("c", "b")]
        assert creates_cycle(prereqs, "a", "c") is True

    def test_no_cycle(self):
        prereqs = [_prereq("b", "a")]
        assert creates_cycle(prereqs, "c", "b") is False

    def test_suggested_link_counts_for_cycle(self):
        prereqs = [_prereq("b", "a", status="suggested")]
        assert creates_cycle(prereqs, "a", "b") is True

    def test_rejected_link_ignored_for_cycle(self):
        prereqs = [_prereq("b", "a", status="rejected")]
        assert creates_cycle(prereqs, "a", "b") is False


# ── Domain: assert_prerequisite_allowed ───────────────────────────────────────

class TestAssertPrerequisiteAllowed:
    def test_ai_without_claim_raises(self):
        with pytest.raises(UnverifiedPrerequisite):
            assert_prerequisite_allowed([], "b", "a", created_by="ai", evidence_claim=None)

    def test_ai_with_unverified_claim_raises(self):
        with pytest.raises(UnverifiedPrerequisite):
            assert_prerequisite_allowed([], "b", "a", created_by="ai",
                                        evidence_claim=_claim("b", verified=False))

    def test_ai_with_claim_for_wrong_concept_raises(self):
        with pytest.raises(UnverifiedPrerequisite):
            assert_prerequisite_allowed([], "b", "a", created_by="ai",
                                        evidence_claim=_claim("a"))  # claim is for "a", not "b"

    def test_ai_with_valid_claim_passes(self):
        assert_prerequisite_allowed([], "b", "a", created_by="ai",
                                    evidence_claim=_claim("b"))

    def test_rejected_pair_raises(self):
        existing = _prereq("b", "a", status="rejected")
        with pytest.raises(TreeRuleViolation):
            assert_prerequisite_allowed([existing], "b", "a", created_by="ai",
                                        evidence_claim=_claim("b"))

    def test_cycle_raises(self):
        prereqs = [_prereq("b", "a")]
        with pytest.raises(PrerequisiteCycle):
            assert_prerequisite_allowed(prereqs, "a", "b", created_by="user")

    def test_user_without_claim_passes(self):
        assert_prerequisite_allowed([], "b", "a", created_by="user")

    def test_self_reference_raises(self):
        with pytest.raises(TreeRuleViolation):
            assert_prerequisite_allowed([], "a", "a", created_by="user")


# ── Domain: compute_tiers ─────────────────────────────────────────────────────

class TestComputeTiers:
    def test_no_prereqs_all_zero(self):
        tiers = compute_tiers(["a", "b", "c"], [])
        assert all(t == 0 for t in tiers.values())

    def test_chain(self):
        prereqs = [_prereq("b", "a"), _prereq("c", "b")]
        tiers = compute_tiers(["a", "b", "c"], prereqs)
        assert tiers["a"] == 0
        assert tiers["b"] == 1
        assert tiers["c"] == 2

    def test_diamond(self):
        prereqs = [_prereq("c", "a"), _prereq("c", "b"), _prereq("d", "c")]
        tiers = compute_tiers(["a", "b", "c", "d"], prereqs)
        assert tiers["c"] == 1
        assert tiers["d"] == 2


# ── Domain: assign_branches ───────────────────────────────────────────────────

class TestAssignBranches:
    def test_central_and_prerequisites_get_branch(self):
        # central = b, which requires a; so a (ancestor of b) also goes into br1
        branches = [{"id": "br1", "kind": "theme", "position": 0, "central_concept_id": "b"}]
        prereqs = [_prereq("b", "a")]
        result = assign_branches(branches, ["a", "b"], prereqs)
        assert result["b"] == "br1"
        assert result["a"] == "br1"

    def test_unrelated_concept_gets_none(self):
        branches = [{"id": "br1", "kind": "theme", "position": 0, "central_concept_id": "b"}]
        prereqs = [_prereq("b", "a")]
        result = assign_branches(branches, ["a", "b", "z"], prereqs)
        assert result["z"] is None

    def test_no_branches_all_none(self):
        result = assign_branches([], ["a", "b"], [])
        assert result == {"a": None, "b": None}


# ── Domain: section_paths ─────────────────────────────────────────────────────

class TestSectionPaths:
    def _make(self, prereqs, mastery, sections):
        ids = [c for s in sections for c in s.get("concept_ids", [])]
        ids += [p["concept_id"] for p in prereqs] + [p["requires_concept_id"] for p in prereqs]
        ids = list(dict.fromkeys(ids))
        states = compute_states(ids, prereqs, mastery)
        tiers = compute_tiers(ids, prereqs)
        labels = {i: i for i in ids}
        return section_paths(sections, prereqs, states, tiers, labels)

    def test_path_counts(self):
        prereqs = [_prereq("b", "a"), _prereq("c", "b")]
        mastery = {"a": {"status": "understood"}, "b": {"status": "understood"}}
        sections = [{"id": "s1", "title": "Intro", "parent_id": None, "position": 0, "concept_ids": ["c"]}]
        result = self._make(prereqs, mastery, sections)
        assert len(result) == 1
        s = result[0]
        assert s["total"] == 3
        assert s["understood"] == 2

    def test_three_of_five(self):
        prereqs = [_prereq("b", "a"), _prereq("c", "b"), _prereq("d", "c"), _prereq("e", "d")]
        mastery = {
            "a": {"status": "understood"},
            "b": {"status": "understood"},
            "c": {"status": "understood"},
        }
        sections = [{"id": "s1", "title": "Cap", "parent_id": None, "position": 0, "concept_ids": ["e"]}]
        result = self._make(prereqs, mastery, sections)
        s = result[0]
        assert s["total"] == 5
        assert s["understood"] == 3


# ── Domain: gate_required_concepts ────────────────────────────────────────────

class TestGateRequiredConcepts:
    def test_direct_requirements(self):
        sections = [
            {"concept_ids": ["a", "b"]},
            {"concept_ids": ["c"]},
        ]
        assert gate_required_concepts(sections) == {"a", "b", "c"}

    def test_no_concepts(self):
        assert gate_required_concepts([{"concept_ids": []}, {}]) == set()


# ── Domain: validate_mastery_change ───────────────────────────────────────────

class TestValidateMasteryChange:
    def test_skip_without_note_raises(self):
        with pytest.raises(SkipNeedsReason):
            validate_mastery_change("a", "skipped", "skip", None, "available", set())

    def test_skip_with_note_passes(self):
        validate_mastery_change("a", "skipped", "skip", "Já sei de outra fonte.", "available", set())

    def test_understood_locked_raises(self):
        with pytest.raises(ConceptLocked):
            validate_mastery_change("a", "understood", "self", None, "locked", set())

    def test_gate_required_self_method_raises(self):
        with pytest.raises(GateRequired):
            validate_mastery_change("a", "understood", "self", None, "available", {"a"})

    def test_gate_required_gate_method_passes(self):
        validate_mastery_change("a", "understood", "gate", None, "available", {"a"})

    def test_none_clears_without_error(self):
        validate_mastery_change("a", "none", "self", None, "locked", set())

    def test_invalid_status_raises(self):
        with pytest.raises(TreeRuleViolation):
            validate_mastery_change("a", "unknown", "self", None, "available", set())


# ── Domain: count_states + match_search_points ────────────────────────────────

class TestCountStates:
    def test_counts(self):
        states = {"a": "understood", "b": "available", "c": "locked", "d": "skipped", "e": "understood"}
        result = count_states(states)
        assert result["understood"] == 2
        assert result["available"] == 1
        assert result["locked"] == 1
        assert result["skipped"] == 1
        assert result["needs_review"] == 0


class TestMatchSearchPoints:
    def test_matches_by_normalized_term(self):
        points = [{"id": "sp1", "term": "Redes Neurais", "status": "open"},
                  {"id": "sp2", "term": "aprendizado", "status": "open"}]
        concepts = [{"id": "c1", "label": "redes neurais"}, {"id": "c2", "label": "outro"}]
        result = match_search_points(points, concepts)
        assert len(result) == 1
        assert result[0] == ("sp1", "c1")

    def test_resolved_points_not_matched(self):
        points = [{"id": "sp1", "term": "redes", "status": "resolved"}]
        concepts = [{"id": "c1", "label": "redes"}]
        assert match_search_points(points, concepts) == []


# ── HTTP fixtures ──────────────────────────────────────────────────────────────

@pytest.fixture
def concept_a(client, auth_headers, pid):
    res = client.post(f"/projects/{pid}/concepts",
                      json={"label": "Aprendizado de Máquina"},
                      headers=auth_headers)
    assert res.status_code == 201
    return res.json()


@pytest.fixture
def concept_b(client, auth_headers, pid):
    res = client.post(f"/projects/{pid}/concepts",
                      json={"label": "Redes Neurais"},
                      headers=auth_headers)
    assert res.status_code == 201
    return res.json()


# ── HTTP: concepts ────────────────────────────────────────────────────────────

class TestConceptEndpoints:
    def test_create_concept(self, client, auth_headers, pid):
        res = client.post(f"/projects/{pid}/concepts",
                          json={"label": "Deep Learning"}, headers=auth_headers)
        assert res.status_code == 201
        d = res.json()
        assert d["label"] == "Deep Learning"
        assert "id" in d

    def test_duplicate_concept_returns_same_id(self, client, auth_headers, pid):
        r1 = client.post(f"/projects/{pid}/concepts",
                         json={"label": "NLP"}, headers=auth_headers)
        r2 = client.post(f"/projects/{pid}/concepts",
                         json={"label": "nlp"}, headers=auth_headers)
        assert r1.status_code == 201
        assert r2.status_code == 201
        assert r1.json()["id"] == r2.json()["id"]

    def test_requires_auth(self, client, pid):
        res = client.post(f"/projects/{pid}/concepts", json={"label": "X"})
        assert res.status_code == 401


# ── HTTP: concept-tree GET ────────────────────────────────────────────────────

class TestConceptTreeGet:
    def test_returns_expected_shape(self, client, auth_headers, pid, concept_a):
        res = client.get(f"/projects/{pid}/concept-tree", headers=auth_headers)
        assert res.status_code == 200
        d = res.json()
        assert "branches" in d
        assert "concepts" in d
        assert "prerequisites" in d
        assert "search_points" in d
        assert "sections" in d
        assert "counts" in d

    def test_method_branch_created_idempotently(self, client, auth_headers, pid):
        client.get(f"/projects/{pid}/concept-tree", headers=auth_headers)
        client.get(f"/projects/{pid}/concept-tree", headers=auth_headers)
        res = client.get(f"/projects/{pid}/concept-tree", headers=auth_headers)
        branches = res.json()["branches"]
        method_branches = [b for b in branches if b["kind"] == "method"]
        assert len(method_branches) == 1

    def test_rejected_prerequisites_excluded(self, client, auth_headers, pid, concept_a, concept_b):
        cid_a = concept_a["id"]
        cid_b = concept_b["id"]
        prereq_res = client.post(f"/projects/{pid}/prerequisites",
                                 json={"concept_id": cid_b, "requires_concept_id": cid_a},
                                 headers=auth_headers)
        pid_prereq = prereq_res.json()["id"]
        client.patch(f"/projects/{pid}/prerequisites/{pid_prereq}",
                     json={"status": "rejected", "user_note": "Não aplica"},
                     headers=auth_headers)
        res = client.get(f"/projects/{pid}/concept-tree", headers=auth_headers)
        prereqs = res.json()["prerequisites"]
        assert all(p["status"] != "rejected" for p in prereqs)


# ── HTTP: branches ────────────────────────────────────────────────────────────

class TestBranchEndpoints:
    def test_create_theme_branch(self, client, auth_headers, pid):
        res = client.post(f"/projects/{pid}/branches",
                          json={"kind": "theme", "label": "IA Clássica"},
                          headers=auth_headers)
        assert res.status_code == 201
        assert res.json()["kind"] == "theme"

    def test_too_many_theme_branches(self, client, auth_headers, pid):
        for i in range(4):
            r = client.post(f"/projects/{pid}/branches",
                            json={"kind": "theme", "label": f"Ramo {i}"},
                            headers=auth_headers)
            assert r.status_code == 201
        res = client.post(f"/projects/{pid}/branches",
                          json={"kind": "theme", "label": "Quinto"},
                          headers=auth_headers)
        assert res.status_code == 409

    def test_delete_method_branch_fails(self, client, auth_headers, pid):
        res = client.get(f"/projects/{pid}/concept-tree", headers=auth_headers)
        method_branch = next(b for b in res.json()["branches"] if b["kind"] == "method")
        del_res = client.delete(f"/projects/{pid}/branches/{method_branch['id']}",
                                headers=auth_headers)
        assert del_res.status_code == 409

    def test_delete_theme_branch(self, client, auth_headers, pid):
        res = client.post(f"/projects/{pid}/branches",
                          json={"kind": "theme", "label": "Para deletar"},
                          headers=auth_headers)
        bid = res.json()["id"]
        del_res = client.delete(f"/projects/{pid}/branches/{bid}", headers=auth_headers)
        assert del_res.status_code == 204


# ── HTTP: prerequisites ────────────────────────────────────────────────────────

class TestPrerequisiteEndpoints:
    def test_user_creates_confirmed_prereq(self, client, auth_headers, pid, concept_a, concept_b):
        cid_a, cid_b = concept_a["id"], concept_b["id"]
        res = client.post(f"/projects/{pid}/prerequisites",
                          json={"concept_id": cid_b, "requires_concept_id": cid_a},
                          headers=auth_headers)
        assert res.status_code == 201
        assert res.json()["status"] == "confirmed"

    def test_ai_without_claim_fails(self, client, auth_headers, pid, concept_a, concept_b):
        cid_a, cid_b = concept_a["id"], concept_b["id"]
        res = client.post(f"/projects/{pid}/prerequisites",
                          json={"concept_id": cid_b, "requires_concept_id": cid_a,
                                "created_by": "ai"},
                          headers=auth_headers)
        assert res.status_code == 422

    def test_cycle_fails(self, client, auth_headers, pid, concept_a, concept_b):
        cid_a, cid_b = concept_a["id"], concept_b["id"]
        client.post(f"/projects/{pid}/prerequisites",
                    json={"concept_id": cid_b, "requires_concept_id": cid_a},
                    headers=auth_headers)
        res = client.post(f"/projects/{pid}/prerequisites",
                          json={"concept_id": cid_a, "requires_concept_id": cid_b},
                          headers=auth_headers)
        assert res.status_code == 409

    def test_confirm_prereq(self, client, auth_headers, pid, concept_a, concept_b):
        cid_a, cid_b = concept_a["id"], concept_b["id"]
        prereq_res = client.post(f"/projects/{pid}/prerequisites",
                                 json={"concept_id": cid_b, "requires_concept_id": cid_a,
                                       "status": "suggested"},
                                 headers=auth_headers)
        pid_prereq = prereq_res.json()["id"]
        patch_res = client.patch(f"/projects/{pid}/prerequisites/{pid_prereq}",
                                 json={"status": "confirmed"},
                                 headers=auth_headers)
        assert patch_res.status_code == 200
        assert patch_res.json()["status"] == "confirmed"

    def test_rejected_not_re_suggested(self, client, auth_headers, pid, concept_a, concept_b):
        cid_a, cid_b = concept_a["id"], concept_b["id"]
        prereq_res = client.post(f"/projects/{pid}/prerequisites",
                                 json={"concept_id": cid_b, "requires_concept_id": cid_a},
                                 headers=auth_headers)
        pid_prereq = prereq_res.json()["id"]
        client.patch(f"/projects/{pid}/prerequisites/{pid_prereq}",
                     json={"status": "rejected", "user_note": "Não aplica"},
                     headers=auth_headers)
        res = client.post(f"/projects/{pid}/prerequisites",
                          json={"concept_id": cid_b, "requires_concept_id": cid_a,
                                "created_by": "ai", "evidence_claim_id": "fake-claim"},
                          headers=auth_headers)
        assert res.status_code in (409, 422)


# ── HTTP: mastery ──────────────────────────────────────────────────────────────

class TestMasteryEndpoints:
    def test_mark_understood_available(self, client, auth_headers, pid, concept_a):
        cid = concept_a["id"]
        res = client.put(f"/projects/{pid}/concepts/{cid}/mastery",
                         json={"status": "understood", "method": "self"},
                         headers=auth_headers)
        assert res.status_code == 200
        assert res.json()["status"] == "understood"

    def test_skip_without_note_fails(self, client, auth_headers, pid, concept_a):
        cid = concept_a["id"]
        res = client.put(f"/projects/{pid}/concepts/{cid}/mastery",
                         json={"status": "skipped", "method": "skip"},
                         headers=auth_headers)
        assert res.status_code == 409

    def test_skip_with_note_passes(self, client, auth_headers, pid, concept_a):
        cid = concept_a["id"]
        res = client.put(f"/projects/{pid}/concepts/{cid}/mastery",
                         json={"status": "skipped", "method": "skip",
                               "note": "Ja estudei em outra disciplina."},
                         headers=auth_headers)
        assert res.status_code == 200

    def test_understood_locked_fails(self, client, auth_headers, pid, concept_a, concept_b):
        cid_a, cid_b = concept_a["id"], concept_b["id"]
        client.post(f"/projects/{pid}/prerequisites",
                    json={"concept_id": cid_b, "requires_concept_id": cid_a},
                    headers=auth_headers)
        res = client.put(f"/projects/{pid}/concepts/{cid_b}/mastery",
                         json={"status": "understood", "method": "self"},
                         headers=auth_headers)
        assert res.status_code == 409

    def test_clear_mastery(self, client, auth_headers, pid, concept_a):
        cid = concept_a["id"]
        client.put(f"/projects/{pid}/concepts/{cid}/mastery",
                   json={"status": "understood", "method": "self"},
                   headers=auth_headers)
        res = client.put(f"/projects/{pid}/concepts/{cid}/mastery",
                         json={"status": "none"},
                         headers=auth_headers)
        assert res.status_code == 200
        assert res.json()["status"] == "none"


# ── HTTP: search points ────────────────────────────────────────────────────────

class TestSearchPointEndpoints:
    def test_create_search_point(self, client, auth_headers, pid):
        res = client.post(f"/projects/{pid}/search-points",
                          json={"term": "Transformers", "origin": "user"},
                          headers=auth_headers)
        assert res.status_code == 201
        d = res.json()
        assert d["term"] == "Transformers"
        assert d["status"] == "open"

    def test_duplicate_term_deduped(self, client, auth_headers, pid):
        r1 = client.post(f"/projects/{pid}/search-points",
                         json={"term": "Backpropagation", "origin": "user"},
                         headers=auth_headers)
        r2 = client.post(f"/projects/{pid}/search-points",
                         json={"term": "backpropagation", "origin": "user"},
                         headers=auth_headers)
        assert r1.status_code == 201
        assert r2.status_code == 200
        assert r1.json()["id"] == r2.json()["id"]

    def test_update_search_point_dismiss(self, client, auth_headers, pid):
        res = client.post(f"/projects/{pid}/search-points",
                          json={"term": "GAN", "origin": "user"},
                          headers=auth_headers)
        sp_id = res.json()["id"]
        patch = client.patch(f"/projects/{pid}/search-points/{sp_id}",
                             json={"status": "dismissed"},
                             headers=auth_headers)
        assert patch.status_code == 200
        assert patch.json()["status"] == "dismissed"
