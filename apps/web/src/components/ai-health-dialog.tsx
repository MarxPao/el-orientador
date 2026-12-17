"use client";

import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AiHealthStatus, getAiHealth, probeAiHealth } from "@/lib/api";
import { AlertBanner, Button, CloseIcon } from "./ui";

const STATUS_BADGE: Record<
  AiHealthStatus["status_code"],
  { label: string; className: string }
> = {
  ready: { label: "Configurada", className: "bg-done/15 text-done" },
  not_configured: { label: "Não configurada", className: "bg-borda/60 text-locked" },
  circuit_open: { label: "Circuito aberto", className: "bg-orange/20 text-[#9A4205]" },
  quota_exceeded: { label: "Cota atingida", className: "bg-orange/20 text-[#9A4205]" },
  invalid_key: { label: "Chave inválida", className: "bg-orange/20 text-[#9A4205]" },
  network_error: { label: "Falha de rede", className: "bg-orange/20 text-[#9A4205]" },
};

export function AiHealthDialog() {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [health, setHealth] = useState<AiHealthStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [probing, setProbing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  async function loadHealth() {
    setLoading(true);
    setError(null);
    try {
      const data = await getAiHealth();
      setHealth(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível consultar o status da IA.");
    } finally {
      setLoading(false);
    }
  }

  async function handleProbe() {
    setProbing(true);
    setError(null);
    try {
      const data = await probeAiHealth();
      setHealth(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao testar conexão com o provedor de IA.");
    } finally {
      setProbing(false);
    }
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  function openDialog() {
    setOpen(true);
    void loadHealth();
  }

  const badge = health ? STATUS_BADGE[health.status_code] : null;

  return (
    <>
      <button
        type="button"
        onClick={openDialog}
        aria-label="Abrir diagnóstico de saúde da IA e Ollama local"
        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[8px] border border-[var(--border-subtle)] bg-paper px-3 py-1.5 text-[13px] font-medium text-ink hover:border-purple/40 hover:bg-purple/5 transition-[background-color,color,border-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.98] cursor-pointer whitespace-nowrap"
      >
        <span
          aria-hidden="true"
          className={`h-2 w-2 rounded-full ${
            health?.status_code === "ready"
              ? "bg-done"
              : health && health.status_code !== "not_configured"
                ? "bg-orange"
                : "bg-purple"
          }`}
        />
        <span>Status da IA</span>
      </button>

      {open && mounted && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="ai-health-dialog-title"
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-[14px] border border-borda bg-paper p-6 shadow-xl space-y-5"
          >
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Fechar"
              className="absolute top-3.5 right-3.5 flex h-11 w-11 items-center justify-center rounded-[8px] text-locked hover:bg-borda/50 hover:text-ink transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] cursor-pointer"
            >
              <CloseIcon className="h-5 w-5" />
            </button>

            <div className="pr-10 space-y-1">
              <h2 id="ai-health-dialog-title" className="font-editorial text-[22px] font-semibold text-ink">
                Saúde da IA e Motor Local
              </h2>
              <p className="text-[13px] text-locked">
                Estado honesto do provedor configurado, fallback de cota e janela segura para execução offline.
              </p>
            </div>

            {error && <AlertBanner variant="error">{error}</AlertBanner>}

            {loading && !health ? (
              <p className="text-[14px] text-locked py-4">Consultando diagnóstico do servidor…</p>
            ) : health ? (
              <div className="space-y-4">
                <section className="rounded-[12px] border border-[var(--border-subtle)] bg-superficie p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[12px] font-bold uppercase tracking-wider text-locked">
                      Provedor de IA
                    </span>
                    {badge && (
                      <span className={`rounded-[6px] px-2.5 py-0.5 text-[12px] font-bold ${badge.className}`}>
                        {badge.label}
                      </span>
                    )}
                  </div>

                  <p className="text-[14px] text-ink leading-relaxed">{health.message}</p>

                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2 border-t border-[var(--border-subtle)] pt-3 text-[13px] tabular-nums">
                    <div>
                      <dt className="text-[11px] font-bold uppercase text-locked">Modelo principal</dt>
                      <dd className="font-mono text-ink truncate">{health.primary_model || "—"}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-bold uppercase text-locked">Modelo rápido</dt>
                      <dd className="font-mono text-ink truncate">{health.fast_model || "—"}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-bold uppercase text-locked">Fallback</dt>
                      <dd className="font-mono text-ink truncate">{health.fallback_model || "—"}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-bold uppercase text-locked">Último usado / Latência</dt>
                      <dd className="font-mono text-ink truncate">
                        {health.last_model_used || "—"}
                        {health.latency_ms !== null ? ` · ${health.latency_ms} ms` : ""}
                      </dd>
                    </div>
                  </dl>
                </section>

                <section className="rounded-[12px] border border-[var(--border-subtle)] bg-superficie p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[12px] font-bold uppercase tracking-wider text-locked">
                      IA Local (Ollama)
                    </span>
                    <span
                      className={`rounded-[6px] px-2.5 py-0.5 text-[12px] font-bold ${
                        health.local_ollama.available
                          ? "bg-done/15 text-done"
                          : "bg-borda/60 text-locked"
                      }`}
                    >
                      {health.local_ollama.available
                        ? "Online em 127.0.0.1:11434"
                        : "Offline em 127.0.0.1:11434"}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-4 text-[13px] tabular-nums">
                    <div>
                      <span className="text-[11px] font-bold uppercase text-locked block">RAM livre</span>
                      <span className="font-medium text-ink">
                        {health.local_ollama.ram_available_gb !== null
                          ? `${health.local_ollama.ram_available_gb} GiB`
                          : "Indisponível"}
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] font-bold uppercase text-locked block">Janela segura</span>
                      <span className="font-medium text-ink">
                        {health.local_ollama.safe_window > 0
                          ? `${health.local_ollama.safe_window.toLocaleString("pt-BR")} tokens`
                          : "Insuficiente"}
                      </span>
                    </div>
                  </div>

                  {health.local_ollama.models.length > 0 && (
                    <p className="text-[12px] text-ink">
                      <span className="font-semibold">Modelos locais:</span>{" "}
                      <span className="font-mono">{health.local_ollama.models.join(", ")}</span>
                    </p>
                  )}

                  <p className="text-[12px] text-locked leading-snug">{health.local_ollama.note}</p>
                </section>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-[var(--border-subtle)]">
              <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
                Fechar
              </Button>
              <Button type="button" variant="primary" disabled={probing || loading} onClick={() => void handleProbe()}>
                {probing ? "Testando…" : "Testar conexão e latência"}
              </Button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
