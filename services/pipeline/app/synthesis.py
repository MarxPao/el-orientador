"""Motor de Síntese Rápida & Mídia Orientada à Banca (Onda 3).

Três pilares fundamentados nas regras do AGENTS.md e no PRD estratégico:
1. `generate_source_xray`: Raio-X estruturado em 5 blocos (Pergunta & Recorte, Método & Amostra,
   Achado Principal, Limitações Declaradas e Diálogo com a Biblioteca), com toda citação
   conferida deterministicamente por `verify_quotes.py` e respeitando `ai_blocked` (Regra 6 / GP4).
2. `generate_audio_brief`: Roteiro "Banca em 4 Minutos" (Orientador × Examinador Estrito/Construtivo)
   ancorado exclusivamente nos claims verificados, divergências (`edges`) e lacunas reais do projeto.
3. `build_synthesis_plate`: Pranchas de Síntese vetoriais (4 moldes) com trava **IG1**
   (nenhuma prancha sem evidência verificada) e rodapé normativo ABNT/APA determinístico.
"""
from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any

from .bibliography import family_name
from .pipeline.verify_quotes import MIN_QUOTE_CHARS, verify_quote
from .repo import Repo
from .web_scanner import (
    PdfContentProvider,
    WebScannerBridge,
    WebSourceContentProvider,
    clean_page_text,
    find_running_lines,
    page_label_of,
)

PLATE_KINDS = (
    "controversy_matrix",
    "concept_timeline",
    "method_pipeline",
    "evidence_gap_map",
)


class InsufficientEvidenceError(ValueError):
    """Levantada pela trava IG1 quando não há evidências verificadas para gerar a prancha."""


# ── Helpers comuns (formatação, texto, certeza) ───────────────────────────────


def _author_label(doc: dict[str, Any], style: str = "abnt") -> str:
    authors = [str(a).strip() for a in (doc.get("authors") or []) if str(a).strip()]
    if not authors:
        title = str(doc.get("title") or "Fonte").strip()
        short = title[:24].upper() if style == "abnt" else title[:24]
        return short
    raw = authors[0]
    fam = raw.split(",", 1)[0].strip() if "," in raw else (family_name(raw) or raw)
    suffix = " et al." if len(authors) > 1 else ""
    return f"{fam.upper()}{suffix}" if style == "abnt" else f"{fam}{suffix}"


def _format_inline_citation(doc: dict[str, Any], pages: list[int], style: str = "abnt") -> str:
    author = _author_label(doc, style)
    year = str(doc.get("year") or "s.d.")
    unique_pages = sorted({int(p) for p in pages if p is not None and int(p) > 0})
    if unique_pages:
        p_txt = ", p. " + ", ".join(str(p) for p in unique_pages[:4])
    else:
        p_txt = ""
    return f"{author} ({year}{p_txt})"


def _build_citation_footer(
    doc_pages: dict[str, tuple[dict[str, Any], set[int]]],
    style: str = "abnt",
) -> str:
    entries: list[str] = []
    for doc, pages in doc_pages.values():
        entries.append(_format_inline_citation(doc, sorted(pages), style))
    entries = sorted(dict.fromkeys(entries))
    joined = "; ".join(entries) if entries else "dados verificados do projeto"
    if style == "apa":
        return f"Nota. Elaborado pelo autor a partir de {joined}."
    return f"Fonte: Elaborado pelo autor com base em {joined}."


def _plain_text(content: Any) -> str:
    if isinstance(content, str):
        return content.strip()
    if not isinstance(content, dict):
        return ""
    if content.get("type") == "text":
        return str(content.get("text", ""))
    parts = [_plain_text(ch) for ch in (content.get("content") or [])]
    return " ".join(p for p in parts if p)


def _calibrate_certainty(text: str) -> str:
    low = (text or "").lower()
    if re.search(
        r"\b(hipótese|sugere|indica|parece|aponta para|pode estar|tentativ|speculat|suggest|may |might |could )\b",
        low,
    ):
        return "sugere" if re.search(r"(sugere|indica|suggest|may )", low) else "especula"
    if re.search(
        r"\b(demonstra|comprova|observou-se|observamos|encontrou-se|evidencia|results show|demonstrate|statistically significant|p\s*[<≤=]\s*0[.,]0)\b",
        low,
    ):
        return "demonstra"
    return "sugere"


