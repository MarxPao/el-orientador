// What the "suggest links" request returned, and how to tell the student (pure, so it is unit tested).
export type SuggestResult = { candidates: number; suggested: number; ambiguous: number; errors: number };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function describeSuggestResult(r: SuggestResult): string {
  const parts: string[] = [];
  if (r.suggested > 0) {
    parts.push(`${plural(r.suggested, "ligação sugerida", "ligações sugeridas")}. Revise cada uma no painel do conceito.`);
  } else if (r.candidates > 0) {
    parts.push(`O modelo não viu pré-requisito nos ${plural(r.candidates, "par avaliado", "pares avaliados")}.`);
  } else {
    parts.push("Não há pares novos para avaliar. Isso acontece quando poucos conceitos têm uma definição que cite outro.");
  }
  if (r.ambiguous > 0) {
    parts.push(`${plural(r.ambiguous, "par ficou", "pares ficaram")} de fora por citar um ao outro: decida você.`);
  }
  if (r.errors > 0) parts.push("Parte da análise falhou; tente de novo.");
  return parts.join(" ");
}

/** Suggested links still waiting for the student's decision. */
export function pendingReview(links: { status: string }[]): number {
  return links.filter((l) => l.status === "suggested").length;
}
