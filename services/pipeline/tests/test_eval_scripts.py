"""Tests for scripts/eval_real.py and scripts/eval_compare.py.

Fixtures only: two tiny generated PDFs and a scripted LLM. Nothing here is an evaluation result.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import pytest

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))

import eval_common  # noqa: E402
import eval_compare  # noqa: E402
import eval_real  # noqa: E402

A01_P1 = ("Aprendizagem ativa e uma abordagem em que o estudante participa da construcao do conhecimento em sala. "
          "Os resultados mostram que a aprendizagem ativa aumenta o engajamento dos estudantes do primeiro ano.")
A01_P2 = ("A avaliacao formativa e o acompanhamento continuo que exige aprendizagem ativa do estudante no semestre. "
          "Os dados indicam que a avaliacao formativa reduz a evasao nos cursos noturnos da universidade.")
A02_P1 = ("Formative assessment is the continuous monitoring of learning that requires active learning from students. "
          "The study shows that formative assessment improves retention in evening courses at the university.")

DEFINITIONS = {
    "Aprendizagem ativa": "Aprendizagem ativa e uma abordagem em que o estudante participa da construcao do conhecimento",
    "Avaliacao formativa": "A avaliacao formativa e o acompanhamento continuo que exige aprendizagem ativa do estudante",
    "Formative assessment": "Formative assessment is the continuous monitoring of learning that requires active learning",
}
_PAGE = re.compile(r"\[Página (\d+)\]\n(.*?)(?=\n\n\[Página |\Z)", re.S)


def _pages_in(prompt: str) -> list[tuple[int, str]]:
    return [(int(n), " ".join(t.split())) for n, t in _PAGE.findall(prompt)]


class ScriptedLLM:
    """Answers each prompt type with fixed, predictable output built from the page text it receives."""

    model = "scripted-test-model"

    def complete_json(self, system: str, user: str, schema: dict, temperature: float = 0.1) -> dict:
        props = schema.get("properties", {})
        if "claims" in props:
            pages = _pages_in(user)
            claims = []
            for n, text in pages:  # first sentence of each page, right page
                first = text.split(". ")[0]
                claims.append({"concept": " ".join(first.split()[:2]), "statement": first, "quote": first, "page": n})
            second = pages[0][1].split(". ")[1].rstrip(".")
            claims.append({"concept": "Resultado", "statement": second, "quote": second, "page": 99})  # wrong page
            claims.append({"concept": "Inventado", "statement": "Uma afirmacao que o modelo inventou.",
                           "quote": "Esta frase o modelo inventou e ela nao existe no documento.", "page": 1})
            return {"claims": claims}
        if "concepts" in props:
            found = []
            for n, text in _pages_in(user):
                found += [{"term": t, "quote": q, "page": n} for t, q in DEFINITIONS.items() if q in text]
            found.append({"term": "de que", "quote": DEFINITIONS["Aprendizagem ativa"], "page": 1})  # shape
            found.append({"term": "Conceito falso", "quote": "Conceito falso e algo que nao aparece no texto.",
                          "page": 1})  # quote
            return {"concepts": found}
        if "judgments" in props:
            return {"judgments": [{"id": int(i), "requires": True} for i in re.findall(r"\[(\d+)\] A =", user)]}
        if "relation" in props:
            return {"relation": "apoia", "rationale": "Os dois tratam do mesmo tema.", "confidence": 0.8}
        if "verdict" in props:
            return {"verdict": "implica", "reason": "ok"}
        raise AssertionError("unexpected prompt")


def _pdf(path: Path, pages: list[str]) -> None:
    import pymupdf

    doc = pymupdf.open()
    for text in pages:
        page = doc.new_page()
        page.insert_textbox(pymupdf.Rect(50, 50, 550, 800), text, fontsize=11)
    doc.save(path)
    doc.close()


@pytest.fixture
def pdf_dir(tmp_path: Path) -> Path:
    d = tmp_path / "pdfs"
    d.mkdir()
    _pdf(d / "a01.pdf", [A01_P1, A01_P2])
    _pdf(d / "a02.pdf", [A02_P1])
    return d


@pytest.fixture
def run_dir(pdf_dir: Path, tmp_path: Path) -> Path:
    out = tmp_path / "run"
    eval_real.run_eval(eval_common.load_docs(pdf_dir, ocr=False), ScriptedLLM(), out, provider="test")
    return out


def test_run_eval_measures_the_product_pipeline(pdf_dir, tmp_path, capsys):
    out = tmp_path / "run"
    m = eval_real.run_eval(eval_common.load_docs(pdf_dir, ocr=False), ScriptedLLM(), out, provider="test")
    auto = m["auto"]
    # a01: 2 right pages + 1 wrong page accepted, 1 invented rejected; a02: 1 + 1 accepted, 1 rejected
    assert (auto["claims_proposed"], auto["claims_accepted"]) == (7, 5)
    assert auto["verification_rate"] == {"value": 0.714, "target": ">= 0.85", "pass": False}
    assert auto["page_match_rate"] == 0.6
    assert auto["parse_failure_rate"]["value"] == 0.0
    assert auto["concept_rejections"] == {"shape": 2, "quote": 2}
    assert auto["concept_acceptance_rate"]["value"] == round(3 / 7, 3)
    assert auto["prereq_pairs_sent"] == 1 and auto["prereq_accepted_by_model"] == 1
    assert auto["relations_suggested"] >= 1
    assert m["model"] == "scripted-test-model" and m["llm"]["calls"] > 0 and m["llm"]["failures"] == 0
    assert m["prompt_versions"]["extract_claims.md"].startswith("v")

    for name in ("metrics.json", "claims_all.csv", "claims_review.csv", "concepts_all.csv", "concepts_review.csv",
                 "edges_review.csv", "prereq_review.csv"):
        assert (out / name).exists(), name
    review = eval_common.read_csv(out / "claims_review.csv")
    assert len(review) == 5 and {"sustenta_A", "sustenta_B", "escopo_certeza_ok_A"} <= set(review[0])
    prereq = eval_common.read_csv(out / "prereq_review.csv")
    assert [(p["concept"], p["requires"]) for p in prereq] == [("Avaliacao formativa", "Aprendizagem ativa")]

    printed = capsys.readouterr().out
    assert "construcao do conhecimento" not in printed and "engajamento" not in printed  # Regra 6


def test_score_run_reads_two_reviewers(run_dir):
    rows = eval_common.read_csv(run_dir / "claims_review.csv")
    for i, r in enumerate(rows):
        r.update(sustenta_A="s", sustenta_B="n" if i == 0 else "S", escopo_certeza_ok_A="n", escopo_certeza_ok_B="")
    eval_common.write_csv(run_dir / "claims_review.csv", rows, eval_real.CLAIM_REVIEW_FIELDS)

    result = eval_real.score_run(run_dir)
    support = result["evidence_precision"]
    assert support["yes_rate_A"] == 1.0 and support["yes_rate_B"] == 0.8 and support["yes_rate_mean"] == 0.9
    assert support["agreement"] == 0.8 and support["pass"] is True
    assert result["scope_certainty"]["answered_B"] == 0 and result["scope_certainty"]["pass"] is False
    assert result["concept_defines"]["pass"] is None  # nothing answered yet
    assert json.loads((run_dir / "human_metrics.json").read_text(encoding="utf-8"))["evidence_precision"]


NOTEBOOK_A01 = """Aqui estão as respostas pedidas:

