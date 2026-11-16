// Pure helpers for showing a concept's verified quotes. No React, so they are unit tested.
import type { ProjectClaim } from "@/lib/api";

export type EvidenceState = ProjectClaim[] | "loading" | "error";

/** Quotes grouped by concept id. */
export function evidenceByConcept(evidence: EvidenceState): Map<string, ProjectClaim[]> {
  const out = new Map<string, ProjectClaim[]>();
  if (typeof evidence === "string") return out;
  for (const claim of evidence) {
    for (const c of claim.concepts) {
      const list = out.get(c.id) ?? [];
      list.push(claim);
      out.set(c.id, list);
    }
  }
  return out;
}

/** "Wang (2012)", "Silva et al. (2019)", or the document title when authors are unknown. */
export function citationOf(claim: ProjectClaim): string {
  const first = claim.authors[0]?.split(",")[0]?.trim();
  if (!first) return claim.document_title ?? "Documento";
  const who = claim.authors.length > 1 ? `${first} et al.` : first;
  return claim.year ? `${who} (${claim.year})` : who;
}

// One char in, one char out, so indices in the folded text line up with the original quote.
const fold = (s: string) =>
  s
    .split("")
    .map((ch) => (ch.normalize("NFD")[0] ?? ch).toLowerCase())
    .join("");

export type QuotePart = { text: string; hit: boolean };

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A word's stem for display matching: "conhecimentos" and "conhecimento" share one. */
const stem = (word: string) => (word.length > 5 ? word.slice(0, word.length - 2) : word.length > 3 ? word.slice(0, word.length - 1) : word);

/** Where `term` appears in `quote`: exactly, or word by word allowing another singular/plural form. */
function locate(quote: string, term: string): [number, number] | null {
  const folded = fold(quote);
  const needle = fold(term.trim());
  if (!needle) return null;
  const exact = folded.indexOf(needle);
  if (exact >= 0) return [exact, exact + needle.length];
  const words = needle.split(/\s+/).filter(Boolean);
  const body = words.map((w) => `${escapeRe(stem(w))}[a-z0-9]*`).join("\\s+");
  const m = new RegExp(`(?<![a-z0-9])${body}(?![a-z0-9])`).exec(folded);
  return m ? [m.index, m.index + m[0].length] : null;
}

/** Splits a quote around the first occurrence of `term` (ignoring case, accents and plural endings). */
export function highlightParts(quote: string, term: string): QuotePart[] {
  const at = locate(quote, term);
  if (!at) return [{ text: quote, hit: false }];
  const [start, end] = at;
  return [
    { text: quote.slice(0, start), hit: false },
    { text: quote.slice(start, end), hit: true },
    { text: quote.slice(end), hit: false },
  ].filter((p) => p.text.length > 0);
}
