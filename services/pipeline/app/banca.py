"""Academic Defense Committee Simulator — Socratic Oral Defense Training.

Simulates committee examiners (Strict/Methodological vs Constructive/Thematic)
grounded on the student's actual manuscript sections and verified evidence.

The examiner only asks (prompts/banca_defense.md). Each answer is checked by the judgment harness (app/judgment.py):
findings tied to literal quotes of the student, agreed by a majority of samples. There is no rubric score, no
0-10 grade and no verdict: a grade or "apto" verdict would be a prediction of the real committee (GP5).
"""
from __future__ import annotations

import logging
from typing import Any

from .judgment import CRITERIA, OUT_OF_SCOPE, JudgmentResult, findings_as_dicts, judge, met_as_dicts, socratic_reply
from .llm_gateway import LLMUnavailable
from .pipeline.extract import load_prompt
from .repo import Repo

logger = logging.getLogger("orientador.banca")

PROMPT_NAME = "banca_defense.md"
BANCA_CRITERIA = ["responde_a_pergunta", "afirmacao_com_fonte", "reconhece_limite"]
ADVISOR_TOPICS = ["relevancia", "originalidade", "expectativa_banca"]
FOCUS_AREAS = ["metodologia", "fundamentacao", "problema_pesquisa", "escopo", "resultados", "conclusao"]
QUESTION_SCHEMA = {
    "type": "object",
    "required": ["question", "focus_area"],
    "properties": {"question": {"type": "string"}, "focus_area": {"type": "string"}},
}
NO_GRADE_NOTICE = ("Simulação formativa: não há nota nem previsão do resultado da banca real. "
                   "Os pontos citam as suas próprias respostas.")

EXAMINER_PROFILES = {
    "estrito": {
        "title": "Examinador Metodológico (Perfil Estrito)",
        "description": "Foco em validade interna/externa, delimitação da amostra, inferência causal, limites e contraexemplos.",
        "tone": "Formal, incisivo, analítico e rigoroso com evidências empíricas.",
    },
    "construtivo": {
        "title": "Examinador Propositivo (Perfil Construtivo)",
        "description": "Foco em contribuição acadêmica, relevância social, originalidade e diálogo entre referenciais teóricos.",
        "tone": "Instigante, dialético, encorajador e voltado à maturidade crítica.",
    },
}


def _extract_plain_text(content: Any) -> str:
    """Extract plain text from TipTap JSON or plain strings."""
    if isinstance(content, str):
        return content.strip()
    if not isinstance(content, dict):
        return ""
    if content.get("type") == "text":
        return str(content.get("text", ""))
    chunks = []
    for child in content.get("content") or []:
        t = _extract_plain_text(child)
        if t:
            chunks.append(t)
    return " ".join(chunks)


def compile_defense_context(repo: Repo, project_id: str) -> dict:
    """Compile manuscript text, claims, and project metadata for the defense committee."""
    project = repo.get_project_by_id(project_id) or {}
    sections = repo.list_sections(project_id) if hasattr(repo, "list_sections") else []
    claims = repo.list_project_claims(project_id) if hasattr(repo, "list_project_claims") else []
    docs = {d["id"]: d for d in (repo.list_documents(project_id) if hasattr(repo, "list_documents") else [])}

    sec_summaries = []
    for s in sections:
        txt = _extract_plain_text(s.get("content"))
        if txt:
            snippet = txt[:400] + ("…" if len(txt) > 400 else "")
            sec_summaries.append(f"• Seção '{s.get('title', 'Sem título')}': {snippet}")

    claim_summaries = []
    for c in claims[:12]:
        doc = docs.get(c.get("document_id")) or {}
        author = (doc.get("authors") or ["Autor"])[0]
        year = doc.get("year") or "s.d."
        claim_summaries.append(
            f"• Afirmação: \"{c.get('statement')}\" (Citação: \"{c.get('quote')}\", p. {c.get('page_no')}, {author}, {year})"
        )

    return {
        "project_id": project_id,
        "title": project.get("title") or "Trabalho Acadêmico",
        "work_type": project.get("work") or "tcc",
        "institution": project.get("institution") or "Instituição de Ensino Superior",
        "research_problem": project.get("research_problem") or "Problema não formalizado",
        "sections": sec_summaries,
        "claims": claim_summaries,
        "sections_count": len(sec_summaries),
        "claims_count": len(claim_summaries),
    }


