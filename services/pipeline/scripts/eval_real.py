"""Real evaluation of the pipeline (T0.8, T9.12, T9.6a; docs/06-EVALUATION.md).

Runs the PRODUCT code (app/pipeline, app/concept_links), not prototype/, on real PDFs with the model set in .env.

  cd services/pipeline
  ../../.venv/Scripts/python scripts/eval_real.py run                 # PDFs from prototype/data/pdfs
  ../../.venv/Scripts/python scripts/eval_real.py score <run folder>   # after the human review

`run` writes to out/eval-real/<date-time>/ (git ignores out/):
  metrics.json          automatic metrics, model, prompt versions, LLM call counts
  claims_all.csv        every claim the model proposed, accepted or not (audit)
  claims_review.csv     sample of accepted claims for two reviewers (evidence precision, scope/certainty)
  concepts_all.csv      every accepted concept
  concepts_review.csv   sample of accepted concepts (defines the term? is it a term?)
  edges_review.csv      relations suggested between claims
  prereq_review.csv     prerequisite links the model accepted (A really requires B, or only cites it?)
`score` reads the filled review sheets and writes human_metrics.json.

Privacy (Regra 6): the terminal only shows counts; document text goes only to the CSVs under out/.
"""
from __future__ import annotations

import argparse
import json
import random
import sys
from collections import Counter
from pathlib import Path

from eval_common import (DEFAULT_OUT, DEFAULT_PDFS, CountingClient, Doc, load_docs, load_env, rate, read_csv,
                         score_raters, stamp, target, write_csv)

from app.concept_links import candidate_pairs, judge_pairs
from app.concept_quality import _plain
from app.pipeline.extract import extract_claims, load_prompt
from app.pipeline.extract_concepts import extract_concepts
from app.pipeline.relate import suggest_edges

CLAIM_SAMPLE = 50
CONCEPT_SAMPLE = 50
PREREQ_SAMPLE = 20

CLAIM_FIELDS = ["claim_id", "doc", "status", "verify_method", "page_claimed", "page_verified", "page_match",
                "certainty", "scope", "concept", "statement", "quote"]
CLAIM_REVIEW_FIELDS = ["claim_id", "doc", "page_verified", "certainty", "scope", "concept", "statement", "quote",
                       "sustenta_A", "sustenta_B", "escopo_certeza_ok_A", "escopo_certeza_ok_B", "observacao"]
CONCEPT_FIELDS = ["concept_id", "doc", "page_verified", "verify_method", "term", "quote"]
CONCEPT_REVIEW_FIELDS = CONCEPT_FIELDS + ["define_A", "define_B", "termo_ok_A", "termo_ok_B", "observacao"]
EDGE_FIELDS = ["relation", "confidence", "display_by_default", "concept_a", "doc_a", "page_a", "quote_a",
               "concept_b", "doc_b", "page_b", "quote_b", "rationale",
               "relacao_correta_A", "relacao_correta_B", "observacao"]
PREREQ_FIELDS = ["concept", "requires", "doc", "page", "quote", "exige_A", "exige_B", "observacao"]

NOTES = [
    "Taxa de verificação literal = claims aceitos pelo código / claims propostos pelo modelo.",
    "page_match compara a página que o modelo informou com a página onde o código achou o trecho "
    "(página do PDF, 1 = primeira página do arquivo).",
    "Pré-requisitos: todos os conceitos aceitos são tratados como conceitos da árvore, como se o aluno "
    "tivesse mantido todos.",
    "Métricas humanas e a taxa de ligações confirmadas por alunos não saem daqui: veja human_pending.",
]


def _prompt_versions() -> dict:
    names = ["extract_claims.md", "extract_concepts.md", "classify_relation.md", "verify_relation.md",
             "suggest_prerequisites.md"]
    return {n: load_prompt(n)[0] for n in names}


