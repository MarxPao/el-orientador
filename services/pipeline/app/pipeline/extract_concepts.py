"""Concept extraction with an LLM (Sprint 9, T9.12), prompts/extract_concepts.md.

The model proposes terms the text defines or explains. Code decides what is kept (Regra 1): the quote must
exist in the document (`verify_quote`), the page comes from that check and not from the model, the term must
read like a term, and the term must appear in its quote. Nothing the model writes becomes a statement.
"""
from __future__ import annotations

from typing import Any, Callable

from pydantic import ValidationError

from ..concept_quality import LLM_CONCEPTS_PREFIX, _plain, label_shape_ok
from .extract import PAGES_PER_CHUNK, build_user_prompt, chunk_ranges, load_prompt
from .llm import LLMClient
from .schemas import ConceptExtractionOutput, RawConcept
from .verify_quotes import verify_quote

SCHEMA = ConceptExtractionOutput.model_json_schema()
_STEM = 5  # letters compared per word, so "recurso" matches "recursos"


def term_in_quote(term: str, quote: str) -> bool:
    """The term, or each of its long words up to their ending, appears in the quote."""
    t, q = _plain(term), _plain(quote)
    if t in q:
        return True
    words = [w for w in t.split() if len(w) >= 4]
    return bool(words) and all(w[:_STEM] in q for w in words)


def _check(item: Any, pages: list[str]) -> tuple[dict | None, str | None]:
    try:
        raw = RawConcept.model_validate(item)
    except ValidationError:
        return None, "invalid"
    term = " ".join(raw.term.split())
    if not label_shape_ok(term):
        return None, "shape"
    quote = " ".join(raw.quote.split())
    r = verify_quote(quote, pages, expected_page=raw.page)
    if not r.found:
        return None, "quote"
    if not term_in_quote(term, quote):
        return None, "term_not_in_quote"
    return {
        "concept": term, "statement": quote, "quote": quote, "page_verified": r.page,
        "char_start": r.start, "char_end": r.end, "verify_method": r.method, "quote_verified": True,
        "scope": {}, "certainty": "desconhecido", "source": "llm",
    }, None


def extract_concepts(
    pages: list[str],
    title: str,
    year: int | None,
    client: LLMClient,
    pages_per_chunk: int = PAGES_PER_CHUNK,
    on_chunk: Callable[[int, int], None] | None = None,
) -> dict:
    """Return {accepted, rejected, errors, n_chunks, prompt_version}; `accepted` are claim-shaped dicts."""
    version, system, template = load_prompt("extract_concepts.md")
    prompt_version = f"{LLM_CONCEPTS_PREFIX} {version}"
    accepted: list[dict] = []
    rejected: list[dict] = []
    errors: list[dict] = []
    seen: set[tuple[str, str]] = set()
    ranges = chunk_ranges(len(pages), pages_per_chunk)
    for done, (start, end) in enumerate(ranges, start=1):
        user = build_user_prompt(template, title, str(year or "s.d."), pages, start, end)
        try:
            output = client.complete_json(system, user, SCHEMA)
            items = output["concepts"]
            if not isinstance(items, list):
                raise ValueError("concepts must be a list")
        except (ValidationError, RuntimeError, KeyError, TypeError, ValueError) as exc:
            errors.append({"pages": [start, end], "error": type(exc).__name__})  # no content in logs
            if on_chunk:
                on_chunk(done, len(ranges))
            continue
        for item in items:
            claim, reason = _check(item, pages)
            if claim is None:
                rejected.append({"reason": reason})
                continue
            key = (_plain(claim["concept"]), _plain(claim["quote"]))
            if key in seen:
                continue
            seen.add(key)
            accepted.append(claim)
        if on_chunk:
            on_chunk(done, len(ranges))
    return {"accepted": accepted, "rejected": rejected, "errors": errors, "n_chunks": len(ranges),
            "prompt_version": prompt_version}


def store_llm_concepts(repo: Any, doc: dict, pages: list[str], client: LLMClient) -> int:
    """Run extract_concepts for one document unless it already has LLM concepts. Logs the AI use (Regra 5)."""
    if any((c.get("prompt_version") or "").startswith(LLM_CONCEPTS_PREFIX) for c in repo.list_claims(doc["id"])):
        return 0
    result = extract_concepts(pages, doc.get("title") or "Documento", doc.get("year"), client)
    repo.log_ai_usage(doc["project_id"], "extract_concepts", doc["id"], getattr(client, "model", None),
                      result["prompt_version"])
    if result["accepted"]:
        repo.add_claims(doc["id"], result["accepted"], getattr(client, "model", None), result["prompt_version"])
    return len(result["accepted"])
