"""Árvore de conceitos: deterministic rules of the concept tech tree.

A prerequisite link reads "to understand `concept_id` you need `requires_concept_id`".
States are derived here, never stored: only explicit marks (understood / skipped) live in concept_mastery.
Only confirmed links lock a concept or count in a section's path (AGENTS.md rule 2); suggested links are
drawn but never block the student.
"""
from __future__ import annotations

import unicodedata
from typing import Iterable

MAX_THEME_BRANCHES = 4
METHOD_BRANCH_LABEL = "Método"
SATISFIED = ("understood", "skipped")
ACTIVE = ("confirmed", "suggested")


class TreeRuleViolation(ValueError):
    """A requested change breaks a rule of the concept tree; the message is shown to the student."""


class UnverifiedPrerequisite(TreeRuleViolation):
    pass


class PrerequisiteCycle(TreeRuleViolation):
    pass


class ConceptLocked(TreeRuleViolation):
    pass


class GateRequired(TreeRuleViolation):
    pass


class SkipNeedsReason(TreeRuleViolation):
    pass


def normalize_term(term: str) -> str:
    decomposed = unicodedata.normalize("NFKD", term)
    plain = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return " ".join(plain.casefold().split())


def _requires_map(prereqs: Iterable[dict], statuses: tuple[str, ...]) -> dict[str, set[str]]:
    out: dict[str, set[str]] = {}
    for p in prereqs:
        if p["status"] in statuses:
            out.setdefault(p["concept_id"], set()).add(p["requires_concept_id"])
    return out


def ancestors(concept_id: str, prereqs: Iterable[dict], statuses: tuple[str, ...] = ("confirmed",)) -> set[str]:
    """Every concept needed, directly or transitively, to understand `concept_id`."""
    req = _requires_map(prereqs, statuses)
    seen: set[str] = set()
    stack = list(req.get(concept_id, ()))
    while stack:
        cid = stack.pop()
        if cid in seen or cid == concept_id:
            continue
        seen.add(cid)
        stack.extend(req.get(cid, ()))
    return seen


def creates_cycle(prereqs: Iterable[dict], concept_id: str, requires_id: str) -> bool:
    """True if `requires_id` already depends (transitively, via non-rejected links) on `concept_id`."""
    return concept_id == requires_id or concept_id in ancestors(requires_id, prereqs, ACTIVE)


def find_pair(prereqs: Iterable[dict], concept_id: str, requires_id: str) -> dict | None:
    return next((p for p in prereqs if p["concept_id"] == concept_id and p["requires_concept_id"] == requires_id), None)


def assert_prerequisite_allowed(
    prereqs: list[dict],
    concept_id: str,
    requires_id: str,
    created_by: str,
    evidence_claim: dict | None = None,
) -> None:
    if concept_id == requires_id:
        raise TreeRuleViolation("Um conceito não pode ser pré-requisito de si mesmo.")
    if created_by == "ai":
        if not evidence_claim or not evidence_claim.get("quote_verified"):
            raise UnverifiedPrerequisite("Ligação sugerida pela IA precisa de um trecho verificado da sua fonte.")
        if evidence_claim.get("concept_id") != concept_id:
            raise UnverifiedPrerequisite(
                "O trecho precisa vir da definição do conceito que depende do outro."
            )
        existing = find_pair(prereqs, concept_id, requires_id)
        if existing and existing["status"] == "rejected":
            raise TreeRuleViolation("Essa ligação foi rejeitada antes e não é sugerida de novo.")
    others = [p for p in prereqs if not (p["concept_id"] == concept_id and p["requires_concept_id"] == requires_id)]
    if creates_cycle(others, concept_id, requires_id):
        raise PrerequisiteCycle(
            "Essa ligação criaria um ciclo: o outro conceito já depende deste."
        )


def compute_states(concept_ids: Iterable[str], prereqs: Iterable[dict], mastery: dict[str, dict]) -> dict[str, str]:
    """locked | available | understood | skipped | needs_review for every concept."""
    req = _requires_map(prereqs, ("confirmed",))
    out: dict[str, str] = {}
    for cid in concept_ids:
        unmet = [r for r in req.get(cid, ()) if mastery.get(r, {}).get("status") not in SATISFIED]
        mark = mastery.get(cid)
        if mark and mark["status"] == "skipped":
            out[cid] = "skipped"
        elif mark:
            out[cid] = "needs_review" if unmet else "understood"
        else:
            out[cid] = "locked" if unmet else "available"
    return out