**1. AFIRMAÇÃO:** A aprendizagem ativa aumenta o engajamento.
**TRECHO:** “Os resultados mostram que a aprendizagem ativa aumenta
o engajamento dos estudantes do primeiro ano.” [1]
**PÁGINA:** 1
Contexto: isto vem da seção de resultados.
---
2. AFIRMAÇÃO: Uma afirmação inventada pela ferramenta.
TRECHO: "Esta frase nao existe em nenhum lugar do artigo de teste."
PÁGINA: p. 2

AFIRMAÇÃO: Uma afirmação sem trecho.
PÁGINA: 1

- CONCEITO: Aprendizagem ativa
- TRECHO: "Aprendizagem ativa e uma abordagem em que o estudante participa da construcao do conhecimento"
- PÁGINA: 2
"""

NOTEBOOK_RELATIONS = """RELAÇÃO: apoia - os dois tratam de avaliação formativa
ARTIGO A: a01.pdf
TRECHO A: "A avaliacao formativa e o acompanhamento continuo que exige aprendizagem ativa"
PÁGINA A: 2
ARTIGO B: a02
TRECHO B: "Formative assessment is the continuous monitoring of learning"
PÁGINA B: 1
"""


def test_parse_answer_tolerates_markdown_and_keeps_quotes_clean():
    items = eval_compare.parse_answer(NOTEBOOK_A01)
    assert [i["kind"] for i in items] == ["claim", "claim", "claim", "concept"]
    first = items[0]
    assert first["quote"] == ("Os resultados mostram que a aprendizagem ativa aumenta o engajamento dos "
                              "estudantes do primeiro ano.")  # joined lines, no curly quotes, no [1], no "Contexto"
    assert first["page"] == 1 and first["statement"].startswith("A aprendizagem ativa")
    assert items[1]["page"] == 2
    assert "quote" not in items[2]
    rel = eval_compare.parse_answer(NOTEBOOK_RELATIONS)[0]
    assert rel["kind"] == "relation" and rel["page_a"] == 2 and rel["doc_b"] == "a02"


def test_resolve_doc_matches_file_names_only_when_unambiguous():
    ids = ["a01", "a02", "tese_longa"]
    assert eval_compare.resolve_doc("a01.pdf", ids) == "a01"
    assert eval_compare.resolve_doc("A02", ids) == "a02"
    assert eval_compare.resolve_doc("arquivo tese_longa.pdf", ids) == "tese_longa"
    assert eval_compare.resolve_doc("a0", ids) is None  # matches two files
    assert eval_compare.resolve_doc(None, ids) is None


def test_run_compare_scores_every_tool_with_the_same_verifier_and_blinds_the_review(pdf_dir, run_dir, tmp_path):
    answers = tmp_path / "compare"
    (answers / "notebooklm").mkdir(parents=True)
    (answers / "notebooklm" / "a01.txt").write_text(NOTEBOOK_A01, encoding="utf-8")
    (answers / "notebooklm" / "_relacoes.txt").write_text(NOTEBOOK_RELATIONS, encoding="utf-8")
    out = answers / "resultado-teste"

    docs = eval_common.load_docs(pdf_dir, ocr=False)
    m = eval_compare.run_compare(docs, answers, out, orientador_run=run_dir)

    nb = m["tools"]["notebooklm"]
    assert nb["claim"] == {"items": 3, "format_failures": 1, "literal_rate": 0.5, "not_found_in_pdf": 1,
                           "exact_rate": 0.5, "page_ok_rate": 0.5}
    assert nb["concept"]["literal_rate"] == 1.0 and nb["concept"]["page_ok_rate"] == 0.0  # it is on page 1
    assert nb["relation"]["literal_rate"] == 1.0 and nb["relation"]["page_ok_rate"] == 1.0
    own = m["tools"]["el-orientador"]
    assert own["claim"]["items"] == 5 and own["claim"]["literal_rate"] == 1.0  # by construction
    assert m["orientador_run"]["claims_proposed_by_model"] == 7

    review_text = (out / "compare_review.csv").read_text(encoding="utf-8-sig")
    coverage_text = (out / "coverage_review.csv").read_text(encoding="utf-8-sig")
    for name in ("notebooklm", "el-orientador"):
        assert name not in review_text and name not in coverage_text
    key = {r["code"]: r["tool"] for r in eval_common.read_csv(out / "gabarito" / "compare_key.csv")}
    review = eval_common.read_csv(out / "compare_review.csv")
    assert review and all(r["code"] in key for r in review)
    coverage = eval_common.read_csv(out / "coverage_review.csv")
    assert all(int(r["itens"]) <= eval_compare.COVERAGE_CLAIMS for r in coverage)

    for r in review:
        r.update(sustenta_A="s", sustenta_B="s" if key[r["code"]] == "el-orientador" else "n")
    for r in coverage:
        r.update(nota_cobertura_A="4", nota_cobertura_B="2" if key[r["code"]] == "notebooklm" else "5")
    eval_common.write_csv(out / "compare_review.csv", review,
                          ["code", "doc", "tipo", "afirmacao", "trecho", "pagina", "sustenta_A", "sustenta_B",
                           "observacao"])
    eval_common.write_csv(out / "coverage_review.csv", coverage,
                          ["doc", "code", "itens", "afirmacoes", "nota_cobertura_A", "nota_cobertura_B",
                           "observacao"])
    scored = eval_compare.score_compare(out)
    assert scored["el-orientador"]["support"]["yes_rate_mean"] == 1.0
    assert scored["notebooklm"]["support"]["yes_rate_mean"] == 0.5
    assert scored["notebooklm"]["coverage_mean"] == 3.0 and scored["el-orientador"]["coverage_mean"] == 4.5
