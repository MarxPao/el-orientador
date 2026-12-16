"""Socratic Gate module (T3.2).

The model asks; it never grades (AGENTS.md, regra 13). Each turn the model only formulates the next question. When
the dialogue ends, the student's own answers go through the judgment harness (app/judgment.py): findings anchored on
literal quotes of the student, agreed by a majority of samples, no score and no pass/fail.

Outcomes stored in `gate_attempts`:
  - 'liberar': the step was registered. It means "concluded by the student", never "approved by the AI".
  - 'pular': the student skipped with a recorded warning.
The AI no longer sets 'revisar'. Points to reconsider go into the transcript for the student and the advisor.
All attempts are persisted in `gate_attempts` and logged in `ai_usage_log`.
"""
from __future__ import annotations

from typing import Any

from .judgment import CRITERIA, OUT_OF_SCOPE, JudgmentResult, findings_as_dicts, judge, met_as_dicts, socratic_reply
from .llm_gateway import LLMUnavailable
from .pipeline.extract import load_prompt
from .pipeline.llm import LLMClient

GATE_SCHEMA = {
    "type": "object",
    "required": ["message_to_student", "done"],
    "properties": {"message_to_student": {"type": "string"}, "done": {"type": "boolean"}},
}
GATE_CRITERIA = ["decisao_explicita", "afirmacao_com_fonte", "sem_contradicao", "expectativa_banca"]
MAX_STUDENT_TURNS = 3  # the dialogue ends at the third answer whatever the model says
NOT_A_VERDICT = "Isto não é uma nota nem uma aprovação: a transcrição vai para o seu orientador."


def build_gate_user_message(work_type: str, node_title: str, node_description: str, previous_decisions: str,
                            history: list[dict[str, str]], user_input: str) -> str:
    _, _, template = load_prompt("socratic_gate.md")
    conversation = "\n".join(
        f"{'Orientador' if t['role'] == 'assistant' else 'Aluno'}: {t['content']}" for t in history
    ) or "(início da conversa)"
    return (template.replace("{work_type}", work_type).replace("{node_name}", node_title)
            .replace("{node_description}", node_description)
            .replace("{previous_decisions}", previous_decisions or "Nenhuma decisão anterior registrada.")
            .replace("{conversation}", conversation).replace("{user_input}", user_input))


def closing_message(result: JudgmentResult | None) -> str:
    """What the student reads when the step is registered: points to reconsider, each tied to their own words."""
    if result is None:
        return ("Etapa registrada. Não consegui conferir as suas respostas agora; elas ficaram gravadas para o seu "
                "orientador. " + NOT_A_VERDICT)
    checked = ", ".join(CRITERIA[c].label.lower() for c in GATE_CRITERIA if c in CRITERIA)
    lines = ["Etapa registrada."]
    if result.findings:
        lines.append("Antes de seguir, vale reconsiderar:")
        for f in result.findings:
            lines.append(f"- {f.criterion_label}: {f.issue} Você escreveu: \u201c{f.quote}\u201d. {f.question}".strip())
    else:
        lines.append(f"Nos critérios conferidos ({checked}), não encontrei pontos a reconsiderar.")
    for q in result.advisor_questions:
        lines.append(f"Leve ao seu orientador: {q}")
    lines.append(NOT_A_VERDICT)
    return "\n".join(lines)


def _student_text(history: list[dict[str, str]], user_input: str) -> str:
    answers = [t.get("content", "").strip() for t in history if t.get("role") == "user"] + [user_input.strip()]
    return "\n\n".join(a for a in answers if a)


def run_gate_turn(
    client: LLMClient,
    work_type: str,
    node_title: str,
    node_description: str,
    previous_decisions: str,
    history: list[dict[str, str]],
    user_input: str,
) -> dict[str, Any]:
    version, system, _ = load_prompt("socratic_gate.md")
    prompt = build_gate_user_message(work_type, node_title, node_description, previous_decisions, history,
                                     user_input)
    student_turns = sum(1 for t in history if t.get("role") == "user") + 1
    turn = socratic_reply(client, system, prompt, GATE_SCHEMA, ["message_to_student"], operation="gate")
    if not turn.get("done") and student_turns < MAX_STUDENT_TURNS:
        return {"message_to_student": turn["message_to_student"], "done": False, "rubric_scores": None,
                "evaluation_mode": "ia_harness", "prompt_version": version}

    context = f"Etapa: {node_title} ({node_description}). Decisões anteriores: {previous_decisions or 'nenhuma'}."
    try:
        judged: JudgmentResult | None = judge(client, _student_text(history, user_input), GATE_CRITERIA, context,
                                              operation="gate_judge")
    except LLMUnavailable:
        judged = None
    return {
        "message_to_student": closing_message(judged),
        "done": True,
        "outcome": "liberar",
        "rubric_scores": None,
        "guidance": None,
        "findings": findings_as_dicts(judged) if judged else None,
        "criteria_met": met_as_dicts(judged) if judged else None,
        "advisor_questions": judged.advisor_questions if judged else [OUT_OF_SCOPE["expectativa_banca"]],
        "evaluation_mode": "ia_harness" if judged else "ia_indisponivel_no_fechamento",
        "prompt_version": f"{version} + {judged.prompt_version}" if judged else version,
    }


def run_gate_turn_offline(
    node_title: str,
    node_description: str,
    gate_criteria: str,
    history: list[dict[str, str]],
    user_input: str,
) -> dict[str, Any]:
    """Structured dialogue without an LLM. Never grades and never decides by length: after the second answer the
    step is registered and the student gets the criteria as questions to check on their own."""
    prior_user_turns = [t for t in history if t.get("role") == "user"]
    answer = user_input.strip()
    criteria = gate_criteria or node_description or "atender aos requisitos da etapa"
    base = {"rubric_scores": None, "evaluation_mode": "offline_structured",
            "prompt_version": "socratic_gate_offline_v0.2"}

    if not prior_user_turns:
        if len(answer) < 40:
            msg = (f"Sua resposta sobre '{node_title}' ainda não diz qual é a decisão e por quê. "
                   f"Escreva a decisão considerando o critério da etapa: {criteria}")
        else:
            msg = (f"Registro anotado para '{node_title}'. Agora fundamente: quais autores, trechos ou argumentos "
                   f"metodológicos sustentam essa decisão frente ao critério ({criteria})?")
        return {**base, "message_to_student": msg, "done": False}

    checks = "; ".join(CRITERIA[c].question for c in GATE_CRITERIA if c in CRITERIA)
    return {
        **base,
        "message_to_student": (
            "Etapa registrada (modo sem IA, sem conferência automática). Antes de seguir, confira você mesmo: "
            f"{checks} Leve ao seu orientador: {OUT_OF_SCOPE['expectativa_banca']} {NOT_A_VERDICT}"
        ),
        "done": True,
        "outcome": "liberar",
        "guidance": None,
        "findings": None,
        "advisor_questions": [OUT_OF_SCOPE["expectativa_banca"]],
    }
