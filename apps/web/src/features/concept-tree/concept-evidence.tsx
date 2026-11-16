import type { Concept, ProjectClaim } from "@/lib/api";
import { citationOf, highlightParts, type EvidenceState } from "./evidence";

const SHOWN = 3;

function Quote({ claim, term }: { claim: ProjectClaim; term: string }) {
  return (
    <figure className="m-0 border-l-[3px] border-orange bg-surface-muted py-2.5 pl-3.5 pr-3">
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
      <figcaption className="mt-1.5 text-[13px] text-locked">
        {citationOf(claim)}, p. {claim.page_no} · trecho verificado
      </figcaption>
    </figure>
  );
}

/** The literal, verified passages behind a concept (Regra 1: no quote, no concept from a source). */
export function EvidenceList({ concept, evidence }: { concept: Concept; evidence: EvidenceState }) {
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
          <Quote key={c.id} claim={c} term={concept.label} />
        ))}
      </div>
      {claims.length > SHOWN && (
        <details className="mt-2.5">
          <summary className="min-h-[44px] cursor-pointer py-2.5 text-[14px] text-purple underline underline-offset-[3px]">
            Mais {claims.length - SHOWN} {claims.length - SHOWN === 1 ? "trecho" : "trechos"}
          </summary>
          <div className="space-y-2.5">
            {claims.slice(SHOWN).map((c) => (
              <Quote key={c.id} claim={c} term={concept.label} />
            ))}
          </div>
        </details>
      )}
    </section>
  );
}
