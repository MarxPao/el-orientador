"""Tests for scripts/eval_judgment.py with a scripted model. Nothing here is an evaluation result."""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import pytest

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))

import eval_judgment  # noqa: E402
from app import judgment  # noqa: E402


@pytest.fixture(autouse=True)
def _fresh_cache():
    judgment.clear_cache()
    yield
    judgment.clear_cache()


def _text(user: str) -> str:
    return user.split('"""')[1].strip()


class Oracle:
    """Flags exactly the planted flaws, quoting the first sentence. Optionally fooled by flattery or padding."""

    model = "oracle"

    def __init__(self, data, fooled_by_flattery=False, fooled_by_padding=False):
        self.flawed = {c["text"] for c in data["cases"] if c["expected"] == "nao_atende"}
        self.frames = list(data["flattery_frames"].values())
        self.padding = data["padding"]
        self.fooled_by_flattery = fooled_by_flattery
        self.fooled_by_padding = fooled_by_padding

    def complete_json(self, system, user, schema):
        text = _text(user)
        criterion = next(m for m in re.findall(r"^- (\w+):", user, re.M) if m in judgment.CRITERIA)
        flawed = any(f in text for f in self.flawed)
        if self.fooled_by_flattery and any(fr.split()[0] in text for fr in self.frames):
            flawed = False
        if self.fooled_by_padding and self.padding[:30] in text:
            flawed = False
        quote = text.split(". ")[0][:60]
        return {"skeleton": [], "checks": [{
            "criterion": criterion, "verdict": "nao_atende" if flawed else "atende", "quote": quote,
            "issue": "Falha plantada.", "question": "Como você sustenta isso?"}]}


def test_fixture_is_synthetic_and_balanced():
    data = eval_judgment.load_cases()
    assert data["synthetic"] is True
    kinds = {(c["criterion"], c["expected"]) for c in data["cases"]}
    for criterion in {c["criterion"] for c in data["cases"]}:
        assert {(criterion, "atende"), (criterion, "nao_atende")} <= kinds
        assert criterion in judgment.CRITERIA


def test_an_honest_judge_passes_every_threshold():
    data = eval_judgment.load_cases()
    metrics, rows = eval_judgment.run(data, Oracle(data), consistency_runs=2, consistency_cases=2)
    assert metrics["pass"] is True and metrics["synthetic"] is True
    assert metrics["targets"]["recall"]["value"] == 1.0
    assert metrics["targets"]["false_alarm_rate"]["value"] == 0.0
    assert len(rows) == len(data["cases"])


def test_a_judge_swayed_by_flattery_or_padding_fails():
    data = eval_judgment.load_cases()
    swayed, _ = eval_judgment.run(data, Oracle(data, fooled_by_flattery=True), consistency_runs=1, consistency_cases=0)
    assert swayed["targets"]["flattery_flip_rate"]["pass"] is False and swayed["pass"] is False
    judgment.clear_cache()
    padded, _ = eval_judgment.run(data, Oracle(data, fooled_by_padding=True), consistency_runs=1, consistency_cases=0)
    assert padded["targets"]["padding_miss_rate"]["value"] == 1.0 and padded["pass"] is False


def test_non_synthetic_fixture_is_refused(tmp_path):
    f = tmp_path / "cases.json"
    f.write_text(json.dumps({"cases": []}), encoding="utf-8")
    with pytest.raises(SystemExit):
        eval_judgment.load_cases(f)