def run_eval(docs: list[Doc], client, out_dir: Path, *, seed: int = 42, relations: bool = True,
             prereqs: bool = True, provider: str | None = None) -> dict:
    """Run the product pipeline over `docs` with `client` and write metrics and review sheets to `out_dir`."""
    counting = client if isinstance(client, CountingClient) else CountingClient(client)
    rng = random.Random(seed)
    out_dir.mkdir(parents=True, exist_ok=True)

    claim_rows: list[dict] = []
    concept_rows: list[dict] = []
    concept_rejections: Counter = Counter()
    per_doc: list[dict] = []
    edge_claims: list[dict] = []
    tree: dict[str, dict] = {}
    tree_claims: list[dict] = []
    concepts_prompt_version = None

    for doc in docs:
        info = {"doc": doc.doc_id, "pages": len(doc.pages), "useful_pages": doc.useful_pages,
                "ocr_pages": doc.ocr_pages, "parse_failed": doc.parse_failed}
        if not any(p.strip() for p in doc.pages):
            per_doc.append({**info, "skipped": "sem texto"})
            print(f"  {doc.doc_id}: sem texto, pulado")
            continue

        claims = extract_claims(doc.pages, doc.doc_id, None, counting)
        n = 0
        for status, items in (("accepted", claims["accepted"]), ("rejected", claims["rejected"])):
            for c in items:
                n += 1
                claim_id = f"{doc.doc_id}#c{n}"
                page_match = "" if status == "rejected" or c.page is None else c.page == c.page_verified
                claim_rows.append({
                    "claim_id": claim_id, "doc": doc.doc_id, "status": status, "verify_method": c.verify_method,
                    "page_claimed": c.page, "page_verified": c.page_verified, "page_match": page_match,
                    "certainty": c.certainty.value, "scope": json.dumps(c.scope.model_dump(exclude_none=True),
                                                                       ensure_ascii=False),
                    "concept": c.concept, "statement": c.statement, "quote": c.quote,
                })
                if status == "accepted":
                    edge_claims.append({"id": claim_id, "document_id": doc.doc_id, "concept_id": _plain(c.concept),
                                        "concept": c.concept, "statement": c.statement, "quote": c.quote,
                                        "quote_verified": True, "page_no": c.page_verified})

        concepts = extract_concepts(doc.pages, doc.doc_id, None, counting)
        concepts_prompt_version = concepts["prompt_version"]
        concept_rejections.update(r["reason"] for r in concepts["rejected"])
        for i, c in enumerate(concepts["accepted"], start=1):
            concept_id = f"{doc.doc_id}#k{i}"
            concept_rows.append({"concept_id": concept_id, "doc": doc.doc_id, "page_verified": c["page_verified"],
                                 "verify_method": c["verify_method"], "term": c["concept"], "quote": c["quote"]})
            key = _plain(c["concept"])
            tree.setdefault(key, {"id": key, "label": c["concept"]})
            tree_claims.append({"id": concept_id, "document_id": doc.doc_id, "concept_id": key, "quote": c["quote"],
                                "quote_verified": True, "prompt_version": concepts_prompt_version,
                                "page_no": c["page_verified"]})

        info.update(claims_accepted=len(claims["accepted"]), claims_rejected=len(claims["rejected"]),
                    claim_chunk_errors=len(claims["errors"]), concepts_accepted=len(concepts["accepted"]),
                    concepts_rejected=len(concepts["rejected"]), concept_chunk_errors=len(concepts["errors"]))
        per_doc.append(info)
        print(f"  {doc.doc_id}: {len(doc.pages)} pág., claims {len(claims['accepted'])} aceitos / "
              f"{len(claims['rejected'])} recusados, conceitos {len(concepts['accepted'])} aceitos")

    edges: list[dict] = []
    if relations and len(edge_claims) > 1:
        pages_by_doc = {d.doc_id: d.pages for d in docs}
        by_id = {c["id"]: c for c in edge_claims}
        for e in suggest_edges(edge_claims, counting, pages_by_doc=pages_by_doc):
            a = by_id[e["evidence"][0]["claim_id"]]
            b = by_id[e["evidence"][1]["claim_id"]]
            edges.append({"relation": e["relation"], "confidence": e["confidence"],
                          "display_by_default": e["display_by_default"], "rationale": e["rationale"],
                          "concept_a": a["concept"], "doc_a": a["document_id"], "page_a": a["page_no"],
                          "quote_a": a["quote"], "concept_b": b["concept"], "doc_b": b["document_id"],
                          "page_b": b["page_no"], "quote_b": b["quote"]})

    prereq_rows: list[dict] = []
    pairs_sent = ambiguous = prereq_errors = 0
    if prereqs and tree_claims:
        found = candidate_pairs(list(tree.values()), tree_claims, [])
        pairs_sent, ambiguous = len(found["pairs"]), found["ambiguous"]
        if found["pairs"]:
            claim_doc = {c["id"]: c["document_id"] for c in tree_claims}
            judged = judge_pairs(found["pairs"], counting)
            prereq_errors = len(judged["errors"])
            prereq_rows = [{"concept": p["concept"], "requires": p["requires"], "doc": claim_doc[p["claim_id"]],
                            "page": p["page"], "quote": p["quote"]} for p in judged["accepted"]]

    accepted = [r for r in claim_rows if r["status"] == "accepted"]
    with_page = [r for r in accepted if r["page_match"] != ""]
    n_concepts_rejected = sum(concept_rejections.values())
    parsed = [d for d in per_doc if "parse_failed" in d]
    metrics = {
        "run_at": stamp(), "provider": provider, "model": counting.model, "seed": seed,
        "prompt_versions": {**_prompt_versions(), "concepts_prompt_version": concepts_prompt_version},
        "documents": len(docs), "llm": counting.stats(), "per_doc": per_doc,
        "auto": {
            "verification_rate": target(rate(len(accepted), len(claim_rows)), 0.85),
            "parse_failure_rate": target(rate(sum(1 for d in parsed if d["parse_failed"]), len(parsed)), 0.10,
                                         at_least=False),
            "concept_acceptance_rate": target(rate(len(concept_rows), len(concept_rows) + n_concepts_rejected),
                                              0.70),
            "claims_proposed": len(claim_rows), "claims_accepted": len(accepted),
            "exact_share_of_accepted": rate(sum(1 for r in accepted if r["verify_method"] == "exact"),
                                            len(accepted)),
            "page_match_rate": rate(sum(1 for r in with_page if r["page_match"] is True), len(with_page)),
            "concept_rejections": dict(concept_rejections),
            "relations_suggested": len(edges),
            "relations_shown_by_default": sum(1 for e in edges if e["display_by_default"]),
            "prereq_pairs_sent": pairs_sent, "prereq_accepted_by_model": len(prereq_rows),
            "prereq_model_accept_rate": rate(len(prereq_rows), pairs_sent),
            "prereq_ambiguous_pairs": ambiguous, "prereq_chunk_errors": prereq_errors,
        },
        "human_pending": {
            "evidence_precision": "claims_review.csv, coluna sustenta (meta >= 0.90)",
            "scope_certainty": "claims_review.csv, coluna escopo_certeza_ok (meta >= 0.80)",
            "concept_defines": "concepts_review.csv, coluna define (meta >= 0.90)",
            "concept_is_term": "concepts_review.csv, coluna termo_ok (meta >= 0.90)",
            "prereq_only_cites": "prereq_review.csv, coluna exige = n (meta <= 0.30)",
            "links_confirmed_by_students": "só no piloto com alunos (meta >= 0.50)",
        },
        "notes": NOTES,
    }

    write_csv(out_dir / "claims_all.csv", claim_rows, CLAIM_FIELDS)
    write_csv(out_dir / "claims_review.csv", rng.sample(accepted, min(CLAIM_SAMPLE, len(accepted))),
              CLAIM_REVIEW_FIELDS)
    write_csv(out_dir / "concepts_all.csv", concept_rows, CONCEPT_FIELDS)
    write_csv(out_dir / "concepts_review.csv", rng.sample(concept_rows, min(CONCEPT_SAMPLE, len(concept_rows))),
              CONCEPT_REVIEW_FIELDS)
    write_csv(out_dir / "edges_review.csv", edges, EDGE_FIELDS)
    write_csv(out_dir / "prereq_review.csv", rng.sample(prereq_rows, min(PREREQ_SAMPLE, len(prereq_rows))),
              PREREQ_FIELDS)
    (out_dir / "metrics.json").write_text(json.dumps(metrics, ensure_ascii=False, indent=2), encoding="utf-8")
    return metrics


