"""Tests for /opportunities/search endpoint and helper logic."""
import os
import sys
from pathlib import Path
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

os.environ.setdefault("JWT_SECRET", "test-secret-with-enough-length-32bytes")
sys.path.insert(0, str(Path(__file__).parent.parent))

from app.main import create_app
from app.repo import InMemoryRepo
from app.routers.opportunities import (
    _build_query,
    _extract_deadline,
    _guess_opp_type,
)


@pytest.fixture
def client():
    return TestClient(create_app(InMemoryRepo()))


# ── Helper unit tests ───────────────────────────────────────────────────────

def test_extract_deadline_slash_format():
    text = "Inscrições até 15/03/2026. Resultado em abril."
    assert _extract_deadline(text) == "2026-03-15"


def test_extract_deadline_verbal_format():
    text = "prazo: 10 de junho de 2026 para envio do projeto"
    assert _extract_deadline(text) == "2026-06-10"


def test_extract_deadline_none_when_absent():
    assert _extract_deadline("Edital de mestrado 2026 sem data explícita") is None


def test_guess_opp_type_mestrado():
    assert _guess_opp_type("Edital mestrado em Computação", "") == "mestrado"


def test_guess_opp_type_ic():
    assert _guess_opp_type("Bolsa de iniciação científica PIBIC", "") == "ic"


def test_guess_opp_type_unknown():
    assert _guess_opp_type("Concurso público municipal", "nenhum termo acadêmico") is None


def test_build_query_capes():
    q = _build_query("capes", "mestrado", "computação", "", "")
    assert "capes" in q.lower() or "CAPES" in q
    assert "mestrado" in q.lower()


def test_build_query_institution():
    q = _build_query("institution", "all", "", "UFJF", "")
    assert "UFJF" in q


def test_build_query_state_funder():
    q = _build_query("state_funder", "all", "", "", "fapesp")
    assert "FAPESP" in q


def test_build_query_cnpq():
    q = _build_query("cnpq", "doutorado", "", "", "")
    assert "CNPq" in q or "cnpq" in q.lower()
    assert "doutorado" in q.lower()


# ── API endpoint tests ──────────────────────────────────────────────────────

def _mock_search(query, limit=10):
    return [
        {
            "title": "Edital CAPES Mestrado 2026",
            "url": "https://capes.gov.br/editais/mestrado-2026",
            "snippet": "Inscrições até 20/04/2026 para bolsas de mestrado.",
        },
        {
            "title": "Bolsa de Pós-doutorado CNPq",
            "url": "https://cnpq.br/bolsas/pos-doutorado",
            "snippet": "Chamada aberta para pesquisadores sênior.",
        },
    ]


def test_search_all_returns_results(client):
    with patch("app.routers.opportunities._search_web", side_effect=_mock_search):
        r = client.post("/opportunities/search", json={"source": "all", "query": "bolsa"})
    assert r.status_code == 200
    body = r.json()
    assert body["total"] == 2
    assert len(body["results"]) == 2
    assert body["results"][0]["title"] == "Edital CAPES Mestrado 2026"


def test_search_deadline_extracted(client):
    with patch("app.routers.opportunities._search_web", side_effect=_mock_search):
        r = client.post("/opportunities/search", json={"source": "all"})
    body = r.json()
    first = body["results"][0]
    assert first["deadline_guess"] == "2026-04-20"


def test_search_opp_type_guess(client):
    with patch("app.routers.opportunities._search_web", side_effect=_mock_search):
        r = client.post("/opportunities/search", json={"source": "capes", "opp_type": "mestrado"})
    body = r.json()
    assert body["results"][0]["opp_type_guess"] == "mestrado"


def test_search_source_label_capes(client):
    with patch("app.routers.opportunities._search_web", side_effect=_mock_search):
        r = client.post("/opportunities/search", json={"source": "capes"})
    assert r.json()["results"][0]["source_label"] == "CAPES"


def test_search_institution_missing_params(client):
    r = client.post(
        "/opportunities/search",
        json={"source": "institution", "institution": "", "query": ""},
    )
    assert r.status_code == 400


def test_search_empty_web_returns_400_like(client):
    with patch("app.routers.opportunities._search_web", return_value=[]):
        r = client.post("/opportunities/search", json={"source": "all", "query": "xyz"})
    assert r.status_code == 200
    assert r.json()["total"] == 0


def test_query_used_included(client):
    with patch("app.routers.opportunities._search_web", side_effect=_mock_search):
        r = client.post("/opportunities/search", json={"source": "capes", "query": "biologia"})
    body = r.json()
    assert "query_used" in body
    assert "biologia" in body["query_used"].lower() or "capes" in body["query_used"].lower()
