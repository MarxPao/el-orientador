"use client";

import { useState } from "react";
import { api, type Concept } from "@/lib/api";

const MAX_THEME_BRANCHES = 4;

/** First step for a tree with concepts but no theme branch: pick the central concepts, each opens a branch. */
export function CentralPicker({
  concepts,
  projectId,
  onChanged,
}: {
  concepts: Concept[];
  projectId: string;
  onChanged: () => void;
}) {
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const full = chosen.length >= MAX_THEME_BRANCHES;

  const toggle = (id: string) =>
    setChosen((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : full ? cur : [...cur, id]));

  async function create() {
    setBusy(true);
    setErr(null);
    try {
      for (const [position, id] of chosen.entries()) {
        const concept = concepts.find((c) => c.id === id);
        if (!concept) continue;
        await api(`/projects/${projectId}/branches`, {
          method: "POST",
          body: { kind: "theme", label: concept.label, position, central_concept_id: id },
        });
      }
      setChosen([]);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Algo deu errado. Tente novamente.");
    } finally {
      setBusy(false);
      onChanged(); // also after a partial failure, so the screen shows the branches that were created
    }
  }

  return (
    <div>
      <h2 className="mb-2 font-editorial text-[22px] leading-[1.15] tracking-[-0.02em] text-ink">
        Escolha os conceitos centrais
      </h2>
      <p className="mb-3 text-[14px] text-locked">
        Cada conceito central abre um ramo da árvore. Entre 2 e 4 costuma bastar; você pode mudar depois.
      </p>
      <fieldset className="m-0 border-0 p-0">
        <legend className="sr-only">Conceitos centrais</legend>
        <ul className="m-0 max-h-[320px] list-none overflow-y-auto p-0">
          {concepts.map((c) => {
            const checked = chosen.includes(c.id);
            return (
              <li key={c.id} className="border-t border-[var(--border-subtle)] first:border-0">
                <label
                  className={`flex min-h-[44px] cursor-pointer items-center gap-3 text-[15px] ${
                    !checked && full ? "text-locked" : "text-ink"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={!checked && full}
                    onChange={() => toggle(c.id)}
                    className="h-[18px] w-[18px] accent-[var(--purple)]"
                  />
                  {c.label}
                </label>
              </li>
            );
          })}
        </ul>
      </fieldset>
      {err && (
        <p role="alert" className="mt-2 text-[13px] text-red-700">
          {err}
        </p>
      )}
      <button
        type="button"
        disabled={chosen.length === 0 || busy}
        onClick={create}
        className="mt-4 min-h-[52px] w-full rounded-[10px] bg-purple text-[15px] font-medium text-paper transition-transform duration-150 active:scale-[0.98] disabled:opacity-50"
      >
        {busy ? "Aguarde…" : chosen.length <= 1 ? "Criar ramo" : `Criar ${chosen.length} ramos`}
      </button>
      <p className="mt-2 text-[13px] tabular-nums text-locked">
        {chosen.length} de {MAX_THEME_BRANCHES} escolhidos
      </p>
    </div>
  );
}
