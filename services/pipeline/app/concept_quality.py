"""Qualidade dos conceitos da árvore (Sprint 9, Fase 1b).

Um conceito de árvore é um termo que a fonte lista (palavras-chave do autor) ou define, com trecho literal
verificado por código (Regra 1), ou um conceito que o próprio aluno criou. Rótulos nascidos de qualquer outro
caminho (por exemplo, as duas primeiras palavras longas de uma frase) ficam como `candidates`: continuam
guardados e o aluno pode promovê-los, mas não entram no mapa.

Sem LLM: este módulo não chama nenhum modelo.
"""
from __future__ import annotations

import re
import unicodedata
from typing import Any, Iterable

from .pipeline.verify_quotes import verify_quote

KEYWORDS_VERSION = "concept_kw_v1"
DEFINITION_VERSION = "concept_def_v1"
LLM_CONCEPTS_PREFIX = "extract_concepts"
VERSION_BY_SOURCE = {"keywords": KEYWORDS_VERSION, "definition": DEFINITION_VERSION}

# Provenances whose labels are invented by a heuristic and so never count as concepts.
LABEL_INVENTED_VERSIONS = {"dissect_v1"}

MAX_LABEL_WORDS = 4
MAX_LABEL_CHARS = 48
MAX_KEYWORDS = 12

_STOPWORDS = {
    "a", "o", "as", "os", "um", "uma", "uns", "umas", "de", "da", "do", "das", "dos", "e", "ou", "em", "no", "na",
    "nos", "nas", "para", "por", "com", "sem", "sobre", "entre", "que", "se", "ao", "aos", "como", "quando",
    "portanto", "conforme", "entretanto", "contudo", "todavia", "assim", "logo", "mas", "pois", "porque", "segundo",
    "tambem", "ainda", "the", "of", "and", "or", "in", "on", "to", "for", "with", "by", "an", "therefore", "however",
    "thus", "according",
}
_FORBIDDEN_CHARS = set('.,;:()[]{}"“”«»!?')


def _plain(text: str) -> str:
    decomposed = unicodedata.normalize("NFKD", text)
    return "".join(ch for ch in decomposed if not unicodedata.combining(ch)).casefold()


def label_shape_ok(label: str) -> bool:
    """A label must read like a term: 1 to 4 words, no punctuation, no connective at either end."""
    text = " ".join((label or "").split())
    if not text or len(text) > MAX_LABEL_CHARS:
        return False
    if any(ch in _FORBIDDEN_CHARS for ch in text):
        return False
    words = text.split(" ")
    if len(words) > MAX_LABEL_WORDS or all(w.isdigit() for w in words):
        return False
    return _plain(words[0]) not in _STOPWORDS and _plain(words[-1]) not in _STOPWORDS


def _is_concept_grade(version: str) -> bool:
    return version in (KEYWORDS_VERSION, DEFINITION_VERSION) or version.startswith(LLM_CONCEPTS_PREFIX)


def is_tree_concept(concept: dict[str, Any]) -> bool:
    """`concept` has `label`, `created_by` and `sources` (the prompt versions of its claims)."""
    if concept.get("created_by") == "user":
        return True
    sources = set(concept.get("sources") or [])
    if not sources or not label_shape_ok(concept.get("label", "")):
        return False
    if any(_is_concept_grade(s) for s in sources):
        return True
    return bool(sources - LABEL_INVENTED_VERSIONS)  # a model chose the name (legacy extract_claims)


def split_concepts(concepts: Iterable[dict[str, Any]]) -> tuple[list[dict], list[dict]]:
    tree: list[dict] = []
    candidates: list[dict] = []
    for c in concepts:
        (tree if is_tree_concept(c) else candidates).append(c)
    return tree, candidates


# ── Deterministic extraction (no LLM) ─────────────────────────────────────────

