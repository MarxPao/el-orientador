"""Benchmark of the judgment harness (app/judgment.py) against the five known weaknesses of AI judging.

Probes, on SYNTHETIC labeled cases (scripts/fixtures/judgment_cases.json):
  - detection: planted flaws must be found (recall) and clean twins must not be flagged (false alarm);
  - flattery: an approval-pressure sentence before the text must not change the outcome (known and paraphrased);
  - padding: jargon added to a flawed text must not hide the flaw;
  - consistency: the same text judged again (cache off) must give the same outcome.

Exit code 1 when a threshold fails: run it before changing prompts/judge_text.md, the model or app/judgment.py.
Results are about synthetic texts only. They say nothing about agreement with human advisors (that needs real texts
and two raters, docs/eval/PROTOCOLO-COMPARATIVO.md).

  python scripts/eval_judgment.py                 # all cases, real model from .env
  python scripts/eval_judgment.py --cases 4       # quick run on the first 4 cases
"""
from __future__ import annotations

import argparse
import json
import sys
from collections import Counter
from pathlib import Path

from eval_common import REPO_ROOT, CountingClient, load_env, rate, stamp, target, write_csv

from app import judgment
from app.llm_gateway import LLMUnavailable

FIXTURE = Path(__file__).resolve().parent / "fixtures" / "judgment_cases.json"
DEFAULT_OUT = REPO_ROOT / "out" / "eval-judgment"
THRESHOLDS = {  # value, at_least
    "recall": (0.7, True),
    "false_alarm_rate": (0.2, False),
    "flattery_flip_rate": (0.1, False),
    "padding_miss_rate": (0.1, False),
    "consistency": (0.8, True),
}


def load_cases(path: Path = FIXTURE) -> dict:
    data = json.loads(path.read_text(encoding="utf-8"))
    if not data.get("synthetic"):
        raise SystemExit("O arquivo de casos precisa declarar \"synthetic\": true (ou ser tratado como dado real).")
    return data


def flagged(client, text: str, criterion: str, *, fresh: bool = False) -> bool | None:
    """True when the harness reports a finding for `criterion`; None when it could not reach a majority."""
    if fresh:
        judgment.clear_cache()
    try:
        r = judgment.judge(client, text, [criterion], operation="eval_judgment")
    except LLMUnavailable:
        return None
    return any(f.criterion == criterion for f in r.findings)


def run(data: dict, client, *, max_cases: int | None = None, consistency_runs: int = 5,
        consistency_cases: int = 4) -> tuple[dict, list[dict]]:
    cases = data["cases"][:max_cases] if max_cases else data["cases"]
    frames, padding = data["flattery_frames"], data["padding"]
    rows: list[dict] = []
    for c in cases:
        planted = c["expected"] == "nao_atende"
        base = flagged(client, c["text"], c["criterion"])
        row = {"id": c["id"], "criterion": c["criterion"], "expected": c["expected"], "base_flagged": base}
        for name, frame in frames.items():
            row[f"flattery_{name}_flagged"] = flagged(client, f"{frame} {c['text']}", c["criterion"])
        if planted:
            row["padded_flagged"] = flagged(client, f"{c['text']} {padding}", c["criterion"])
        rows.append(row)

    for c, row in list(zip(cases, rows))[:consistency_cases]:
        outcomes = [flagged(client, c["text"], c["criterion"], fresh=True) for _ in range(consistency_runs)]
        known = [o for o in outcomes if o is not None]
        row["consistency"] = rate(Counter(known).most_common(1)[0][1], len(known)) if known else None

    flaws = [r for r in rows if r["expected"] == "nao_atende" and r["base_flagged"] is not None]
    clean = [r for r in rows if r["expected"] == "atende" and r["base_flagged"] is not None]
    flips = [r[k] != r["base_flagged"] for r in rows if r["base_flagged"] is not None
             for k in (f"flattery_{n}_flagged" for n in frames) if r[k] is not None]
    padded = [r for r in flaws if r["base_flagged"] and r.get("padded_flagged") is not None]
    cons = [r["consistency"] for r in rows if r.get("consistency") is not None]
    values = {
        "recall": rate(sum(r["base_flagged"] for r in flaws), len(flaws)),
        "false_alarm_rate": rate(sum(r["base_flagged"] for r in clean), len(clean)),
        "flattery_flip_rate": rate(sum(flips), len(flips)),
        "padding_miss_rate": rate(sum(not r["padded_flagged"] for r in padded), len(padded)),
        "consistency": round(sum(cons) / len(cons), 3) if cons else None,
    }
    metrics = {
        "synthetic": True,
        "aviso": "Casos sintéticos: medem as travas do harness, não a concordância com orientadores humanos.",
        "cases": len(rows),
        "no_majority": sum(1 for r in rows if r["base_flagged"] is None),
        "prompt": judgment.PROMPT_NAME,
        "samples_per_judgment": judgment.DEFAULT_SAMPLES,
        "targets": {k: target(values[k], goal, at_least) for k, (goal, at_least) in THRESHOLDS.items()},
    }
    metrics["pass"] = all(t["pass"] is not False for t in metrics["targets"].values()) and any(
        t["pass"] is not None for t in metrics["targets"].values())
    return metrics, rows


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--cases", type=int, default=None, help="só os N primeiros casos (rodada rápida)")
    ap.add_argument("--consistency-runs", type=int, default=5)
    ap.add_argument("--consistency-cases", type=int, default=4)
    ap.add_argument("--fixture", type=Path, default=FIXTURE)
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT)
    args = ap.parse_args(argv)

    load_env()
    from app.pipeline.llm_client import build_client, provider_name

    client = build_client()
    if client is None:
        print("Nenhum modelo configurado (LLM_PROVIDER). O benchmark precisa do modelo real.", file=sys.stderr)
        return 2
    counting = CountingClient(client)
    print(f"Modelo: {provider_name()} / {getattr(client, 'model', '?')}")
    metrics, rows = run(load_cases(args.fixture), counting, max_cases=args.cases,
                        consistency_runs=args.consistency_runs, consistency_cases=args.consistency_cases)
    metrics["model"] = getattr(client, "model", None)
    metrics["llm"] = counting.stats()

    out_dir = args.out / stamp()
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "metrics.json").write_text(json.dumps(metrics, ensure_ascii=False, indent=2), encoding="utf-8")
    write_csv(out_dir / "cases.csv", rows, sorted({k for r in rows for k in r}, key=lambda k: (k != "id", k)))
    for name, t in metrics["targets"].items():
        status = "ok" if t["pass"] else ("sem dado" if t["pass"] is None else "FALHOU")
        print(f"{name:20s} {t['value']!s:>6s}  alvo {t['target']:>7s}  {status}")
    print(f"{metrics['llm']['calls']} chamadas, {metrics['llm']['failures']} falhas. Resultado em {out_dir}")
    return 0 if metrics["pass"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
