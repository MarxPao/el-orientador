"use client";

import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { submitBetaFeedback } from "@/lib/api";
import { AlertBanner, CheckIcon, CloseIcon } from "./ui";

export function BetaFeedbackDialog({ projectId }: { projectId?: string }) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [overallRating, setOverallRating] = useState(5);
  const [socraticHelpful, setSocraticHelpful] = useState(5);
  const [evidenceTrust, setEvidenceTrust] = useState(5);
  const [reliefLevel, setReliefLevel] = useState(5);
  const [pricingPref, setPricingPref] = useState("passe_projeto");
  const [brandImpression, setBrandImpression] = useState("Sóbrio, rigoroso e sem alucinações");
  const [comments, setComments] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await submitBetaFeedback({
        project_id: projectId,
        overall_rating: overallRating,
        socratic_gate_helpful: socraticHelpful,
        evidence_trust: evidenceTrust,
        relief_level: reliefLevel,
        pricing_preference: pricingPref,
        brand_impression: brandImpression.trim() || "Sóbrio",
        comments: comments.trim() || undefined,
      });
      setSubmitted(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Falha ao enviar feedback.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          setSubmitted(false);
          setError(null);
        }}
        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[8px] border border-purple/30 bg-purple/5 px-3 py-1.5 text-[13px] font-medium text-purple hover:bg-purple/10 transition cursor-pointer"
        aria-label="Abrir formulário de feedback do piloto acadêmico"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-4 w-4 shrink-0"
          aria-hidden="true"
        >
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
        <span>Feedback do Beta</span>
      </button>

      {open && mounted && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="feedback-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4 backdrop-blur-xs"
        >
          <div className="relative max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-[12px] border border-borda bg-paper p-6 shadow-xl sm:p-8">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="absolute top-3.5 right-3.5 flex h-11 w-11 items-center justify-center rounded-[8px] text-locked hover:bg-borda/50 hover:text-ink transition-[background-color,color,transform] duration-150 active:scale-[0.97] cursor-pointer"
              aria-label="Fechar"
            >
              <CloseIcon className="h-5 w-5" />
            </button>

            <div className="mb-6 space-y-1 pr-10">
              <h2 id="feedback-dialog-title" className="font-editorial text-2xl text-ink">
                Avaliação da experiência
              </h2>
              <p className="text-[14px] text-locked">
                Sua resposta calibra o orientador e a sustentabilidade do piloto acadêmico.
              </p>
            </div>

            {submitted ? (
              <div className="space-y-4 py-4 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-done/20 text-done">
                  <CheckIcon className="h-6 w-6" />
                </div>
                <h3 className="font-editorial text-xl text-ink">Parecer registrado com sucesso</h3>
                <p className="text-[14px] text-locked">
                  Agradecemos sua colaboração para o desenvolvimento de uma orientação acadêmica rigorosa e fundamentada.
                </p>
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-[10px] bg-purple px-5 text-[14px] font-medium text-paper transition-[background-color,transform] duration-150 hover:bg-purple/90 active:scale-[0.98] cursor-pointer"
                  >
                    Concluir
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-5">
                {error && <AlertBanner variant="error">{error}</AlertBanner>}

                {/* Rating 1: Geral */}
                <div className="space-y-1.5">
                  <label className="block text-[13px] font-bold text-ink">
                    1. Avaliação geral da orientação recebida (1 a 5)
                  </label>
                  <div className="flex gap-2">
                    {[1, 2, 3, 4, 5].map((val) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setOverallRating(val)}
                        className={`flex h-11 w-11 items-center justify-center rounded-[8px] border text-[14px] font-bold tabular-nums transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.97] cursor-pointer ${
                          overallRating === val
                            ? "border-purple bg-purple text-paper"
                            : "border-borda bg-superficie text-ink hover:bg-borda/30"
                        }`}
                      >
                        {val}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Rating 2: Gate Socrático */}
                <div className="space-y-1.5">
                  <label className="block text-[13px] font-bold text-ink">
                    2. O questionamento socrático ajudou a amadurecer a pesquisa?
                  </label>
                  <div className="flex gap-2">
                    {[1, 2, 3, 4, 5].map((val) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setSocraticHelpful(val)}
                        className={`flex h-10 w-10 items-center justify-center rounded-[8px] border text-[14px] font-bold transition cursor-pointer ${
                          socraticHelpful === val
                            ? "border-purple bg-purple text-paper"
                            : "border-borda bg-superficie text-ink hover:bg-borda/30"
                        }`}
                      >
                        {val}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Rating 3: Confiança na verificação literal */}
                <div className="space-y-1.5">
                  <label className="block text-[13px] font-bold text-ink">
                    3. Confiança nas citações literais verificadas (Regra 1)
                  </label>
                  <div className="flex gap-2">
                    {[1, 2, 3, 4, 5].map((val) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setEvidenceTrust(val)}
                        className={`flex h-10 w-10 items-center justify-center rounded-[8px] border text-[14px] font-bold transition cursor-pointer ${
                          evidenceTrust === val
                            ? "border-purple bg-purple text-paper"
                            : "border-borda bg-superficie text-ink hover:bg-borda/30"
                        }`}
                      >
                        {val}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Rating 4: Alívio de ansiedade com prazos */}
                <div className="space-y-1.5">
                  <label className="block text-[13px] font-bold text-ink">
                    4. Nível de clareza e alívio com prazos e etapas
                  </label>
                  <div className="flex gap-2">
                    {[1, 2, 3, 4, 5].map((val) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setReliefLevel(val)}
                        className={`flex h-10 w-10 items-center justify-center rounded-[8px] border text-[14px] font-bold transition cursor-pointer ${
                          reliefLevel === val
                            ? "border-purple bg-purple text-paper"
                            : "border-borda bg-superficie text-ink hover:bg-borda/30"
                        }`}
                      >
                        {val}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Pricing Model preference */}
                <div className="space-y-2">
                  <label className="block text-[13px] font-bold text-ink">
                    5. Modelo de sustentabilidade preferido para o serviço
                  </label>
                  <div className="space-y-2 text-[13px]">
                    <label className="flex items-start gap-2.5 rounded-[8px] border border-borda bg-superficie p-2.5 cursor-pointer hover:bg-borda/20">
                      <input
                        type="radio"
                        name="pricing"
                        value="passe_projeto"
                        checked={pricingPref === "passe_projeto"}
                        onChange={(e) => setPricingPref(e.target.value)}
                        className="mt-0.5 accent-purple"
                      />
                      <div>
                        <strong className="block font-medium text-ink">
                          Passe por Projeto (R$ 89 a R$ 149)
                        </strong>
                        <span className="text-locked text-[12px]">
                          Pagamento único válido por todo o ciclo do trabalho até a entrega final.
                        </span>
                      </div>
                    </label>

                    <label className="flex items-start gap-2.5 rounded-[8px] border border-borda bg-superficie p-2.5 cursor-pointer hover:bg-borda/20">
                      <input
                        type="radio"
                        name="pricing"
                        value="mensal"
                        checked={pricingPref === "mensal"}
                        onChange={(e) => setPricingPref(e.target.value)}
                        className="mt-0.5 accent-purple"
                      />
                      <div>
                        <strong className="block font-medium text-ink">
                          Assinatura Mensal (R$ 29 a R$ 49/mês)
                        </strong>
                        <span className="text-locked text-[12px]">
                          Pagamento recorrente somente nos meses em que estiver redigindo.
                        </span>
                      </div>
                    </label>
                  </div>
                </div>

                {/* Brand impression */}
                <div className="space-y-1.5">
                  <label htmlFor="brand-impression-input" className="block text-[13px] font-bold text-ink">
                    6. O que achou do tom sóbrio e da identidade (&quot;El Orientador&quot;)?
                  </label>
                  <input
                    id="brand-impression-input"
                    type="text"
                    value={brandImpression}
                    onChange={(e) => setBrandImpression(e.target.value)}
                    required
                    className="w-full rounded-[8px] border border-borda bg-superficie px-3 py-2 text-[13px] text-ink focus:border-purple focus:outline-hidden"
                  />
                </div>

                {/* Comments */}
                <div className="space-y-1.5">
                  <label htmlFor="beta-comments-input" className="block text-[13px] font-bold text-ink">
                    7. Sugestões, lacunas encontradas ou comentários
                  </label>
                  <textarea
                    id="beta-comments-input"
                    rows={3}
                    value={comments}
                    onChange={(e) => setComments(e.target.value)}
                    placeholder="Conte o que mais ajudou e o que podemos aprimorar..."
                    className="w-full rounded-[8px] border border-borda bg-superficie px-3 py-2 text-[13px] text-ink focus:border-purple focus:outline-hidden"
                  />
                </div>

                <div className="flex items-center justify-end gap-3 pt-3">
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="min-h-[44px] rounded-[8px] px-4 text-[14px] font-medium text-locked hover:text-ink cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-[8px] bg-purple px-6 text-[14px] font-bold text-paper transition hover:bg-purple/90 disabled:opacity-50 cursor-pointer"
                  >
                    {submitting ? "Enviando..." : "Enviar Avaliação"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
