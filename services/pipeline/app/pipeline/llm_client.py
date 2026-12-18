"""T0.4 - Concrete LLMClient (Gemini REST API, stdlib only).

Config via environment:
  LLM_API_KEY   (required; GEMINI_API_KEY also accepted)
  LLM_MODEL     (default: gemini-2.0-flash)
  LLM_BASE_URL  (default: https://generativelanguage.googleapis.com/v1beta)
  EMBED_MODEL   (default: gemini-embedding-001)   EMBED_DIM (default: 768)

Also here: OpenAICompatClient, for providers that speak the OpenAI "chat completions" protocol. Grok (xAI) is the
first one (LLM_PROVIDER=grok). It has no embedding endpoint here: semantic search then uses the local model.

Privacy: prompts and responses are never logged; errors carry only status/reason.
"""
from __future__ import annotations

import http.client
import json
import os
import re
import threading
import time
import urllib.error
import urllib.request
from typing import Callable

import jsonschema

DEFAULT_MODEL = "gemini-2.0-flash"
DEFAULT_BASE_URL = "https://generativelanguage.googleapis.com/v1beta"
DEFAULT_EMBED_MODEL = "gemini-embedding-001"
DEFAULT_EMBED_DIM = 768
EMBED_BATCH = 50
MAX_RETRIES = 2  # retries after the first attempt (3 attempts total)
_COOLDOWN_429_SECONDS = 60.0
_COOLDOWN_503_SECONDS = 45.0
_COOLDOWN_TIMEOUT_SECONDS = 120.0
DEFAULT_TIMEOUT_SECONDS = float(os.environ.get("LLM_TIMEOUT_SECONDS", "90"))

_THINK_BLOCK_RE = re.compile(r"<think>[\s\S]*?(?:</think>|$)", re.I)
_JSON_FENCE_RE = re.compile(r"^```(?:json)?\s*|\s*```$", re.I)


def _clean_json_text(raw: str) -> str:
    """Strip <think> reasoning tags and markdown code fences before json.loads."""
    text = _THINK_BLOCK_RE.sub("", raw or "").strip()
    if text.startswith("```"):
        text = _JSON_FENCE_RE.sub("", text).strip()
    return text


def _supports_thinking_level(model_name: str) -> bool:
    low = (model_name or "").lower()
    return "gemini-4" in low or "gemini-2.5" in low

# transport(url, headers, body) -> response text; raises urllib.error.HTTPError on HTTP errors
Transport = Callable[[str, dict, bytes], str]


class LLMError(RuntimeError):
    """Raised when the LLM call fails after all retries."""


def _urllib_transport(url: str, headers: dict, body: bytes) -> str:
    req = urllib.request.Request(url, data=body, headers=headers, method="POST")
    with urllib.request.urlopen(req, timeout=DEFAULT_TIMEOUT_SECONDS) as resp:
        return resp.read().decode("utf-8")