# ── Pilar 1: Raio-X Estruturado em 15s ────────────────────────────────────────

_XRAY_BLOCK_RULES: list[tuple[str, str, re.Pattern[str], str]] = [
    (
        "question_scope",
        "1. Pergunta & Recorte",
        re.compile(
            r"\b(objetivo|investiga|analisa|propõe|pergunta|questão|recorte|escopo|finalidade|"
            r"aims? to|this study|we investigate|research question|objective|scope)\b",
            re.IGNORECASE,
        ),
        "Nenhum trecho explícito sobre objetivo ou recorte foi identificado automaticamente; confira a introdução da fonte.",
    ),
    (
        "method_sample",
        "2. Método & Amostra",
        re.compile(
            r"\b(método|metodologia|amostra|entrevista|questionário|corpora|corpus|participantes|experimento|"
            r"regressão|qualitativ|quantitativ|etnograf|estudo de caso|method|sample|participants|survey|dataset)\b",
            re.IGNORECASE,
        ),
        "Nenhum detalhe metodológico ou amostral explícito foi localizado nas páginas indexadas.",
    ),
    (
        "main_finding",
        "3. Achado Principal",
        re.compile(
            r"\b(resultado|achado|evidência|demonstra|sugere|indica|conclui|revela|aument|reduz|"
            r"significativ|finding|result|demonstrat|suggest|showed|conclude|correlat)\b",
            re.IGNORECASE,
        ),
        "Nenhum achado empírico ou proposição conclusiva destacada foi extraída automaticamente.",
    ),
    (
        "limitations",
        "4. Limitações Declaradas",
        re.compile(
            r"\b(limitaç|restriç|viés|vieses|ressalva|cautela|apesar de|futuros estudos|"
            r"não permite generaliz|amostra reduzida|limitation|bias|caveat|future work|shortcoming)\b",
            re.IGNORECASE,
        ),
        "Os autores não explicitaram limitações com marcadores diretos nas páginas disponíveis (atenção redobrada para a banca).",
    ),
]


def _candidate_sentences(cleaned_pages: list[tuple[int, str]]) -> list[tuple[int, str]]:
    out: list[tuple[int, str]] = []
    for printed_page, text in cleaned_pages:
        raw_sents = re.split(r"(?<=[.!?])\s+|\n+", text)
        for sent in raw_sents:
            s = re.sub(r"\s+", " ", sent).strip()
            if len(s) >= max(MIN_QUOTE_CHARS + 5, 30):
                out.append((printed_page, s[:360]))
    return out


