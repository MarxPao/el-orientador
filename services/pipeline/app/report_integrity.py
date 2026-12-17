"""Report Grounding Validator, Cryptographic SHA-256 Integrity Seal, and AI Transparency Statement.

Adapted from:
- teacher-ai-app/reportGroundingValidator.ts (deterministic cross-check of metrics against DB truth)
- de-jure/declaracao_ia.py (formal metadata-only AI transparency declaration for advisors/committees)
- de-jure/corpus_bitemporal/manifesto.py & docx_forense.py (canonical SHA-256 sealing)
"""
from __future__ import annotations

import hashlib
import json
from collections import Counter
from datetime import datetime, timezone
from typing import Any

from .repo import Repo

_ACTION_LABELS_PT: dict[str, str] = {
    "gate": "arguição socrática nas etapas",
    "extract": "extração de trechos verificados",
    "dissect_pdf": "dissecação determinística de PDF",
    "dissect_pdf_ai": "dissecação de PDF assistida por IA",
    "relate": "sugestão de relações entre conceitos",
    "polish_text": "revisão gramatical e estilística",
    "draft_section": "estruturação/coautoria ancorada em citações",
    "compare_texts": "confronto dialético de passagens",
    "tabular_review": "revisão sistemática tabular",
    "devils_advocate": "provocação de contra-argumentos (Advogado do Diabo)",
    "banca_defense_question": "simulação de arguição de banca",
    "banca_defense_turn": "avaliação formativa de resposta de banca",
    "banca_defense_conclude": "síntese de sessão de defesa",
}


def validate_report_grounding(payload: dict[str, Any], repo: Repo, project_id: str) -> dict[str, Any]:
    """Deterministically verify that advisor report counters match actual database records."""
    docs = repo.list_documents(project_id)
    claims = repo.list_project_claims(project_id)
    sections = repo.list_sections(project_id)
    ai_logs = repo.list_ai_usage(project_id)

    expected = {
        "documents_count": len(docs),
        "pdfs_count": sum(1 for d in docs if d.get("analysis") == "full_text" and d.get("storage_path")),
        "verified_claims_count": len(claims),
        "sections_count": len(sections),
        "total_ai_interactions": len(ai_logs),
    }

    km = payload.get("knowledge_map") or {}
    ms = payload.get("manuscript") or {}
    audit = payload.get("ai_usage_audit") or {}

    found_map = {
        "documents_count": km.get("documents_count"),
        "pdfs_count": km.get("pdfs_count"),
        "verified_claims_count": km.get("verified_claims_count"),
        "sections_count": ms.get("sections_count"),
        "total_ai_interactions": audit.get("total_ai_interactions"),
    }

    violations: list[dict[str, Any]] = []
    checked = 0

    for field, exp_val in expected.items():
        checked += 1
        got_val = found_map.get(field)
        if got_val != exp_val:
            violations.append({
                "field": field,
                "expected": exp_val,
                "found": got_val,
                "message": f"Divergência em `{field}`: esperado {exp_val}, encontrado {got_val}.",
            })

    prism = ms.get("authorship_prism") or {}
    checked += 1
    if (prism.get("total_words") or 0) == 0 and prism.get("human_pct") == 100:
        violations.append({
            "field": "authorship_prism.human_pct",
            "expected": None,
            "found": 100,
            "message": "Regra 9 violada: não reportar 100% autoral quando há 0 palavras registradas no editor.",
        })

    return {
        "is_valid": len(violations) == 0,
        "checked_fields": checked,
        "violations": violations,
    }


def compute_integrity_seal(payload: dict[str, Any]) -> dict[str, Any]:
    """Compute a deterministic canonical SHA-256 seal over the substantive report sections."""
    canonical_body = {
        "project": payload.get("project") or {},
        "progress_tree": payload.get("progress_tree") or {},
        "knowledge_map": payload.get("knowledge_map") or {},
        "manuscript": payload.get("manuscript") or {},
        "ai_usage_audit": payload.get("ai_usage_audit") or {},
    }
    raw = json.dumps(canonical_body, ensure_ascii=False, separators=(",", ":"), sort_keys=True).encode("utf-8")
    digest = hashlib.sha256(raw).hexdigest()
    return {
        "algorithm": "SHA-256",
        "sha256": digest,
        "short_code": digest[:12].upper(),
        "sealed_at": datetime.now(timezone.utc).isoformat(),
    }


def generate_ai_transparency_statement(repo: Repo, project_id: str, project: dict[str, Any]) -> str:
    """Generate a formal metadata-only AI transparency declaration for advisors and committees."""
    today_br = datetime.now(timezone.utc).strftime("%d/%m/%Y")
    title = project.get("title") or "Projeto Acadêmico"
    inst = project.get("institution") or ""
    logs = repo.list_ai_usage(project_id)

    header = f"DECLARAÇÃO FORMAL DE TRANSPARÊNCIA E USO DE IA — {today_br}\n"
    header += f"Trabalho: {title}\n"
    if inst:
        header += f"Instituição: {inst}\n"
    header += "\n"

    if not logs:
        return header + (
            "Até a data desta declaração, não foram registradas interações com modelos de "
            "inteligência artificial generativa no desenvolvimento deste projeto dentro da plataforma El Orientador.\n"
        )

    actions = Counter(str(l.get("action") or "outra") for l in logs)
    models = Counter(str(l.get("model") or "sistema") for l in logs)

    actions_desc = "; ".join(
        f"{_ACTION_LABELS_PT.get(act, act)} ({cnt})" for act, cnt in sorted(actions.items())
    )
    models_desc = "; ".join(f"{mod} ({cnt})" for mod, cnt in sorted(models.items()))

    body = (
        f"Este projeto registrou {len(logs)} interação(ões) auditada(s) na plataforma El Orientador.\n\n"
        f"Finalidades registradas: {actions_desc}.\n"
        f"Modelos / motores acionados: {models_desc}.\n\n"
        "Garantias metodológicas e de integridade:\n"
        "1. Nenhuma citação bibliográfica entra como evidência sem verificação literal determinística "
        "contra as páginas extraídas do documento original.\n"
        "2. O registro guarda exclusivamente metadados operacionais (ação, modelo, versão de prompt e data), "
        "sem exposição nem inferência estilística sobre autoria humana.\n"
        "3. A redação final, as decisões analíticas e a responsabilidade intelectual pertencem integralmente ao(à) autor(a).\n"
    )
    return header + body
