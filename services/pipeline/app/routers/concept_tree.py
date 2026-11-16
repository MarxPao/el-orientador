"""Roteador da Árvore de Conceitos (Sprint 9, Fase 1).

Endpoints:
  GET    /projects/{id}/concept-tree          — árvore completa
  POST   /projects/{id}/concepts              — cria conceito (dedupe por rótulo)
  (promote / extract de candidatos: routers/concept_candidates.py)
  POST   /projects/{id}/branches              — cria ramo de tema (máx. 4)
  PATCH  /projects/{id}/branches/{bid}        — edita ramo
  DELETE /projects/{id}/branches/{bid}        — remove ramo de tema (Método não apaga)
  POST   /projects/{id}/prerequisites         — cria pré-requisito
  PATCH  /projects/{id}/prerequisites/{pid}   — confirma / rejeita
  PUT    /projects/{id}/concepts/{cid}/mastery — marca compreendido / pulado / limpa
  POST   /projects/{id}/search-points         — cria ponto de busca (dedupe por termo)
  PATCH  /projects/{id}/search-points/{sid}   — atualiza ponto de busca
"""
from __future__ import annotations

from fastapi import Depends, FastAPI, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import BaseModel

from ._ctx import AppCtx
from ..concept_quality import is_tree_concept, split_concepts
from ..concept_tree import (
    METHOD_BRANCH_LABEL,
    MAX_THEME_BRANCHES,
    TreeRuleViolation,
    UnverifiedPrerequisite,
    PrerequisiteCycle,
    ConceptLocked,
    GateRequired,
    SkipNeedsReason,
    ancestors,
    assign_branches,
    compute_states,
    compute_tiers,
    count_states,
    gate_required_concepts,
    section_paths,
    validate_mastery_change,
    assert_prerequisite_allowed,
    normalize_term,
    match_search_points,
    find_pair,
)


# ── Pydantic models ────────────────────────────────────────────────────────────

class ConceptIn(BaseModel):
    label: str


class BranchIn(BaseModel):
    kind: str
    label: str
    position: int = 0
    central_concept_id: str | None = None


class BranchPatch(BaseModel):
    label: str | None = None
    central_concept_id: str | None = None
    position: int | None = None


class PrerequisiteIn(BaseModel):
    concept_id: str
    requires_concept_id: str
    created_by: str = "user"
    evidence_claim_id: str | None = None
    status: str = "auto"


class PrerequisitePatch(BaseModel):
    status: str
    user_note: str | None = None


class MasteryIn(BaseModel):
    status: str
    method: str = "self"
    note: str | None = None


class SearchPointIn(BaseModel):
    term: str
    origin: str = "user"
    branch_id: str | None = None
    source_claim_id: str | None = None


class SearchPointPatch(BaseModel):
    status: str | None = None
    branch_id: str | None = None
    resolved_concept_id: str | None = None


