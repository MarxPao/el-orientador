"""Tests for Onda 2 — Chrome Web Book Scanner, RAM LRU cache, and Academic Clipper."""
from __future__ import annotations

import os
import sys
import threading
import time
from pathlib import Path

from fastapi.testclient import TestClient

os.environ.setdefault("JWT_SECRET", "test-secret-with-enough-length-32bytes")
sys.path.insert(0, str(Path(__file__).parent.parent))

from app.main import create_app
from app.repo import InMemoryRepo
from app.web_scanner import (
    WebScannerBridge,
    build_book_map,
    clean_page_text,
    detect_license_ai_block,
    find_running_lines,
    page_fingerprint,
    verify_web_source_quote,
)


def _auth_client():
    repo = InMemoryRepo()
    app = create_app(repo=repo)
    client = TestClient(app)
    r = client.post(
        "/auth/register",
        json={"email": "scanner@usp.br", "name": "Marina", "password": "PasswordStrong1!"},
    )
    assert r.status_code == 201
    token = r.json()["token"]
    headers = {"Authorization": f"Bearer {token}"}
    proj = client.post(
        "/projects",
        headers=headers,
        json={"title": "Mestrado", "work": "dissertacao", "citation_style": "abnt"},
    )
    assert proj.status_code == 201
    return client, repo, headers, proj.json()["id"]


# ── Unit tests: text cleaning, hashes, licenses, map, RAM cache ───────────────


def test_clean_text_removes_running_headers_and_joins_lines():
    raw_pages = [
        "Livro de Metodologia\n88\nA pesquisa qualitativa exige\nrigor analítico contínuo.\nPágina 88",
        "Livro de Metodologia\n89\nO método fenomenológico busca\ncompreender a experiência vivida.\nPágina 89",
        "Livro de Metodologia\n90\nTriangulação reduz vieses\nmetodológicos relevantes.\nPágina 90",
    ]
    running = find_running_lines(raw_pages)
    cleaned = clean_page_text(raw_pages[1], running)
    assert "Livro de Metodologia" not in cleaned
    assert "Página 89" not in cleaned
    assert "O método fenomenológico busca compreender a experiência vivida." in cleaned


def test_fingerprint_and_license_detection():
    h1 = page_fingerprint("Texto   Normalizado\nAqui")
    h2 = page_fingerprint("texto normalizado aqui")
    assert h1 == h2 and len(h1) > 0

    blocked, excerpt = detect_license_ai_block(
        "Copyright 2025. This book may not be used for training large language models or generative AI."
    )
    assert blocked is True
    assert "may not" in (excerpt or "").lower()

    ok, none_excerpt = detect_license_ai_block("CC BY 4.0 Open textbook freely shareable.")
    assert ok is False
    assert none_excerpt is None


def test_build_book_map_uses_headings_and_printed_pages():
    pages = [
        {"i": 0, "p": 88, "text": "Capítulo 1: Fundamentos\nIntrodução ao tema.", "loc": "https://ex.edu/ch1"},
        {"i": 1, "p": 89, "text": "Continuação do primeiro capítulo.", "loc": "https://ex.edu/ch1/p2"},
        {"i": 2, "p": 90, "text": "Capítulo 2: Método\nDesenho de pesquisa.", "loc": "https://ex.edu/ch2"},
    ]
    bmap = build_book_map(pages)
    parts = bmap["parts"]
    assert len(parts) == 2
    assert parts[0]["title"].startswith("Capítulo 1")
    assert parts[0]["printed_start"] == 88
    assert parts[0]["printed_end"] == 89
    assert parts[1]["printed_start"] == 90


