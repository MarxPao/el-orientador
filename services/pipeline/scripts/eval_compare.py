"""Side-by-side comparison: El Orientador vs NotebookLM, Perplexity and Claude (docs/eval/PROTOCOLO-COMPARATIVO.md).

Every tool is scored by the SAME deterministic verifier (app/pipeline/verify_quotes.py) against the SAME PDFs.

  cd services/pipeline
  ../../.venv/Scripts/python scripts/eval_compare.py run --orientador <eval_real run folder>
  ../../.venv/Scripts/python scripts/eval_compare.py score <compare folder>

Inputs: answers pasted by hand into out/eval-real/compare/<tool>/<pdf name>.txt (claims and concepts of one
article) and out/eval-real/compare/<tool>/_relacoes.txt (relations across articles), in the format the protocol
asks for. El Orientador's items come from an eval_real.py run.

`run` writes to <answers>/resultado-<date-time>/:
  compare_metrics.json   per tool: format failures, literal quotes, exact quotes, right page
  compare_review.csv     BLIND sample for two reviewers: does the quote support the statement?
  coverage_review.csv    BLIND: per article, how well each tool's claims cover the main ideas (1 to 5)
  gabarito/              which code is which tool. Reviewers open it only after scoring.
`score` un-blinds the filled sheets and writes compare_human_metrics.json.
"""
from __future__ import annotations

import argparse
import json
import random
import re
import string
import sys
import unicodedata
from pathlib import Path

from eval_common import (DEFAULT_OUT, DEFAULT_PDFS, Doc, load_docs, rate, read_csv, score_raters, stamp,
                         write_csv)

from app.pipeline.verify_quotes import verify_quote

ORIENTADOR = "el-orientador"
RELATIONS_FILE = "_relacoes.txt"
REVIEW_PER_TOOL = 20
COVERAGE_CLAIMS = 5  # El Orientador shows every verified claim; the others were asked for 5
KINDS = ("claim", "concept", "relation")

# label (accent-free, lower case) -> (field, starts a new item of this kind)
_LABELS = {
    "afirmacao": ("statement", "claim"),
    "conceito": ("statement", "concept"),
    "relacao": ("statement", "relation"),
    "trecho": ("quote", None),
    "pagina": ("page", None),
    "artigo a": ("doc_a", None),
    "artigo b": ("doc_b", None),
    "trecho a": ("quote_a", None),
    "trecho b": ("quote_b", None),
    "pagina a": ("page_a", None),
    "pagina b": ("page_b", None),
}
_LABEL_RE = re.compile(r"^[\s>*_#\-•\d.)\]]*([A-Za-zÀ-ÿ ]{4,20}?)\s*[*_]*\s*:\s*[*_]*\s*(.*)$")
_TRAILING_REF = re.compile(r"\s*(\[\d+(?:\s*[,-]\s*\d+)*\]|\(p(?:ág|ag|\.)?\.?\s*\d+\))\s*$", re.IGNORECASE)
_QUOTE_CHARS = "\"'“”‘’«»„*_` "
_INT = re.compile(r"\d+")


def _fold(text: str) -> str:
    decomposed = unicodedata.normalize("NFKD", text)
    return "".join(ch for ch in decomposed if not unicodedata.combining(ch)).casefold().strip()


def clean_quote(text: str) -> str:
    text = " ".join(text.split())
    prev = None
    while prev != text:
        prev = text
        text = _TRAILING_REF.sub("", text).strip(_QUOTE_CHARS)
    return text


def parse_page(text: str | None) -> int | None:
    m = _INT.search(text or "")
    return int(m.group()) if m else None


def parse_answer(text: str) -> list[dict]:
    """Read a pasted answer into items {kind, statement, quote, page, ...}. Tolerates markdown, numbering, curly
    quotes and quotes that continue on the next lines. Lines before the first item are ignored."""
    items: list[dict] = []
    current: dict | None = None
    last_field: str | None = None
    for raw in text.splitlines():
        line = raw.strip()
        if not line or set(line) <= set("-_*=#"):
            last_field = None if not line else last_field
            continue
        m = _LABEL_RE.match(line)
        label = _fold(m.group(1)) if m else None
        if label in _LABELS:
            field, kind = _LABELS[label]
            if kind:
                current = {"kind": kind}
                items.append(current)
            if current is None:
                continue
            current[field] = m.group(2).strip()
            last_field = field
        elif m:  # another label the protocol did not ask for ("Contexto:", "Fonte:"): never glue it to a quote
            last_field = None
        elif current is not None and last_field in ("statement", "quote", "quote_a", "quote_b"):
            current[last_field] = f"{current[last_field]} {line}"
    for it in items:
        for f in ("quote", "quote_a", "quote_b"):
            if f in it:
                it[f] = clean_quote(it[f])
        for f in ("page", "page_a", "page_b"):
            if f in it:
                it[f] = parse_page(it[f])
        it["statement"] = " ".join(it.get("statement", "").split()).strip(_QUOTE_CHARS)
    return items