def _format_context_prompt(context: dict, examiner_profile: str) -> str:
    profile_info = EXAMINER_PROFILES.get(examiner_profile, EXAMINER_PROFILES["estrito"])
    sections_block = "\n".join(context.get("sections") or ["(Nenhuma seção redigida no manuscrito ainda)"])
    claims_block = "\n".join(context.get("claims") or ["(Nenhuma alegação verificada registrada)"])

    return f"""Dados do Trabalho para a Arguição:
- Título: {context.get('title')}
- Tipo de trabalho: {context.get('work_type')}
- Instituição: {context.get('institution')}
- Problema de pesquisa delimitado: {context.get('research_problem')}
- Perfil do examinador: {profile_info['title']} ({profile_info['tone']})

Seções redigidas pelo estudante no manuscrito:
{sections_block}

Alegações e citações verificadas na literatura do projeto:
{claims_block}
"""


def _ask(client: Any, context: dict, examiner_profile: str, history: list[dict], student_answer: str,
         task: str) -> dict:
    """One examiner question through the harness (no grading, praise stripped)."""
    version, system, template = load_prompt(PROMPT_NAME)
    profile = EXAMINER_PROFILES[examiner_profile]
    system = (system.replace("{examiner_title}", profile["title"])
              .replace("{examiner_description}", profile["description"]).replace("{examiner_tone}", profile["tone"]))
    history_text = "\n".join(f"[{t.get('speaker', 'examiner').upper()}]: {t.get('content')}" for t in history[-6:])
    user = (template.replace("{context}", _format_context_prompt(context, examiner_profile))
            .replace("{history}", history_text or "(início da arguição)")
            .replace("{student_answer}", student_answer or "(ainda não houve resposta)").replace("{task}", task))
    out = socratic_reply(client, system, user, QUESTION_SCHEMA, ["question"], operation="banca_question")
    focus = out.get("focus_area") if out.get("focus_area") in FOCUS_AREAS else "metodologia"
    return {"question": out["question"], "focus_area": focus, "prompt_version": version}


def generate_opening_question(context: dict, examiner_profile: str, client: Any = None) -> dict:
    """Generate the first incisive defense question based on the student's text."""
    if examiner_profile not in EXAMINER_PROFILES:
        examiner_profile = "estrito"

    if client:
        try:
            q = _ask(client, context, examiner_profile, [], "", "Formule a primeira pergunta da arguição.")
            return {**q, "examiner_profile": examiner_profile}
        except Exception as e:  # noqa: BLE001 - any failure falls back to the scaffold below
            logger.warning("Opening question LLM failed, using deterministic scaffold: %s", type(e).__name__)

    # Deterministic fallback when client is None or fails
    title = context.get("title", "seu trabalho")
    problem = context.get("research_problem")
    first_sec = context.get("sections")[0] if context.get("sections") else None

    if examiner_profile == "estrito":
        if first_sec:
            q = f"Em seu manuscrito, na {first_sec.split(':')[0]}, você apresenta premissas centrais sobre '{title}'. Diante de potenciais vieses metodológicos, como você assegura a validade dos achados caso seu recorte encontre contraexemplos empíricos?"
        else:
            q = f"Ao analisar sua proposta de pesquisa sobre '{title}' ({problem}), qual é a principal fragilidade metodológica do seu desenho que impediria uma generalização segura dos resultados?"
        focus = "validade_metodologica"
    else:
        if first_sec:
            q = f"Considerando o problema que você delimitou ({problem}), de que maneira a articulação apresentada em seu trabalho avança o estado da arte na área, diferenciando-se das abordagens tradicionais já consolidadas?"
        else:
            q = f"Seu estudo se propõe a investigar '{title}'. Qual é o impacto prático e formativo mais urgente que a conclusão desta pesquisa entrega para a sua área de atuação?"
        focus = "relevancia_e_contribuicao"

    return {
        "question": q,
        "focus_area": focus,
        "examiner_profile": examiner_profile,
        "prompt_version": None,
    }


def _last_examiner_question(history: list[dict]) -> str:
    for t in reversed(history):
        if t.get("speaker") == "examiner":
            return str(t.get("content") or "")
    return ""


