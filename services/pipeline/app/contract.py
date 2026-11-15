"""Motor de Contrato — state machine e enforcement dos GP gates.

Regras:
  GP1: ContractItem só é criado com Evidence.verified = True.
       Item não verificado → Gap, não ContractItem.
  GP2: Confirmação de deadline/ai_rule exige user_input não vazio
       e value_snapshot deve corresponder ao trecho da Evidence.
  GP4: ai_rule confirmada é lida pelo Gradient blocker (T8.4, fora deste módulo).
"""
from __future__ import annotations

from typing import Any


class GP1Violation(ValueError):
    """ContractItem criado sem Evidence verificada."""


class GP2Violation(ValueError):
    """Confirmação de deadline/ai_rule sem user_input ou com snapshot divergente."""


class InvalidTransition(ValueError):
    """Transição de estado não permitida pelo modelo."""


# Transições permitidas: (from_state, to_state)
_ALLOWED_TRANSITIONS: frozenset[tuple[str, str]] = frozenset({
    ("suggested", "confirmed"),
    ("suggested", "rejected"),
    ("confirmed", "suggested"),  # re-edit
    ("rejected", "suggested"),   # reopen
})

# Itens que exigem confirmação explícita com valor digitado pelo aluno
_EXPLICIT_CONFIRM_KINDS = frozenset({"deadline", "ai_rule"})


def assert_evidence_verified(evidence: dict) -> None:
    """GP1: lança GP1Violation se a Evidence não está verificada."""
    if not evidence.get("verified"):
        raise GP1Violation(
            f"Evidence {evidence.get('id')} não está verificada. "
            "ContractItem não pode ser criado sem evidência verificada (GP1)."
        )


def validate_transition(
    item: dict,
    to_state: str,
    user_input: str | None,
) -> None:
    """Valida a transição de estado.

    - Lança InvalidTransition para pares não permitidos.
    - GP2: confirmação de deadline/ai_rule exige user_input não vazio.
    """
    from_state = item["state"]
    if (from_state, to_state) not in _ALLOWED_TRANSITIONS:
        raise InvalidTransition(
            f"Transição {from_state!r} → {to_state!r} não é permitida."
        )
    if to_state == "confirmed" and item["kind"] in _EXPLICIT_CONFIRM_KINDS:
        if not (user_input and user_input.strip()):
            raise GP2Violation(
                f"Item do tipo {item['kind']!r} exige confirmação explícita: "
                "informe o valor exato (data ou texto da regra) em user_input (GP2)."
            )


def validate_rejection(item: dict, user_input: str | None) -> None:
    """GP4 mitigação: rejeição de ai_rule exige justificativa em user_input."""
    if item["kind"] == "ai_rule" and not (user_input and user_input.strip()):
        raise GP2Violation(
            "Rejeição de ai_rule exige justificativa em user_input "
            "(obrigatório para auditoria, GP4)."
        )


def build_value_snapshot(item: dict) -> Any:
    """Captura o valor do item no momento da transição."""
    return item.get("value")


# ── Gradiente de Autonomia ─────────────────────────────────────────────────

_RESTRICTION_TO_MAX_INTENSITY: dict[str, int] = {
    "proibida": 15,            # Zona 1 — só socrático
    "auxiliar_ortografia": 35, # Zona 2 — revisão ortográfica estrita
    "auxiliar_coesao": 60,     # Zona 3 — lapidação de estilo (teto SciELO/COPE)
    "com_declaracao": 100,     # Zonas 1–5 — com declaração obrigatória
}


def ai_rule_max_intensity(item_value: Any) -> int:
    """Retorna o teto máximo do Gradiente (0–100) para uma ai_rule confirmada.

    Regras desconhecidas ou ambíguas retornam 15 (mais restritivo, PRD §6).
    item_value deve ser um dict com chave 'restriction_level'.
    """
    if not isinstance(item_value, dict):
        return 15
    level = item_value.get("restriction_level", "")
    return _RESTRICTION_TO_MAX_INTENSITY.get(level, 15)


def intensity_zone(intensity: int) -> int:
    """Retorna o número de zona (1–5) para uma intensidade (0–100)."""
    if intensity <= 15:
        return 1
    if intensity <= 35:
        return 2
    if intensity <= 60:
        return 3
    if intensity <= 80:
        return 4
    return 5
