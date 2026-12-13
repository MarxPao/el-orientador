"""Socratic Gate module (T3.2).

Facilitates an interactive dialogue between the AI academic advisor and the student for progress nodes.
Evaluates through rubric: clareza, justificativa, coerência (0 to 2 each).
Outcomes:
  - 'liberar' (node marked done, unlocks dependent nodes)
  - 'revisar' (node marked needs_review, returns guidance)
  - 'pular' (student skipped with warning recorded, node marked skipped)
All attempts are persisted in `gate_attempts` and logged in `ai_usage_log`.
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from .llm_gateway import call_json
from .pipeline.extract import load_prompt
from .pipeline.llm import LLMClient

GATE_SCHEMA = {
    "type": "object",
    "required": ["message_to_student", "done"],
    "properties": {
        "message_to_student": {"type": "string"},
        "done": {"type": "boolean"},
        "outcome": {"enum": ["liberar", "revisar"]},
        "rubric_scores": {
            "type": "object",
            "properties": {
                "clareza": {"type": "integer", "minimum": 0, "maximum": 2},
                "justificativa": {"type": "integer", "minimum": 0, "maximum": 2},
                "coerencia": {"type": "integer", "minimum": 0, "maximum": 2},
            },
        },
        "guidance": {"type": "string"},
    },
}


def build_gate_user_message(
    work_type: str,
    node_title: str,
    node_description: str,
    previous_decisions: str,
    history: list[dict[str, str]],
    user_input: str,
) -> str:
    conversation = "\n".join(
        f"{'Orientador' if t['role'] == 'assistant' else 'Aluno'}: {t['content']}"
        for t in history
    )
    return (
        f"Tipo de trabalho: {work_type}\n"
        f"Nó atual: {node_title} ({node_description})\n"
        f"Decisões anteriores do aluno: {previous_decisions or 'Nenhuma decisão anterior registrada.'}\n\n"
        f"Histórico da conversa até aqui:\n{conversation}\n\n"
        f"Nova resposta do aluno: \"{user_input}\"\n\n"
        "Avalie a resposta pela rubrica (clareza, justificativa, coerência: 0 a 2 cada). "
        "Se a conversa já tiver 3 rodadas ou a justificativa estiver sólida, conclua com done=true e outcome ('liberar' ou 'revisar'). "
        "Caso contrário, devolva done=false com a próxima pergunta orientadora (sem dar a resposta pronta)."
    )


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
    prompt = build_gate_user_message(
        work_type, node_title, node_description, previous_decisions, history, user_input
    )
    result = call_json(client, system, prompt, GATE_SCHEMA, operation="gate")
    result["prompt_version"] = version
    return result


def run_gate_turn_offline(
    node_title: str,
    node_description: str,
    gate_criteria: str,
    history: list[dict[str, str]],
    user_input: str,
) -> dict[str, Any]:
    """Structured Socratic rubric check without LLM.

    Never fabricates numeric scores (`rubric_scores=None`); records the student's written
    justifications in `gate_attempts` for the human advisor to review.
    """
    prior_user_turns = [t for t in history if t.get("role") == "user"]
    answer = user_input.strip()
    total_chars = sum(len(t.get("content", "").strip()) for t in prior_user_turns) + len(answer)
    criteria = gate_criteria or node_description or "atender aos requisitos da etapa"

    if len(prior_user_turns) == 0:
        if len(answer) < 40:
            msg = (
                f"Sua resposta inicial sobre '{node_title}' está curta ({len(answer)} caracteres). "
                f"Detalhe melhor a sua decisão considerando o critério da etapa: {criteria}"
            )
        else:
            msg = (
                f"Registro inicial anotado para '{node_title}'. Agora fundamente em uma segunda resposta: "
                f"quais evidências bibliográficas (autores/trechos) ou argumentos metodológicos sustentam essa "
                f"decisão frente ao critério ({criteria})?"
            )
        return {
            "message_to_student": msg,
            "done": False,
            "rubric_scores": None,
            "evaluation_mode": "offline_structured",
            "prompt_version": "socratic_gate_offline_v0.1",
        }

    if len(answer) >= 40 and total_chars >= 120:
        return {
            "message_to_student": (
                "Registro estruturado concluído (modo sem IA). Suas justificativas ficaram gravadas "
                "na transcrição da etapa para revisão do orientador e a etapa foi liberada."
            ),
            "done": True,
            "outcome": "liberar",
            "rubric_scores": None,
            "guidance": "Validação registrada em modo estruturado sem IA; a transcrição completa consta no relatório do orientador.",
            "evaluation_mode": "offline_structured",
            "prompt_version": "socratic_gate_offline_v0.1",
        }

    if len(prior_user_turns) >= 2:
        return {
            "message_to_student": (
                "As respostas registradas ainda estão breves para atender ao critério da etapa. "
                "Aprofunde sua justificativa e tente novamente."
            ),
            "done": True,
            "outcome": "revisar",
            "rubric_scores": None,
            "guidance": f"Critério da etapa: {criteria}",
            "evaluation_mode": "offline_structured",
            "prompt_version": "socratic_gate_offline_v0.1",
        }

    return {
        "message_to_student": (
            f"Aproxime mais a resposta do critério da etapa ({criteria}): explique concretamente "
            f"o recorte adotado e como as fontes da sua biblioteca o sustentam."
        ),
        "done": False,
        "rubric_scores": None,
        "evaluation_mode": "offline_structured",
        "prompt_version": "socratic_gate_offline_v0.1",
    }
