"use client";

import { useId, useState } from "react";
import { api, type ProjectClaim } from "@/lib/api";
import { citationOf, highlightParts } from "./evidence";

const errorText = (e: unknown) => (e instanceof Error ? e.message : "Algo deu errado. Tente novamente.");

/**
 * Review of a link the AI suggested: shows the verified passage that defines the concept and names the other term,
 * then lets the student confirm it or reject it with a reason. Nothing is locked until it is confirmed (Regra 2).
 */
export function SuggestedLink({
  linkId,
  conceptLabel,
  requiresLabel,
  claim,
  evidenceLoaded,
  projectId,
  onChanged,
}: {
  linkId: string;
  conceptLabel: string;
  requiresLabel: string;
  claim: ProjectClaim | null;
  evidenceLoaded: boolean;
  projectId: string;
  onChanged: () => void;
}) {
  const noteId = useId();
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function decide(status: "confirmed" | "rejected") {
    setBusy(true);
    setErr(null);
    try {
      await api(`/projects/${projectId}/prerequisites/${linkId}`, {
        method: "PATCH",
        body: { status, user_note: status === "rejected" ? note.trim() : undefined },
      });
      onChanged();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mb-2 mt-1 border-l-[3px] border-purple/40 pl-3.5">
      <p className="text-[13px] text-locked">
        Sugerido: entender <b className="font-semibold text-ink">{conceptLabel}</b> exige conhecer{" "}
        <b className="font-semibold text-ink">{requiresLabel}</b>.
      </p>
      {claim ? (
        <figure className="m-0 mt-1.5">
          <blockquote className="m-0 font-serif-academic text-[14px] leading-[1.55] text-ink">
            {"“"}
            {highlightParts(claim.quote, requiresLabel).map((part, i) =>
              part.hit ? (
                <mark key={i} className="mark-orange">
                  {part.text}
                </mark>
              ) : (
                <span key={i}>{part.text}</span>
              ),
            )}
            {"”"}
          </blockquote>
          <figcaption className="mt-1 text-[13px] text-locked">
            {citationOf(claim)}, p. {claim.page_no} · trecho verificado
          </figcaption>
        </figure>
      ) : (
        <p className="mt-1.5 text-[13px] text-locked">
          {evidenceLoaded ? "Trecho de apoio não encontrado." : "Carregando o trecho de apoio…"}
        </p>
      )}

      {!rejecting && (
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => decide("confirmed")}
            className="min-h-[44px] rounded-[10px] border border-purple px-3 text-[14px] font-medium text-purple transition-transform duration-150 active:scale-[0.98] disabled:opacity-50"
          >
            {busy ? "Aguarde…" : "Confirmar ligação"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setRejecting(true)}
            className="min-h-[44px] rounded-[10px] border border-[var(--border)] px-3 text-[14px] font-medium text-ink disabled:opacity-50"
          >
            Rejeitar
          </button>
        </div>
      )}

      {rejecting && (
        <div className="mt-2">
          <label htmlFor={noteId} className="mb-1 block text-[13px] text-locked">
            Por que não? O motivo fica registrado e a ligação não volta a ser sugerida.
          </label>
          <input
            id={noteId}
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="min-h-[44px] w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface-input)] px-3 text-[14px] text-ink focus:bg-surface"
          />
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy || note.trim().length === 0}
              onClick={() => decide("rejected")}
              className="min-h-[44px] rounded-[10px] border border-purple px-3 text-[14px] font-medium text-purple transition-transform duration-150 active:scale-[0.98] disabled:opacity-50"
            >
              {busy ? "Aguarde…" : "Rejeitar ligação"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setRejecting(false);
                setNote("");
                setErr(null);
              }}
              className="min-h-[44px] px-3 text-[14px] text-locked underline underline-offset-[3px]"
            >
              Voltar
            </button>
          </div>
        </div>
      )}

      {err && (
        <p role="alert" className="mt-2 text-[13px] text-red-700">
          {err}
        </p>
      )}
    </div>
  );
}