def generate_source_xray(
    repo: Repo,
    bridge: WebScannerBridge,
    project_id: str,
    *,
    document_id: str | None = None,
    web_source_id: str | None = None,
    client: Any = None,
) -> dict[str, Any]:
    """Gera Raio-X estruturado em 5 blocos com verificação determinística por código."""
    del client  # Modo determinístico verificado; futuras extensões LLM respeitam ai_blocked.

    pages: list[dict[str, Any]] = []
    ai_blocked = False
    source_kind = "pdf"
    source_id = ""
    doc_record: dict[str, Any] | None = None
    ws_record: dict[str, Any] | None = None

    if web_source_id:
        ws_record = repo.get_web_source(project_id, web_source_id)
        if not ws_record:
            raise LookupError("Fonte web não encontrada.")
        source_kind = "web_source"
        source_id = ws_record["id"]
        ai_blocked = bool(ws_record.get("ai_blocked", False))
        if ws_record.get("document_id"):
            doc_record = repo.get_document(ws_record["document_id"])
        pages = bridge.get_cached_pages(ws_record["id"])
        if not pages and ws_record.get("page_index") and bridge.is_extension_online():
            pages = WebSourceContentProvider(bridge, ws_record).read_pages(
                ws_record["page_index"][:16],
                for_ai=False,
            )
    elif document_id:
        doc_record = repo.get_document(document_id)
        if not doc_record or doc_record.get("project_id") != project_id:
            raise LookupError("Documento não encontrado.")
        source_kind = "pdf"
        source_id = doc_record["id"]
        pages = PdfContentProvider(repo, doc_record["id"]).read_pages()
    else:
        raise ValueError("Informe document_id ou web_source_id.")

    meta_src = doc_record or ws_record or {}
    claims = repo.list_claims(doc_record["id"]) if doc_record else []
    verified_claims = [c for c in claims if c.get("quote_verified")]

    if not pages and not verified_claims:
        return {
            "status": "unavailable",
            "mode": "deterministic",
            "source_kind": source_kind,
            "source_id": source_id,
            "title": meta_src.get("title") or "Fonte sem título",
            "authors": list(meta_src.get("authors") or []),
            "year": meta_src.get("year"),
            "ai_blocked": ai_blocked,
            "unavailable_reason": (
                "Esta referência ainda não possui texto extraído ou páginas em RAM. "
                "Anexe o PDF ou abra as páginas pelo Scanner Web no Chrome para gerar o Raio-X."
            ),
            "blocks": [],
            "dialogue": [],
            "generated_at": datetime.now(timezone.utc).isoformat(),
        }

    ordered_pages = sorted(pages, key=lambda p: int(p.get("i", 0)))
    running = find_running_lines([str(p.get("text", "")) for p in ordered_pages]) if ordered_pages else set()
    cleaned_pairs = [
        (page_label_of(pg), clean_page_text(str(pg.get("text", "")), running))
        for pg in ordered_pages
    ]
    cleaned_texts = [txt for _, txt in cleaned_pairs]
    candidates = _candidate_sentences(cleaned_pairs)

    blocks_by_key: dict[str, dict[str, Any]] = {}
    used_quotes: set[str] = set()

    def _verify_and_record(sent: str, pno: int) -> dict[str, Any] | None:
        expected_idx = next(
            (pos for pos, (lbl, _) in enumerate(cleaned_pairs, start=1) if lbl == pno),
            None,
        )
        ver = verify_quote(sent, cleaned_texts, expected_page=expected_idx) if cleaned_texts else None
        if not ver or not ver.found or ver.page is None:
            return None
        real_page = cleaned_pairs[ver.page - 1][0]
        matched_raw = cleaned_texts[ver.page - 1][ver.start : ver.end] if ver.start is not None else sent
        used_quotes.add(sent)
        return {
            "quote": matched_raw,
            "page_no": real_page,
            "verify_method": ver.method,
            "certainty": _calibrate_certainty(matched_raw),
            "claim_id": None,
        }

    # Passagem 1: atribui 1 evidência prioritária por bloco, começando dos mais específicos
    # (limitações/método antes de objetivo/achado) para evitar roubo de sentenças mistas.
    priority_order = [3, 1, 2, 0]
    evidences_by_key: dict[str, list[dict[str, Any]]] = {k: [] for k, _, _, _ in _XRAY_BLOCK_RULES}

    if verified_claims:
        for cl in verified_claims[:2]:
            q = str(cl.get("quote") or "").strip()
            if len(q) >= MIN_QUOTE_CHARS:
                evidences_by_key["main_finding"].append(
                    {
                        "quote": q,
                        "page_no": int(cl.get("page_no") or 1),
                        "verify_method": cl.get("verify_method") or "exact",
                        "certainty": cl.get("certainty") or _calibrate_certainty(q),
                        "claim_id": cl.get("id"),
                    }
                )
                used_quotes.add(q)

    for rule_idx in priority_order:
        key, _label, pattern, _fallback = _XRAY_BLOCK_RULES[rule_idx]
        if evidences_by_key[key]:
            continue
        for pno, sent in candidates:
            if sent in used_quotes or not pattern.search(sent):
                continue
            ev = _verify_and_record(sent, pno)
            if ev:
                evidences_by_key[key].append(ev)
                break

    # Passagem 2: preenche até 2 evidências por bloco com sentenças restantes
    for key, label, pattern, fallback_msg in _XRAY_BLOCK_RULES:
        evidences = evidences_by_key[key]
        for pno, sent in candidates:
            if len(evidences) >= 2:
                break
            if sent in used_quotes or not pattern.search(sent):
                continue
            ev = _verify_and_record(sent, pno)
            if ev:
                evidences.append(ev)

        if key == "main_finding" and not evidences and candidates:
            for pno, sent in candidates[:2]:
                ev = _verify_and_record(sent, pno)
                if ev:
                    evidences.append(ev)
                    break

        if evidences:
            primary = evidences[0]
            summary = primary["quote"]
            certainty = primary["certainty"]
        else:
            summary = fallback_msg
            certainty = "indisponivel"

        blocks_by_key[key] = {
            "key": key,
            "label": label,
            "summary": summary,
            "certainty": certainty,
            "evidences": evidences,
        }

    blocks: list[dict[str, Any]] = [blocks_by_key[k] for k, _, _, _ in _XRAY_BLOCK_RULES]

    # Bloco 5: Diálogo com a biblioteca do projeto (via conceitos & arestas)
    dialogue: list[dict[str, Any]] = []
    if doc_record:
        my_concepts = {c["concept_id"] for c in verified_claims if c.get("concept_id")}
        all_claims = repo.list_project_claims(project_id)
        all_docs = {d["id"]: d for d in repo.list_documents(project_id)}
        concept_labels = {c["id"]: c["label"] for c in repo.list_concepts(project_id)}
        claims_by_concept: dict[str, list[dict[str, Any]]] = {}
        for cl in all_claims:
            if cl.get("document_id") != doc_record["id"] and cl.get("concept_id"):
                claims_by_concept.setdefault(cl["concept_id"], []).append(cl)

        for edge in repo.list_edges(project_id):
            sc, tc = edge.get("source_concept"), edge.get("target_concept")
            if sc not in my_concepts and tc not in my_concepts:
                continue
            other_cid = tc if sc in my_concepts else sc
            other_claims = claims_by_concept.get(other_cid, [])
            other_doc = all_docs.get(other_claims[0]["document_id"]) if other_claims else None
            dialogue.append(
                {
                    "relation": edge.get("relation"),
                    "status": edge.get("status"),
                    "concept_a": concept_labels.get(sc, "Conceito A"),
                    "concept_b": concept_labels.get(tc, "Conceito B"),
                    "other_document_title": other_doc.get("title") if other_doc else None,
                    "other_document_year": other_doc.get("year") if other_doc else None,
                }
            )

    dialogue_summary = (
        f"Encontradas {len(dialogue)} relação(ões) mapeada(s) entre conceitos desta fonte e outros textos da biblioteca."
        if dialogue
        else "Nenhuma ligação mapeada entre conceitos desta fonte e outras referências do projeto ainda."
    )
    blocks.append(
        {
            "key": "library_dialogue",
            "label": "5. Diálogo com sua Biblioteca",
            "summary": dialogue_summary,
            "certainty": "demonstra" if dialogue else "indisponivel",
            "evidences": [],
        }
    )

    return {
        "status": "ready",
        "mode": "deterministic",
        "source_kind": source_kind,
        "source_id": source_id,
        "title": meta_src.get("title") or "Fonte sem título",
        "authors": list(meta_src.get("authors") or []),
        "year": meta_src.get("year"),
        "ai_blocked": ai_blocked,
        "unavailable_reason": None,
        "blocks": blocks,
        "dialogue": dialogue,
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }


