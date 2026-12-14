"use client";

import React from "react";
import { SourceXRayResponse, XRayBlock } from "@/lib/api";
import { CloseIcon } from "@/components/ui";

const CERTAINTY_BADGE: Record<XRayBlock["certainty"], { label: string; cls: string }> = {
  demonstra: { label: "Demonstra", cls: "border-done/35 bg-done/15 text-done" },
  sugere: { label: "Sugere", cls: "border-purple/30 bg-purple/10 text-purple" },
  especula: { label: "Especula", cls: "border-orange/40 bg-orange/15 text-[#9A4205]" },
  indisponivel: { label: "Sem trecho direto", cls: "border-[var(--border-subtle)] bg-paper text-locked" },
};

export function SourceXRayDrawer({
  xray,
  loading,
  error,
  onClose,
}: {
  xray: SourceXRayResponse | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
}) {
  if (!loading && !error && !xray) return null;

  return (
    <section
      aria-label="Raio-X estruturado em 15 segundos"
      className="rounded-[14px] border border-purple/30 bg-superficie p-5 space-y-4 shadow-sm"
    >
      <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="rounded border border-purple/30 bg-purple/10 px-2 py-0.5 font-semibold uppercase tracking-wider text-purple">
              Raio-X em 15s
            </span>
            {xray && (
              <span className="font-mono text-locked">
                {xray.source_kind === "web_source" ? "Leitor Web (RAM)" : "PDF Local"} · verificação por código
              </span>
            )}
            {xray?.ai_blocked && (
              <span className="rounded border border-orange/40 bg-orange/15 px-2 py-0.5 font-semibold text-[#9A4205]">
                IA bloqueada pela licença (extração determinística)
              </span>
            )}
          </div>
          <h3 className="font-editorial text-[19px] font-semibold text-ink leading-snug">
            {loading ? "Gerando Raio-X verificado…" : xray?.title || "Raio-X da fonte"}
          </h3>
          {xray && (xray.authors.length > 0 || xray.year) && (
            <p className="text-[12px] text-locked">
              {xray.authors.slice(0, 3).join("; ")}
              {xray.authors.length > 3 ? " et al." : ""}
              {xray.year ? ` (${xray.year})` : ""}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar Raio-X"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] text-locked hover:bg-borda/35 hover:text-ink transition cursor-pointer"
        >
          <CloseIcon className="h-4 w-4" />
        </button>
      </div>

      {loading && (
        <p className="text-[13px] text-locked py-2">
          Extraindo os 5 blocos estruturais e conferindo citações contra o texto fonte…
        </p>
      )}

      {error && (
        <div role="alert" className="rounded-[10px] border border-brand-red/30 bg-brand-red/10 px-4 py-3 text-[13px] text-brand-red">
          {error}
        </div>
      )}

      {!loading && xray && xray.status === "unavailable" && (
        <div className="rounded-[10px] border border-[var(--border-subtle)] bg-paper px-4 py-3 text-[13px] text-locked">
          {xray.unavailable_reason}
        </div>
      )}

      {!loading && xray && xray.status === "ready" && (
        <div className="grid gap-3 md:grid-cols-2">
          {xray.blocks.map((block) => {
            const badge = CERTAINTY_BADGE[block.certainty] ?? CERTAINTY_BADGE.indisponivel;
            const spanFull = block.key === "library_dialogue";
            return (
              <div
                key={block.key}
                className={[
                  "rounded-[10px] border border-[var(--border-subtle)] bg-paper p-3.5 space-y-2",
                  spanFull ? "md:col-span-2" : "",
                ].join(" ")}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-ink">{block.label}</span>
                  <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${badge.cls}`}>
                    {badge.label}
                  </span>
                </div>
                <p className="text-[13px] text-ink leading-relaxed">{block.summary}</p>
                {block.evidences.length > 0 && (
                  <ul className="space-y-1.5 pt-1 border-t border-[var(--border-subtle)]">
                    {block.evidences.map((ev, idx) => (
                      <li key={idx} className="text-[12px] text-locked leading-snug">
                        <span className="italic text-ink">“{ev.quote}”</span>{" "}
                        <span className="font-mono text-purple">(p. {ev.page_no}, {ev.verify_method})</span>
                      </li>
                    ))}
                  </ul>
                )}
                {block.key === "library_dialogue" && xray.dialogue.length > 0 && (
                  <ul className="space-y-1 pt-1 border-t border-[var(--border-subtle)] text-[12px] text-ink">
                    {xray.dialogue.map((d, i) => (
                      <li key={i}>
                        <span className="font-semibold uppercase text-purple">{d.relation}</span>:{" "}
                        {d.concept_a} ↔ {d.concept_b}
                        {d.other_document_title ? ` (${d.other_document_title}${d.other_document_year ? `, ${d.other_document_year}` : ""})` : ""}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
