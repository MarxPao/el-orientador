"""AI Diagnostics, Live Probe & Local Ollama RAM-Safe Window Estimator.

Adapted from:
- de-jure/janela_local.py (RAM-budgeted context window calculation for Ollama KV cache)
- teacher-ai-app/byokValidator.ts (real-time probe with latency measurement & error classification)
"""
from __future__ import annotations

import ctypes
import json
import os
import sys
import time
import urllib.error
import urllib.request
from typing import Any

from .llm_gateway import LLMUnavailable, call_json

GIB = 1024 ** 3
SYSTEM_RESERVE_BYTES = int(1.5 * GIB)
OLLAMA_MARGIN_BYTES = int(0.5 * GIB)
WINDOW_MIN = 4096
WINDOW_MAX = 32_768
OLLAMA_LOOPBACK_URL = "http://127.0.0.1:11434"

_PROBE_SCHEMA = {
    "type": "object",
    "required": ["ok"],
    "properties": {"ok": {"type": "boolean"}},
}


def get_available_ram_bytes() -> int | None:
    """Inspect free physical RAM offline using OS primitives (no subprocesses)."""
    if sys.platform == "win32":
        try:
            class _MemStatus(ctypes.Structure):
                _fields_ = [
                    ("dwLength", ctypes.c_ulong),
                    ("dwMemoryLoad", ctypes.c_ulong),
                    ("ullTotalPhys", ctypes.c_ulonglong),
                    ("ullAvailPhys", ctypes.c_ulonglong),
                    ("ullTotalPageFile", ctypes.c_ulonglong),
                    ("ullAvailPageFile", ctypes.c_ulonglong),
                    ("ullTotalVirtual", ctypes.c_ulonglong),
                    ("ullAvailVirtual", ctypes.c_ulonglong),
                    ("sullAvailExtendedVirtual", ctypes.c_ulonglong),
                ]

            stat = _MemStatus()
            stat.dwLength = ctypes.sizeof(_MemStatus)
            if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(stat)):  # type: ignore[attr-defined]
                return int(stat.ullAvailPhys)
        except Exception:
            return None
    try:
        with open("/proc/meminfo", encoding="utf-8") as fh:
            for line in fh:
                if line.startswith("MemAvailable:"):
                    kb = int(line.split()[1])
                    return kb * 1024
    except OSError:
        return None
    return None


