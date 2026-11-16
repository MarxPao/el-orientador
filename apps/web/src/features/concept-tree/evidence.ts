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

/** Splits a quote around the first occurrence of `term` (ignoring case and accents). */
export function highlightParts(quote: string, term: string): QuotePart[] {
  const needle = fold(term.trim());
  const at = needle ? fold(quote).indexOf(needle) : -1;
  if (at < 0) return [{ text: quote, hit: false }];
  const end = at + needle.length;
  return [
    { text: quote.slice(0, at), hit: false },
    { text: quote.slice(at, end), hit: true },
    { text: quote.slice(end), hit: false },
  ].filter((p) => p.text.length > 0);
}