def resolve_doc(name: str | None, doc_ids: list[str]) -> str | None:
    """Map what a tool wrote as "ARTIGO A" to a PDF name: exact, then containment either way."""
    if not name:
        return None
    n = _fold(Path(name.strip(_QUOTE_CHARS)).stem)
    folded = {_fold(d): d for d in doc_ids}
    if n in folded:
        return folded[n]
    hits = [d for f, d in folded.items() if f and (f in n or n in f)]
    return hits[0] if len(hits) == 1 else None


def _check(quote: str | None, page: int | None, pages: list[str]) -> dict:
    r = verify_quote(quote or "", pages, expected_page=page)
    return {"literal": r.found, "method": r.method, "page_found": r.page,
            "page_ok": bool(r.found and page is not None and r.page == page)}


def score_item(item: dict, doc_id: str | None, docs: dict[str, Doc]) -> dict:
    """Add format_ok / literal / exact / page_ok to `item`, checking quotes against the PDF text."""
    out = dict(item)
    if item["kind"] == "relation":
        a, b = item.get("doc_a"), item.get("doc_b")
        out["format_ok"] = bool(a in docs and b in docs and item.get("quote_a") and item.get("quote_b"))
        if not out["format_ok"]:
            return out
        ra = _check(item["quote_a"], item.get("page_a"), docs[a].pages)
        rb = _check(item["quote_b"], item.get("page_b"), docs[b].pages)
        out.update(literal=ra["literal"] and rb["literal"], page_ok=ra["page_ok"] and rb["page_ok"],
                   exact=ra["method"] == rb["method"] == "exact")
        return out
    out["doc"] = doc_id
    out["format_ok"] = bool(item.get("quote") and item.get("statement") and doc_id in docs)
    if not out["format_ok"]:
        return out
    r = _check(item["quote"], item.get("page"), docs[doc_id].pages)
    out.update(literal=r["literal"], page_ok=r["page_ok"], exact=r["method"] == "exact")
    return out


def load_tool_answers(tool_dir: Path, docs: dict[str, Doc]) -> list[dict]:
    items: list[dict] = []
    for path in sorted(tool_dir.glob("*.txt")):
        text = path.read_text(encoding="utf-8-sig")
        if path.name == RELATIONS_FILE:
            for it in parse_answer(text):
                if it["kind"] != "relation":
                    continue
                it["doc_a"] = resolve_doc(it.get("doc_a"), list(docs))
                it["doc_b"] = resolve_doc(it.get("doc_b"), list(docs))
                items.append(score_item(it, None, docs))
            continue
        doc_id = resolve_doc(path.stem, list(docs))
        for it in parse_answer(text):
            if it["kind"] != "relation":
                items.append(score_item(it, doc_id, docs))
    return items


def _int(value: str | None) -> int | None:
    try:
        return int(value) if value not in (None, "") else None
    except ValueError:
        return None


def load_orientador(run_dir: Path, docs: dict[str, Doc]) -> list[dict]:
    """El Orientador's items as the student sees them: only what passed the verifier, re-checked the same way."""
    items: list[dict] = []
    for r in read_csv(run_dir / "claims_all.csv"):
        if r["status"] == "accepted" and r["doc"] in docs:
            items.append(score_item({"kind": "claim", "statement": r["statement"], "quote": r["quote"],
                                     "page": _int(r["page_claimed"])}, r["doc"], docs))
    for r in read_csv(run_dir / "concepts_all.csv"):
        if r["doc"] in docs:
            items.append(score_item({"kind": "concept", "statement": r["term"], "quote": r["quote"],
                                     "page": _int(r["page_verified"])}, r["doc"], docs))
    for r in read_csv(run_dir / "edges_review.csv"):
        items.append(score_item({"kind": "relation", "statement": r["relation"], "doc_a": r["doc_a"],
                                 "doc_b": r["doc_b"], "quote_a": r["quote_a"], "quote_b": r["quote_b"],
                                 "page_a": _int(r["page_a"]), "page_b": _int(r["page_b"])}, None, docs))
    return items


