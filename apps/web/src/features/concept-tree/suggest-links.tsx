"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { describeSuggestResult, type SuggestResult } from "./suggest-result";

/** Asks the configured model to judge which concepts need which. Says up front what leaves the machine. */
export function SuggestLinks({
  projectId,
  conceptCount,
  onChanged,
}: {
  projectId: string;
  conceptCount: number;
  onChanged: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  if (conceptCount < 2) return null;

  async function run() {
    setBusy(true);
    setMessage(null);
    try {
      const result = await api<SuggestResult>(`/projects/${projectId}/prerequisites/suggest`, { method: "POST" });
      setMessage({ text: describeSuggestResult(result), error: false });
      setAsking(false);
      onChanged();
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : "Algo deu errado. Tente novamente.", error: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="text-[14px]">
      {!asking && (
        <button
          type="button"
          onClick={() => {
            setAsking(true);
            setMessage(null);
          }}
          className="min-h-[44px] px-2 text-purple underline underline-offset-[3px]"
        >
          Sugerir ligações
        </button>
      )}
      {asking && (
        <div role="group" aria-label="Sugerir ligações com IA" className="max-w-[62ch] py-1">
          <p className="text-locked">
            Isto envia ao modelo de IA configurado trechos das suas fontes, só os que definem um conceito e citam outro.
            Cada sugestão traz o trecho que a justifica e só vale depois que você confirmar. O uso fica registrado.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={run}
              className="min-h-[44px] rounded-[10px] border border-purple px-3 font-medium text-purple transition-transform duration-150 active:scale-[0.98] disabled:opacity-50"
            >
              {busy ? "Analisando…" : "Enviar e sugerir"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setAsking(false)}
              className="min-h-[44px] px-3 text-locked underline underline-offset-[3px]"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
      {message && (
        <p role={message.error ? "alert" : "status"} className={`mt-1 ${message.error ? "text-red-700" : "text-locked"}`}>
          {message.text}
        </p>
      )}
    </div>
  );
}