# ── Pilar 2: Áudio Crítico de Bolso ("Banca em 4 Minutos") ────────────────────


def _est_seconds(text: str) -> int:
    words = len(text.split())
    return max(8, round((words / 145.0) * 60))


def generate_audio_brief(
    repo: Repo,
    project_id: str,
    *,
    focus: str = "geral",
    style: str = "estrito",
    client: Any = None,
) -> dict[str, Any]:
    """Gera o roteiro estruturado Orientador × Examinador 100% ancorado em evidências reais."""
    del client

    project = repo.get_project_by_id(project_id) or {}
    docs = {d["id"]: d for d in repo.list_documents(project_id)}
    claims = [c for c in repo.list_project_claims(project_id) if c.get("quote_verified")]
    edges = repo.list_edges(project_id)
    gaps = [g for g in repo.list_gaps(project_id) if g.get("status") != "resolved"]
    sections = repo.list_sections(project_id)
    concepts = {c["id"]: c["label"] for c in repo.list_concepts(project_id)}

    examiner_label = (
        "Examinador Metodológico (Estrito)"
        if style == "estrito"
        else "Examinador Temático (Construtivo)"
    )

    if not claims:
        empty_turns = [
            {
                "turn_no": 1,
                "speaker": "orientador",
                "speaker_label": "Orientador",
                "heading": "Diagnóstico de Prontidão",
                "text": (
                    f"No projeto '{project.get('title') or 'Atual'}', ainda não existem alegações verificadas por código. "
                    "Antes de iniciar a simulação de arguição em áudio, envie seus PDFs ou use o Scanner Web para "
                    "registrar trechos citáveis com página confirmada."
                ),
                "duration_sec_est": 20,
                "citations": [],
            },
            {
                "turn_no": 2,
                "speaker": "examinador",
                "speaker_label": examiner_label,
                "heading": "Critério Mínimo de Banca",
                "text": (
                    "Sem evidências ancoradas em página e grau de certeza calibrado, qualquer pergunta de banca seria "
                    "genérica. Complete ao menos 3 fichamentos verificados na aba Referências ou Mapa para liberar a arguição completa."
                ),
                "duration_sec_est": 18,
                "citations": [],
            },
        ]
        md = _render_audio_markdown(project.get("title") or "Projeto", focus, empty_turns)
        return {
            "status": "needs_evidence",
            "focus": focus,
            "style": style,
            "grounded_claims_count": 0,
            "total_duration_sec_est": sum(t["duration_sec_est"] for t in empty_turns),
            "turns": empty_turns,
            "markdown_script": md,
            "generated_at": datetime.now(timezone.utc).isoformat(),
        }

    def _claim_ref(cl: dict[str, Any]) -> dict[str, Any]:
        doc = docs.get(cl.get("document_id")) or {}
        authors = doc.get("authors") or ["Autor"]
        return {
            "claim_id": cl["id"],
            "document_title": doc.get("title") or "Fonte",
            "author": authors[0],
            "year": doc.get("year"),
            "page_no": int(cl.get("page_no") or 1),
            "quote": cl.get("quote") or "",
            "certainty": cl.get("certainty") or "sugere",
        }

    tension_edges = [
        e for e in edges if e.get("relation") in ("contrasta", "critica")
    ] or edges
    lead_claim = claims[0]
    lead_ref = _claim_ref(lead_claim)
    second_claim = claims[1] if len(claims) > 1 else claims[0]
    second_ref = _claim_ref(second_claim)

    non_empty_sections = [s for s in sections if _plain_text(s.get("content"))]
    research_problem = project.get("research_problem") or "o recorte principal da pesquisa"

    turns_raw: list[dict[str, Any]] = [
        {
            "speaker": "orientador",
            "speaker_label": "Orientador",
            "heading": "Abertura — Recorte & Ponto de Partida",
            "text": (
                f"Briefing de defesa para '{project.get('title') or 'seu projeto'}'. "
                f"Você trabalha atualmente com {len(docs)} referência(s) e {len(claims)} evidência(s) verificada(s) sobre "
                f"{research_problem}. Como âncora inicial, {lead_ref['author']} ({lead_ref['year'] or 's.d.'}, p. {lead_ref['page_no']}) "
                f"sustenta no grau '{lead_ref['certainty']}' que: {lead_claim.get('statement')}."
            ),
            "citations": [lead_ref],
        },
        {
            "speaker": "examinador",
            "speaker_label": examiner_label,
            "heading": "Cobrança 1 — Calibragem de Certeza e Limite",
            "text": (
                f"Candidato, você mobiliza {lead_ref['author']} (p. {lead_ref['page_no']}), cuja evidência está marcada como "
                f"'{lead_ref['certainty']}'. No seu manuscrito, você evita extrapolar esse trecho para uma conclusão causal "
                "que o estudo original não autoriza?"
            ),
            "citations": [lead_ref],
        },
        {
            "speaker": "orientador",
            "speaker_label": "Orientador",
            "heading": "Orientação de Resposta — Contraponto na Literatura",
            "text": (
                f"Na réplica, amarre o argumento à segunda fonte verificada: {second_ref['author']} "
                f"({second_ref['year'] or 's.d.'}, p. {second_ref['page_no']}) registra que {second_claim.get('statement')}. "
                + (
                    f"Além disso, seu mapa registra {len(tension_edges)} ligação(ões) de contraste/extensão entre "
                    f"'{concepts.get(tension_edges[0].get('source_concept'), 'conceito A')}' e "
                    f"'{concepts.get(tension_edges[0].get('target_concept'), 'conceito B')}' — mostre que conhece a divergência."
                    if tension_edges
                    else "Diferencie explicitamente escopo teórico de alcance empírico."
                )
            ),
            "citations": [second_ref],
        },
        {
            "speaker": "examinador",
            "speaker_label": examiner_label,
            "heading": (
                "Cobrança 2 — Desenho Metodológico"
                if focus == "metodologia"
                else "Cobrança 2 — Tensão entre Fontes e Lacunas"
            ),
            "text": (
                (
                    f"Seu mapa aponta uma lacuna aberta envolvendo '{concepts.get(gaps[0].get('concept_a'), 'conceitos do projeto')}' e "
                    f"'{concepts.get(gaps[0].get('concept_b'), 'dimensão empírica')}'. "
                    if gaps
                    else "Falta demonstrar quais autores do seu referencial divergem quanto ao mecanismo central. "
                )
                + "Por que o seu desenho atual responde a essa brecha sem ampliar demais o objeto?"
            ),
            "citations": [lead_ref, second_ref] if second_ref["claim_id"] != lead_ref["claim_id"] else [lead_ref],
        },
        {
            "speaker": "orientador",
            "speaker_label": "Orientador",
            "heading": "Checklist do Manuscrito Antes da Arguição",
            "text": (
                f"Você possui {len(non_empty_sections)} seção(ões) redigida(s) de um total de {len(sections)} na estrutura. "
                + (
                    "Antes da banca real, revise se cada citação direta citada na fala coincide literalmente com a página "
                    "anotada e reduza termos absolutos onde a fonte apenas sugere."
                )
            ),
            "citations": [],
        },
        {
            "speaker": "examinador",
            "speaker_label": examiner_label,
            "heading": "Síntese Final para Fixar em Voz Alta",
            "text": (
                "Resuma em até sessenta segundos: qual é a tese defensável hoje apenas com as "
                f"{len(claims)} evidência(s) verificada(s) do projeto, qual é o limite metodológico assumido e qual o próximo fichamento prioritário?"
            ),
            "citations": [],
        },
    ]

    turns: list[dict[str, Any]] = []
    for idx, t in enumerate(turns_raw, start=1):
        turns.append(
            {
                "turn_no": idx,
                "speaker": t["speaker"],
                "speaker_label": t["speaker_label"],
                "heading": t["heading"],
                "text": t["text"],
                "duration_sec_est": _est_seconds(t["text"]),
                "citations": t["citations"],
            }
        )

    title = project.get("title") or "Projeto Acadêmico"
    return {
        "status": "ready",
        "focus": focus,
        "style": style,
        "grounded_claims_count": len(claims),
        "total_duration_sec_est": sum(t["duration_sec_est"] for t in turns),
        "turns": turns,
        "markdown_script": _render_audio_markdown(title, focus, turns),
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }


