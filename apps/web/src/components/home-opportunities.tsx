"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { Button } from "@/components/ui";

export interface OpportunityItem {
  id: string;
  title: string;
  institution: string;
  sourceUrl: string;
  capturedAt: string; // YYYY-MM-DD
  snippet: string;
  suggestedDeadline?: string; // YYYY-MM-DD
  status: "suggested" | "saved" | "ignored";
}

const STORAGE_KEY = "orientador_opportunities_v1";

function loadStoredOpportunities(): OpportunityItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as OpportunityItem[]) : [];
  } catch {
    return [];
  }
}

function saveStoredOpportunities(items: OpportunityItem[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

export function HomeOpportunities({
  defaultInstitution,
  onCalendarChange,
}: {
  defaultInstitution: string;
  onCalendarChange: (saved: OpportunityItem[]) => void;
}) {
  const router = useRouter();
  const [institution, setInstitution] = useState(defaultInstitution);
  const [items, setItems] = useState<OpportunityItem[]>(() => loadStoredOpportunities());
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const visibleItems = useMemo(
    () => items.filter((i) => i.status !== "ignored").slice(0, 6),
    [items]
  );

  function updateItems(next: OpportunityItem[]) {
    setItems(next);
    saveStoredOpportunities(next);
    onCalendarChange(next.filter((i) => i.status === "saved"));
  }

  async function handleSearchInstitution(e: React.FormEvent) {
    e.preventDefault();
    const inst = institution.trim();
    if (!inst || searching) return;
    setSearching(true);
    setError(null);
    try {
      const query = `editais bolsas monitoria pós-graduação ${inst} 2026`;
      const res = await api<{
        reply: string;
        sources: { title: string; url: string; snippet: string }[];
      }>("/assistant/chat", {
        method: "POST",
        body: {
          messages: [{ role: "user", content: query }],
          use_web: true,
        },
      });

      const todayIso = new Date().toISOString().slice(0, 10);
      const discovered: OpportunityItem[] = (res.sources ?? []).map((src, idx) => ({
        id: `${todayIso}-${idx}-${src.url.slice(-18)}`,
        title: src.title,
        institution: inst,
        sourceUrl: src.url,
        capturedAt: todayIso,
        snippet: src.snippet || "Edital ou página institucional encontrada na busca.",
        status: "suggested",
      }));

      if (discovered.length === 0) {
        setError(`Nenhum edital encontrado na web para "${inst}" agora.`);
        return;
      }

      const existingUrls = new Set(items.map((i) => i.sourceUrl));
      const merged = [
        ...discovered.filter((d) => !existingUrls.has(d.sourceUrl)),
        ...items,
      ];
      updateItems(merged);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao buscar oportunidades na web.");
    } finally {
      setSearching(false);
    }
  }

  function toggleSave(id: string) {
    updateItems(
      items.map((item) =>
        item.id === id
          ? { ...item, status: item.status === "saved" ? "suggested" : "saved" }
          : item
      )
    );
  }

  function ignoreItem(id: string) {
    updateItems(items.map((item) => (item.id === id ? { ...item, status: "ignored" } : item)));
  }

  return (
    <section aria-label="Oportunidades da instituição" className="sheet-elevated rounded-[16px] p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="font-editorial text-[20px] font-semibold text-ink">
              Oportunidades & Editais
            </h2>
            <span className="rounded-[6px] bg-orange/15 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-[#9A4205]">
              Sugerido · Beta
            </span>
          </div>
          <p className="mt-1 text-[13px] text-locked max-w-[66ch]">
            Bolsas, monitorias e editais da sua instituição com fonte e data de captura. Confirme
            sempre o prazo no edital original.
          </p>
        </div>

        <form onSubmit={handleSearchInstitution} className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={institution}
            onChange={(e) => setInstitution(e.target.value)}
            placeholder="Sua universidade (ex.: UFJF, USP)"
            aria-label="Instituição para buscar editais"
            className="h-[44px] w-56 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-input)] px-3 text-[14px] text-ink focus:border-purple outline-none"
          />
          <Button type="submit" variant="secondary" disabled={searching || !institution.trim()}>
            {searching ? "Buscando…" : "Buscar editais"}
          </Button>
        </form>
      </div>

      {error && (
        <p className="rounded-[10px] border border-brand-red/30 bg-brand-red/10 px-3.5 py-2.5 text-[13px] text-brand-red">
          {error}
        </p>
      )}

      {visibleItems.length === 0 ? (
        <div className="panel-recessed rounded-[12px] p-6 text-center text-[14px] text-locked">
          Informe sua faculdade ou programa acima e clique em{" "}
          <strong className="text-ink">Buscar editais</strong> para listar bolsas, monitorias e
          chamadas abertas com fonte verificável.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {visibleItems.map((item) => (
            <article
              key={item.id}
              className="rounded-[12px] border border-[var(--border-subtle)] bg-paper/50 p-4 flex flex-col justify-between gap-3"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[11px] font-bold uppercase tracking-wider">
                  <span className="text-purple">{item.institution}</span>
                  <span className="tabular-nums text-locked">
                    Capturado em {item.capturedAt}
                  </span>
                </div>
                <h3 className="text-[15px] font-semibold text-ink leading-snug line-clamp-2">
                  {item.title}
                </h3>
                <p className="text-[13px] text-locked line-clamp-2 leading-relaxed">
                  {item.snippet}
                </p>
                <a
                  href={item.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-block text-[12px] font-medium text-purple hover:underline truncate max-w-full"
                >
                  Abrir fonte original →
                </a>
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-3">
                <button
                  type="button"
                  onClick={() => toggleSave(item.id)}
                  className={`min-h-[36px] rounded-[8px] border px-3 text-[12px] font-semibold transition cursor-pointer ${
                    item.status === "saved"
                      ? "border-done bg-done/15 text-done"
                      : "border-[var(--border-subtle)] bg-superficie text-ink hover:border-purple"
                  }`}
                >
                  {item.status === "saved" ? "✓ No calendário" : "+ Calendário"}
                </button>
                <button
                  type="button"
                  onClick={() => router.push("/projetos/novo")}
                  className="min-h-[36px] rounded-[8px] border border-[var(--border-subtle)] bg-superficie px-3 text-[12px] font-semibold text-purple hover:border-purple transition cursor-pointer"
                >
                  Criar projeto
                </button>
                <button
                  type="button"
                  onClick={() => ignoreItem(item.id)}
                  className="ml-auto min-h-[36px] rounded-[8px] px-2.5 text-[12px] font-medium text-locked hover:text-ink transition cursor-pointer"
                >
                  Ignorar
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
