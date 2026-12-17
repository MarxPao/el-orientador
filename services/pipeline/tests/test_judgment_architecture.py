"""Architecture lock (AGENTS.md, regra 13): every AI judgment of student text goes through app/judgment.py.

The test lists every module that calls the model (`complete_json` / `call_json`). A module that is not in the
allowlist below fails the suite: either route its judgment through `judgment.judge` / `judgment.socratic_reply`, or
add it here with the reason it does NOT judge the student's work. Read .agents/skills/julgamento-ia/SKILL.md first.
"""
from __future__ import annotations

import ast
import re
from pathlib import Path

APP = Path(__file__).resolve().parents[1] / "app"
MODEL_CALLS = {"complete_json", "call_json"}

# module -> why it may call the model directly (it extracts, relates or writes; it never judges the student's work)
ALLOWED = {
    "judgment.py": "the harness itself",
    "llm_gateway.py": "the gateway every call goes through",
    "pipeline/llm.py": "client interface",
    "pipeline/llm_client.py": "provider clients",
    "pipeline/extract.py": "extracts claims from sources; quotes verified by code",
    "pipeline/extract_concepts.py": "extracts concepts from sources; quotes verified by code",
    "pipeline/relate.py": "classifies relations between sources; evidence verified by code",
    "concept_links.py": "suggests prerequisites between concepts of the sources",
    "jobs.py": "summarizes uploaded sources",
    "authorship.py": "rewrites a passage the student asked for (logged in ai_usage_log), no evaluation",
    "routers/assistant.py": "answers research questions from web results, not about the student's text",
    "ai_diagnostics.py": "minimal provider connectivity/latency probe ({ok: true}), no student text",
    "orchestrator.py": "tier router and verification wrapper for source reading/synthesis, no student evaluation",
    "tabular_review.py": "extracts answers from bibliographic sources with verify_quote verification, no student evaluation",
}
# these modules judge the student's work: they must use the harness and nothing else
MUST_USE_HARNESS = {"gate.py", "banca.py"}
# words that mean a grade or a verdict about the student's work (GP5)
FORBIDDEN_IN_JUDGES = re.compile(r"overall_score|verdict_title|apto_com|recomenda_revisao|/\s*10\b")


def _rel(path: Path) -> str:
    return path.relative_to(APP).as_posix()


def _model_callers() -> dict[str, list[int]]:
    found: dict[str, list[int]] = {}
    for path in APP.rglob("*.py"):
        tree = ast.parse(path.read_text(encoding="utf-8-sig"))
        for node in ast.walk(tree):
            if not isinstance(node, ast.Call):
                continue
            f = node.func
            name = f.attr if isinstance(f, ast.Attribute) else f.id if isinstance(f, ast.Name) else None
            if name in MODEL_CALLS:
                found.setdefault(_rel(path), []).append(node.lineno)
    return found


def test_every_model_call_is_in_the_harness_or_explained():
    unknown = {m: lines for m, lines in _model_callers().items() if m not in ALLOWED}
    assert not unknown, (
        "Chamada ao modelo fora do harness de julgamento e fora da lista de exceções: "
        f"{unknown}. Se o código avalia o texto do aluno, use app/judgment.py; se não avalia, "
        "registre o motivo em ALLOWED (ver .agents/skills/julgamento-ia/SKILL.md)."
    )


def test_gate_and_banca_never_call_the_model_directly():
    callers = _model_callers()
    for module in MUST_USE_HARNESS:
        assert module not in callers, f"{module} chama o modelo sem passar por app/judgment.py"
        source = (APP / module).read_text(encoding="utf-8-sig")
        assert "from .judgment import" in source


def test_judges_carry_no_grade_or_verdict():
    for module in MUST_USE_HARNESS:
        source = (APP / module).read_text(encoding="utf-8-sig")
        hits = FORBIDDEN_IN_JUDGES.findall(source)
        assert not hits, f"{module} volta a produzir nota ou veredito: {hits}"


def test_allowlist_has_no_stale_entries():
    callers = _model_callers()
    stale = [m for m in ALLOWED if m not in callers and m not in ("pipeline/llm.py", "pipeline/llm_client.py")]  # interface and providers define the method, they do not call it
    assert not stale, f"Remova de ALLOWED os módulos que não chamam mais o modelo: {stale}"