def _render_audio_markdown(title: str, focus: str, turns: list[dict[str, Any]]) -> str:
    lines = [
        f"# Banca em 4 Minutos — {title}",
        f"Foco: `{focus}` | Gerado em {datetime.now(timezone.utc).strftime('%d/%m/%Y %H:%M UTC')}",
        "",
    ]
    for t in turns:
        lines.append(f"## Turno {t['turn_no']} · {t['speaker_label']} — {t['heading']}")
        lines.append(t["text"])
        if t.get("citations"):
            lines.append("")
            lines.append("**Fontes verificadas:**")
            for c in t["citations"]:
                lines.append(
                    f"- {c['author']} ({c.get('year') or 's.d.'}, p. {c['page_no']}, {c['certainty']}): “{c['quote']}”"
                )
        lines.append("")
    return "\n".join(lines)


# ── Pilar 3: Pranchas de Síntese Vetoriais (Regra IG1) ────────────────────────


def _claim_card(cl: dict[str, Any], docs: dict[str, dict[str, Any]], style: str) -> dict[str, Any]:
    doc = docs.get(cl.get("document_id")) or {}
    return {
        "claim_id": cl["id"],
        "document_id": cl.get("document_id"),
        "author": _author_label(doc, style),
        "year": doc.get("year"),
        "page_no": int(cl.get("page_no") or 1),
        "certainty": cl.get("certainty") or "sugere",
        "statement": str(cl.get("statement") or cl.get("quote") or "")[:180],
        "quote": str(cl.get("quote") or "")[:240],
        "citation": _format_inline_citation(doc, [int(cl.get("page_no") or 1)], style),
    }


