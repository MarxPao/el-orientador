"""Devil's Advocate & Numeric Contradiction Detector (adapted from de-jure/advogado_do_diabo + contradicoes).

Finds counter-evidence, caveat claims, and quantitative divergences directly inside the student's
own verified project sources so they can prepare rigorous distinguishing arguments before defense.
"""
from __future__ import annotations

import re
from typing import Any

from pydantic import ValidationError

from .judgment import socratic_reply
from .llm_gateway import LLMUnavailable
from .pipeline.verify_quotes import normalize_with_map
from .text_analysis import classify_passage_role

_PCT_RE = re.compile(r"(\d{1,3}(?:[.,]\d{1,2})?)\s*%")
_SAMPLE_RE = re.compile(r"\bn\s*=\s*(\d{1,7})\b", re.I)
_YEAR_RE = re.compile(r"\b((?:19|20)\d{2})\b")

_STOPWORDS = frozenset({
    "como", "para", "pelo", "pela", "pelos", "pelas", "sobre", "entre", "ainda",
    "muito", "mais", "menos", "este", "esta", "isto", "esse", "essa", "isso",
    "aqui", "onde", "quando", "porque", "pois", "tambem", "também", "apenas",
    "todos", "todas", "cada", "outro", "outra", "mesmo", "mesma", "forma",
    "estudo", "pesquisa", "artigo", "tese", "dados", "mostra", "mostram",
})

_COUNTER_MARKERS = (
    "entretanto", "contudo", "porem", "porém", "todavia", "limitação", "limitacao",
    "limite", "ressalva", "nao confirma", "não confirma", "nao garante", "não garante",
    "diverge", "insuficiente", "critica", "crítica", "contrario", "contrário",
    "estresse", "pressao", "pressão", "however", "limitation", "stress", "pressure",
    "fear of failure", "only when", "not inevitable", "fail", "outperforms",
)

_BILINGUAL_BRIDGE: dict[str, tuple[str, ...]] = {
    "avaliacao": ("assessment", "evaluation", "assessments"),
    "formativa": ("formative",),
    "aprendizagem": ("learning",),
    "ativa": ("active",),
    "autorregulada": ("self", "regulated"),
    "desempenho": ("performance", "marks", "accuracy", "learning", "outcomes"),
    "melhoria": ("improve", "improvement", "favour", "favor", "better"),
    "garantem": ("ensure", "guarantee", "response", "support"),
    "professor": ("teacher", "teaching", "faculty"),
    "docente": ("teacher", "teaching", "faculty"),
    "mediacao": ("teacher", "feedback", "proactive", "scaffolding"),
    "aluno": ("student", "students"),
    "estudante": ("student", "students"),
    "evasao": ("dropout", "retention"),
    "amostra": ("sample", "dataset", "datasets"),
}

_CHALLENGE_SCHEMA = {
    "type": "object",
    "required": ["examiner_challenge"],
    "properties": {
        "examiner_challenge": {"type": "string"},
    },
}


def _terms(text: str, expand_bilingual: bool = False) -> set[str]:
    norm, _ = normalize_with_map(text)
    base = {w for w in re.findall(r"[a-z0-9]{4,}", norm) if w not in _STOPWORDS}
    if expand_bilingual:
        extra: set[str] = set()
        for w in base:
            for k, targets in _BILINGUAL_BRIDGE.items():
                if w == k or w.startswith(k[:5]):
                    extra.update(targets)
                elif w in targets:
                    extra.add(k)
        base |= extra
    return base


def _clean_space(text: str) -> str:
    return re.sub(r"\s+", " ", (text or "").strip())


def _extract_numeric_tokens(text: str) -> dict[str, set[str]]:
    pcts = {m.replace(",", ".") + "%" for m in _PCT_RE.findall(text or "")}
    samples = {f"n={m}" for m in _SAMPLE_RE.findall(text or "")}
    years = set(_YEAR_RE.findall(text or ""))
    return {"percentual": pcts, "amostra": samples, "ano": years}