class GeminiClient:
    def __init__(
        self,
        api_key: str | None = None,
        model: str | None = None,
        base_url: str | None = None,
        transport: Transport | None = None,
        sleep: Callable[[float], None] = time.sleep,
        fallback_model: str | None = None,
        fast_model: str | None = None,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.api_key = api_key or os.environ.get("LLM_API_KEY") or os.environ.get("GEMINI_API_KEY")
        if not self.api_key:
            raise LLMError("Chave de API ausente: defina a variável de ambiente LLM_API_KEY.")
        self.model = model or os.environ.get("LLM_MODEL") or DEFAULT_MODEL
        fb = (fallback_model if fallback_model is not None else os.environ.get("LLM_FALLBACK_MODEL") or "").strip()
        self.fallback_model: str | None = fb if fb and fb != self.model else None
        fast = (fast_model if fast_model is not None else os.environ.get("LLM_FAST_MODEL") or "").strip()
        self.fast_model: str | None = fast or self.fallback_model
        self.base_url = (base_url or os.environ.get("LLM_BASE_URL") or DEFAULT_BASE_URL).rstrip("/")
        self._transport = transport or _urllib_transport
        self._sleep = sleep
        self._clock = clock
        self._cooldown_lock = threading.Lock()
        self._cooldown_until: dict[str, float] = {}
        self.last_model_used: str = self.model
        self.last_fallback_triggered: bool = False
        self.embed_model = os.environ.get("EMBED_MODEL", DEFAULT_EMBED_MODEL)
        self.embed_dim = int(os.environ.get("EMBED_DIM", DEFAULT_EMBED_DIM))

    def _request_once(
        self,
        system: str,
        user: str,
        temperature: float,
        model: str | None = None,
        thinking_level: str | None = None,
    ) -> str:
        target_model = model or self.model
        gen_cfg: dict = {"temperature": temperature, "responseMimeType": "application/json"}
        if thinking_level and _supports_thinking_level(target_model):
            gen_cfg["thinkingConfig"] = {"thinkingLevel": thinking_level}
        body = {
            "systemInstruction": {"parts": [{"text": system}]},
            "contents": [{"role": "user", "parts": [{"text": user}]}],
            "generationConfig": gen_cfg,
        }
        url = f"{self.base_url}/models/{target_model}:generateContent"
        headers = {"Content-Type": "application/json", "x-goog-api-key": self.api_key}
        raw = self._transport(url, headers, json.dumps(body).encode("utf-8"))
        data = json.loads(raw)
        return data["candidates"][0]["content"]["parts"][0]["text"]

    def _candidate_models(self, model_override: str | None) -> list[str]:
        raw_list = [model_override, self.model, self.fallback_model]
        ordered: list[str] = []
        for m in raw_list:
            if m and m not in ordered:
                ordered.append(m)
        now = self._clock()
        with self._cooldown_lock:
            ready = [m for m in ordered if self._cooldown_until.get(m, 0.0) <= now]
            if ready:
                return ready
            return sorted(ordered, key=lambda m: self._cooldown_until.get(m, 0.0))

    def _mark_cooldown(self, model_name: str, code: int) -> None:
        if code == 429:
            secs = _COOLDOWN_429_SECONDS
        elif code == 408:
            secs = _COOLDOWN_TIMEOUT_SECONDS
        else:
            secs = _COOLDOWN_503_SECONDS
        with self._cooldown_lock:
            self._cooldown_until[model_name] = self._clock() + secs

    def complete_json(
        self,
        system: str,
        user: str,
        schema: dict,
        temperature: float = 0.1,
        model_override: str | None = None,
        thinking_level: str | None = None,
    ) -> dict:
        """Return a dict validated against `schema`, cascading across fallback models on 429/503."""
        candidates = self._candidate_models(model_override)
        intended_primary = model_override or self.model
        last = "desconhecido"

        for idx, cand in enumerate(candidates):
            has_next_candidate = idx < len(candidates) - 1
            active_thinking = thinking_level
            max_attempts = 1 if has_next_candidate else (MAX_RETRIES + 1)

            for attempt in range(max_attempts):
                try:
                    text = self._request_once(
                        system,
                        user,
                        temperature,
                        model=cand,
                        thinking_level=active_thinking,
                    )
                    result = json.loads(_clean_json_text(text))
                    jsonschema.validate(result, schema)
                    self.last_model_used = cand
                    self.last_fallback_triggered = cand != intended_primary
                    return result
                except urllib.error.HTTPError as exc:
                    last = f"HTTP {exc.code}"
                    if exc.code == 400 and active_thinking is not None:
                        active_thinking = None
                        try:
                            text = self._request_once(system, user, temperature, model=cand, thinking_level=None)
                            result = json.loads(_clean_json_text(text))
                            jsonschema.validate(result, schema)
                            self.last_model_used = cand
                            self.last_fallback_triggered = cand != intended_primary
                            return result
                        except Exception:
                            pass
                    if exc.code in (429, 503) and has_next_candidate:
                        self._mark_cooldown(cand, exc.code)
                        break
                    if exc.code not in (408, 429, 500, 502, 503, 504):
                        raise LLMError(f"Falha na chamada ao LLM ({last}); não será repetida.") from None
                except TimeoutError:
                    last = "tempo esgotado (timeout)"
                    if has_next_candidate:
                        self._mark_cooldown(cand, 408)
                        break
                except urllib.error.URLError as exc:
                    last = f"erro de rede ({exc.reason})"
                    if has_next_candidate:
                        break
                except (http.client.HTTPException, OSError) as exc:
                    last = f"erro de rede ({type(exc).__name__})"
                    if has_next_candidate:
                        break
                except (json.JSONDecodeError, KeyError, IndexError, TypeError):
                    last = "resposta não é JSON válido ou veio em formato inesperado"
                except jsonschema.ValidationError as exc:
                    last = f"JSON não segue o schema (regra {exc.validator!r} em {exc.json_path})"  # never the content
                if attempt < max_attempts - 1:
                    self._sleep(2**attempt)

        raise LLMError(f"LLM falhou após {MAX_RETRIES + 1} tentativas: {last}.")

    # ------------------------------------------------------------------ embeddings
    def _embed_batch(self, texts: list[str], task: str) -> list[list[float]]:
        task_type = "RETRIEVAL_QUERY" if task == "query" else "RETRIEVAL_DOCUMENT"
        body = {
            "requests": [
                {
                    "model": f"models/{self.embed_model}",
                    "content": {"parts": [{"text": t}]},
                    "taskType": task_type,
                    "outputDimensionality": self.embed_dim,
                }
                for t in texts
            ]
        }
        url = f"{self.base_url}/models/{self.embed_model}:batchEmbedContents"
        headers = {"Content-Type": "application/json", "x-goog-api-key": self.api_key}
        data = json.loads(self._transport(url, headers, json.dumps(body).encode("utf-8")))
        vectors = [e["values"] for e in data["embeddings"]]
        if len(vectors) != len(texts) or any(len(v) != self.embed_dim for v in vectors):
            raise ValueError("embedding response has the wrong shape")
        out = []
        for v in vectors:  # truncated (Matryoshka) vectors are not unit length: normalise so cosine == dot
            norm = sum(x * x for x in v) ** 0.5 or 1.0
            out.append([x / norm for x in v])
        return out

    def embed(self, texts: list[str], task: str = "document") -> list[list[float]]:
        """One unit-length vector per text. Retries transient errors like complete_json; never logs text."""
        result: list[list[float]] = []
        for i in range(0, len(texts), EMBED_BATCH):
            batch = texts[i : i + EMBED_BATCH]
            last = "desconhecido"
            for attempt in range(MAX_RETRIES + 1):
                try:
                    result.extend(self._embed_batch(batch, task))
                    break
                except urllib.error.HTTPError as exc:
                    last = f"HTTP {exc.code}"
                    if exc.code not in (408, 429, 500, 502, 503, 504):
                        raise LLMError(f"Falha ao gerar embeddings ({last}); não será repetida.") from None
                except TimeoutError:
                    last = "tempo esgotado (timeout)"
                except urllib.error.URLError as exc:
                    last = f"erro de rede ({exc.reason})"
                except (http.client.HTTPException, OSError) as exc:
                    last = f"erro de rede ({type(exc).__name__})"
                except (json.JSONDecodeError, KeyError, IndexError, TypeError, ValueError):
                    last = "resposta de embeddings em formato inesperado"
                if attempt < MAX_RETRIES:
                    self._sleep(2**attempt)
            else:
                raise LLMError(f"Embeddings falharam após {MAX_RETRIES + 1} tentativas: {last}.")
        return result


# --------------------------------------------------------------------------------------------- OpenAI-compatible
DEFAULT_GROK_MODEL = "grok-4"
DEFAULT_GROK_BASE_URL = "https://api.x.ai/v1"


class OpenAICompatClient(GeminiClient):
    """JSON completions through `POST {base_url}/chat/completions` (Grok / xAI and other compatible services).

    Reuses the retry and validation loop of GeminiClient; only the request and the response shape differ. It does
    not offer embeddings (`embed` is None), so the gateway reports can_embed=False and search uses the local model.
    """

    embed = None  # type: ignore[assignment]
    embed_model = None  # type: ignore[assignment]

    def __init__(self, api_key: str | None = None, model: str | None = None, base_url: str | None = None,
                 transport: Transport | None = None, sleep: Callable[[float], None] = time.sleep,
                 fallback_model: str | None = None, fast_model: str | None = None,
                 clock: Callable[[], float] = time.monotonic) -> None:
        key = api_key or os.environ.get("LLM_API_KEY") or os.environ.get("XAI_API_KEY")
        if not key:
            raise LLMError("Chave de API ausente: defina LLM_API_KEY (ou XAI_API_KEY).")
        self.api_key = key
        self.model = model or os.environ.get("LLM_MODEL") or DEFAULT_GROK_MODEL
        self.fallback_model: str | None = fallback_model
        self.fast_model: str | None = fast_model
        self.base_url = (base_url or os.environ.get("LLM_BASE_URL") or DEFAULT_GROK_BASE_URL).rstrip("/")
        self._transport = transport or _urllib_transport
        self._sleep = sleep
        self._clock = clock
        self._cooldown_lock = threading.Lock()
        self._cooldown_until: dict[str, float] = {}
        self.last_model_used: str = self.model
        self.last_fallback_triggered: bool = False

    def _request_once(
        self,
        system: str,
        user: str,
        temperature: float,
        model: str | None = None,
        thinking_level: str | None = None,
    ) -> str:
        body = {
            "model": model or self.model,
            "temperature": temperature,
            "response_format": {"type": "json_object"},
            "messages": [
                {"role": "system", "content": system + "\n\nResponda somente com um objeto JSON válido."},
                {"role": "user", "content": user},
            ],
        }
        headers = {"Content-Type": "application/json", "Authorization": f"Bearer {self.api_key}"}
        raw = self._transport(f"{self.base_url}/chat/completions", headers, json.dumps(body).encode("utf-8"))
        return json.loads(raw)["choices"][0]["message"]["content"]


def provider_name() -> str:
    return os.environ.get("LLM_PROVIDER", "gemini").strip().lower()


def build_client() -> "GeminiClient | None":
    """The configured LLM client, or None when no key is set. LLM_PROVIDER: gemini (default) | grok (aliases:
    xai, openai). Model and base URL stay configurable (LLM_MODEL, LLM_BASE_URL)."""
    p = provider_name()
    if p in ("grok", "xai", "openai"):
        if not (os.environ.get("LLM_API_KEY") or os.environ.get("XAI_API_KEY")):
            return None
        return OpenAICompatClient()
    if p != "gemini":
        raise LLMError(f"LLM_PROVIDER desconhecido: {p!r} (use gemini ou grok).")
    if not (os.environ.get("LLM_API_KEY") or os.environ.get("GEMINI_API_KEY")):
        return None
    return GeminiClient()
