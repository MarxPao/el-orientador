"""Shared helpers for the real evaluation scripts (docs/06-EVALUATION.md, docs/eval/PROTOCOLO-COMPARATIVO.md).

Privacy (AGENTS.md, Regra 6): nothing here prints or logs document text. Text only goes to the CSV files under
`out/`, which git ignores, because the human reviewers need it.
"""
from __future__ import annotations

import csv
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterable

PIPELINE_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = PIPELINE_DIR.parents[1]
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

DEFAULT_PDFS = REPO_ROOT / "prototype" / "data" / "pdfs"
DEFAULT_OUT = REPO_ROOT / "out" / "eval-real"
MIN_USEFUL_PAGE_CHARS = 200  # a page with less text than this counts as "no useful text"
CSV_DELIMITER = ";"  # what spreadsheet apps in pt-BR expect by default
_YES = {"s", "sim", "y", "yes", "1", "x"}
_NO = {"n", "nao", "não", "no", "0"}


def load_env() -> None:
    """Read the repo's .env the same way app/main.py does, without overriding variables already set."""
    try:
        from dotenv import load_dotenv
    except ImportError:
        return
    load_dotenv(REPO_ROOT / ".env", override=False)


@dataclass
class Doc:
    doc_id: str  # the PDF file name without extension; competitor answers are filed under the same name
    path: Path
    pages: list[str]
    ocr_pages: int = 0

    @property
    def useful_pages(self) -> int:
        return sum(1 for p in self.pages if len(p.strip()) >= MIN_USEFUL_PAGE_CHARS)

    @property
    def parse_failed(self) -> bool:
        """docs/06-EVALUATION.md "Falhas de parsing": a PDF without useful text."""
        return not self.pages or self.useful_pages < len(self.pages) / 2


def load_docs(pdf_dir: Path, ocr: bool = True) -> list[Doc]:
    """Parse every PDF in `pdf_dir` with the product's parser (app/jobs.py), OCR included."""
    from app.jobs import parse_pdf_detailed

    docs = []
    for path in sorted(Path(pdf_dir).glob("*.pdf")):
        pages = parse_pdf_detailed(path, ocr=ocr)
        docs.append(Doc(path.stem, path, [p.text for p in pages], sum(1 for p in pages if p.source == "ocr")))
    return docs


class CountingClient:
    """Wraps an LLMClient to count calls, failures and time. Never records prompts or answers."""

    def __init__(self, inner: Any) -> None:
        self.inner = inner
        self.model = getattr(inner, "model", None)
        self.calls = 0
        self.failures = 0
        self.seconds = 0.0

    def complete_json(self, system: str, user: str, schema: dict, temperature: float = 0.1) -> dict:
        self.calls += 1
        start = time.monotonic()
        try:
            return self.inner.complete_json(system, user, schema, temperature=temperature)
        except Exception:
            self.failures += 1
            raise
        finally:
            self.seconds += time.monotonic() - start

    def stats(self) -> dict:
        return {"calls": self.calls, "failures": self.failures, "seconds": round(self.seconds, 1)}


def write_csv(path: Path, rows: Iterable[dict], fields: list[str]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fields, delimiter=CSV_DELIMITER, extrasaction="ignore")
        w.writeheader()
        for row in rows:
            w.writerow(row)


def read_csv(path: Path) -> list[dict]:
    if not path.exists():
        return []
    with path.open("r", encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f, delimiter=CSV_DELIMITER))


def answer(value: str | None) -> bool | None:
    """A reviewer's s/n cell: True, False, or None when blank or unreadable."""
    v = (value or "").strip().casefold()
    if v in _YES:
        return True
    if v in _NO:
        return False
    return None


def rate(num: int, den: int) -> float | None:
    return round(num / den, 3) if den else None


def target(value: float | None, goal: float, at_least: bool = True) -> dict:
    """{value, target, pass}. `pass` is None when there is nothing to measure."""
    ok = None if value is None else (value >= goal if at_least else value <= goal)
    return {"value": value, "target": (">= " if at_least else "<= ") + str(goal), "pass": ok}


def score_raters(rows: list[dict], column: str) -> dict:
    """Two reviewers fill `<column>_A` and `<column>_B` with s/n. Returns yes-rates and their agreement."""
    a = [answer(r.get(f"{column}_A")) for r in rows]
    b = [answer(r.get(f"{column}_B")) for r in rows]
    ans_a = [x for x in a if x is not None]
    ans_b = [x for x in b if x is not None]
    both = [(x, y) for x, y in zip(a, b) if x is not None and y is not None]
    rate_a, rate_b = rate(sum(ans_a), len(ans_a)), rate(sum(ans_b), len(ans_b))
    rates = [r for r in (rate_a, rate_b) if r is not None]
    return {
        "rows": len(rows), "answered_A": len(ans_a), "answered_B": len(ans_b),
        "yes_rate_A": rate_a, "yes_rate_B": rate_b,
        "yes_rate_mean": round(sum(rates) / len(rates), 3) if rates else None,
        "agreement": rate(sum(1 for x, y in both if x == y), len(both)),
    }


def stamp() -> str:
    return time.strftime("%Y%m%d-%H%M%S")