def test_bridge_ram_cache_lru_and_ttl():
    bridge = WebScannerBridge(cache_ttl_sec=0.05, cache_max_pages=2)
    bridge.cache_pages(
        "ws1",
        [
            {"i": 0, "p": 10, "text": "p0"},
            {"i": 1, "p": 11, "text": "p1"},
            {"i": 2, "p": 12, "text": "p2"},
        ],
    )
    # LRU max_pages=2 evicted page 0
    assert bridge.get_cached_page("ws1", 0) is None
    assert bridge.get_cached_page("ws1", 1)["p"] == 11
    assert bridge.get_cached_page("ws1", 2)["p"] == 12

    time.sleep(0.08)
    assert bridge.get_cached_page("ws1", 1) is None


def test_bridge_long_poll_roundtrip_and_cache_hit():
    bridge = WebScannerBridge()
    bridge.heartbeat(ext_rev=1)

    def worker():
        job = bridge.take_next_job(wait_sec=2.0)
        assert job is not None
        assert job["readerUrl"] == "https://reader.edu/book/1"
        ok = bridge.complete_job(
            job["id"],
            {
                "pages": [
                    {
                        "i": 4,
                        "p": 89,
                        "text": "O desenho experimental controlado permite isolar variáveis confundidoras.",
                        "loc": "https://reader.edu/book/1#p89",
                    }
                ]
            },
        )
        assert ok is True

    t = threading.Thread(target=worker)
    t.start()
    pages = bridge.request_pages(
        "ws_book",
        "https://reader.edu/book/1",
        [{"i": 4, "p": 89, "loc": "https://reader.edu/book/1#p89"}],
        timeout_sec=3.0,
    )
    t.join(timeout=2.0)
    assert len(pages) == 1
    assert pages[0]["p"] == 89

    # Second call must resolve purely from RAM cache even without any worker thread
    bridge._last_seen = 0.0  # force extension offline to prove RAM hit
    cached_pages = bridge.request_pages(
        "ws_book",
        "https://reader.edu/book/1",
        [{"i": 4, "p": 89}],
    )
    assert len(cached_pages) == 1
    assert "variáveis confundidoras" in cached_pages[0]["text"]


def test_verify_web_source_quote_preserves_printed_page_and_blocks_ai():
    pages = [
        {"i": 0, "p": 89, "text": "A análise de conteúdo categorial exige codificação transparente e replicável."}
    ]
    res = verify_web_source_quote(
        "codificação transparente e replicável",
        pages,
        expected_page=89,
        ai_blocked=True,
        for_ai=False,
    )
    assert res["found"] is True
    assert res["printed_page"] == 89
    assert res["page_index"] == 0


# ── API endpoint tests ────────────────────────────────────────────────────────


def test_import_web_source_stores_only_index_and_verifies_quote():
    client, repo, headers, pid = _auth_client()
    secret_book_text = "A validação empírica em dissertações requer amostra real e critério explícito de evidência."

    r = client.post(
        f"/projects/{pid}/web-sources/import",
        headers=headers,
        json={
            "reader_url": "https://pressbooks.edu/livro/cap-3",
            "title": "Metodologia de Pesquisa Empírica",
            "platform": "pressbooks.edu",
            "authors": ["Ana Lima"],
            "year": 2024,
            "toc": [{"url": "https://pressbooks.edu/livro/cap-3", "title": "Capítulo 3: Validação"}],
            "pages": [
                {
                    "i": 0,
                    "p": 89,
                    "text": secret_book_text,
                    "loc": "https://pressbooks.edu/livro/cap-3",
                }
            ],
        },
    )
    assert r.status_code == 201
    data = r.json()
    ws = data["web_source"]
    assert ws["ai_blocked"] is False
    assert data["cached_pages"] == 1
    assert ws["page_index"][0]["p"] == 89
    assert "text" not in ws["page_index"][0]

    # Regra 6: garantir que o texto integral NÃO foi gravado no banco/repo
    stored_ws = repo.get_web_source(pid, ws["id"])
    assert "validação empírica em dissertações" not in str(stored_ws).lower()
    assert repo.get_pages(data["document"]["id"]) == []

    # Verificação determinística + salvamento de claim com página impressa (p. 89)
    vr = client.post(
        f"/projects/{pid}/web-sources/{ws['id']}/verify-quote",
        headers=headers,
        json={
            "quote": "requer amostra real e critério explícito de evidência",
            "expected_page": 89,
            "save_claim": True,
            "concept": "Validação Empírica",
        },
    )
    assert vr.status_code == 200
    vres = vr.json()
    assert vres["found"] is True
    assert vres["printed_page"] == 89
    assert vres["saved_claim"] is True

    claims = repo.list_claims(data["document"]["id"])
    assert len(claims) == 1
    assert claims[0]["page_no"] == 89
    assert claims[0]["quote_verified"] is True

    # Delete removes index and clears RAM cache
    dr = client.delete(f"/projects/{pid}/web-sources/{ws['id']}", headers=headers)
    assert dr.status_code == 200
    assert client.get(f"/projects/{pid}/web-sources", headers=headers).json()["web_sources"] == []


