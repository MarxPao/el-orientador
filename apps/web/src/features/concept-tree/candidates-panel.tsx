"use client";

import { useState } from "react";
import { api, type ConceptCandidate } from "@/lib/api";
import { citationOf, type EvidenceState } from "./evidence";

const errorText = (e: unknown) => (e instanceof Error ? e.message : "Algo deu errado. Tente novamente.");

/** Terms kept out of the tree because no source lists or defines them. The student decides which are concepts. */
export function CandidatesPanel({
  candidates,
  evidence,
  projectId,
  defaultOpen,
  onChanged,
}: {
  candidates: ConceptCandidate[];
  evidence: EvidenceState;
  projectId: string;
  defaultOpen: boolean;
  onChanged: () => void;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  if (candidates.length === 0) return null;

  const firstQuote = (id: string) =>
    typeof evidence === "string" ? null : (evidence.find((c) => c.concepts.some((x) => x.id === id)) ?? null);

  async function promote(id: string) {
    setBusyId(id);
    setErr(null);
    try {
      await api(`/projects/${projectId}/concepts/${id}/promote`, { method: "POST" });
      onChanged();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <details open={defaultOpen} className="border-t border-[var(--border-subtle)] px-4">
      <summary className="flex min-h-[52px] cursor-pointer items-center gap-2 text-[15px] font-medium text-ink">
        Termos que seu texto menciona
        <span className="rounded-full border border-[var(--border)] px-2 text-[13px] tabular-nums text-locked">
          {candidates.length}
        </span>
      </summary>
      <p className="mb-3 max-w-[62ch] text-[14px] text-locked">
        Estes termos saíram de frases do texto, mas nenhuma fonte os lista ou define. Adicione à árvore só os que forem
        conceitos de verdade.
      </p>
      {err && (
        <p role="alert" className="mb-2 text-[13px] text-red-700">
          {err}
        </p>
      )}
      <ul className="m-0 list-none p-0 pb-3">
        {candidates.map((c) => {
          const claim = firstQuote(c.id);
          return (
            <li key={c.id} className="flex items-start gap-3 border-t border-[var(--border-subtle)] py-2.5 first:border-0">
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-medium text-ink">{c.label}</p>
                {claim && (
                  <p className="mt-0.5 line-clamp-2 font-serif-academic text-[13px] leading-[1.5] text-locked">
                    {"“"}
                    {claim.quote}
                    {"”"} · {citationOf(claim)}, p. {claim.page_no}
                  </p>
                )}
              </div>
              <button
                type="button"
                disabled={busyId !== null}
                onClick={() => promote(c.id)}
                className="min-h-[44px] shrink-0 rounded-[10px] border border-purple px-3 text-[14px] font-medium text-purple transition-transform duration-150 active:scale-[0.98] disabled:opacity-50"
              >
                {busyId === c.id ? "Aguarde…" : "Adicionar à árvore"}
              </button>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
