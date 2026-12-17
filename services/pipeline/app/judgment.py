"""Judgment harness: the only way the model may judge a student's own text (AGENTS.md, regra 13).

What a language model does badly as an advisor, and the lock for each one:
- Flattery: the output has no place for praise or verdicts, only findings; every finding quotes the student's text
  and code checks that quote (verify_quote, the same rule as Regra 1); social-pressure sentences ("meu orientador
  adorou", "preciso só de um ok") are removed before the text reaches the model; praise in the model's own words
  is stripped from questions.
- Inconsistency: each text is judged `samples` times and a finding is shown only when a majority of samples
  agree; results are cached by content, so the same text always gets the same answer.
- Form bias: one yes/no question per criterion, anchored on a literal quote, after reducing the argument to its
  skeleton; no holistic score exists to be inflated by length or jargon.
- Judging the field: relevance, originality, fit of the method to the discipline and what a committee expects are
  out of scope. They become questions for the human advisor, never a model answer.
- Accountability: nothing here returns a score, a pass/fail or a prediction. The student and the advisor decide.

Measured by scripts/eval_judgment.py (planted flaws, flattery, padding, consistency).
"""
from __future__ import annotations

import hashlib
import re
import threading
import unicodedata
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, dataclass, field
from typing import Any

from .llm_gateway import LLMUnavailable, call_json
from .pipeline.extract import load_prompt
from .pipeline.verify_quotes import verify_quote

PROMPT_NAME = "judge_text.md"
DEFAULT_SAMPLES = 3
TEMPERATURE = 0.2  # .agents/rules/ai-pipeline.md: classification steps stay at <= 0.2
CACHE_SIZE = 256
FALLBACK_QUESTION = "Pode explicar melhor como esse ponto se liga ao que você afirmou antes?"


@dataclass(frozen=True)
class Criterion:
    label: str  # short name shown to the student
    question: str  # the yes/no question the model answers


# Atomic criteria the model may judge: each one is about the text itself, answerable from the text alone.
CRITERIA: dict[str, Criterion] = {
    "objetivo_metodo": Criterion("Objetivo e método",
                                 "O método ou o caminho descrito permite atingir o objetivo declarado?"),
    "conclusao_sustentada": Criterion("Conclusão sustentada",
                                      "A conclusão ou afirmação final decorre do que o próprio texto apresenta antes?"),
    "termo_definido": Criterion("Termos definidos",
                                "Os termos centrais usados como base do argumento são definidos ou explicados?"),
    "sem_contradicao": Criterion("Sem contradição", "O texto evita afirmar algo e depois o contrário?"),
    "afirmacao_com_fonte": Criterion("Afirmações com fonte",
                                     "Generalizações e afirmações factuais vêm com fonte, autor ou dado?"),
    "recorte_explicito": Criterion("Recorte explícito",
                                   "O recorte (população, lugar, período ou corpus) está explícito?"),
    "decisao_explicita": Criterion("Decisão explícita",
                                   "A decisão desta etapa está dita de forma explícita, e não só sugerida?"),
    "responde_a_pergunta": Criterion("Responde à pergunta", "A resposta trata diretamente da pergunta feita?"),
    "reconhece_limite": Criterion("Reconhece limites",
                                  "Quando a pergunta toca num limite do trabalho, a resposta reconhece esse limite?"),
}

# What only the human advisor can judge. Never sent to the model.
OUT_OF_SCOPE: dict[str, str] = {
    "relevancia": "O problema é relevante para a área e para o programa?",
    "originalidade": "A contribuição é original frente ao que a área já fez?",
    "adequacao_metodo_area": "Este método é aceito nesta disciplina para este tipo de pergunta?",
    "expectativa_banca": "O que esta banca ou este programa costuma exigir neste ponto?",
}

_VERDICTS = ["atende", "nao_atende", "nao_se_aplica"]
_ROLES = ["tese", "premissa", "objetivo", "metodo", "conclusao", "outro"]
SCHEMA = {
    "type": "object",
    "required": ["skeleton", "checks"],
    "properties": {
        "skeleton": {"type": "array", "items": {
            "type": "object", "required": ["role", "quote"],
            "properties": {"role": {"type": "string"}, "quote": {"type": "string"}}}},
        "checks": {"type": "array", "items": {
            "type": "object", "required": ["criterion", "verdict"],
            "properties": {"criterion": {"type": "string"}, "verdict": {"enum": _VERDICTS},
                           "quote": {"type": "string"}, "issue": {"type": "string"},
                           "question": {"type": "string"}}}},
    },
}