def turn_feedback(result: JudgmentResult | None) -> str:
    """What the student reads after an answer: points to reinforce, each tied to their own words. Never a grade."""
    if result is None:
        checks = " ".join(CRITERIA[c].question for c in BANCA_CRITERIA)
        return f"Esta resposta não foi conferida automaticamente. Confira você mesmo: {checks}"
    if not result.findings:
        checked = ", ".join(CRITERIA[c].label.lower() for c in BANCA_CRITERIA)
        return f"Nos critérios conferidos ({checked}), não encontrei pontos a reforçar nesta resposta."
    lines = ["Pontos a reforçar nesta resposta:"]
    lines += [f"- {f.criterion_label}: {f.issue} Você disse: \u201c{f.quote}\u201d. {f.question}".strip()
              for f in result.findings]
    return "\n".join(lines)


_OFFLINE_NEXT = {
    "estrito": "Aprofundando a discussão ({n}ª questão): se a banca questionar a representatividade do seu corpus bibliográfico frente a publicações internacionais recentes, como você defende a atualidade do seu referencial?",
    "construtivo": "Na sequência ({n}ª questão): de que maneira as conclusões do seu trabalho dialogam com políticas públicas ou com a prática da sua área?",
}


def evaluate_turn_and_reply(
    context: dict,
    examiner_profile: str,
    history: list[dict],
    student_answer: str,
    client: Any = None,
) -> dict:
    """Check the student's answer with the judgment harness and ask the next question. No score, no verdict."""
    if examiner_profile not in EXAMINER_PROFILES:
        examiner_profile = "estrito"
    turn_count = len([t for t in history if t.get("speaker") == "examiner"])
    question = {"question": _OFFLINE_NEXT[examiner_profile].format(n=turn_count + 1),
                "focus_area": "metodologia" if examiner_profile == "estrito" else "fundamentacao",
                "prompt_version": None}
    judged: JudgmentResult | None = None

    if client:
        try:
            question = _ask(client, context, examiner_profile, history, student_answer,
                            "Formule a próxima pergunta ou tréplica, aprofundando um flanco da última resposta ou "
                            "outro ponto do trabalho.")
        except Exception as e:  # noqa: BLE001
            logger.warning("Next question LLM failed, using scaffold question: %s", type(e).__name__)
        try:
            judged = judge(client, student_answer, BANCA_CRITERIA,
                           f"Pergunta da banca: {_last_examiner_question(history[:-1] or history)}",
                           operation="banca_judge")
        except LLMUnavailable:
            judged = None

    versions = [v for v in (question.get("prompt_version"), judged.prompt_version if judged else None) if v]
    return {
        "findings": findings_as_dicts(judged) if judged else None,
        "criteria_met": met_as_dicts(judged) if judged else None,
        "rubric_scores": None,
        "turn_feedback": turn_feedback(judged),
        "next_question": question["question"],
        "focus_area": question["focus_area"],
        "prompt_version": " + ".join(versions) or None,
    }


def synthesize_final_report(
    context: dict,
    examiner_profile: str,
    turns: list[dict],
    client: Any = None,  # kept for API compatibility: the report is built from the checked turns, no new AI call
) -> dict:
    """Formative report: the points found in the student's own answers, the criteria they met (with the quote) and
    the questions only the human advisor can answer. No grade, no verdict, no prediction (GP5)."""
    points: list[dict] = []
    met: list[dict] = []
    seen: set[tuple[str, str]] = set()
    answered = checked = 0
    for t in turns:
        if t.get("speaker") != "student":
            continue
        answered += 1
        if t.get("findings") is not None:
            checked += 1
        for f in t.get("findings") or []:
            if (f["criterion"], f["quote"]) not in seen:
                seen.add((f["criterion"], f["quote"]))
                points.append(f)
        for m in t.get("criteria_met") or []:
            if (m["criterion"], m["quote"]) not in seen:
                seen.add((m["criterion"], m["quote"]))
                met.append(m)
    return {
        "report_kind": "formativo_sem_nota",
        "aviso": NO_GRADE_NOTICE,
        "pontos_a_reforcar": points,
        "criterios_atendidos": met,
        "perguntas_para_o_orientador": [OUT_OF_SCOPE[k] for k in ADVISOR_TOPICS],
        "respostas": answered,
        "respostas_conferidas": checked,
        "examiner_profile": examiner_profile,
        "prompt_version": None,
    }