def compute_tiers(concept_ids: Iterable[str], prereqs: Iterable[dict]) -> dict[str, int]:
    """Row of each concept: 0 when it needs nothing, else 1 + the deepest prerequisite (non-rejected links)."""
    ids = list(concept_ids)
    known = set(ids)
    req = {cid: {r for r in rs if r in known} for cid, rs in _requires_map(prereqs, ACTIVE).items()}
    tier: dict[str, int] = {}
    on_stack: set[str] = set()

    def visit(cid: str) -> int:
        if cid in tier:
            return tier[cid]
        if cid in on_stack:  # defensive: cycles are refused on write, but never loop on bad data
            return 0
        on_stack.add(cid)
        depth = max((visit(r) + 1 for r in req.get(cid, ())), default=0)
        on_stack.discard(cid)
        tier[cid] = depth
        return depth

    for cid in ids:
        visit(cid)
    return tier


def assign_branches(branches: list[dict], concept_ids: Iterable[str], prereqs: list[dict]) -> dict[str, str | None]:
    """A concept belongs to the first branch (by position) whose central concept is it or needs it."""
    out: dict[str, str | None] = {cid: None for cid in concept_ids}
    ordered = sorted(branches, key=lambda b: (b["kind"] == "method", b.get("position", 0)))
    for b in ordered:
        central = b.get("central_concept_id")
        if not central or central not in out:
            continue
        for cid in {central} | ancestors(central, prereqs, ACTIVE):
            if cid in out and out[cid] is None:
                out[cid] = b["id"]
    return out


def gate_required_concepts(sections: Iterable[dict]) -> set[str]:
    """Concepts a section asks for directly need the Socratic gate; the rest can be self-marked."""
    return {cid for s in sections for cid in (s.get("concept_ids") or [])}


def section_paths(
    sections: list[dict],
    prereqs: list[dict],
    states: dict[str, str],
    tiers: dict[str, int],
    labels: dict[str, str],
) -> list[dict]:
    out = []
    for s in sections:
        direct = [cid for cid in (s.get("concept_ids") or []) if cid in states]
        path: set[str] = set(direct)
        for cid in direct:
            path |= {a for a in ancestors(cid, prereqs) if a in states}
        ordered = sorted(path, key=lambda c: (tiers.get(c, 0), normalize_term(labels.get(c, ""))))
        out.append({
            "section_id": s["id"],
            "title": s.get("title", ""),
            "parent_id": s.get("parent_id"),
            "position": s.get("position", 0),
            "direct_concept_ids": direct,
            "path_concept_ids": ordered,
            "understood": sum(1 for c in ordered if states[c] == "understood"),
            "total": len(ordered),
        })
    return out


def validate_mastery_change(
    concept_id: str,
    status: str,
    method: str,
    note: str | None,
    state: str,
    gate_required: set[str],
) -> None:
    """`status` is understood | skipped | none (clears the mark)."""
    if status == "none":
        return
    if status == "skipped":
        if not (note or "").strip():
            raise SkipNeedsReason("Para pular um conceito, escreva o motivo. Ele vai para o relatório ao orientador.")
        return
    if status != "understood":
        raise TreeRuleViolation(f"Estado inválido: {status!r}")
    if state == "locked":
        raise ConceptLocked("Compreenda antes os conceitos de que este depende, ou pule-os com justificativa.")
    if method == "self" and concept_id in gate_required:
        raise GateRequired(
            "Uma seção do seu texto exige este conceito diretamente: explique-o com suas palavras para marcá-lo."
        )


def count_states(states: dict[str, str]) -> dict[str, int]:
    counts = {k: 0 for k in ("understood", "available", "locked", "skipped", "needs_review")}
    for st in states.values():
        counts[st] += 1
    return counts


def match_search_points(search_points: Iterable[dict], concepts: Iterable[dict]) -> list[tuple[str, str]]:
    """(search_point_id, concept_id) for open points whose term now names a concept of the project."""
    by_label = {normalize_term(c["label"]): c["id"] for c in concepts}
    return [
        (sp["id"], by_label[normalize_term(sp["term"])])
        for sp in search_points
        if sp["status"] == "open" and normalize_term(sp["term"]) in by_label
    ]
