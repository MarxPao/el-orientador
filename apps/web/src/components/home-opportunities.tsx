"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { Button } from "@/components/ui";

export interface OpportunityItem {
  id: string;
  title: string;
  url: string;
  snippet: string;
  sourceLabel: string;
  oppTypeGuess?: string | null;
  deadlineGuess?: string | null;
  capturedAt: string;
  status: "suggested" | "saved" | "ignored";
}

type OppSource = "all" | "capes" | "cnpq" | "state_funder" | "institution";
type OppType = "all" | "ic" | "mestrado" | "doutorado" | "pos_doc" | "monitoria" | "publicacao";

const SOURCE_TABS: { value: OppSource; label: string }[] = [
  { value: "all", label: "Todos" },
  { value: "capes", label: "CAPES" },
  { value: "cnpq", label: "CNPq" },
  { value: "state_funder", label: "Fundações" },
  { value: "institution", label: "Minha Instituição" },
];

const TYPE_CHIPS: { value: OppType; label: string }[] = [
  { value: "all", label: "Todos" },
  { value: "ic", label: "IC" },
  { value: "mestrado", label: "Mestrado" },
  { value: "doutorado", label: "Doutorado" },
  { value: "pos_doc", label: "Pós-doc" },
  { value: "monitoria", label: "Monitoria" },
  { value: "publicacao", label: "Publicação" },
];

const STATE_FUNDERS: { value: string; label: string }[] = [
  { value: "fapesp", label: "FAPESP (SP)" },
  { value: "faperj", label: "FAPERJ (RJ)" },
  { value: "fapemig", label: "FAPEMIG (MG)" },
  { value: "fapdf", label: "FAPDF (DF)" },
  { value: "fapesc", label: "FAPESC (SC)" },
  { value: "fapesb", label: "FAPESB (BA)" },
  { value: "fapergs", label: "FAPERGS (RS)" },
  { value: "fapes", label: "FAPES (ES)" },
  { value: "fapeam", label: "FAPEAM (AM)" },
  { value: "fapema", label: "FAPEMA (MA)" },
];

const OPP_TYPE_LABELS: Record<string, string> = {
  ic: "IC",
  mestrado: "Mestrado",
  doutorado: "Doutorado",
  pos_doc: "Pós-doc",
  monitoria: "Monitoria",
  publicacao: "Publicação",
};

const STORAGE_KEY = "orientador_opportunities_v2";

function loadStored(): OpportunityItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as OpportunityItem[]) : [];
  } catch {
    return [];
  }
}

function saveStored(items: OpportunityItem[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore
  }
}