def register_routes(app: FastAPI, ctx: AppCtx) -> None:
    bearer = ctx.bearer

    def _current_user(
        request: Request,
        cred: HTTPAuthorizationCredentials | None = Depends(bearer),
    ) -> dict:
        return ctx.current_user(request, cred)

    def _tree_error(exc: TreeRuleViolation) -> HTTPException:
        return HTTPException(status.HTTP_409_CONFLICT, str(exc))

    def _check_central(project_id: str, central_id: str | None, branch_id: str | None = None) -> None:
        """A branch's central concept is a tree concept of this project and central to one branch only."""
        if not central_id:
            return
        concept = next((c for c in ctx.repo.list_concepts(project_id) if c["id"] == central_id), None)
        if not concept:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Conceito central não encontrado neste projeto.")
        if not is_tree_concept(concept):
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY,
                                "Adicione o conceito à árvore antes de torná-lo central.")
        if any(b.get("central_concept_id") == central_id and b["id"] != branch_id
               for b in ctx.repo.list_branches(project_id)):
            raise HTTPException(status.HTTP_409_CONFLICT, "Esse conceito já é central de outro ramo.")

    def _ensure_method_branch(project_id: str) -> None:
        branches = ctx.repo.list_branches(project_id)
        if not any(b["kind"] == "method" for b in branches):
            ctx.repo.create_branch(project_id, "method", METHOD_BRANCH_LABEL,
                                   position=99, central_concept_id=None)

    def _build_tree(project_id: str) -> dict:
        _ensure_method_branch(project_id)
        branches = ctx.repo.list_branches(project_id)
        # Only terms the sources list or define (or the student created) are tree nodes; the rest are candidates.
        concepts, candidates = split_concepts(ctx.repo.list_concepts(project_id))
        all_prereqs = ctx.repo.list_prerequisites(project_id)
        mastery_list = ctx.repo.list_mastery(project_id)
        mastery = {m["concept_id"]: m for m in mastery_list}
        sections = ctx.repo.list_sections(project_id)
        open_sps = [sp for sp in ctx.repo.list_search_points(project_id) if sp["status"] == "open"]

        concept_ids = [c["id"] for c in concepts]
        active_prereqs = [p for p in all_prereqs if p["status"] != "rejected"]
        visible_prereqs = [p for p in all_prereqs if p["status"] != "rejected"]

        states = compute_states(concept_ids, active_prereqs, mastery)
        tiers = compute_tiers(concept_ids, active_prereqs)
        branch_map = assign_branches(branches, concept_ids, active_prereqs)
        gate_set = gate_required_concepts(sections)
        labels = {c["id"]: c["label"] for c in concepts}
        spaths = section_paths(sections, active_prereqs, states, tiers, labels)
        counts = count_states(states)

        concept_dicts = [
            {
                **c,
                "state": states.get(c["id"], "available"),
                "tier": tiers.get(c["id"], 0),
                "branch_id": branch_map.get(c["id"]),
                "requires_gate": c["id"] in gate_set,
            }
            for c in concepts
        ]
        return {
            "branches": branches,
            "concepts": concept_dicts,
            "candidates": candidates,
            "prerequisites": visible_prereqs,
            "search_points": open_sps,
            "sections": spaths,
            "counts": counts,
        }

    # ── GET /projects/{id}/concept-tree ──────────────────────────────────────

    @app.get("/projects/{project_id}/concept-tree")
    def get_concept_tree(
        project_id: str,
        user: dict = Depends(_current_user),
    ):
        ctx.accessible_project(user, project_id)
        return _build_tree(project_id)

    # ── POST /projects/{id}/concepts ─────────────────────────────────────────

    @app.post("/projects/{project_id}/concepts", status_code=201)
    def create_concept(
        project_id: str,
        body: ConceptIn,
        user: dict = Depends(_current_user),
    ):
        ctx.owned_project(user, project_id)
        if not body.label.strip():
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Rótulo não pode ser vazio.")
        return ctx.repo.create_concept(project_id, body.label, created_by="user")

    # ── POST /projects/{id}/branches ─────────────────────────────────────────

    @app.post("/projects/{project_id}/branches", status_code=201)
    def create_branch(
        project_id: str,
        body: BranchIn,
        user: dict = Depends(_current_user),
    ):
        ctx.owned_project(user, project_id)
        if body.kind not in ("theme", "method"):
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Tipo de ramo inválido.")
        if body.kind == "theme":
            existing = ctx.repo.list_branches(project_id)
            if sum(1 for b in existing if b["kind"] == "theme") >= MAX_THEME_BRANCHES:
                raise HTTPException(
                    status.HTTP_409_CONFLICT,
                    f"Máximo de {MAX_THEME_BRANCHES} ramos de tema por projeto.",
                )
        _check_central(project_id, body.central_concept_id)
        return ctx.repo.create_branch(project_id, body.kind, body.label,
                                      body.position, body.central_concept_id)

    # ── PATCH /projects/{id}/branches/{bid} ──────────────────────────────────

    @app.patch("/projects/{project_id}/branches/{branch_id}")
    def update_branch(
        project_id: str,
        branch_id: str,
        body: BranchPatch,
        user: dict = Depends(_current_user),
    ):
        ctx.owned_project(user, project_id)
        updates = body.model_dump(exclude_none=True)
        _check_central(project_id, updates.get("central_concept_id"), branch_id)
        result = ctx.repo.update_branch(project_id, branch_id, **updates)
        if not result:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Ramo não encontrado.")
        return result

    # ── DELETE /projects/{id}/branches/{bid} ─────────────────────────────────

    @app.delete("/projects/{project_id}/branches/{branch_id}", status_code=204)
    def delete_branch(
        project_id: str,
        branch_id: str,
        user: dict = Depends(_current_user),
    ):
        ctx.owned_project(user, project_id)
        branches = ctx.repo.list_branches(project_id)
        b = next((x for x in branches if x["id"] == branch_id), None)
        if not b:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Ramo não encontrado.")
        if b["kind"] == "method":
            raise HTTPException(status.HTTP_409_CONFLICT, "O ramo Método não pode ser removido.")
        ctx.repo.delete_branch(project_id, branch_id)

    # ── POST /projects/{id}/prerequisites ────────────────────────────────────

    @app.post("/projects/{project_id}/prerequisites", status_code=201)
    def create_prerequisite(
        project_id: str,
        body: PrerequisiteIn,
        user: dict = Depends(_current_user),
    ):
        ctx.owned_project(user, project_id)
        all_prereqs = ctx.repo.list_prerequisites(project_id)
        evidence_claim = None
        if body.created_by == "ai":
            if not body.evidence_claim_id:
                raise HTTPException(
                    status.HTTP_422_UNPROCESSABLE_ENTITY,
                    "Ligação sugerida pela IA precisa de evidence_claim_id.",
                )
            evidence_claim = ctx.repo.get_claim(body.evidence_claim_id)
            if not evidence_claim:
                raise HTTPException(
                    status.HTTP_422_UNPROCESSABLE_ENTITY,
                    "Trecho de evidência não encontrado.",
                )
        try:
            assert_prerequisite_allowed(
                all_prereqs,
                body.concept_id,
                body.requires_concept_id,
                body.created_by,
                evidence_claim,
            )
        except (PrerequisiteCycle, TreeRuleViolation) as exc:
            raise _tree_error(exc)
        except UnverifiedPrerequisite as exc:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc))
        return ctx.repo.add_prerequisite(
            project_id,
            body.concept_id,
            body.requires_concept_id,
            body.created_by,
            body.evidence_claim_id,
        )

    # ── PATCH /projects/{id}/prerequisites/{pid} ─────────────────────────────

    @app.patch("/projects/{project_id}/prerequisites/{prereq_id}")
    def update_prerequisite(
        project_id: str,
        prereq_id: str,
        body: PrerequisitePatch,
        user: dict = Depends(_current_user),
    ):
        ctx.owned_project(user, project_id)
        if body.status not in ("confirmed", "rejected", "suggested"):
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Estado inválido.")
        if body.status == "rejected" and not (body.user_note or "").strip():
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY,
                                "Rejeição exige uma nota explicando o motivo.")
        result = ctx.repo.update_prerequisite(project_id, prereq_id, body.status, body.user_note)
        if not result:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Pré-requisito não encontrado.")
        return result

    # ── PUT /projects/{id}/concepts/{cid}/mastery ────────────────────────────

    @app.put("/projects/{project_id}/concepts/{concept_id}/mastery")
    def set_mastery(
        project_id: str,
        concept_id: str,
        body: MasteryIn,
        user: dict = Depends(_current_user),
    ):
        ctx.owned_project(user, project_id)
        if body.status == "none":
            ctx.repo.clear_mastery(project_id, concept_id)
            return {"status": "none", "concept_id": concept_id}

        all_prereqs = ctx.repo.list_prerequisites(project_id)
        mastery_list = ctx.repo.list_mastery(project_id)
        mastery = {m["concept_id"]: m for m in mastery_list}
        concepts, _candidates = split_concepts(ctx.repo.list_concepts(project_id))
        concept_ids = [c["id"] for c in concepts]
        active =[p for p in all_prereqs if p["status"] != "rejected"]
        states = compute_states(concept_ids, active, mastery)
        state = states.get(concept_id, "available")

        sections = ctx.repo.list_sections(project_id)
        gate_set = gate_required_concepts(sections)

        try:
            validate_mastery_change(concept_id, body.status, body.method, body.note, state, gate_set)
        except (ConceptLocked, GateRequired, SkipNeedsReason, TreeRuleViolation) as exc:
            raise _tree_error(exc)

        return ctx.repo.set_mastery(project_id, concept_id, body.status, body.method, body.note)

    # ── POST /projects/{id}/search-points ────────────────────────────────────

    @app.post("/projects/{project_id}/search-points", status_code=201)
    def create_search_point(
        project_id: str,
        body: SearchPointIn,
        user: dict = Depends(_current_user),
    ):
        ctx.owned_project(user, project_id)
        existing_before = ctx.repo.list_search_points(project_id)
        norm = normalize_term(body.term)
        duplicate = next(
            (sp for sp in existing_before if normalize_term(sp["term"]) == norm), None
        )
        if duplicate:
            from fastapi.responses import JSONResponse
            return JSONResponse(status_code=200, content=duplicate)
        return ctx.repo.add_search_point(
            project_id, body.term, body.origin, body.branch_id, body.source_claim_id
        )

    # ── PATCH /projects/{id}/search-points/{sid} ─────────────────────────────

    @app.patch("/projects/{project_id}/search-points/{sp_id}")
    def update_search_point(
        project_id: str,
        sp_id: str,
        body: SearchPointPatch,
        user: dict = Depends(_current_user),
    ):
        ctx.owned_project(user, project_id)
        updates = body.model_dump(exclude_none=True)
        result = ctx.repo.update_search_point(project_id, sp_id, **updates)
        if not result:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Ponto de busca não encontrado.")
        return result
