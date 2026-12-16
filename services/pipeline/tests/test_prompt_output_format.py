"""The model must be told the JSON shape each schema requires (bug found on 2026-12-14 with a real model:
the `## Saída` section was never sent, so extraction, prerequisite judging and the gate always failed)."""
from __future__ import annotations

import json

import pytest

from app.banca import QUESTION_SCHEMA as BANCA_SCHEMA
from app.concept_links import SCHEMA as PREREQ_SCHEMA
from app.gate import GATE_SCHEMA
from app.judgment import SCHEMA as JUDGE_SCHEMA
from app.pipeline.extract import SCHEMA as CLAIMS_SCHEMA
from app.pipeline.extract import load_prompt
from app.pipeline.extract_concepts import SCHEMA as CONCEPTS_SCHEMA
from app.pipeline.llm_client import GeminiClient, LLMError
from app.pipeline.relate import CLASSIFY_SCHEMA, VERIFY_SCHEMA

CASES = [
    ("extract_claims.md", CLAIMS_SCHEMA),
    ("extract_concepts.md", CONCEPTS_SCHEMA),
    ("classify_relation.md", CLASSIFY_SCHEMA),
    ("verify_relation.md", VERIFY_SCHEMA),
    ("suggest_prerequisites.md", PREREQ_SCHEMA),
    ("socratic_gate.md", GATE_SCHEMA),
    ("judge_text.md", JUDGE_SCHEMA),
    ("banca_defense.md", BANCA_SCHEMA),
]


@pytest.mark.parametrize("name,schema", CASES, ids=[c[0] for c in CASES])
def test_system_text_names_every_required_key(name, schema):
    version, system, _ = load_prompt(name)
    if name != "judge_text.md":  # born after the fix; the others were re-versioned when their format reached the model
        assert version != "v0.1"
    assert "Formato da resposta:" in system
    for key in schema["required"]:
        assert f'"{key}"' in system, key


def test_claims_format_lists_the_fields_of_each_claim():
    _, system, _ = load_prompt("extract_claims.md")
    for field in ("concept", "statement", "quote", "page", "scope", "certainty"):
        assert f'"{field}"' in system
    assert "prototype/schemas.py" not in system  # a file path means nothing to the model


def test_notes_for_humans_are_not_sent():
    _, system, template = load_prompt("verify_relation.md")
    assert "Regra de uso" not in system and "Regra de uso" not in template


def test_schema_error_message_never_carries_the_model_answer():
    secret = "Trecho privado do artigo do aluno que nao pode ir para log"

    def transport(url, headers, body):  # answers with a bare list, the shape that broke extraction
        text = json.dumps([{"concept": "X", "statement": secret, "quote": secret}])
        return json.dumps({"candidates": [{"content": {"parts": [{"text": text}]}}]})

    client = GeminiClient(api_key="test-key", model="test-model", transport=transport, sleep=lambda s: None)
    with pytest.raises(LLMError) as info:
        client.complete_json("s", "u", CLAIMS_SCHEMA)
    assert "schema" in str(info.value)
    assert secret not in str(info.value) and "Trecho" not in str(info.value)


@pytest.mark.parametrize("name,schema,field", [
    ("classify_relation.md", CLASSIFY_SCHEMA, "relation"),
    ("verify_relation.md", VERIFY_SCHEMA, "verdict"),
], ids=["classify", "verify"])
def test_enum_fields_list_every_allowed_word(name, schema, field):
    """The model answered "apoiadora" when the format only said "relation": "..." (2026-12-14)."""
    _, system, _ = load_prompt(name)
    for word in schema["properties"][field]["enum"]:
        assert f'"{word}"' in system, word


def test_claims_format_lists_every_certainty():
    from app.pipeline.schemas import Certainty

    _, system, _ = load_prompt("extract_claims.md")
    for c in Certainty:
        assert f'"{c.value}"' in system
