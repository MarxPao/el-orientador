"""Roteador do Motor de Contrato (Sprint 8).

Endpoints:
  POST   /projects/{id}/contracts          — cria Contrato (com SourceDocument)
  GET    /projects/{id}/contracts           — lista Contratos do projeto
  GET    /projects/{id}/contracts/{cid}     — Contrato + itens + gaps
  PATCH  /contract-items/{item_id}          — transição de estado (confirmed/rejected/suggested)
"""
from __future__ import annotations

from fastapi import Depends, FastAPI, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import BaseModel, field_validator

from ._ctx import AppCtx
from ..contract import (
    GP1Violation,
    GP2Violation,
    InvalidTransition,
    assert_evidence_verified,
    validate_transition,
    validate_rejection,
    build_value_snapshot,
)


class SourceDocIn(BaseModel):
    kind: str
    title: str
    origin: str
    origin_url: str | None = None


class ContractCreateIn(BaseModel):
    source_doc: SourceDocIn


class ItemTransitionIn(BaseModel):
    state: str
    user_input: str | None = None

    @field_validator("state")
    @classmethod
    def _valid_state(cls, v: str) -> str:
        if v not in {"confirmed", "rejected", "suggested"}:
            raise ValueError(f"Estado inválido: {v!r}")
        return v


def register_routes(app: FastAPI, ctx: AppCtx) -> None:
    bearer = ctx.bearer

    def _current_user(
        request: Request,
        cred: HTTPAuthorizationCredentials | None = Depends(bearer),
    ) -> dict:
        return ctx.current_user(request, cred)

    # ── POST /projects/{id}/contracts ────────────────────────────────

    @app.post("/projects/{project_id}/contracts", status_code=201)
    def create_contract(
        project_id: str,
        body: ContractCreateIn,
        user: dict = Depends(_current_user),
    ):
        ctx.owned_project(user, project_id)
        sd_data = body.source_doc.model_dump()
        source_doc = ctx.repo.create_source_document(project_id, sd_data)
        contract = ctx.repo.create_contract(project_id, source_doc["id"])
        return {"contract": contract, "source_document": source_doc}

    # ── GET /projects/{id}/contracts ─────────────────────────────────

    @app.get("/projects/{project_id}/contracts")
    def list_contracts(
        project_id: str,
        user: dict = Depends(_current_user),
    ):
        ctx.owned_project(user, project_id)
        return ctx.repo.list_contracts(project_id)

    # ── GET /projects/{id}/contracts/{cid} ───────────────────────────

    @app.get("/projects/{project_id}/contracts/{contract_id}")
    def get_contract(
        project_id: str,
        contract_id: str,
        user: dict = Depends(_current_user),
    ):
        ctx.owned_project(user, project_id)
        contract = ctx.repo.get_contract(project_id, contract_id)
        if not contract:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Contrato não encontrado.")
        items = ctx.repo.list_contract_items(contract_id)
        gaps = ctx.repo.list_gaps_contract(contract_id)
        return {"contract": contract, "items": items, "gaps": gaps}

    # ── PATCH /contract-items/{item_id} ──────────────────────────────

    @app.patch("/contract-items/{item_id}")
    def transition_item(
        item_id: str,
        body: ItemTransitionIn,
        user: dict = Depends(_current_user),
    ):
        item = ctx.repo.get_contract_item(item_id)
        if not item:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Item de Contrato não encontrado.")

        # Verify the item's contract belongs to the authenticated user
        contract = ctx.repo.get_contract_by_id(item["contract_id"])
        if not contract:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Contrato não encontrado.")
        ctx.owned_project(user, contract["project_id"])

        try:
            if body.state == "rejected":
                validate_rejection(item, body.user_input)
            validate_transition(item, body.state, body.user_input)
        except (GP2Violation, InvalidTransition) as exc:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc))

        value_snapshot = build_value_snapshot(item)
        updated = ctx.repo.transition_contract_item(
            item_id=item_id,
            to_state=body.state,
            value_snapshot=value_snapshot,
            user_input=body.user_input,
        )
        return updated
