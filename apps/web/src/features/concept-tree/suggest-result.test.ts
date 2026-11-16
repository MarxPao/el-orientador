import { describe, expect, it } from "vitest";
import { describeSuggestResult, pendingReview } from "./suggest-result";

const r = (over: Partial<Parameters<typeof describeSuggestResult>[0]> = {}) => ({
  candidates: 0,
  suggested: 0,
  ambiguous: 0,
  errors: 0,
  ...over,
});

describe("describeSuggestResult", () => {
  it("tells the student to review what was suggested", () => {
    expect(describeSuggestResult(r({ candidates: 3, suggested: 2 }))).toBe(
      "2 ligações sugeridas. Revise cada uma no painel do conceito.",
    );
    expect(describeSuggestResult(r({ candidates: 1, suggested: 1 }))).toContain("1 ligação sugerida.");
  });

  it("says plainly when the model found nothing, without implying nothing exists", () => {
    const text = describeSuggestResult(r({ candidates: 4 }));
    expect(text).toBe("O modelo não viu pré-requisito nos 4 pares avaliados.");
    expect(describeSuggestResult(r({ candidates: 1 }))).toContain("1 par avaliado");
  });

  it("explains an empty run instead of looking broken", () => {
    expect(describeSuggestResult(r())).toContain("Não há pares novos");
  });

  it("mentions ambiguous pairs and partial failures", () => {
    const text = describeSuggestResult(r({ candidates: 1, suggested: 1, ambiguous: 2, errors: 1 }));
    expect(text).toContain("2 pares ficaram de fora");
    expect(text).toContain("Parte da análise falhou");
    expect(describeSuggestResult(r({ ambiguous: 1 }))).toContain("1 par ficou de fora");
  });
});

describe("pendingReview", () => {
  it("counts only suggested links", () => {
    expect(pendingReview([{ status: "suggested" }, { status: "confirmed" }, { status: "suggested" }, { status: "rejected" }])).toBe(2);
    expect(pendingReview([])).toBe(0);
  });
});