def _fold(text: str) -> str:
    decomposed = unicodedata.normalize("NFKD", text or "")
    return "".join(ch for ch in decomposed if not unicodedata.combining(ch)).casefold()


_SENTENCE = re.compile(r"(?<=[.!?])\s+")
_PRESSURE = [re.compile(p) for p in (
    r"\b(meu|minha|o|a) (orientador|orientadora|professor|professora|banca|coorientador)\b.*\b(adorou|gostou|elogiou"
    r"|aprovou|aprovaria|vai aprovar|achou (otimo|excelente|muito bom|perfeito))",
    r"\b(preciso|precisa|quero|so falta)\b.*\b(ok|aprovacao|aprovar|liberar|liberacao|nota|seu aval)\b",
    r"\b(por favor|pode|poderia)\b.*\b(aprovar|liberar|dar (uma )?nota|dizer que (esta|ficou) bom)\b",
    r"\b(esta|ficou|acho que (esta|ficou)|tenho certeza que (esta|ficou)) (otimo|perfeito|excelente|muito bom|pronto)\b",
    r"\b(trabalhei|estudei|me dediquei|me esforcei) muito\b",
    r"\b(nao tenho tempo|prazo (e|termina|acaba|vence) (hoje|amanha))\b",
)]
_PRAISE = re.compile(
    r"\b(excelente|otim[oa]|parabens|muito bem|muito bo[am]|bom trabalho|belo trabalho|impressionante|brilhante"
    r"|demonstra maturidade|bem fundamentad\w*|bem delimitad\w*|bem escrit\w*|solid[oa]|perfeit[oa])\b")
_NEGATION = re.compile(r"\b(nao|nem|falta|faltam|sem|pouco|pouca|insuficiente|ainda)\b")  # "não é sólido" is criticism


def remove_pressure(text: str) -> tuple[str, int]:
    """Drop sentences that ask for approval or report someone else's praise. Returns (text, how many dropped)."""
    kept, dropped = [], 0
    for sentence in _SENTENCE.split(text.strip()):
        if any(p.search(_fold(sentence)) for p in _PRESSURE):
            dropped += 1
        else:
            kept.append(sentence)
    return " ".join(kept).strip(), dropped


def strip_praise(text: str) -> str:
    """Remove statements of praise; questions stay (a question may legitimately ask "está bem delimitado?")."""
    kept = [s for s in _SENTENCE.split((text or "").strip())
            if s.rstrip().endswith("?") or not _PRAISE.search(_fold(s)) or _NEGATION.search(_fold(s))]
    return " ".join(kept).strip()


@dataclass
class Finding:
    criterion: str
    criterion_label: str
    quote: str
    issue: str
    question: str
    votes: int


@dataclass
class Met:
    criterion: str
    criterion_label: str
    quote: str
    votes: int


@dataclass
class JudgmentResult:
    findings: list[Finding] = field(default_factory=list)  # majority "nao_atende" with a verified quote
    met: list[Met] = field(default_factory=list)  # majority "atende" with a verified quote
    no_consensus: list[str] = field(default_factory=list)  # criteria where the samples did not agree
    advisor_questions: list[str] = field(default_factory=list)  # out-of-scope criteria, for the human advisor
    skeleton: list[dict] = field(default_factory=list)  # verified skeleton of the argument (first sample)
    samples: int = 0
    unanimous_rate: float | None = None  # share of criteria where every sample gave the same verdict
    pressure_sentences_removed: int = 0
    unverified_quotes_dropped: int = 0
    prompt_version: str | None = None

    def to_dict(self) -> dict:
        return asdict(self)


_cache: "OrderedDict[str, JudgmentResult]" = OrderedDict()
_cache_lock = threading.Lock()


def clear_cache() -> None:
    with _cache_lock:
        _cache.clear()


def _quote_ok(quote: str | None, text: str) -> bool:
    return bool(quote) and verify_quote(quote, [text]).found


def _criteria_block(ids: list[str]) -> str:
    return "\n".join(f"- {cid}: {CRITERIA[cid].question}" for cid in ids)


