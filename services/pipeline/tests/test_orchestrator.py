"""Tests for Hydrogen cascade fallback, think-tag stripping, and the academic agent orchestrator."""
import json
import sys
import urllib.error
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))

from app.llm_gateway import LLMGateway  # noqa: E402
from app.orchestrator import (  # noqa: E402
    build_honest_diagnostic,
    get_orchestration_telemetry,
    reset_orchestration_telemetry,
    resolve_operation_tier,
    run_verified_json,
    verify_academic_output,
)
from app.pipeline.llm_client import GeminiClient, _clean_json_text  # noqa: E402

SCHEMA = {"type": "object", "properties": {"synthesis": {"type": "string"}}, "required": ["synthesis"]}


def _gemini_payload(obj: dict, *, prefix: str = "") -> str:
    txt = f"{prefix}{json.dumps(obj)}"
    return json.dumps({"candidates": [{"content": {"parts": [{"text": txt}]}}]})


class _MockTransport:
    def __init__(self, responses):
        self.responses = list(responses)
        self.calls = []

    def __call__(self, url, headers, body):
        payload = json.loads(body)
        self.calls.append((url, payload))
        resp = self.responses.pop(0)
        if isinstance(resp, Exception):
            raise resp
        return resp


def test_clean_json_text_strips_think_and_fences():
    raw = "<think>raciocínio interno aqui</think>\n```json\n{\"synthesis\": \"ok\"}\n```"
    assert json.loads(_clean_json_text(raw)) == {"synthesis": "ok"}


def test_gemini_client_cascades_on_429_and_503_with_cooldown():
    now = [100.0]
    err_429 = urllib.error.HTTPError("u", 429, "rate limit", {}, None)
    err_503 = urllib.error.HTTPError("u", 503, "high demand", {}, None)
    t = _MockTransport([
        err_429,
        _gemini_payload({"synthesis": "via fallback 1"}),
        err_503,  # second call hits cooldown immediately? No: model-A is already cooled down, so it skips directly!
    ])
    c = GeminiClient(
        api_key="test-key",
        model="gemini-4-hydrogen",
        fallback_model="gemini-3.5-flash-lite",
        transport=t,
        sleep=lambda s: None,
        clock=lambda: now[0],
    )

    out1 = c.complete_json("Sys", "User", SCHEMA, thinking_level="low")
    assert out1 == {"synthesis": "via fallback 1"}
    assert c.last_model_used == "gemini-3.5-flash-lite"
    assert c.last_fallback_triggered is True
    assert "gemini-4-hydrogen:generateContent" in t.calls[0][0]
    assert t.calls[0][1]["generationConfig"]["thinkingConfig"] == {"thinkingLevel": "low"}
    assert "gemini-3.5-flash-lite:generateContent" in t.calls[1][0]
    assert "thinkingConfig" not in t.calls[1][1]["generationConfig"]

    # While primary is in cooldown, next call goes straight to fallback (skips burning a 429 call)
    t2 = _MockTransport([_gemini_payload({"synthesis": "cached cooldown"})])
    c._transport = t2
    out2 = c.complete_json("Sys", "User", SCHEMA, thinking_level="medium")
    assert out2 == {"synthesis": "cached cooldown"}
    assert len(t2.calls) == 1
    assert "gemini-3.5-flash-lite:generateContent" in t2.calls[0][0]

    # Same on 503 after cooldown expires
    now[0] = 200.0
    t3 = _MockTransport([err_503, _gemini_payload({"synthesis": "recovered via fallback"})])
    c._transport = t3
    assert c.complete_json("Sys", "User", SCHEMA) == {"synthesis": "recovered via fallback"}
    assert c.last_model_used == "gemini-3.5-flash-lite"


def test_verify_academic_output_catches_loops_urls_think_and_missing_anchors():
    good_input = "Fonte: (Silva, 2023, p. 12). Evidência sobre manutenção preventiva."
    res_bad = verify_academic_output(
        good_input,
        "<think>hmm</think> Veja em https://site-inventado.example.com. "
        "Esta frase repetida aparece aqui. Esta frase repetida aparece aqui. Esta frase repetida aparece aqui.",
        required_anchors=["(Silva, 2023, p. 12)"],
    )
    assert not res_bad.ok
    joined = " | ".join(res_bad.failures)
    assert "<think>" in joined
    assert "URL" in joined
    assert "repetição" in joined
    assert "(Silva, 2023, p. 12)" in joined

    res_ok = verify_academic_output(
        good_input,
        "A manutenção preventiva reduz falhas estruturais segundo a pesquisa (Silva, 2023, p. 12), "
        "indicando economia relevante na gestão pública escolar.",
        required_anchors=["(Silva, 2023, p. 12)"],
    )
    assert res_ok.ok, res_ok.failures


def test_run_verified_json_self_corrects_on_retry():
    reset_orchestration_telemetry()
    t = _MockTransport([
        # Attempt 1 misses mandatory citation anchor -> triggers 1 self-correction retry
        _gemini_payload({"synthesis": "A manutenção preventiva melhora os custos das escolas públicas no médio prazo."}),
        # Attempt 2 includes mandatory anchor -> succeeds
        _gemini_payload({"synthesis": "A manutenção preventiva reduz os custos emergenciais das escolas públicas (Silva, 2023, p. 12)."}),
    ])
    c = GeminiClient(
        api_key="test-key",
        model="gemini-4-hydrogen",
        fallback_model="gemini-3.5-flash-lite",
        transport=t,
        sleep=lambda s: None,
    )
    gw = LLMGateway(c)
    res = run_verified_json(
        gw,
        "Sintetize em português.",
        "Trecho A (Silva, 2023, p. 12): manutenção reduz custos.",
        SCHEMA,
        operation="compare_synthesis",
        text_fields=["synthesis"],
        required_anchors=["(Silva, 2023, p. 12)"],
        min_chars=30,
    )
    assert res.attempts == 2
    assert res.verification.ok is True
    assert "(Silva, 2023, p. 12)" in res.data["synthesis"]
    assert "ATENÇÃO — A tentativa anterior falhou nestes pontos" in t.calls[1][1]["contents"][0]["parts"][0]["text"]
    tel = get_orchestration_telemetry()
    assert tel["calls"] >= 1 and tel["retries"] >= 1


def test_operation_tiers_and_diagnostics():
    assert resolve_operation_tier("compare_synthesis") == ("primary", "medium")
    assert resolve_operation_tier("extract_claims") == ("primary", "low")
    assert resolve_operation_tier("summarize") == ("fast", "low")

    d429 = build_honest_diagnostic("reading_guide", RuntimeError("HTTP 429 quota exceeded"))
    assert d429["code"] == "RATE_LIMIT_429"
    d503 = build_honest_diagnostic("reading_guide", RuntimeError("HTTP 503 high demand"))
    assert d503["code"] == "HIGH_DEMAND_503"
