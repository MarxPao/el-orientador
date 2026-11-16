"""Ligações sugeridas entre conceitos (Sprint 9, T9.6).

O código escolhe os pares candidatos: o nome de B aparece no trecho verificado que define A. O LLM só julga, por
par, se entender A exige B. Nada que o modelo escreva é salvo: a ligação guarda o `claim` verificado de A (Regra 1)
e nasce `suggested`, ou seja, não bloqueia nada até o aluno confirmar. Rejeitadas nunca voltam (Regra 2).
"""
from __future__ import annotations

import re
from typing import Any

from .concept_quality import KEYWORDS_VERSION, _plain, split_concepts
from .concept_tree import TreeRuleViolation, assert_prerequisite_allowed, creates_cycle
from .pipeline.extract import load_prompt
from .pipeline.llm import LLMClient

CANDIDATE_LIMIT = 30
CHUNK = 10
MIN_QUOTE = 40
PROMPT_NAME = "suggest_prerequisites"
SCHEMA = {
    "type": "object",
    "properties": {"judgments": {"type": "array", "items": {"type": "object", "properties": {
        "id": {"type": "integer"}, "requires": {"type": "boolean"}, "reason": {"type": "string"}},
        "required": ["id", "requires"]}}},
    "required": ["judgments"],
}


def _forms(word: str) -> set[str]:
    """Singular and plural spellings of an accent-folded Portuguese word (regular endings only)."""
    forms = {word}
    if len(word) > 3:
        if word.endswith("ais"):
            forms.add(word[:-3] + "al")
        elif word.endswith("eis"):
            forms.add(word[:-3] + "el")
        elif word.endswith(("oes", "aes")):
            forms.add(word[:-3] + "ao")
        elif word.endswith("ns"):
            forms.add(word[:-2] + "m")
        elif word.endswith("es"):
            forms.update({word[:-2], word[:-1]})
        elif word.endswith("s"):
            forms.add(word[:-1])
    if word.endswith("al"):
        forms.add(word[:-2] + "ais")
    elif word.endswith("el"):
        forms.add(word[:-2] + "eis")
    elif word.endswith("ao"):
        forms.update({word[:-2] + "oes", word[:-2] + "aes", word + "s"})
    elif word.endswith("m"):
        forms.add(word[:-1] + "ns")
    elif not word.endswith("s"):
        forms.update({word + "s", word + "es"})
    return forms


def mentions(label: str, quote: str) -> bool:
    """`label` appears in `quote` as whole words, singular or plural (ignores case and accents)."""
    words = _plain(label).split()
    if not words:
        return False
    body = r"\s+".join("(?:" + "|".join(re.escape(f) for f in sorted(_forms(w), key=len, reverse=True)) + ")"
                       for w in words)
    return re.search(rf"(?<!\w){body}(?!\w)", _plain(quote)) is not None


def candidate_pairs(tree: list[dict], claims: list[dict], prereqs: list[dict], limit: int = CANDIDATE_LIMIT) -> dict:
    """Pairs (A requires B) where B is named in a verified, sentence-style claim of A."""
    existing = {(p["concept_id"], p["requires_concept_id"]) for p in prereqs}  # any status: rejected stays out
    found: dict[tuple[str, str], dict] = {}
    for a in sorted(tree, key=lambda c: _plain(c["label"])):
        mine = [c for c in claims if c.get("concept_id") == a["id"] and c.get("quote_verified")
                and c.get("prompt_version") != KEYWORDS_VERSION and len(c.get("quote", "")) >= MIN_QUOTE]
        for b in tree:
            if b["id"] == a["id"]:
                continue
            hit = next((c for c in mine if mentions(b["label"], c["quote"])), None)
            if hit:
                found[(a["id"], b["id"])] = {"a": a, "b": b, "claim": hit}

    ambiguous = {frozenset(k) for k in found if (k[1], k[0]) in found}
    live = [dict(p) for p in prereqs]  # grows as pairs are accepted, so the batch never closes a cycle
    pairs: list[dict] = []
    for (aid, bid), item in found.items():
        if frozenset((aid, bid)) in ambiguous or (aid, bid) in existing or creates_cycle(live, aid, bid):
            continue
        live.append({"concept_id": aid, "requires_concept_id": bid, "status": "suggested"})
        claim = item["claim"]
        pairs.append({"concept": item["a"]["label"], "requires": item["b"]["label"], "quote": claim["quote"],
                      "page": claim.get("page_no"), "claim_id": claim["id"], "concept_id": aid,
                      "requires_concept_id": bid})
        if len(pairs) >= limit:
            break
    return {"pairs": pairs, "ambiguous": len(ambiguous)}


def judge_pairs(pairs: list[dict], client: LLMClient, chunk: int = CHUNK) -> dict:
    """Ask the model whether each pair is a real prerequisite. Returns {accepted, errors, prompt_version}."""
    version, system, template = load_prompt(f"{PROMPT_NAME}.md")
    prompt_version = f"{PROMPT_NAME} {version}"
    accepted: list[dict] = []
    errors: list[dict] = []
    for start in range(0, len(pairs), chunk):
        batch = pairs[start:start + chunk]
        listing = "\n\n".join(
            f"[{start + i + 1}] A = {p['concept']} | B = {p['requires']}\nTrecho: \"{p['quote']}\""
            for i, p in enumerate(batch)
        )
        try:
            output: Any = client.complete_json(system, template.replace("{pairs}", listing), SCHEMA)
            judgments = output["judgments"]
            if not isinstance(judgments, list):
                raise ValueError("judgments must be a list")
        except (RuntimeError, KeyError, TypeError, ValueError) as exc:
            errors.append({"items": [start + 1, start + len(batch)], "error": type(exc).__name__})  # no content
            continue
        said_yes: set[int] = set()
        for j in judgments:
            idx = j.get("id") if isinstance(j, dict) else None
            if isinstance(idx, int) and not isinstance(idx, bool) and start < idx <= start + len(batch) \
                    and j.get("requires") is True and idx not in said_yes:
                said_yes.add(idx)
                accepted.append(batch[idx - start - 1])
    return {"accepted": accepted, "errors": errors, "prompt_version": prompt_version}


def suggest_prerequisites(repo: Any, project_id: str, client: LLMClient) -> dict:
    """Save the model's accepted pairs as `suggested` links backed by the verified claim; log the AI use."""
    tree, _ = split_concepts(repo.list_concepts(project_id))
    prereqs = repo.list_prerequisites(project_id)
    found = candidate_pairs(tree, repo.list_project_claims(project_id), prereqs)
    pairs = found["pairs"]
    if not pairs:
        return {"candidates": 0, "suggested": 0, "ambiguous": found["ambiguous"], "errors": 0}
    judged = judge_pairs(pairs, client)
    repo.log_ai_usage(project_id, "suggest_prerequisites", None, getattr(client, "model", None),
                      judged["prompt_version"])
    saved = 0
    live = list(prereqs)
    for p in judged["accepted"]:
        evidence = repo.get_claim(p["claim_id"])
        try:  # the same rule that guards every AI link: verified claim of the dependent concept, no cycle
            assert_prerequisite_allowed(live, p["concept_id"], p["requires_concept_id"], "ai", evidence)
        except TreeRuleViolation:
            continue
        live.append(repo.add_prerequisite(project_id, p["concept_id"], p["requires_concept_id"], "ai", p["claim_id"]))
        saved += 1
    return {"candidates": len(pairs), "suggested": saved, "ambiguous": found["ambiguous"],
            "errors": len(judged["errors"])}