_KEYWORDS_RE = re.compile(
    r"(?im)^[ \t]*(?:palavras[\s\-‐‑–]*chaves?|palabras[\s\-]*clave|mots[\s\-]*cl[eé]s|keywords?)"
    r"[ \t]*:[ \t]*"
)
_OPEN, _CLOSE = "“\"«", "”\"»"
_NAMED = (
    r"(?:denomina(?:m|do|da|dos|das)?|chama(?:m|do|da|dos|das)?|designa(?:m|do|da|dos|das)?|"
    r"conhecid[oa]s?\s+como|intitulad[oa]s?)"
)
_DEFINED = (
    r"(?:(?:é|são|foi|seria)\s+(?:definid[oa]s?|entendid[oa]s?|compreendid[oa]s?|concebid[oa]s?|"
    r"descrit[oa]s?)\s+(?:como|enquanto)|refere-se|significa|define-se)"
)
_DEFINITION_PATTERNS = [
    re.compile(rf"{_NAMED}\s+[{_OPEN}]([^{_CLOSE}]{{2,60}})[{_CLOSE}]", re.I),
    re.compile(rf"[{_OPEN}]([^{_CLOSE}]{{2,60}})[{_CLOSE}]\s*,?\s*{_DEFINED}", re.I),
]
_SENTENCE_SPLIT = re.compile(r"(?<=[.!?])\s+")


def _claim(term: str, quote: str, pages: list[str], source: str) -> dict[str, Any] | None:
    if len(quote) < 20:
        return None
    r = verify_quote(quote, pages)
    if not r.found:
        return None
    return {
        "concept": term, "statement": quote, "quote": quote, "page_verified": r.page,
        "char_start": r.start, "char_end": r.end, "verify_method": r.method, "quote_verified": True,
        "scope": {}, "certainty": "desconhecido", "source": source,
    }


def _extract_keywords(pages: list[str]) -> list[dict[str, Any]]:
    for text in pages:
        m = _KEYWORDS_RE.search(text)
        if not m:
            continue
        lines: list[str] = []
        for line in text[m.end():].splitlines()[:4]:
            if not line.strip():
                break
            lines.append(line.strip())
            if line.rstrip().endswith("."):
                break
        body = " ".join(" ".join(lines).split())
        quote = " ".join(text[m.start():m.end()].split()) + " " + body
        sep = ";" if ";" in body else ","
        seen: set[str] = set()
        out: list[dict[str, Any]] = []
        for raw in body.rstrip(".").split(sep):
            term = raw.strip().rstrip(".").strip()
            key = _plain(term)
            if not term or key in seen or not label_shape_ok(term):
                continue
            seen.add(key)
            claim = _claim(term, quote.strip(), pages, "keywords")
            if claim:
                out.append(claim)
            if len(out) >= MAX_KEYWORDS:
                break
        return out  # only the first keyword block: later ones are usually the same list in another language
    return []


def _extract_definitions(pages: list[str]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    seen: set[tuple[str, str]] = set()
    for text in pages:
        for sentence in _SENTENCE_SPLIT.split(text.strip()):
            quote = " ".join(sentence.split())
            if not 40 <= len(quote) <= 300:
                continue
            for pattern in _DEFINITION_PATTERNS:
                for m in pattern.finditer(quote):
                    term = m.group(1).strip()
                    key = (_plain(term), _plain(quote))
                    if key in seen or not label_shape_ok(term):
                        continue
                    seen.add(key)
                    claim = _claim(term, quote, pages, "definition")
                    if claim:
                        out.append(claim)
    return out


def is_concept_claim(claim: dict[str, Any]) -> bool:
    """True for claims saved only to give a concept its evidence (keywords, definitions, extract_concepts)."""
    return _is_concept_grade(claim.get("prompt_version") or "")


def store_deterministic_concepts(repo: Any, document_id: str, pages: list[str], doc_title: str = "") -> int:
    """Save the concepts a document lists or defines. Idempotent; returns how many claims were added."""
    known = {
        (_plain(c.get("concept") or ""), c.get("quote"))
        for c in repo.list_claims(document_id) if is_concept_claim(c)
    }
    fresh: dict[str, list[dict[str, Any]]] = {}
    for item in extract_concepts_deterministic(pages, doc_title):
        if (_plain(item["concept"]), item["quote"]) not in known:
            fresh.setdefault(item["source"], []).append(item)
    for source, items in fresh.items():
        repo.add_claims(document_id, items, None, VERSION_BY_SOURCE[source])
    return sum(len(items) for items in fresh.values())


def extract_concepts_deterministic(pages: list[str], doc_title: str) -> list[dict[str, Any]]:
    """Concepts a document lists or defines, as claim-shaped dicts (`source`: keywords | definition).

    Every item carries a literal, verified quote and its page (Regra 1). Sentences that merely mention a
    topic never produce a concept. `doc_title` is accepted for symmetry with the other extractors.
    """
    return _extract_keywords(pages) + _extract_definitions(pages)