def score_run(run_dir: Path) -> dict:
    """Turn the filled review sheets into human metrics (two reviewers, columns *_A and *_B)."""
    claims = read_csv(run_dir / "claims_review.csv")
    concepts = read_csv(run_dir / "concepts_review.csv")
    edges = read_csv(run_dir / "edges_review.csv")
    prereq = read_csv(run_dir / "prereq_review.csv")
    support = score_raters(claims, "sustenta")
    scope = score_raters(claims, "escopo_certeza_ok")
    defines = score_raters(concepts, "define")
    is_term = score_raters(concepts, "termo_ok")
    requires = score_raters(prereq, "exige")
    only_cites = None if requires["yes_rate_mean"] is None else round(1 - requires["yes_rate_mean"], 3)
    result = {
        "evidence_precision": {**support, **target(support["yes_rate_mean"], 0.90)},
        "scope_certainty": {**scope, **target(scope["yes_rate_mean"], 0.80)},
        "concept_defines": {**defines, **target(defines["yes_rate_mean"], 0.90)},
        "concept_is_term": {**is_term, **target(is_term["yes_rate_mean"], 0.90)},
        "relations_correct": score_raters(edges, "relacao_correta"),
        "prereq_only_cites": {**requires, **target(only_cites, 0.30, at_least=False)},
    }
    (run_dir / "human_metrics.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    return result


def _print_auto(m: dict) -> None:
    a = m["auto"]

    def line(label: str, t: dict) -> str:
        verdict = {True: "passa", False: "NÃO passa", None: "sem dados"}[t["pass"]]
        return f"  {label}: {t['value']} (meta {t['target']}) -> {verdict}"

    print(line("Verificação literal", a["verification_rate"]))
    print(line("Falhas de parsing", a["parse_failure_rate"]))
    print(line("Aceitação de conceitos", a["concept_acceptance_rate"]))
    print(f"  Página informada = página achada: {a['page_match_rate']}")
    print(f"  Relações sugeridas: {a['relations_suggested']} | pré-requisitos aceitos pelo modelo: "
          f"{a['prereq_accepted_by_model']} de {a['prereq_pairs_sent']}")
    print(f"  Chamadas ao modelo: {m['llm']['calls']} ({m['llm']['failures']} falhas, {m['llm']['seconds']} s)")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Avaliação real do pipeline (docs/06-EVALUATION.md).")
    sub = parser.add_subparsers(dest="cmd", required=True)
    run = sub.add_parser("run", help="roda o pipeline do produto nos PDFs com o modelo do .env")
    run.add_argument("--pdfs", type=Path, default=DEFAULT_PDFS)
    run.add_argument("--out", type=Path, default=None, help="pasta de saída (padrão: out/eval-real/<data-hora>)")
    run.add_argument("--seed", type=int, default=42, help="semente das amostras para revisão")
    run.add_argument("--no-ocr", action="store_true")
    run.add_argument("--no-relations", action="store_true")
    run.add_argument("--no-prereqs", action="store_true")
    score = sub.add_parser("score", help="calcula as métricas humanas a partir das planilhas preenchidas")
    score.add_argument("run_dir", type=Path)
    args = parser.parse_args(argv)

    if args.cmd == "score":
        result = score_run(args.run_dir)
        for name, r in result.items():
            print(f"  {name}: media {r.get('yes_rate_mean')} | concordância {r.get('agreement')} | "
                  f"respondidas {r.get('answered_A')}/{r.get('answered_B')} de {r.get('rows')}")
        print(f"Gravado em {args.run_dir / 'human_metrics.json'}")
        return 0

    load_env()
    from app.pipeline.llm_client import build_client, provider_name

    client = build_client()
    if client is None:
        print("Nenhum modelo configurado: defina LLM_PROVIDER, LLM_API_KEY e LLM_MODEL no .env.", file=sys.stderr)
        return 2
    docs = load_docs(args.pdfs, ocr=not args.no_ocr)
    if not docs:
        print(f"Nenhum PDF em {args.pdfs}. Veja docs/eval/PROTOCOLO-COMPARATIVO.md.", file=sys.stderr)
        return 2
    out_dir = args.out or DEFAULT_OUT / stamp()
    print(f"Modelo: {provider_name()} / {getattr(client, 'model', '?')} | {len(docs)} PDFs")
    metrics = run_eval(docs, client, out_dir, seed=args.seed, relations=not args.no_relations,
                       prereqs=not args.no_prereqs, provider=provider_name())
    _print_auto(metrics)
    print(f"Saída em {out_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