def detect_numeric_contradictions(
    thesis: str,
    documents: list[dict[str, Any]],
    max_items: int = 8,
) -> list[dict[str, Any]]:
    """Compare percentages, sample sizes, and years in `thesis` against project PDF sentences."""
    thesis_nums = _extract_numeric_tokens(thesis)
    if not any(thesis_nums.values()):
        return []

    thesis_terms = _terms(thesis, expand_bilingual=True)
    out: list[dict[str, Any]] = []
    seen: set[tuple[str, int, str]] = set()

    for doc in documents:
        doc_id = str(doc.get("id") or "")
        doc_title = str(doc.get("title") or "Documento sem título")
        pages: list[str] = doc.get("pages") or []
        for page_no, page_text in enumerate(pages, start=1):
            for raw_sent in re.split(r"(?<=[.!?;])\s+|\n+", page_text or ""):
                sent = _clean_space(raw_sent)
                if len(sent) < 20 or len(sent) > 420:
                    continue
                sent_terms = _terms(sent)
                if thesis_terms and len(thesis_terms & sent_terms) == 0:
                    continue
                sent_nums = _extract_numeric_tokens(sent)
                for kind in ("percentual", "amostra", "ano"):
                    t_vals = thesis_nums[kind]
                    s_vals = sent_nums[kind]
                    if t_vals and s_vals and not (t_vals & s_vals):
                        sig = (doc_id, page_no, kind)
                        if sig in seen:
                            continue
                        seen.add(sig)
                        out.append({
                            "kind": kind,
                            "thesis_value": ", ".join(sorted(t_vals)),
                            "source_value": ", ".join(sorted(s_vals)),
                            "source_excerpt": sent,
                            "document_id": doc_id,
                            "document_title": doc_title,
                            "page": page_no,
                        })
                        if len(out) >= max_items:
                            return out
    return out


def _score_counter_claim(claim: dict[str, Any], thesis_terms: set[str]) -> tuple[int, bool]:
    statement = str(claim.get("statement") or "")
    quote = str(claim.get("quote") or "")
    role = classify_passage_role(
        statement,
        quote,
        certainty=claim.get("certainty"),
        scope=claim.get("scope"),
    )
    is_caveat = role.get("role_code") == "limite_contraponto"
    norm_blob, _ = normalize_with_map(f"{statement} {quote}")
    marker_hits = sum(1 for m in _COUNTER_MARKERS if m in norm_blob)
    claim_terms = _terms(f"{statement} {quote}")
    overlap = len(thesis_terms & claim_terms) if thesis_terms else 0
    score = (6 if is_caveat else 0) + (marker_hits * 3) + (overlap * 2)
    return score, is_caveat or marker_hits > 0


def _build_distinguishing_prompt(thesis: str, doc_label: str, is_caveat: bool) -> str:
    if is_caveat:
        return (
            f"Sua tese: \"{thesis[:140]}\"\n"
            f"Restrição em {doc_label}: compare o recorte metodológico ou condição de contorno e "
            "explique por que sua hipótese se mantém ou precisa ser delimitada."
        )
    return (
        f"Sua tese: \"{thesis[:140]}\"\n"
        f"Evidência em {doc_label}: confronte o contexto/amostra desta fonte com o seu objeto para "
        "evitar generalização indevida na arguição."
    )