def tool_metrics(items: list[dict]) -> dict:
    out = {}
    for kind in KINDS:
        its = [i for i in items if i["kind"] == kind]
        ok = [i for i in its if i["format_ok"]]
        lit = [i for i in ok if i["literal"]]
        out[kind] = {
            "items": len(its), "format_failures": len(its) - len(ok),
            "literal_rate": rate(len(lit), len(ok)),
            "not_found_in_pdf": len(ok) - len(lit),
            "exact_rate": rate(sum(1 for i in ok if i.get("exact")), len(ok)),
            "page_ok_rate": rate(sum(1 for i in ok if i.get("page_ok")), len(ok)),
        }
    return out


def _spread(seq: list, n: int) -> list:
    """`n` items evenly spaced over `seq`, so a long list is represented from start to end."""
    if len(seq) <= n:
        return list(seq)
    step = len(seq) / n
    return [seq[int(i * step)] for i in range(n)]


def run_compare(docs: list[Doc], answers_dir: Path, out_dir: Path, orientador_run: Path | None = None,
                seed: int = 42) -> dict:
    by_id = {d.doc_id: d for d in docs}
    rng = random.Random(seed)
    tools: dict[str, list[dict]] = {}
    for tool_dir in sorted(p for p in answers_dir.iterdir() if p.is_dir() and not p.name.startswith("resultado")):
        tools[tool_dir.name] = load_tool_answers(tool_dir, by_id)
    if orientador_run is not None:
        tools[ORIENTADOR] = load_orientador(orientador_run, by_id)

    metrics: dict = {"run_at": stamp(), "documents": sorted(by_id), "tools": {}}
    for tool, items in tools.items():
        metrics["tools"][tool] = tool_metrics(items)
    if orientador_run is not None:
        own = json.loads((orientador_run / "metrics.json").read_text(encoding="utf-8"))
        metrics["orientador_run"] = {
            "model": own.get("model"),
            "claims_proposed_by_model": own["auto"]["claims_proposed"],
            "claims_shown_after_verifier": own["auto"]["claims_accepted"],
            "note": "O El Orientador só mostra o que passou no verificador; a taxa literal dele é 100% por "
                    "construção. O que conta para ele é quanto o modelo inventou antes do filtro, a precisão "
                    "humana e a cobertura.",
        }

    # Blind review sample: claims and concepts that came in the right format, mixed across tools.
    review, key = [], []
    for tool, items in tools.items():
        pool = [i for i in items if i["kind"] in ("claim", "concept") and i["format_ok"]]
        for it in rng.sample(pool, min(REVIEW_PER_TOOL, len(pool))):
            review.append((tool, it))
    rng.shuffle(review)
    review_rows = []
    for n, (tool, it) in enumerate(review, start=1):
        code = f"R{n:03d}"
        key.append({"code": code, "tool": tool, "literal": it["literal"], "page_ok": it["page_ok"]})
        review_rows.append({"code": code, "doc": it["doc"], "tipo": it["kind"], "afirmacao": it["statement"],
                            "trecho": it["quote"], "pagina": it.get("page")})

    # Blind coverage: per article, each tool's claims under a letter that changes from article to article.
    coverage_rows = []
    for doc_id in sorted(by_id):
        names = [t for t in tools if any(i["kind"] == "claim" and i.get("doc") == doc_id for i in tools[t])]
        rng.shuffle(names)
        for letter, tool in zip(string.ascii_uppercase, names):
            claims = [i for i in tools[tool] if i["kind"] == "claim" and i.get("doc") == doc_id]
            shown = _spread(claims, COVERAGE_CLAIMS)
            code = f"{doc_id}:{letter}"
            key.append({"code": code, "tool": tool, "literal": "", "page_ok": ""})
            coverage_rows.append({"doc": doc_id, "code": code, "itens": len(shown),
                                  "afirmacoes": " | ".join(f"{k}) {i['statement']}" for k, i in
                                                           enumerate(shown, start=1))})

    out_dir.mkdir(parents=True, exist_ok=True)
    write_csv(out_dir / "compare_review.csv", review_rows,
              ["code", "doc", "tipo", "afirmacao", "trecho", "pagina", "sustenta_A", "sustenta_B", "observacao"])
    write_csv(out_dir / "coverage_review.csv", coverage_rows,
              ["doc", "code", "itens", "afirmacoes", "nota_cobertura_A", "nota_cobertura_B", "observacao"])
    write_csv(out_dir / "gabarito" / "compare_key.csv", key, ["code", "tool", "literal", "page_ok"])
    all_rows = [{"tool": t, **{k: i.get(k) for k in ("kind", "doc", "doc_a", "doc_b", "format_ok", "literal",
                                                    "exact", "page_ok", "page", "statement")}}
                for t, items in tools.items() for i in items]
    write_csv(out_dir / "gabarito" / "compare_items_all.csv", all_rows,
              ["tool", "kind", "doc", "doc_a", "doc_b", "format_ok", "literal", "exact", "page_ok", "page",
               "statement"])
    (out_dir / "compare_metrics.json").write_text(json.dumps(metrics, ensure_ascii=False, indent=2),
                                                  encoding="utf-8")
    return metrics