function formatDateBr(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

interface ApiResult {
  id: string;
  title: string;
  url: string;
  snippet: string;
  source_label: string;
  opp_type_guess: string | null;
  deadline_guess: string | null;
  captured_at: string;
}

export function HomeOpportunities({
  defaultInstitution,
  onCalendarChange,
}: {
  defaultInstitution: string;
  onCalendarChange: (saved: OpportunityItem[]) => void;
}) {
  const router = useRouter();

  const [source, setSource] = useState<OppSource>("all");
  const [oppType, setOppType] = useState<OppType>("all");
  const [query, setQuery] = useState("");
  const [institution, setInstitution] = useState(defaultInstitution);
  const [stateFunder, setStateFunder] = useState("fapesp");

  const [items, setItems] = useState<OpportunityItem[]>(() => loadStored());
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [queryUsed, setQueryUsed] = useState<string | null>(null);
  const [showCount, setShowCount] = useState(8);
  const [hasSearched, setHasSearched] = useState(() => loadStored().length > 0);

  function updateItems(next: OpportunityItem[]) {
    setItems(next);
    saveStored(next);
    onCalendarChange(next.filter((i) => i.status === "saved"));
  }

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (searching) return;
    if (source === "institution" && !institution.trim() && !query.trim()) {
      setError("Informe o nome da sua instituição ou uma palavra-chave.");
      return;
    }
    setSearching(true);
    setError(null);
    setShowCount(8);
    try {
      const res = await api<{
        results: ApiResult[];
        query_used: string;
        total: number;
      }>("/opportunities/search", {
        method: "POST",
        body: {
          source,
          query: query.trim(),
          institution: institution.trim(),
          state_funder: stateFunder,
          opp_type: oppType,
        },
      });

      setQueryUsed(res.query_used);
      setHasSearched(true);

      if (!res.results || res.results.length === 0) {
        setError("Nenhum resultado encontrado para essa busca. Tente outros termos ou fonte.");
        return;
      }

      const existing = new Set(items.map((i) => i.url));
      const incoming: OpportunityItem[] = res.results
        .filter((r) => !existing.has(r.url))
        .map((r) => ({
          id: r.id,
          title: r.title,
          url: r.url,
          snippet: r.snippet,
          sourceLabel: r.source_label,
          oppTypeGuess: r.opp_type_guess,
          deadlineGuess: r.deadline_guess,
          capturedAt: r.captured_at,
          status: "suggested",
        }));

      updateItems([...incoming, ...items]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao buscar. Tente novamente.");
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

  function clearAll() {
    updateItems([]);
    setHasSearched(false);
    setQueryUsed(null);
  }

  const visible = items.filter((i) => i.status !== "ignored");
  const shown = visible.slice(0, showCount);
  const hasMore = visible.length > showCount;

  return (
    <section aria-label="Oportunidades e Editais" className="sheet-elevated rounded-[16px] overflow-hidden">
      {/* Cabeçalho */}
      <div className="px-6 pt-6 pb-4 border-b border-[var(--border-subtle)]">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-editorial text-[20px] font-semibold text-ink">
                Oportunidades & Editais
              </h2>
              <span className="rounded-[6px] bg-orange/15 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-[#9A4205]">
                Beta
              </span>
            </div>
            <p className="mt-1 text-[13px] text-locked max-w-[70ch]">
              Bolsas, monitorias e chamadas publicadas na internet. Confirme sempre o prazo no edital original.
            </p>
          </div>
          {visible.length > 0 && (
            <button
              type="button"
              onClick={clearAll}
              className="text-[12px] text-locked hover:text-ink transition cursor-pointer"
            >
              Limpar resultados
            </button>
          )}
        </div>

        {/* Tabs de fonte */}
        <div
          role="tablist"
          aria-label="Fonte dos editais"
          className="flex flex-wrap gap-1.5 mb-4"
        >
          {SOURCE_TABS.map((tab) => (
            <button
              key={tab.value}
              role="tab"
              aria-selected={source === tab.value}
              type="button"
              onClick={() => setSource(tab.value)}
              className={`min-h-[34px] rounded-[8px] border px-3.5 text-[13px] font-medium transition cursor-pointer ${
                source === tab.value
                  ? "border-purple bg-purple/8 text-purple"
                  : "border-[var(--border-subtle)] bg-superficie text-locked hover:border-purple/50 hover:text-ink"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Formulário de busca */}
        <form onSubmit={handleSearch} className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={source === "institution" ? "Palavra-chave (opcional)" : "Palavra-chave (ex.: bolsa pesquisa, edital 2026)"}
              aria-label="Palavras-chave"
              className="h-[44px] flex-1 min-w-[200px] rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-input)] px-3 text-[14px] text-ink focus:border-purple outline-none"
            />
            {source === "institution" && (
              <input
                type="text"
                value={institution}
                onChange={(e) => setInstitution(e.target.value)}
                placeholder="Sua universidade (ex.: UFJF, USP)"
                aria-label="Instituição"
                className="h-[44px] w-52 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-input)] px-3 text-[14px] text-ink focus:border-purple outline-none"
              />
            )}
            {source === "state_funder" && (
              <select
                value={stateFunder}
                onChange={(e) => setStateFunder(e.target.value)}
                aria-label="Fundação estadual"
                className="h-[44px] rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-input)] px-3 text-[14px] text-ink focus:border-purple outline-none cursor-pointer"
              >
                {STATE_FUNDERS.map((f) => (
                  <option key={f.value} value={f.value}>{f.label}</option>
                ))}
              </select>
            )}
            <Button
              type="submit"
              variant="secondary"
              disabled={searching}
              className="shrink-0"
            >
              {searching ? "Buscando…" : "Buscar"}
            </Button>
          </div>

          {/* Chips de tipo */}
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Tipo de oportunidade">
            {TYPE_CHIPS.map((chip) => (
              <button
                key={chip.value}
                type="button"
                onClick={() => setOppType(chip.value)}
                className={`min-h-[30px] rounded-[6px] border px-2.5 text-[12px] font-medium transition cursor-pointer ${
                  oppType === chip.value
                    ? "border-done bg-done/15 text-done"
                    : "border-[var(--border-subtle)] bg-superficie text-locked hover:border-purple/50 hover:text-ink"
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>
        </form>
      </div>

      {/* Corpo */}
      <div className="px-6 py-5 space-y-5">
        {error && (
          <p className="rounded-[10px] border border-brand-red/30 bg-brand-red/10 px-3.5 py-2.5 text-[13px] text-brand-red">
            {error}
          </p>
        )}

        {/* Estado: nunca buscou */}
        {!hasSearched && !error && (
          <div className="panel-recessed rounded-[12px] p-6 text-center space-y-2">
            <p className="text-[14px] text-ink font-medium">
              Escolha uma fonte acima e clique em <strong>Buscar</strong>
            </p>
            <p className="text-[13px] text-locked max-w-[52ch] mx-auto">
              O app consulta a internet em tempo real e lista editais, bolsas e chamadas publicadas em portais institucionais.
            </p>
          </div>
        )}

        {/* Linha de metainformação quando há resultados */}
        {visible.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-locked">
            <span>
              {visible.length} {visible.length === 1 ? "resultado" : "resultados"}
              {queryUsed && (
                <> · busca: <em className="not-italic text-purple">"{queryUsed.slice(0, 80)}{queryUsed.length > 80 ? "…" : ""}"</em></>
              )}
            </span>
            <span>Dados extraídos da web — confirme no edital original</span>
          </div>
        )}

        {/* Grid de cards */}
        {shown.length > 0 && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {shown.map((item) => (
              <article
                key={item.id}
                className="rounded-[12px] border border-[var(--border-subtle)] bg-paper/50 p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  {/* Badges de fonte e tipo */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-[5px] bg-purple/10 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-purple">
                      {item.sourceLabel}
                    </span>
                    {item.oppTypeGuess && OPP_TYPE_LABELS[item.oppTypeGuess] && (
                      <span className="rounded-[5px] bg-done/12 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-done">
                        {OPP_TYPE_LABELS[item.oppTypeGuess]}
                      </span>
                    )}
                    <span className="ml-auto tabular-nums text-[11px] text-locked">
                      {formatDateBr(item.capturedAt)}
                    </span>
                  </div>

                  <h3 className="text-[14px] font-semibold text-ink leading-snug line-clamp-2">
                    {item.title}
                  </h3>

                  <p className="text-[12px] text-locked line-clamp-3 leading-relaxed">
                    {item.snippet}
                  </p>

                  {/* Prazo extraído */}
                  {item.deadlineGuess && (
                    <p className="text-[12px] font-medium text-orange">
                      Prazo identificado: {formatDateBr(item.deadlineGuess)}{" "}
                      <span className="font-normal text-locked">(verifique no original)</span>
                    </p>
                  )}

                  <a
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-block text-[12px] font-medium text-purple hover:underline truncate max-w-full"
                    aria-label={`Abrir fonte original: ${item.title}`}
                  >
                    Abrir fonte original →
                  </a>
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-3">
                  <button
                    type="button"
                    onClick={() => toggleSave(item.id)}
                    className={`min-h-[34px] rounded-[8px] border px-3 text-[12px] font-semibold transition cursor-pointer ${
                      item.status === "saved"
                        ? "border-done bg-done/15 text-done"
                        : "border-[var(--border-subtle)] bg-superficie text-ink hover:border-purple"
                    }`}
                  >
                    {item.status === "saved" ? "No calendário" : "+ Calendário"}
                  </button>
                  <button
                    type="button"
                    onClick={() => router.push("/projetos/novo")}
                    className="min-h-[34px] rounded-[8px] border border-[var(--border-subtle)] bg-superficie px-3 text-[12px] font-semibold text-purple hover:border-purple transition cursor-pointer"
                  >
                    Criar projeto
                  </button>
                  <button
                    type="button"
                    onClick={() => ignoreItem(item.id)}
                    className="ml-auto min-h-[34px] rounded-[8px] px-2.5 text-[12px] font-medium text-locked hover:text-ink transition cursor-pointer"
                  >
                    Ignorar
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}

        {/* Ver mais */}
        {hasMore && (
          <div className="text-center pt-1">
            <button
              type="button"
              onClick={() => setShowCount((n) => n + 8)}
              className="min-h-[36px] rounded-[8px] border border-[var(--border-subtle)] bg-superficie px-5 text-[13px] font-medium text-locked hover:text-ink hover:border-purple/50 transition cursor-pointer"
            >
              Ver mais {Math.min(visible.length - showCount, 8)} resultados
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