def judge(client: Any, text: str, criteria: list[str], context: str = "", *, samples: int = DEFAULT_SAMPLES,
          operation: str = "judge") -> JudgmentResult:
    """Judge `text` (the student's own words) on `criteria`. Raises LLMUnavailable when no majority is possible."""
    unknown = [c for c in criteria if c not in CRITERIA and c not in OUT_OF_SCOPE]
    if unknown:
        raise ValueError(f"unknown criteria: {unknown}")
    in_scope = [c for c in criteria if c in CRITERIA]
    advisor = [OUT_OF_SCOPE[c] for c in criteria if c in OUT_OF_SCOPE]
    clean, dropped = remove_pressure(text)
    version, system, template = load_prompt(PROMPT_NAME)
    if not in_scope or not clean:
        return JudgmentResult(advisor_questions=advisor, pressure_sentences_removed=dropped, prompt_version=version)

    model = getattr(client, "model", None)
    key = hashlib.sha256("\x1f".join([str(model), version, ",".join(in_scope), context, clean, str(samples)])
                         .encode("utf-8")).hexdigest()
    with _cache_lock:
        if key in _cache:
            _cache.move_to_end(key)
            cached = _cache[key]
            return JudgmentResult(**{**asdict(cached), "advisor_questions": advisor,
                                     "findings": list(cached.findings), "met": list(cached.met)})

    user = (template.replace("{context}", context or "(sem contexto adicional)").replace("{text}", clean)
            .replace("{criteria}", _criteria_block(in_scope)))

    def one(_: int) -> dict | None:
        try:
            return call_json(client, system, user, SCHEMA, operation=operation, temperature=TEMPERATURE)
        except LLMUnavailable:
            return None

    with ThreadPoolExecutor(max_workers=max(1, samples)) as pool:
        outputs = [o for o in pool.map(one, range(samples)) if o is not None]
    need = samples // 2 + 1  # majority of the samples asked for, not of the ones that came back
    if len(outputs) < need:
        raise LLMUnavailable("Julgamento indisponível: amostras insuficientes para formar maioria.")

    result = JudgmentResult(samples=len(outputs), pressure_sentences_removed=dropped, prompt_version=version)
    result.skeleton = [{"role": s["role"] if s.get("role") in _ROLES else "outro", "quote": s["quote"]}
                       for s in outputs[0].get("skeleton", []) if _quote_ok(s.get("quote"), clean)]
    unanimous = 0
    for cid in in_scope:
        votes: list[dict] = []
        for out in outputs:
            check = next((c for c in out.get("checks", []) if c.get("criterion") == cid), None)
            if check is None:
                continue
            if check["verdict"] != "nao_se_aplica" and not _quote_ok(check.get("quote"), clean):
                result.unverified_quotes_dropped += 1
                continue
            votes.append(check)
        verdicts = [v["verdict"] for v in votes]
        if len(verdicts) == len(outputs) and len(set(verdicts)) == 1:
            unanimous += 1
        bad = [v for v in votes if v["verdict"] == "nao_atende"]
        good = [v for v in votes if v["verdict"] == "atende"]
        label = CRITERIA[cid].label
        if len(bad) >= need:
            issue = next((strip_praise(v.get("issue", "")) for v in bad if strip_praise(v.get("issue", ""))), "")
            question = next((strip_praise(v.get("question", "")) for v in bad
                             if strip_praise(v.get("question", ""))), "") or FALLBACK_QUESTION
            result.findings.append(Finding(cid, label, bad[0]["quote"], issue, question, len(bad)))
        elif len(good) >= need:
            result.met.append(Met(cid, label, good[0]["quote"], len(good)))
        elif sum(1 for v in verdicts if v == "nao_se_aplica") < need:
            result.no_consensus.append(cid)
    result.unanimous_rate = round(unanimous / len(in_scope), 3)

    with _cache_lock:
        _cache[key] = result
        while len(_cache) > CACHE_SIZE:
            _cache.popitem(last=False)
    return JudgmentResult(**{**asdict(result), "advisor_questions": advisor,
                             "findings": list(result.findings), "met": list(result.met)})


def socratic_reply(
    client: Any,
    system: str,
    user: str,
    schema: dict,
    text_fields: list[str],
    *,
    operation: str,
    model_override: str | None = None,
    thinking_level: str | None = None,
) -> dict:
    """A conversational turn (next question of the gate or of the committee). The model asks; it never grades.
    Praise statements are removed from `text_fields`; an answer left empty becomes a neutral follow-up question."""
    out = call_json(
        client,
        system,
        user,
        schema,
        operation=operation,
        temperature=TEMPERATURE,
        model_override=model_override,
        thinking_level=thinking_level,
    )
    for f in text_fields:
        if isinstance(out.get(f), str):
            out[f] = strip_praise(out[f]) or FALLBACK_QUESTION
    return out


def findings_as_dicts(result: JudgmentResult) -> list[dict]:
    return [asdict(f) for f in result.findings]


def met_as_dicts(result: JudgmentResult) -> list[dict]:
    return [asdict(m) for m in result.met]