def _grade(value: str | None) -> int | None:
    v = _int((value or "").strip())
    return v if v is not None and 1 <= v <= 5 else None


def score_compare(out_dir: Path) -> dict:
    """Un-blind the filled sheets: support rate and coverage grade per tool."""
    key = {r["code"]: r["tool"] for r in read_csv(out_dir / "gabarito" / "compare_key.csv")}
    review = read_csv(out_dir / "compare_review.csv")
    coverage = read_csv(out_dir / "coverage_review.csv")
    result: dict = {}
    for tool in sorted(set(key.values())):
        rows = [r for r in review if key.get(r["code"]) == tool]
        grades = [g for r in coverage if key.get(r["code"]) == tool
                  for g in (_grade(r.get("nota_cobertura_A")), _grade(r.get("nota_cobertura_B"))) if g is not None]
        result[tool] = {"support": score_raters(rows, "sustenta"),
                        "coverage_mean": round(sum(grades) / len(grades), 2) if grades else None,
                        "coverage_grades": len(grades)}
    (out_dir / "compare_human_metrics.json").write_text(json.dumps(result, ensure_ascii=False, indent=2),
                                                        encoding="utf-8")
    return result


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Comparativo lado a lado (docs/eval/PROTOCOLO-COMPARATIVO.md).")
    sub = parser.add_subparsers(dest="cmd", required=True)
    run = sub.add_parser("run", help="confere as respostas coladas e monta as planilhas cegas")
    run.add_argument("--pdfs", type=Path, default=DEFAULT_PDFS)
    run.add_argument("--answers", type=Path, default=DEFAULT_OUT / "compare")
    run.add_argument("--orientador", type=Path, default=None, help="pasta de uma rodada do eval_real.py")
    run.add_argument("--out", type=Path, default=None)
    run.add_argument("--seed", type=int, default=42)
    run.add_argument("--no-ocr", action="store_true")
    score = sub.add_parser("score", help="revela o gabarito e calcula as métricas humanas por ferramenta")
    score.add_argument("out_dir", type=Path)
    args = parser.parse_args(argv)

    if args.cmd == "score":
        for tool, r in score_compare(args.out_dir).items():
            print(f"  {tool}: trecho sustenta {r['support']['yes_rate_mean']} "
                  f"(concordância {r['support']['agreement']}) | cobertura média {r['coverage_mean']}")
        print(f"Gravado em {args.out_dir / 'compare_human_metrics.json'}")
        return 0

    if not args.answers.is_dir():
        print(f"Pasta de respostas não encontrada: {args.answers}", file=sys.stderr)
        return 2
    docs = load_docs(args.pdfs, ocr=not args.no_ocr)
    if not docs:
        print(f"Nenhum PDF em {args.pdfs}.", file=sys.stderr)
        return 2
    out_dir = args.out or args.answers / f"resultado-{stamp()}"
    metrics = run_compare(docs, args.answers, out_dir, args.orientador, seed=args.seed)
    for tool, m in metrics["tools"].items():
        c = m["claim"]
        print(f"  {tool}: {c['items']} afirmações, {c['format_failures']} fora do formato, "
              f"trecho literal {c['literal_rate']}, página certa {c['page_ok_rate']}, "
              f"{c['not_found_in_pdf']} trechos que não existem no PDF")
    print(f"Saída em {out_dir} (não abra a pasta gabarito/ antes de avaliar)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
