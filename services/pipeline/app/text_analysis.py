"""Guided Text Analysis, Multi-PDF Triangulation & Dialectical Connection Engine.

Helps the student:
1. Dissect an uploaded PDF/article into rhetorical-scientific layers (Conceptual Definition, Empirical Evidence, Method/Scope, Caveat/Limitation) with step-by-step Socratic reading questions.
2. Compare two texts/passages side by side (Convergences, Scope Nuances, Tensions) and guide the student's own critical analysis.
3. Audit the student's manuscript for the "Boxcar Effect" (Efeito Vagão de Trem: isolated single-author paragraphs without analytical synthesis) and weave connected paragraphs anchored in verified quotes (`quote` + `page`).
"""
from __future__ import annotations

import re
from typing import Any

from .coherence import extract_plain_text
from .concept_quality import KEYWORDS_VERSION, is_concept_claim
from .llm_gateway import LLMUnavailable
from .orchestrator import run_verified_json
from .pipeline.extract import extract_claims
from .pipeline.extract_concepts import store_llm_concepts
from .pipeline.llm import LLMClient
from .pipeline.verify_quotes import verify_quote

_FRONT_MATTER_MARKERS = (
    "copyright",
    "dados internacionais de catalogação",
    "ficha catalográfica",
    "ficha catalografica",
    "conselho editorial",
    "comitê científico",
    "comite cientifico",
    "todos os direitos reservados",
    "isbn",
    "editora ltda",
    "requisitos de sistema",
    "adobe acrobat",
    "sumário",
    "índice remissivo",
    "referências bibliográficas",
    "ficha técnica",
    "organizadores",
)

_BOILERPLATE_SENTENCE_MARKERS = (
    "copyright",
    "isbn",
    "editora",
    "profa.",
    "prof.",
    "1ª edição",
    "1a edição",
    "edição",
    "requisitos de sistema",
    "adobe acrobat",
    "conselho editorial",
    "comitê científico",
    "organizadores",
    "todos os direitos reservados",
    "catalogação na fonte",
    "proibida a reprodução",
    "rio de janeiro – rj",
    "rio de janeiro, rj",
)