def build_synthesis_plate(
    repo: Repo,
    project_id: str,
    *,
    kind: str,
    title: str | None = None,
    concept_id: str | None = None,
    citation_style: str | None = None,
) -> dict[str, Any]:
    """Constrói spec JSON determinístico para um dos 4 moldes SVG respeitando a trava IG1."""
    if kind not in PLATE_KINDS:
        raise ValueError(f"Molde inválido: {kind}")

    project = repo.get_project_by_id(project_id) or {}
    style = (citation_style or project.get("citation_style") or "abnt").lower()
    if style not in ("abnt", "apa"):
        style = "abnt"

    docs = {d["id"]: d for d in repo.list_documents(project_id)}
    claims = [c for c in repo.list_project_claims(project_id) if c.get("quote_verified")]
    concepts = repo.list_concepts(project_id)
    concept_map = {c["id"]: c for c in concepts}
    edges = repo.list_edges(project_id)
    gaps = repo.list_gaps(project_id)

    doc_pages_used: dict[str, tuple[dict[str, Any], set[int]]] = {}
    used_claim_ids: list[str] = []

    def _track_claim(cl: dict[str, Any]) -> None:
        cid = cl.get("id")
        if cid and cid not in used_claim_ids:
            used_claim_ids.append(cid)
        doc_id = cl.get("document_id")
        if doc_id and doc_id in docs:
            entry = doc_pages_used.setdefault(doc_id, (docs[doc_id], set()))
            entry[1].add(int(cl.get("page_no") or 1))

    if kind == "controversy_matrix":
        if not claims:
            raise InsufficientEvidenceError(
                "Regra IG1: registre ao menos uma alegação com citação verificada antes de gerar um Quadro de Tensão Teórica."
            )
        target_cid = concept_id if (concept_id and concept_id in concept_map) else None
        if not target_cid:
            # Escolhe conceito com mais claims verificados
            counts: dict[str, int] = {}
            for cl in claims:
                if cl.get("concept_id"):
                    counts[cl["concept_id"]] = counts.get(cl["concept_id"], 0) + 1
            target_cid = max(counts, key=counts.get) if counts else claims[0].get("concept_id")

        target_label = (concept_map.get(target_cid) or {}).get("label") or claims[0].get("concept") or "Conceito central"
        related_claims = [c for c in claims if c.get("concept_id") == target_cid] or claims

        # Descobre relações envolvendo target_cid e separa em apoio vs contraste/crítica
        contra_cids = {
            e["target_concept"] if e["source_concept"] == target_cid else e["source_concept"]
            for e in edges
            if e.get("relation") in ("contrasta", "critica")
            and (e.get("source_concept") == target_cid or e.get("target_concept") == target_cid)
        }
        support_cids = {
            e["target_concept"] if e["source_concept"] == target_cid else e["source_concept"]
            for e in edges
            if e.get("relation") in ("apoia", "estende", "aplica")
            and (e.get("source_concept") == target_cid or e.get("target_concept") == target_cid)
        }

        left_items: list[dict[str, Any]] = []
        right_items: list[dict[str, Any]] = []
        for cl in related_claims[:4]:
            _track_claim(cl)
            left_items.append(_claim_card(cl, docs, style))
        for cl in claims:
            cid = cl.get("concept_id")
            if cid in contra_cids and len(right_items) < 4:
                _track_claim(cl)
                right_items.append(_claim_card(cl, docs, style))
        for cl in claims:
            cid = cl.get("concept_id")
            if cid in support_cids and len(left_items) < 4 and cl["id"] not in used_claim_ids:
                _track_claim(cl)
                left_items.append(_claim_card(cl, docs, style))
        if not right_items and len(claims) > 1:
            for cl in claims:
                if cl["id"] not in {x["claim_id"] for x in left_items} and len(right_items) < 3:
                    _track_claim(cl)
                    right_items.append(_claim_card(cl, docs, style))

        plate_title = title or f"Quadro de Tensão Teórica: {target_label}"
        spec = {
            "central_concept": target_label,
            "columns": [
                {"key": "convergencias", "label": "Fundamentação & Apoios", "items": left_items},
                {"key": "divergencias", "label": "Contrastes, Limites & Contrapontos", "items": right_items},
            ],
        }

    elif kind == "concept_timeline":
        filtered = [c for c in claims if not concept_id or c.get("concept_id") == concept_id] or claims
        if not filtered:
            raise InsufficientEvidenceError(
                "Regra IG1: nenhuma evidência verificada disponível para montar a Linha do Tempo Conceitual."
            )
        ranked = sorted(
            filtered,
            key=lambda cl: (docs.get(cl.get("document_id"), {}).get("year") or 9999, cl.get("page_no") or 1),
        )[:6]
        milestones: list[dict[str, Any]] = []
        for cl in ranked:
            _track_claim(cl)
            card = _claim_card(cl, docs, style)
            milestones.append(
                {
                    **card,
                    "concept_label": (concept_map.get(cl.get("concept_id")) or {}).get("label") or cl.get("concept") or "Conceito",
                }
            )
        plate_title = title or "Linha do Tempo Conceitual (Evidências Verificadas)"
        spec = {"milestones": milestones}

    elif kind == "method_pipeline":
        branches = repo.list_branches(project_id) if hasattr(repo, "list_branches") else []
        method_branches = [b for b in branches if b.get("kind") == "method"]
        contract_steps: list[dict[str, Any]] = []
        if hasattr(repo, "list_contracts"):
            for ct in repo.list_contracts(project_id):
                for item in repo.list_contract_items(ct["id"]):
                    if item.get("kind") in ("section", "criterion") and item.get("state") in ("confirmed", "edited"):
                        contract_steps.append(
                            {
                                "label": str(item.get("label") or "Etapa do Edital")[:90],
                                "detail": f"Peso {item.get('weight')}" if item.get("weight") else "Requisito confirmado",
                            }
                        )
        if not claims and not method_branches and not contract_steps:
            raise InsufficientEvidenceError(
                "Regra IG1: registre evidências verificadas, ramo metodológico ou itens do Contrato antes de gerar o Fluxograma."
            )
        stages: list[dict[str, Any]] = []
        for idx, cl in enumerate(claims[:4], start=1):
            _track_claim(cl)
            stages.append(
                {
                    "step": idx,
                    "label": (concept_map.get(cl.get("concept_id")) or {}).get("label") or cl.get("concept") or f"Etapa {idx}",
                    **_claim_card(cl, docs, style),
                }
            )
        for mb in method_branches[:2]:
            if len(stages) < 5:
                stages.append(
                    {
                        "step": len(stages) + 1,
                        "label": mb.get("label") or "Ramo Metodológico",
                        "citation": "Árvore de Conceitos (Ramo Método)",
                        "statement": "Eixo metodológico estruturado pelo pesquisador.",
                        "certainty": "demonstra",
                    }
                )
        for cs in contract_steps[:2]:
            if len(stages) < 6:
                stages.append(
                    {
                        "step": len(stages) + 1,
                        "label": cs["label"],
                        "citation": "Contrato do Edital",
                        "statement": cs["detail"],
                        "certainty": "demonstra",
                    }
                )
        plate_title = title or "Fluxograma Metodológico & Critérios"
        spec = {"stages": stages}

    else:  # evidence_gap_map
        search_points = [sp for sp in repo.list_search_points(project_id) if sp.get("status") == "open"]
        if not claims and not gaps and not search_points:
            raise InsufficientEvidenceError(
                "Regra IG1: adicione evidências verificadas ou lacunas identificadas no Mapa antes de gerar o Mapa de Lacunas."
            )
        covered: list[dict[str, Any]] = []
        for cl in claims[:4]:
            _track_claim(cl)
            covered.append(
                {
                    "concept": (concept_map.get(cl.get("concept_id")) or {}).get("label") or cl.get("concept") or "Conceito",
                    **_claim_card(cl, docs, style),
                }
            )
        open_gaps: list[dict[str, Any]] = []
        for g in gaps[:4]:
            ca = (concept_map.get(g.get("concept_a")) or {}).get("label") or "Conceito A"
            cb = (concept_map.get(g.get("concept_b")) or {}).get("label") or "Conceito B"
            open_gaps.append({"pair": f"{ca} × {cb}", "note": g.get("note") or "Relação sem fonte na biblioteca", "status": g.get("status") or "open"})
        for sp in search_points[:3]:
            if len(open_gaps) < 5:
                open_gaps.append({"pair": sp.get("term") or "Termo em aberto", "note": "Ponto de busca em aberto na Árvore", "status": "open"})
        plate_title = title or "Mapa de Estado da Arte & Lacunas"
        spec = {"covered": covered, "open_gaps": open_gaps}

    footer = _build_citation_footer(doc_pages_used, style)
    return {
        "kind": kind,
        "title": plate_title[:240],
        "citation_style": style,
        "spec": spec,
        "source_claim_ids": used_claim_ids,
        "citation_footer": footer,
    }