def estimate_local_ollama_window(
    ram_available_bytes: int | None = None,
    model_size_bytes: int = 2_000_000_000,
    layers: int = 28,
    kv_heads: int = 8,
    head_dim: int = 128,
) -> dict[str, Any]:
    """Estimate safe Ollama context window (fp16 KV cache) from available RAM."""
    if ram_available_bytes is None:
        ram_available_bytes = get_available_ram_bytes()

    bytes_per_token = max(1, 2 * layers * kv_heads * head_dim * 2)
    if ram_available_bytes is None:
        return {
            "ram_available_gb": None,
            "bytes_per_token": bytes_per_token,
            "safe_window": WINDOW_MIN,
            "fits_minimum": True,
            "note": "RAM livre não informada; janela conservadora padrão (4096).",
        }

    headroom = ram_available_bytes - SYSTEM_RESERVE_BYTES - OLLAMA_MARGIN_BYTES - model_size_bytes
    if headroom <= 0:
        return {
            "ram_available_gb": round(ram_available_bytes / GIB, 2),
            "bytes_per_token": bytes_per_token,
            "safe_window": 0,
            "fits_minimum": False,
            "note": "RAM livre insuficiente para carregar o modelo local com folga de sistema.",
        }

    raw_tokens = int(headroom // bytes_per_token)
    # Snap down to nearest 1024 step, clamped to [0 or WINDOW_MIN .. WINDOW_MAX]
    if raw_tokens < WINDOW_MIN:
        return {
            "ram_available_gb": round(ram_available_bytes / GIB, 2),
            "bytes_per_token": bytes_per_token,
            "safe_window": 0,
            "fits_minimum": False,
            "note": f"Cabe apenas ~{raw_tokens} tokens (< mínimo {WINDOW_MIN}).",
        }
    safe_window = min(WINDOW_MAX, (raw_tokens // 1024) * 1024)
    return {
        "ram_available_gb": round(ram_available_bytes / GIB, 2),
        "bytes_per_token": bytes_per_token,
        "safe_window": safe_window,
        "fits_minimum": True,
        "note": f"Janela segura estimada em {safe_window} tokens para execução 100% local.",
    }


def check_ollama_local(timeout: float = 0.6) -> dict[str, Any]:
    """Non-blocking loopback check for local Ollama server (127.0.0.1:11434 only)."""
    window_est = estimate_local_ollama_window()
    url = os.environ.get("OLLAMA_URL", OLLAMA_LOOPBACK_URL).rstrip("/")
    if not (url.startswith("http://127.0.0.1") or url.startswith("http://localhost")):
        url = OLLAMA_LOOPBACK_URL
    try:
        req = urllib.request.Request(f"{url}/api/tags", method="GET")
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        models = [m.get("name") for m in payload.get("models") or [] if isinstance(m, dict) and m.get("name")]
        return {
            "available": True,
            "endpoint": url,
            "models": models[:12],
            **window_est,
        }
    except (OSError, ValueError, urllib.error.URLError):
        return {
            "available": False,
            "endpoint": url,
            "models": [],
            **window_est,
        }


def _classify_probe_error(exc: Exception) -> tuple[str, str]:
    parts = [str(exc)]
    cur: BaseException | None = exc
    while cur is not None:
        parts.append(str(cur))
        cur = getattr(cur, "__cause__", None) or getattr(cur, "__context__", None)
    blob = " ".join(parts).lower()

    if "circuito aberto" in blob or "circuit" in blob:
        return "circuit_open", "Circuito de proteção aberto após falhas seguidas. Aguarde ~60s."
    if any(k in blob for k in ("401", "403", "invalid_key", "api key", "chave de api", "permission", "unauthenticated")):
        return "invalid_key", "Chave de API inválida ou sem permissão no provedor configurado (LLM_API_KEY)."
    if any(k in blob for k in ("429", "quota", "rate limit", "resource_exhausted", "cota")):
        return "quota_exceeded", "Cota ou limite de requisições por minuto (RPM) do provedor atingido."
    return "network_error", "Falha de comunicação ou resposta inválida ao sondar o provedor de IA."


def build_ai_health(client: Any, probe: bool = False) -> dict[str, Any]:
    """Return honest AI configuration, circuit-breaker state, optional live probe latency, and Ollama estimate."""
    ollama = check_ollama_local()
    if client is None:
        return {
            "configured": False,
            "available": False,
            "circuit_open": False,
            "primary_model": None,
            "fast_model": None,
            "fallback_model": None,
            "last_model_used": None,
            "last_fallback_triggered": False,
            "status_code": "not_configured",
            "message": "IA não configurada neste servidor (LLM_API_KEY ausente). Os fluxos determinísticos continuam ativos.",
            "latency_ms": None,
            "local_ollama": ollama,
        }

    primary_model = getattr(client, "model", None)
    fast_model = getattr(client, "fast_model", None)
    fallback_model = getattr(client, "fallback_model", None)
    circuit_open = bool(getattr(client, "circuit_open", False))
    available = bool(getattr(client, "available", True))

    if circuit_open or not available:
        return {
            "configured": True,
            "available": False,
            "circuit_open": True,
            "primary_model": primary_model,
            "fast_model": fast_model,
            "fallback_model": fallback_model,
            "last_model_used": getattr(client, "last_model_used", primary_model),
            "last_fallback_triggered": bool(getattr(client, "last_fallback_triggered", False)),
            "status_code": "circuit_open",
            "message": "Provedor em pausa temporária de proteção após falhas seguidas.",
            "latency_ms": None,
            "local_ollama": ollama,
        }

    if not probe:
        return {
            "configured": True,
            "available": True,
            "circuit_open": False,
            "primary_model": primary_model,
            "fast_model": fast_model,
            "fallback_model": fallback_model,
            "last_model_used": getattr(client, "last_model_used", primary_model),
            "last_fallback_triggered": bool(getattr(client, "last_fallback_triggered", False)),
            "status_code": "ready",
            "message": f"Provedor configurado ({primary_model}). Execute uma sonda se quiser medir latência e cota agora.",
            "latency_ms": None,
            "local_ollama": ollama,
        }

    started = time.monotonic()
    probe_model = fast_model or primary_model
    try:
        call_json(
            client,
            'Responda apenas JSON: {"ok": true}.',
            "Confirme conexão operacional.",
            _PROBE_SCHEMA,
            operation="health_probe",
            temperature=0.0,
            model_override=probe_model if fast_model else None,
        )
        latency_ms = int((time.monotonic() - started) * 1000)
        return {
            "configured": True,
            "available": True,
            "circuit_open": False,
            "primary_model": primary_model,
            "fast_model": fast_model,
            "fallback_model": fallback_model,
            "last_model_used": getattr(client, "last_model_used", probe_model),
            "last_fallback_triggered": bool(getattr(client, "last_fallback_triggered", False)),
            "status_code": "ready",
            "message": f"Conexão verificada com sucesso em {latency_ms} ms.",
            "latency_ms": latency_ms,
            "local_ollama": ollama,
        }
    except (LLMUnavailable, RuntimeError, Exception) as exc:
        latency_ms = int((time.monotonic() - started) * 1000)
        code, msg = _classify_probe_error(exc)
        return {
            "configured": True,
            "available": False,
            "circuit_open": bool(getattr(client, "circuit_open", False)) or code == "circuit_open",
            "primary_model": primary_model,
            "fast_model": fast_model,
            "fallback_model": fallback_model,
            "last_model_used": getattr(client, "last_model_used", probe_model),
            "last_fallback_triggered": bool(getattr(client, "last_fallback_triggered", False)),
            "status_code": code,
            "message": msg,
            "latency_ms": latency_ms,
            "local_ollama": ollama,
        }