def challenge_thesis(
    thesis: str,
    claims: list[dict[str, Any]],
    documents: list[dict[str, Any]],
    client: Any = None,
    limit: int = 5,
) -> dict[str, Any]:
    """Assemble grounded counter-arguments and numeric contradictions for oral defense prep."""
    docs_by_id = {str(d.get("id")): d for d in documents}
    thesis_clean = _clean_space(thesis)
    thesis_terms = _terms(thesis_clean, expand_bilingual=True)

    dedup: dict[str, tuple[int, bool, bool, dict[str, Any]]] = {}
    for c in claims:
        quote = _clean_space(str(c.get("quote") or ""))
        if not quote:
            continue
        q_key, _ = normalize_with_map(quote)
        if not q_key:
            continue
        score, explicit_counter = _score_counter_claim(c, thesis_terms)
        has_distinct_stmt = normalize_with_map(str(c.get("statement") or ""))[0] != q_key
        prev = dedup.get(q_key)
        candidate_tuple = (score, explicit_counter, has_distinct_stmt, c)
        if prev is None or (score, has_distinct_stmt) > (prev[0], prev[2]):
            dedup[q_key] = candidate_tuple

    ranked: list[tuple[int, bool, dict[str, Any]]] = [
        (score, explicit_counter, c)
        for score, explicit_counter, _, c in dedup.values()
        if score > 0 or len(dedup) <= limit
    ]

    ranked.sort(key=lambda item: (item[0], 1 if item[1] else 0), reverse=True)
    selected = ranked[:max(1, limit)]

    attacks: list[dict[str, Any]] = []
    for idx, (_, explicit_counter, c) in enumerate(selected, start=1):
        doc_id = str(c.get("document_id") or "")
        doc = docs_by_id.get(doc_id) or {}
        authors = doc.get("authors") or []
        year = doc.get("year")
        title = str(doc.get("title") or "Documento sem título")
        doc_label = f"{authors[0]} ({year or 's.d.'})" if authors else title
        attacks.append({
            "id": str(c.get("id") or f"attack-{idx}"),
            "document_id": doc_id,
            "document_title": title,
            "authors": authors,
            "year": year,
            "page": int(c.get("page_no") or 1),
            "quote": _clean_space(str(c.get("quote") or "")),
            "statement": _clean_space(str(c.get("statement") or "")),
            "attack_angle": "Ressalva / contraponto explícito" if explicit_counter else "Evidência para delimitação crítica",
            "distinguishing_prompt": _build_distinguishing_prompt(thesis_clean, doc_label, explicit_counter),
        })

    contradictions = detect_numeric_contradictions(thesis_clean, documents)

    mode = "deterministic"
    examiner_challenge = ""
    if contradictions:
        c0 = contradictions[0]
        examiner_challenge = (
            f"Sua tese menciona {c0['thesis_value']} ({c0['kind']}), mas {c0['document_title']} "
            f"(p. {c0['page']}) registra {c0['source_value']}. Como você explica essa divergência?"
        )
    elif attacks:
        a0 = attacks[0]
        examiner_challenge = (
            f"Diante da ressalva apontada em {a0['document_title']} (p. {a0['page']}), "
            "que recorte ou condição impede que sua tese seja refutada por esse achado?"
        )
    else:
        examiner_challenge = (
            "Ainda não há trechos extraídos com ressalvas ou divergências para confrontar sua tese. "
            "Extraia trechos de ao menos uma fonte na Bancada de Leitura para ativar o confronto."
        )

    llm_active = client is not None and getattr(client, "available", True)
    if llm_active and (attacks or contradictions):
        ev_lines = [
            f"- {a['document_title']} (p. {a['page']}): \"{a['quote']}\""
            for a in attacks[:4]
        ]
        for nc in contradictions[:2]:
            ev_lines.append(
                f"- Divergência {nc['kind']} em {nc['document_title']} (p. {nc['page']}): "
                f"tese={nc['thesis_value']} vs fonte=\"{nc['source_excerpt']}\""
            )
        system = (
            "Você atua como Advogado do Diabo em uma banca acadêmica rigorosa.\n"
            "Responda SOMENTE em JSON válido: {\"examiner_challenge\": str}.\n"
            "Formule em português uma única pergunta incisiva e respeitosa (2 a 4 frases) "
            "exigindo que o candidato delimite sua tese diante EXCLUSIVAMENTE dos trechos fornecidos."
        )
        user = f"Tese do candidato:\n{thesis_clean}\n\nContra-evidências literais do acervo:\n" + "\n".join(ev_lines)
        try:
            res = socratic_reply(
                client,
                system,
                user,
                _CHALLENGE_SCHEMA,
                ["examiner_challenge"],
                operation="devils_advocate",
                model_override=getattr(client, "fast_model", None),
                thinking_level="low",
            )
            candidate = _clean_space(str(res.get("examiner_challenge") or ""))
            if len(candidate) >= 20:
                examiner_challenge = candidate
                mode = "llm_grounded"
        except (LLMUnavailable, ValidationError, RuntimeError):
            pass

    return {
        "thesis": thesis_clean,
        "mode": mode,
        "attacks": attacks,
        "numeric_contradictions": contradictions,
        "examiner_challenge": examiner_challenge,
    }
