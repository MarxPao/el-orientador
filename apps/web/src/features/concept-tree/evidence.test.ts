import { describe, expect, it } from "vitest";
import type { ProjectClaim } from "@/lib/api";
import { citationOf, evidenceByConcept, highlightParts } from "./evidence";

const claim = (over: Partial<ProjectClaim> = {}): ProjectClaim => ({
  id: "c1",
  document_id: "d1",
  document_title: "Título do artigo",
  authors: ["Wang, Zheng"],
  year: 2012,
  statement: "s",
  quote: "q",
  page_no: 2,
  concepts: [{ id: "k1", label: "Século da Humilhação" }],
  ...over,
});

describe("citationOf", () => {
  it("uses the first author's surname and the year", () => {
    expect(citationOf(claim())).toBe("Wang (2012)");
  });
  it("adds et al. for several authors", () => {
    expect(citationOf(claim({ authors: ["Silva, A.", "Souza, B."], year: 2019 }))).toBe("Silva et al. (2019)");
  });
  it("handles a missing year and missing authors", () => {
    expect(citationOf(claim({ year: null }))).toBe("Wang");
    expect(citationOf(claim({ authors: [] }))).toBe("Título do artigo");
    expect(citationOf(claim({ authors: [], document_title: null }))).toBe("Documento");
  });
});

describe("evidenceByConcept", () => {
  it("groups claims under each concept they mention", () => {
    const a = claim({ id: "a", concepts: [{ id: "k1", label: "x" }, { id: "k2", label: "y" }] });
    const b = claim({ id: "b", concepts: [{ id: "k1", label: "x" }] });
    const map = evidenceByConcept([a, b]);
    expect(map.get("k1")!.map((c) => c.id)).toEqual(["a", "b"]);
    expect(map.get("k2")!.map((c) => c.id)).toEqual(["a"]);
  });
  it("is empty while loading or after an error, never a false 'no quotes' list", () => {
    expect(evidenceByConcept("loading").size).toBe(0);
    expect(evidenceByConcept("error").size).toBe(0);
  });
});

describe("highlightParts", () => {
  it("marks the term inside the quote, ignoring case and accents", () => {
    const parts = highlightParts("tais tensões culminaram no “Século da Humilhação” (bainian)", "século da humilhacao");
    expect(parts.find((p) => p.hit)!.text).toBe("Século da Humilhação");
    expect(parts.map((p) => p.text).join("")).toBe("tais tensões culminaram no “Século da Humilhação” (bainian)");
  });
  it("also marks the term when the quote uses another singular/plural form", () => {
    const quote = "A aprendizagem depende de conhecimentos prévios do aluno em sala de aula.";
    const hit = highlightParts(quote, "Conhecimento prévio").find((p) => p.hit);
    expect(hit?.text).toBe("conhecimentos prévios");
    expect(highlightParts("a Guerra do Ópio acabou", "Guerras do Ópio").find((p) => p.hit)?.text).toBe("Guerra do Ópio");
  });
  it("does not stretch a stem match across unrelated words", () => {
    expect(highlightParts("o conhecimento é amplo; prévia do jogo", "Conhecimento prévio").some((p) => p.hit)).toBe(false);
  });
  it("returns the whole quote unmarked when the term is not in it", () => {
    expect(highlightParts("Uma frase qualquer.", "Habitus")).toEqual([{ text: "Uma frase qualquer.", hit: false }]);
  });
  it("handles a term at the very start or end and an empty term", () => {
    expect(highlightParts("Habitus é um conceito", "habitus")[0]).toEqual({ text: "Habitus", hit: true });
    expect(highlightParts("conceito de habitus", "habitus").at(-1)).toEqual({ text: "habitus", hit: true });
    expect(highlightParts("abc", "  ")).toEqual([{ text: "abc", hit: false }]);
  });
});