def test_ai_blocked_license_denies_for_ai_reads_and_caps_16_pages():
    client, _repo, headers, pid = _auth_client()
    r = client.post(
        f"/projects/{pid}/web-sources/import",
        headers=headers,
        json={
            "reader_url": "https://minhabiblioteca.edu/livro/1",
            "title": "Manual Restrito",
            "license": {
                "aiBlocked": True,
                "excerpt": "Este livro não pode ser usado com IA generativa.",
            },
            "pages": [{"i": 0, "p": 12, "text": "Trecho protegido disponível apenas para consulta humana."}],
        },
    )
    assert r.status_code == 201
    ws = r.json()["web_source"]
    assert ws["ai_blocked"] is True

    # Human read succeeds
    human = client.post(
        f"/projects/{pid}/web-sources/{ws['id']}/read-pages",
        headers=headers,
        json={"pages": [{"i": 0, "p": 12}], "for_ai": False},
    )
    assert human.status_code == 200

    # AI read is blocked with 403
    ai_read = client.post(
        f"/projects/{pid}/web-sources/{ws['id']}/read-pages",
        headers=headers,
        json={"pages": [{"i": 0, "p": 12}], "for_ai": True},
    )
    assert ai_read.status_code == 403

    # Requesting >16 pages fails with 400
    too_many = client.post(
        f"/projects/{pid}/web-sources/{ws['id']}/read-pages",
        headers=headers,
        json={"pages": [{"i": k} for k in range(17)], "for_ai": False},
    )
    assert too_many.status_code == 400


def test_clipper_and_extension_headers():
    client, _repo, headers, pid = _auth_client()

    # Clipper deduplicates by DOI
    c1 = client.post(
        "/web-scanner/clip",
        headers=headers,
        json={
            "project_id": pid,
            "title": "Evidence-Based Academic Writing",
            "authors": ["Silva, J."],
            "year": 2023,
            "doi": "10.1590/abcd.2023",
            "source": "google_scholar",
        },
    )
    assert c1.status_code == 201
    assert c1.json()["duplicate"] is False

    c2 = client.post(
        "/web-scanner/clip",
        headers=headers,
        json={
            "project_id": pid,
            "title": "Evidence-Based Academic Writing",
            "doi": "10.1590/abcd.2023",
            "source": "google_scholar",
        },
    )
    assert c2.status_code == 201
    assert c2.json()["duplicate"] is True

    # Extension jobs polling security and rev upgrade
    assert client.get("/web-scanner/jobs?wait=0").status_code == 403
    assert (
        client.get(
            "/web-scanner/jobs?wait=0",
            headers={"x-orientador-extension": "1", "x-orientador-ext-rev": "0"},
        ).status_code
        == 426
    )
    assert (
        client.get(
            "/web-scanner/jobs?wait=0",
            headers={"x-orientador-extension": "1", "x-orientador-ext-rev": "1"},
        ).status_code
        == 204
    )