_READING_GUIDE_SCHEMA = {
    "type": "object",
    "properties": {
        "overview": {"type": "string"},
        "core_thesis": {"type": "string"},
        "key_axes": {"type": "array", "items": {"type": "string"}},
        "study_questions": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["overview", "core_thesis", "key_axes", "study_questions"],
}

_COMPARE_OUTPUT_SCHEMA = {
    "type": "object",
    "properties": {
        "synthesis": {"type": "string"},
        "convergence": {"type": "string"},
        "difference": {"type": "string"},
        "guiding_question": {"type": "string"},
    },
    "required": ["synthesis"],
}


def is_front_matter_page(text: str) -> bool:
    """Detect cover, copyright, editorial board, CIP catalog, and TOC pages."""
    stripped = (text or "").strip()
    if len(stripped) < 120:
        return True
    lower = stripped.lower()
    if sum(1 for m in _FRONT_MATTER_MARKERS if m in lower) >= 1 and len(stripped) < 1800:
        if any(
            strong in lower
            for strong in (
                "copyright",
                "dados internacionais",
                "ficha catalográfica",
                "conselho editorial",
                "todos os direitos reservados",
                "isbn",
                "requisitos de sistema",
                "sumário",
            )
        ):
            return True
    lines = [ln.strip() for ln in stripped.splitlines() if ln.strip()]
    if lines:
        avg_line_len = sum(len(ln) for ln in lines) / len(lines)
        if avg_line_len < 34 and len(lines) >= 6 and ("sumário" in lower or "capítulo" in lower or "profa." in lower or "organizador" in lower):
            return True
    return False


def select_substantive_page_indices(pages: list[str], max_pages: int = 20) -> list[int]:
    """Choose representative substantive 0-based page indices across a PDF, skipping front-matter."""
    substantive = [i for i, p in enumerate(pages) if not is_front_matter_page(p)]
    if not substantive:
        substantive = [i for i, p in enumerate(pages) if len((p or "").strip()) >= 40]
    if not substantive:
        return list(range(min(len(pages), max_pages)))
    if len(substantive) <= max_pages:
        return substantive
    chosen: list[int] = []
    step = (len(substantive) - 1) / (max_pages - 1)
    for k in range(max_pages):
        idx = substantive[round(k * step)]
        if not chosen or chosen[-1] != idx:
            chosen.append(idx)
    return chosen


def _clean_display_quote(quote: str) -> str:
    """Clean PDF line-break soft hyphens and erratic line breaks for readable quote display."""
    cleaned = re.sub(r"\u00ad\s*[\r\n]+\s*", "", quote or "")
    cleaned = cleaned.replace("\u00ad", "")
    return re.sub(r"\s+", " ", cleaned).strip()


def classify_passage_role(
    statement: str,
    quote: str,
    certainty: str | None = None,
    scope: dict[str, Any] | None = None,
) -> dict[str, str]:
    """Classify a verified quote by its rhetorical-scientific role to teach the student how to read the paper."""
    combined = f"{statement} {quote}".lower()
    scope_method = ((scope or {}).get("method") or "").strip() if isinstance(scope, dict) else ""
    if any(
        kw in combined
        for kw in [
            "entretanto",
            "contudo",
            "todavia",
            "limite",
            "limitação",
            "ressalva",
            "não garante",
            "depende de",
            "apenas quando",
            "desafio",
            "lacuna",
        ]
    ):
        return {
            "role_code": "limite_contraponto",
            "role_label": "Ressalva / Limite Crítico",
            "reading_tip": "Excelente para mostrar maturidade crítica: aponte até onde a teoria funciona e onde começa o seu problema de pesquisa.",
        }
    if any(
        kw in combined
        for kw in [
            "é chamado de",
            "chama-se",
            "diz respeito ",
            "refere-se ",
            "define-se",
            "é denominado",
            "is called",
            "refers to",
            "is defined as",
            "propõe três fases",
        ]
    ) and not scope_method:
        return {
            "role_code": "definicao_conceitual",
            "role_label": "Conceito / Argumento Central",
            "reading_tip": "Use para definir ou situar o argumento teórico antes de confrontá-lo com achados empíricos.",
        }
    if scope_method or any(
        kw in combined
        for kw in [
            "método",
            "metodologia",
            "estudo de caso",
            "revisão",
            "entrevista",
            "questionário",
            "recorte",
            "procedimento",
        ]
    ):
        return {
            "role_code": "metodo_recorte",
            "role_label": "Método / Recorte do Estudo",
            "reading_tip": "Compare o contexto em que o autor coletou os dados com o contexto do seu trabalho antes de generalizar.",
        }
    if certainty == "demonstra" or any(
        kw in combined
        for kw in [
            " %",
            "%",
            "dados",
            "amostra",
            "resultado",
            "evidencia",
            "eleva",
            "reduz",
            "observou-se",
            "empíric",
            "taxa",
            "pesquisa com",
        ]
    ):
        return {
            "role_code": "evidencia_empirica",
            "role_label": "Evidência Empírica / Achado",
            "reading_tip": "Use este trecho para comprovar com dados concretos um argumento que você abriu no parágrafo.",
        }
    return {
        "role_code": "definicao_conceitual",
        "role_label": "Conceito / Argumento Central",
        "reading_tip": "Use para definir ou situar o argumento teórico antes de confrontá-lo com achados empíricos.",
    }


def format_author_ref(doc: dict[str, Any], page_no: int) -> str:
    authors = doc.get("authors") or []
    first_author = (
        authors[0].split(" ")[-1]
        if authors
        else (doc.get("title") or "Fonte").split(" ")[0]
    )
    year = doc.get("year") or "s.d."
    return f"({first_author}, {year}, p. {page_no})"


def analyze_project_texts(
    project: dict[str, Any],
    documents: list[dict[str, Any]],
    claims: list[dict[str, Any]],
    sections: list[dict[str, Any]],
) -> dict[str, Any]:
    """Build a complete Guided Text Analysis & Comparison workspace for all uploaded PDFs and manuscript sections."""
    docs_by_id = {d["id"]: d for d in documents}
    project_title = project.get("title", "seu projeto")

    # Prefer real AI/semantic claims per document when available; filter out raw keyword-header entries
    doc_has_ai_claims: dict[str, bool] = {}
    for c in claims:
        pv = c.get("prompt_version")
        if pv not in (None, "dissect_v1", KEYWORDS_VERSION):
            doc_has_ai_claims[c["document_id"]] = True

    enriched_claims: list[dict[str, Any]] = []
    claims_by_doc: dict[str, list[dict[str, Any]]] = {d["id"]: [] for d in documents}
    concept_to_docs: dict[str, set[str]] = {}

    for c in claims:
        pv = c.get("prompt_version")
        if pv == KEYWORDS_VERSION or is_concept_claim(c):
            continue
        if doc_has_ai_claims.get(c["document_id"]) and pv == "dissect_v1":
            continue

        doc = docs_by_id.get(c["document_id"]) or {}
        role = classify_passage_role(
            c.get("statement", ""),
            c.get("quote", ""),
            certainty=c.get("certainty"),
            scope=c.get("scope"),
        )
        ref = format_author_ref(doc, c.get("page_no", 1))
        concepts = c.get("concepts") or []
        first_concept = concepts[0]["label"] if concepts else "o conceito central"

        for co in concepts:
            concept_to_docs.setdefault(co["id"], set()).add(c["document_id"])

        item = {
            "id": c["id"],
            "document_id": c["document_id"],
            "document_title": doc.get("title") or c.get("document_title") or "Documento",
            "authors": doc.get("authors") or c.get("authors") or [],
            "year": doc.get("year") or c.get("year"),
            "page_no": c.get("page_no", 1),
            "citation_ref": ref,
            "statement": c.get("statement", ""),
            "quote": _clean_display_quote(c.get("quote", "")),
            "certainty": c.get("certainty") or "sugere",
            "scope": c.get("scope") or {},
            "model": c.get("model"),
            "prompt_version": pv,
            "concepts": concepts,
            "role_code": role["role_code"],
            "role_label": role["role_label"],
            "reading_tip": role["reading_tip"],
            "socratic_prompts": [
                f"Compreensão: Com suas próprias palavras, que mecanismo o autor descreve na p. {c.get('page_no', 1)} sobre {first_concept.lower()}?",
                f"Análise Crítica: Em que contexto essa afirmação {ref} foi observada e qual é o limite dela para {project_title}?",
                "Conexão: Essa passagem confirma ou tensiona o que você pretendia defender na sua seção atual?",
            ],
        }
        enriched_claims.append(item)
        claims_by_doc.setdefault(c["document_id"], []).append(item)

    # 2. Build Per-Document Guided Dissection Cards ("Raio-X Analítico do PDF")
    document_guides: list[dict[str, Any]] = []
    for doc in documents:
        doc_claims = claims_by_doc.get(doc["id"], [])
        doc_concepts = []
        seen_c: set[str] = set()
        for dc in doc_claims:
            for co in dc["concepts"]:
                if co["id"] not in seen_c:
                    seen_c.add(co["id"])
                    doc_concepts.append(co)

        shared_bridges: list[dict[str, Any]] = []
        seen_bridges: set[tuple[str, str]] = set()
        for co in doc_concepts:
            other_doc_ids = [
                oid for oid in concept_to_docs.get(co["id"], set()) if oid != doc["id"]
            ]
            for oid in other_doc_ids:
                other_doc = docs_by_id.get(oid)
                if other_doc and (co["id"], oid) not in seen_bridges:
                    seen_bridges.add((co["id"], oid))
                    shared_bridges.append(
                        {
                            "concept_id": co["id"],
                            "concept_label": co["label"],
                            "other_document_id": oid,
                            "other_document_title": other_doc.get("title") or "Outro documento",
                        }
                    )

        has_pdf = bool(doc.get("storage_path"))
        raw_summary = doc.get("summary") if isinstance(doc.get("summary"), dict) else None
        summary_overview = (raw_summary.get("overview") or "").strip() if raw_summary else ""
        summary_thesis = (raw_summary.get("core_thesis") or "").strip() if raw_summary else ""
        key_axes = [str(x).strip() for x in (raw_summary.get("key_axes") or []) if str(x).strip()] if raw_summary else []
        ai_questions = [str(q).strip() for q in (raw_summary.get("study_questions") or []) if str(q).strip()] if raw_summary else []

        has_ai_claims = any(dc.get("prompt_version") not in (None, "dissect_v1") for dc in doc_claims)
        ai_model = next((dc.get("model") for dc in doc_claims if dc.get("model") and dc.get("model") != "deterministic_dissector_v1"), None) or (raw_summary.get("model") if raw_summary else None)

        if has_ai_claims or summary_overview:
            analysis_mode = "ai"
        elif doc_claims:
            analysis_mode = "mechanical"
        else:
            analysis_mode = "pending"

        if summary_thesis:
            core_thesis = summary_thesis
        elif summary_overview:
            core_thesis = summary_overview
        elif doc_claims:
            core_thesis = doc_claims[0]["statement"]
        elif has_pdf:
            core_thesis = "PDF anexado e aguardando análise e extração de trechos verificados."
        else:
            core_thesis = "Referência importada apenas com metadados. Anexe o PDF para extrair e sintetizar evidências."

        concept_names = ", ".join(c["label"] for c in doc_concepts[:3])
        study_questions = (
            ai_questions
            if ai_questions
            else [
                (
                    f"1. Tese e Conceitos: Como “{doc.get('title') or 'este artigo'}” articula {concept_names}?"
                    if concept_names
                    else f"1. Tese do Autor: Qual é o argumento principal de {doc.get('title') or 'este artigo'}?"
                ),
                "2. Recorte e Método: As conclusões vêm de dados empíricos, estudo de caso ou revisão teórica? Qual o limite desse recorte?",
                f"3. Conexão com o seu TCC: Como este texto sustenta ou tensiona o problema central de “{project_title}”?",
            ]
        )

        document_guides.append(
            {
                "document_id": doc["id"],
                "title": doc.get("title") or "Documento sem título",
                "authors": doc.get("authors") or [],
                "year": doc.get("year"),
                "doi": doc.get("doi"),
                "has_pdf": has_pdf,
                "parse_quality": doc.get("parse_quality"),
                "analysis_mode": analysis_mode,
                "ai_model": ai_model,
                "summary_overview": summary_overview or None,
                "key_axes": key_axes,
                "status": doc.get("status", "ready"),
                "claims_count": len(doc_claims),
                "core_thesis": core_thesis,
                "concepts": doc_concepts,
                "shared_bridges": shared_bridges,
                "study_questions": study_questions,
                "passages": doc_claims,
            }
        )

    manuscript_audit = audit_manuscript_structure(sections, enriched_claims)

    return {
        "document_guides": document_guides,
        "enriched_claims": enriched_claims,
        "manuscript_audit": manuscript_audit,
    }


def audit_manuscript_structure(
    sections: list[dict[str, Any]],
    enriched_claims: list[dict[str, Any]],
) -> dict[str, Any]:
    """Scan manuscript paragraphs to help the student spot isolated 'boxcar' paragraphs vs. integrated critical analysis."""
    section_audits: list[dict[str, Any]] = []
    total_boxcar_paragraphs = 0
    total_integrated_paragraphs = 0

    analytical_markers = [
        "enquanto",
        "por outro lado",
        "diferentemente",
        "em contrapartida",
        "corroborando",
        "ao passo que",
        "converge",
        "diverge",
        "tensiona",
        "complementa",
        "embora",
        "contudo",
        "entretanto",
        "nessa direção",
        "comparando",
    ]

    for sec in sections:
        content = sec.get("content") if isinstance(sec.get("content"), dict) else {}
        plain = extract_plain_text(content).strip()
        raw_paragraphs = [
            p.strip() for p in re.split(r"\n\s*\n+|\n+", plain) if p and len(p.strip()) > 20
        ]

        para_diagnostics: list[dict[str, Any]] = []
        sec_boxcars = 0
        sec_integrated = 0

        for idx, para in enumerate(raw_paragraphs):
            p_lower = para.lower()
            citations_found = re.findall(r"\([^)]*\d{4}[^)]*\)", para)
            citation_count = len(citations_found)
            has_analytical_connector = any(m in p_lower for m in analytical_markers)

            if citation_count >= 2 or (citation_count == 1 and has_analytical_connector):
                status_code = "analise_integrada"
                status_label = "Síntese Analítica Integrada"
                feedback = (
                    "Ótimo: este parágrafo articula evidência bibliográfica com conectivo analítico ou diálogo entre fontes."
                )
                sec_integrated += 1
                total_integrated_paragraphs += 1
            elif citation_count == 1:
                status_code = "vagao_de_trem"
                status_label = "Alerta Vagão de Trem (1 autor isolado)"
                feedback = (
                    "Você citou apenas 1 fonte isolada neste parágrafo sem contrastá-la com outro autor nem explicitar sua análise crítica. "
                    "Experimente usar a Mesa de Comparação abaixo para cruzar este trecho com outra evidência."
                )
                sec_boxcars += 1
                total_boxcar_paragraphs += 1
            else:
                status_code = "sem_ancoragem"
                status_label = "Afirmação sem Fonte / Transição Autoral"
                feedback = (
                    "Parágrafo sem citação explícita (Autor, Ano, p. X). Se contiver afirmação teórica ou empírica, ancore em um trecho verificado."
                )

            para_diagnostics.append(
                {
                    "index": idx + 1,
                    "excerpt": para[:220] + ("…" if len(para) > 220 else ""),
                    "citation_count": citation_count,
                    "status_code": status_code,
                    "status_label": status_label,
                    "feedback": feedback,
                }
            )

        section_audits.append(
            {
                "section_id": sec["id"],
                "section_title": sec["title"],
                "paragraph_count": len(raw_paragraphs),
                "boxcar_count": sec_boxcars,
                "integrated_count": sec_integrated,
                "paragraphs": para_diagnostics,
            }
        )

    return {
        "total_boxcar_paragraphs": total_boxcar_paragraphs,
        "total_integrated_paragraphs": total_integrated_paragraphs,
        "sections": section_audits,
    }


def compare_and_connect_passages(
    claim_a: dict[str, Any],
    claim_b: dict[str, Any],
    doc_a: dict[str, Any],
    doc_b: dict[str, Any],
    relation_type: str,
    student_analysis: str | None,
    section_title: str,
    intensity: int = 35,
    client: LLMClient | None = None,
) -> dict[str, Any]:
    """Compare two verified passages side by side, help the student analyze their relationship, and generate either a Socratic scaffold or a connected paragraph."""
    ref_a = format_author_ref(doc_a, claim_a.get("page_no", 1))
    ref_b = format_author_ref(doc_b, claim_b.get("page_no", 1))
    role_a = classify_passage_role(
        claim_a.get("statement", ""),
        claim_a.get("quote", ""),
        certainty=claim_a.get("certainty"),
        scope=claim_a.get("scope"),
    )
    role_b = classify_passage_role(
        claim_b.get("statement", ""),
        claim_b.get("quote", ""),
        certainty=claim_b.get("certainty"),
        scope=claim_b.get("scope"),
    )

    concept_a = claim_a.get("concept") or "o primeiro conceito"
    concept_b = claim_b.get("concept") or "o segundo conceito"
    stmt_a = (claim_a.get("statement") or "").strip()
    stmt_b = (claim_b.get("statement") or "").strip()
    quote_a = claim_a.get("quote", "").strip().rstrip(".")
    quote_b = claim_b.get("quote", "").strip().rstrip(".")

    words_a = set(re.findall(r"[a-zà-úç]{5,}", f"{concept_a} {stmt_a} {quote_a}".lower()))
    words_b = set(re.findall(r"[a-zà-úç]{5,}", f"{concept_b} {stmt_b} {quote_b}".lower()))
    shared_terms = sorted(list(words_a & words_b))[:6]

    relation_labels = {
        "corroboracao": "Corroboração / Reforço Empírico (A + B)",
        "contraponto": "Contraponto / Tensão Crítica (A vs. B)",
        "complementaridade": "Complementaridade Teoria → Prática (A → B)",
        "lacuna": "Ponte Inédita / Lacuna do Seu Trabalho (A + B = ? )",
    }
    rel_label = relation_labels.get(relation_type, relation_labels["complementaridade"])

    convergence_point = (
        f"Ambos os trechos dialogam no eixo de {', '.join(shared_terms[:3]) if shared_terms else f'{concept_a.lower()} e {concept_b.lower()}'}, "
        f"permitindo fundamentar “{section_title}” com múltiplas evidências verificadas."
    )
    difference_point = (
        f"Enquanto {ref_a} atua como {role_a['role_label'].lower()} ({stmt_a or concept_a.lower()}), "
        f"{ref_b} traz {role_b['role_label'].lower()} ({stmt_b or concept_b.lower()})."
    )
    guiding_question = (
        f"Para conectar os dois sem fazer 'fichamento solto': por que a evidência de {ref_b} "
        f"{'confirma na prática' if relation_type == 'corroboracao' else 'impõe um limite importante a' if relation_type == 'contraponto' else 'amplia o alcance de'} "
        f"o que foi proposto por {ref_a}?"
    )

    student_note_clean = (student_analysis or "").strip()

    if relation_type == "contraponto":
        scaffold = (
            f"Embora a literatura aponte que “{quote_a}” {ref_a}, é preciso ponderar esse achado à luz de "
            f"{concept_b.lower()}, uma vez que “{quote_b}” {ref_b}. "
            + (
                f"Nessa tensão, {student_note_clean.rstrip('.')}."
                if student_note_clean
                else "[Complete aqui com sua análise: qual dos dois recortes mais se aproxima do seu objeto de pesquisa?]"
            )
        )
    elif relation_type == "corroboracao":
        scaffold = (
            f"A premissa de que “{quote_a}” {ref_a} encontra respaldo em {concept_b.lower()}, "
            f"visto que “{quote_b}” {ref_b}. "
            + (
                f"Assim, {student_note_clean.rstrip('.')}."
                if student_note_clean
                else "[Complete aqui explicando como essa convergência sustenta o objetivo do seu capítulo.]"
            )
        )
    else:
        scaffold = (
            f"Para articular {concept_a.lower()} e {concept_b.lower()} em {section_title}, "
            f"parte-se de que “{quote_a}” {ref_a} para compreender por que “{quote_b}” {ref_b}. "
            + (
                f"Na leitura deste trabalho, {student_note_clean.rstrip('.')}."
                if student_note_clean
                else "[Complete aqui com sua conclusão analítica conectando os dois autores ao seu problema.]"
            )
        )

    synthesis_text = scaffold
    mode_used = "scaffold_socratico"
    llm_used = False
    notice: str | None = None

    if intensity > 55:
        try:
            orch = run_verified_json(
                client,
                (
                    "Você é o orientador de síntese dialética. Analise os dois trechos fornecidos: aponte a convergência, "
                    "a diferença de papel/recorte, uma pergunta orientadora específica ao aluno e construa UM parágrafo "
                    "comparativo acadêmico que use obrigatoriamente as duas citações literais fornecidas, entre aspas e "
                    "com a referência exatamente como dada, integrando a leitura do aluno sem acrescentar fontes externas."
                ),
                (
                    f"Seção: {section_title}\n"
                    f"Relação: {rel_label}\n"
                    f"Trecho A ({role_a['role_label']} · {concept_a}): afirmação={stmt_a} | citação literal=“{quote_a}” {ref_a}\n"
                    f"Trecho B ({role_b['role_label']} · {concept_b}): afirmação={stmt_b} | citação literal=“{quote_b}” {ref_b}\n"
                    f"Análise crítica do aluno: {student_note_clean or '(não informada)'}\n\n"
                    'Responda em JSON: {"convergence": "...", "difference": "...", "guiding_question": "...", "synthesis": "..."}'
                ),
                _COMPARE_OUTPUT_SCHEMA,
                operation="compare_synthesis",
                text_fields=["synthesis"],
                required_anchors=[ref_a, ref_b],
                min_chars=0,
            )
            res = orch.data
            synthesis_text = str(res["synthesis"]).strip()
            if isinstance(res.get("convergence"), str) and res["convergence"].strip():
                convergence_point = res["convergence"].strip()
            if isinstance(res.get("difference"), str) and res["difference"].strip():
                difference_point = res["difference"].strip()
            if isinstance(res.get("guiding_question"), str) and res["guiding_question"].strip():
                guiding_question = res["guiding_question"].strip()
            mode_used = "sintese_assistida"
            llm_used = True
        except LLMUnavailable:
            notice = (
                "A síntese completa precisa de IA, que está indisponível agora. "
                "Entregamos o esqueleto com as duas citações para você completar."
            )

    return {
        "llm_used": llm_used,
        "notice": notice,
        "relation_type": relation_type,
        "relation_label": rel_label,
        "intensity": intensity,
        "mode_used": mode_used,
        "passage_a": {
            "id": claim_a["id"],
            "citation_ref": ref_a,
            "concept": concept_a,
            "quote": quote_a,
            "role_label": role_a["role_label"],
            "reading_tip": role_a["reading_tip"],
        },
        "passage_b": {
            "id": claim_b["id"],
            "citation_ref": ref_b,
            "concept": concept_b,
            "quote": quote_b,
            "role_label": role_b["role_label"],
            "reading_tip": role_b["reading_tip"],
        },
        "comparison_matrix": {
            "shared_terms": shared_terms,
            "convergence": convergence_point,
            "difference": difference_point,
            "guiding_question": guiding_question,
        },
        "synthesis_text": synthesis_text,
    }


def _is_boilerplate_sentence(text: str) -> bool:
    lower = text.lower()
    if any(m in lower for m in _BOILERPLATE_SENTENCE_MARKERS):
        return True
    letters = [ch for ch in text if ch.isalpha()]
    if letters and sum(1 for ch in letters if ch.isupper()) / len(letters) > 0.48:
        return True
    return False


def dissect_pages_with_llm(
    pages: list[str],
    doc_title: str,
    doc_year: int | None,
    project_title: str,
    client: LLMClient,
    max_pages: int = 20,
) -> dict[str, Any]:
    """Read substantive pages with the configured LLM, verify every quote deterministically, and build a cohesive reading guide."""
    indices = select_substantive_page_indices(pages, max_pages=max_pages)
    sampled_pages = [pages[i] for i in indices]
    extracted = extract_claims(sampled_pages, doc_title, doc_year, client, pages_per_chunk=10)

    accepted_dicts: list[dict[str, Any]] = []
    seen_quotes: set[str] = set()
    for vc in extracted["accepted"]:
        q_norm = " ".join(vc.quote.split()).casefold()
        if q_norm in seen_quotes:
            continue
        sampled_page_no = vc.page_verified or vc.page or 1
        real_page_idx = indices[min(max(0, sampled_page_no - 1), len(indices) - 1)]
        real_v = verify_quote(vc.quote, pages, expected_page=real_page_idx + 1)
        if not real_v.found:
            continue
        seen_quotes.add(q_norm)
        item = vc.model_dump(mode="json")
        item["page_verified"] = real_v.page or (real_page_idx + 1)
        item["char_start"] = real_v.start
        item["char_end"] = real_v.end
        item["verify_method"] = real_v.method
        item["quote_verified"] = True
        accepted_dicts.append(item)

    model_name = getattr(client, "last_model_used", None) or getattr(client, "model", None) or "llm"
    summary_dict: dict[str, Any] | None = None
    if accepted_dicts:
        claims_digest = "\n".join(
            f"- [{c['concept']}] (p. {c['page_verified']}, certeza={c.get('certainty')}): {c['statement']} | Trecho: “{c['quote'][:200]}”"
            for c in accepted_dicts[:18]
        )
        sample_excerpt = "\n\n".join(
            f"[Página {idx + 1}]\n{pages[idx][:1200]}" for idx in indices[:4]
        )
        try:
            orch = run_verified_json(
                client,
                (
                    "Você é um orientador acadêmico rigoroso. A partir APENAS dos trechos e excertos fornecidos da obra, "
                    "elabore uma síntese analítica coesa em português brasileiro e 3 perguntas socráticas específicas desta obra "
                    "que ajudem o aluno a relacioná-la ao seu projeto. Não invente autores, dados ou afirmações fora do texto.\n\n"
                    "Formato obrigatório da resposta (JSON único, objeto com exatamente estas 4 chaves):\n"
                    '{"overview": "parágrafo de 4 a 6 frases sintetizando problema, método e conclusões da obra", '
                    '"core_thesis": "1 a 2 frases com a tese ou contribuição central", '
                    '"key_axes": ["eixo temático 1", "eixo 2", "eixo 3"], '
                    '"study_questions": ["1. pergunta específica...", "2. pergunta...", "3. pergunta..."]}'
                ),
                (
                    f"Projeto do aluno: {project_title}\n"
                    f"Obra lida: {doc_title} ({doc_year or 's.d.'})\n\n"
                    f"Afirmações verificadas extraídas da obra:\n{claims_digest}\n\n"
                    f"Excertos representativos:\n{sample_excerpt}"
                ),
                _READING_GUIDE_SCHEMA,
                operation="reading_guide",
                temperature=0.1,
                text_fields=["overview", "core_thesis"],
                min_chars=40,
            )
            guide = orch.data
            guide_model = orch.model_used or model_name
            summary_dict = {
                "overview": str(guide.get("overview") or "").strip(),
                "core_thesis": str(guide.get("core_thesis") or "").strip(),
                "key_axes": [str(x).strip() for x in (guide.get("key_axes") or []) if str(x).strip()][:5],
                "study_questions": [str(q).strip() for q in (guide.get("study_questions") or []) if str(q).strip()][:3],
                "sections": [],
                "model": guide_model,
                "prompt_version": "reading_guide_v1",
                "ai_generated": True,
            }
        except LLMUnavailable:
            summary_dict = None

    return {
        "claims": accepted_dicts,
        "errors": extracted["errors"],
        "n_chunks": extracted["n_chunks"],
        "prompt_version": extracted["prompt_version"],
        "model": model_name,
        "summary": summary_dict,
    }


def extract_verified_passages_deterministic(
    pages: list[str],
    doc_title: str,
) -> list[dict[str, Any]]:
    """Deterministic fallback extractor when no external LLM API key is configured.
    Every extracted sentence is strictly verified against `pages` via `verify_quote` (Rule 1)."""
    candidates: list[dict[str, Any]] = []
    seen_quotes: set[str] = set()
    indices = select_substantive_page_indices(pages, max_pages=len(pages))

    for page_idx in indices:
        page_text = pages[page_idx]
        raw_sentences = re.split(r"(?<=[.!?])\s+|\n{2,}", page_text.strip())
        for sent in raw_sentences:
            clean = re.sub(r"\s+", " ", sent).strip()
            if len(clean) < 35 or len(clean) > 320:
                continue
            if _is_boilerplate_sentence(clean):
                continue
            if clean.lower() in seen_quotes:
                continue
            r = verify_quote(clean, pages, expected_page=page_idx + 1)
            if not r.found:
                continue

            words = [
                w
                for w in re.findall(r"[A-Za-zÀ-ÿçÇ]{5,}", clean)
                if w.lower()
                not in {
                    "sobre",
                    "entre",
                    "quando",
                    "como",
                    "para",
                    "pelos",
                    "pelas",
                    "deste",
                    "desta",
                    "nesse",
                    "nessa",
                    "segundo",
                    "estudo",
                    "artigo",
                    "texto",
                    "resultados",
                    "entretanto",
                    "todavia",
                    "contudo",
                }
            ]
            concept_label = (
                " ".join(words[:2]).capitalize()
                if len(words) >= 2
                else (doc_title.split(" ")[0].capitalize() or "Conceito central")
            )
            seen_quotes.add(clean.lower())
            candidates.append(
                {
                    "concept": concept_label,
                    "statement": clean,
                    "quote": clean,
                    "page_verified": r.page or (page_idx + 1),
                    "char_start": r.start,
                    "char_end": r.end,
                    "verify_method": r.method,
                    "quote_verified": True,
                    "certainty": "sugere",
                    "scope": {},
                }
            )
            if len(candidates) >= 15:
                return candidates

    return candidates

