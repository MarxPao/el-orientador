"use client";

import { useState } from "react";
import Link from "next/link";
import { openPdfAtPage, type Concept, type ProjectClaim } from "@/lib/api";
import { citationOf, highlightParts, type EvidenceState } from "./evidence";

const SHOWN = 3;

function Quote({
  claim,
  term,
  projectId,
}: {
  claim: ProjectClaim;
  term: string;
  projectId: string;
}) {
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);

  async function handleOpenSource() {
    setOpening(true);
    setOpenError(null);
    try {
      await openPdfAtPage(projectId, claim.document_id, claim.page_no || 1);
    } catch {
      setOpenError("PDF original não anexado — abra em Referências.");
    } finally {
      setOpening(false);
    }
  }

  return (
    <figure className="m-0 rounded-[10px] border border-[var(--border-subtle)] bg-surface-muted p-3.5 space-y-2">
      <blockquote className="m-0 font-serif-academic text-[15px] leading-[1.6] text-ink">
        {"“"}
        {highlightParts(claim.quote, term).map((part, i) =>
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
      <figcaption className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-locked">
        <span>
          {citationOf(claim)}, p. {claim.page_no} · verificado
        </span>
        <button
          type="button"
          disabled={opening}
          onClick={() => void handleOpenSource()}
          className="font-semibold text-purple hover:underline cursor-pointer disabled:opacity-50"
        >
          {opening ? "Abrindo PDF…" : `Abrir documento (p. ${claim.page_no}) ↗`}
        </button>
      </figcaption>
      {openError && (
        <p className="text-[12px] text-locked">
          {openError}{" "}
          <Link href={`/projetos/${projectId}/referencias`} className="font-medium text-purple underline">
            Ir para Referências →
          </Link>
        </p>
      )}
    </figure>
  );
}

/** The literal, verified passages behind a concept (Regra 1: no quote, no concept from a source). */
export function EvidenceList({
  concept,
  evidence,
  projectId,
}: {
  concept: Concept;
  evidence: EvidenceState;
  projectId: string;
}) {
  const claims =
    typeof evidence === "string" ? [] : evidence.filter((c) => c.concepts.some((x) => x.id === concept.id));

  return (
    <section aria-label="Definição nas suas fontes" className="mt-5">
      <h3 className="mb-2 text-[13px] font-semibold uppercase tracking-[.04em] text-ink">Definição nas suas fontes</h3>
      {evidence === "loading" && <p className="text-[14px] text-locked">Carregando trechos…</p>}
      {evidence === "error" && (
        <p role="alert" className="text-[14px] text-locked">
          Não foi possível carregar os trechos agora. Tente recarregar a página.
        </p>
      )}
      {typeof evidence !== "string" && claims.length === 0 && (
        <p className="text-[14px] text-locked">
          {concept.created_by === "user"
            ? "Conceito adicionado por você, sem trecho de fonte ligado."
            : "Nenhum trecho verificado ligado a este conceito."}
        </p>
      )}
      <div className="space-y-2.5">
        {claims.slice(0, SHOWN).map((c) => (
          <Quote key={c.id} claim={c} term={concept.label} projectId={projectId} />
        ))}
      </div>
      {claims.length > SHOWN && (
        <details className="mt-2.5">
          <summary className="min-h-[44px] cursor-pointer py-2.5 text-[14px] text-purple underline underline-offset-[3px]">
            Mais {claims.length - SHOWN} {claims.length - SHOWN === 1 ? "trecho" : "trechos"}
          </summary>
          <div className="space-y-2.5">
            {claims.slice(SHOWN).map((c) => (
              <Quote key={c.id} claim={c} term={concept.label} projectId={projectId} />
            ))}
          </div>
        </details>
      )}
    </section>
  );
}
