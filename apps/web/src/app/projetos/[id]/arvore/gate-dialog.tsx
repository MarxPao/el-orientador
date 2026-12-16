"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { api, GateAttempt, GateTurnResult, ProgressNode } from "@/lib/api";
import { AdvisorBubble, AlertBanner, Button, CloseIcon, StudentCard } from "@/components/ui";

type Message = {
  role: "user" | "assistant";
  content: string;
};

export function GateDialog({
  projectId,
  node,
  initialShowSkip = false,
  onClose,
  onComplete,
}: {
  projectId: string;
  node: ProgressNode;
  initialShowSkip?: boolean;
  onClose: () => void;
  onComplete: () => void;
}) {
  const draftKey = `orientador_gate_draft_${projectId}_${node.key}`;
  const [history, setHistory] = useState<Message[]>([]);
  const [userInput, setUserInput] = useState("");
  const [draftRestored, setDraftRestored] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<GateTurnResult | null>(null);

  // Estado de justificativa de pulo consciente
  const [showSkipConfirm, setShowSkipConfirm] = useState(initialShowSkip);
  const [skipReason, setSkipReason] = useState("");
  const [gateMode, setGateMode] = useState<"ai" | "offline">("ai");
  const [llmConfigured, setLlmConfigured] = useState<boolean | null>(null);
  const [lastFailedInput, setLastFailedInput] = useState<string | null>(null);

  const historyEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const saved = window.localStorage.getItem(draftKey);
      if (saved && saved.trim()) {
        setUserInput(saved);
        setDraftRestored(true);
      }
    } catch {
      // ignore storage failure
    }
  }, [draftKey]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      if (userInput.trim()) {
        window.localStorage.setItem(draftKey, userInput);
      } else {
        window.localStorage.removeItem(draftKey);
      }
    } catch {
      // ignore storage failure
    }
  }, [draftKey, userInput]);

  useEffect(() => {
    let cancelled = false;
    api<{ llm_configured: boolean; llm_available: boolean }>("/capabilities")
      .then((caps) => {
        if (cancelled) return;
        setLlmConfigured(caps.llm_configured);
        if (!caps.llm_configured || !caps.llm_available) {
          setGateMode("offline");
        }
      })
      .catch(() => {
        if (!cancelled) setLlmConfigured(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const initialQuestion = `Qual é a sua decisão para "${node.title}" e que evidência a sustenta?`;

    api<{ node_key: string; attempts: GateAttempt[] }>(
      `/projects/${projectId}/tree/nodes/${node.key}/gate`
    )
      .then((data) => {
        if (cancelled) return;
        if (data.attempts.length > 0) {
          const lastAttempt = data.attempts[data.attempts.length - 1];
          if (Array.isArray(lastAttempt.transcript) && lastAttempt.transcript.length > 0) {
            setHistory(
              lastAttempt.transcript.map((t) => ({
                role: t.role as "user" | "assistant",
                content: t.content,
              }))
            );
            return;
          }
        }
        setHistory([{ role: "assistant", content: initialQuestion }]);
      })
      .catch(() => {
        if (!cancelled) {
          setHistory([{ role: "assistant", content: initialQuestion }]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [projectId, node.key, node.title]);

  useEffect(() => {
    historyEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [history.length]);

  const wordCount = useMemo(() => {
    const trimmed = userInput.trim();
    return trimmed ? trimmed.split(/\s+/).length : 0;
  }, [userInput]);

  async function handleSend(e?: React.FormEvent) {
    e?.preventDefault();
    if (!userInput.trim() || loading) return;

    const currentText = userInput.trim();
    setUserInput("");
    setDraftRestored(false);
    setError(null);
    setLoading(true);

    const updatedHistory: Message[] = [...history, { role: "user", content: currentText }];
    setHistory(updatedHistory);

    try {
      const res = await api<GateTurnResult>(`/projects/${projectId}/tree/nodes/${node.key}/gate`, {
        method: "POST",
        body: {
          user_input: currentText,
          history,
          skip: false,
          mode: gateMode,
        },
      });

      if (typeof window !== "undefined") {
        try {
          window.localStorage.removeItem(draftKey);
        } catch {}
      }
      setLastFailedInput(null);
      setResult(res);
      setHistory((prev) => [...prev, { role: "assistant", content: res.message_to_student }]);

      if (res.done && res.outcome === "liberar") {
        onComplete();
      }
    } catch (err) {
      setLastFailedInput(currentText);
      setUserInput(currentText);
      setHistory(history);
      setError(err instanceof Error ? err.message : "Erro ao enviar resposta ao orientador.");
    } finally {
      setLoading(false);
    }
  }

  async function handleSkip() {
    if (!skipReason.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api<GateTurnResult>(`/projects/${projectId}/tree/nodes/${node.key}/gate`, {
        method: "POST",
        body: {
          user_input: skipReason.trim(),
          history,
          skip: true,
          skip_reason: skipReason.trim(),
        },
      });
      setResult(res);
      onComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao pular etapa.");
    } finally {
      setLoading(false);
    }
  }

  const isCompleted = result?.done && (result.outcome === "liberar" || result.outcome === "pular");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/55 backdrop-blur-[2px] p-3 sm:p-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="gate-modal-title"
        className="flex max-h-[92vh] w-full max-w-5xl flex-col rounded-[16px] border border-[var(--border-subtle)] bg-paper shadow-[var(--shadow-popover)] overflow-hidden"
      >
        {/* Cabeçalho limpo sem eyebrow acima do título */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-surface px-6 py-4">
          <div className="min-w-0">
            <h2 id="gate-modal-title" className="font-editorial text-[24px] leading-tight text-ink">
              {node.title}
            </h2>
            <p className="mt-0.5 text-[13px] text-locked tabular-nums">
              Caderno de orientação socrática · tempo típico {node.typical_time}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {llmConfigured !== false && (
              <div className="inline-flex rounded-[8px] border border-[var(--border)] bg-surface-muted p-[2px] text-[12px]">
                <button
                  type="button"
                  onClick={() => setGateMode("ai")}
                  className={`min-h-[34px] rounded-[6px] px-2.5 font-medium cursor-pointer transition-colors ${
                    gateMode === "ai" ? "bg-surface text-ink shadow-xs" : "text-locked hover:text-ink"
                  }`}
                >
                  Com IA
                </button>
                <button
                  type="button"
                  onClick={() => setGateMode("offline")}
                  className={`min-h-[34px] rounded-[6px] px-2.5 font-medium cursor-pointer transition-colors ${
                    gateMode === "offline" ? "bg-surface text-ink shadow-xs" : "text-locked hover:text-ink"
                  }`}
                >
                  Estruturado sem IA
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[10px] text-locked hover:bg-surface-muted hover:text-ink transition-[background-color,color,transform] duration-150 active:scale-[0.97] cursor-pointer"
              aria-label="Fechar caderno"
            >
              <CloseIcon className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Corpo em duas colunas: Contexto & Diálogo (esquerda) × Folha de Escrita (direita) */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-y-auto lg:overflow-hidden">
          {/* Coluna Esquerda: Critério, Histórico e Rubrica */}
          <div className="lg:col-span-5 lg:border-r border-[var(--border-subtle)] bg-surface-muted/70 p-5 sm:p-6 lg:overflow-y-auto space-y-4">
            <div className="rounded-[12px] border border-[var(--border)] bg-surface p-4 text-[14px] leading-relaxed text-ink">
              <div className="text-[12px] font-semibold uppercase tracking-[0.04em] text-purple mb-1">
                Critério de aprovação
              </div>
              <p className="font-serif-academic text-[15px] leading-relaxed text-ink">
                {node.gate_criteria}
              </p>
            </div>

            {gateMode === "offline" && (
              <div className="rounded-[12px] border border-purple/30 bg-skipped-bg/55 px-4 py-3 text-[13px] leading-relaxed text-ink">
                <strong className="text-purple">
                  {llmConfigured === false
                    ? "IA não configurada neste servidor. "
                    : "Modo estruturado sem IA ativo. "}
                </strong>
                Suas respostas estruturadas ficam registradas no histórico formal para o orientador.
              </div>
            )}

            <div className="space-y-3 pt-1">
              {history.map((msg, i) =>
                msg.role === "assistant" ? (
                  <AdvisorBubble key={i} label="Orientador">
                    {msg.content}
                  </AdvisorBubble>
                ) : (
                  <StudentCard key={i} label="Sua resposta" className="ml-4">
                    {msg.content}
                  </StudentCard>
                )
              )}
              <div ref={historyEndRef} />
            </div>

            {result?.rubric_scores && (
              <div className="rounded-[12px] border border-done bg-surface p-4 text-[14px]">
                <div className="mb-2 text-[12px] font-bold uppercase tracking-wider text-done">
                  Avaliação da Etapa ({result.outcome === "liberar" ? "Aprovado" : "Em revisão"})
                </div>
                <div className="grid grid-cols-3 gap-2.5 text-center tabular-nums">
                  <div className="rounded-[8px] border border-[var(--border-subtle)] bg-paper p-2">
                    <div className="text-[11px] font-bold uppercase text-locked">Clareza</div>
                    <div className="text-[16px] font-bold text-ink">{result.rubric_scores.clareza ?? "-"}/2</div>
                  </div>
                  <div className="rounded-[8px] border border-[var(--border-subtle)] bg-paper p-2">
                    <div className="text-[11px] font-bold uppercase text-locked">Justificativa</div>
                    <div className="text-[16px] font-bold text-ink">{result.rubric_scores.justificativa ?? "-"}/2</div>
                  </div>
                  <div className="rounded-[8px] border border-[var(--border-subtle)] bg-paper p-2">
                    <div className="text-[11px] font-bold uppercase text-locked">Coerência</div>
                    <div className="text-[16px] font-bold text-ink">{result.rubric_scores.coerencia ?? "-"}/2</div>
                  </div>
                </div>
                {result.guidance && (
                  <p className="mt-3 text-[14px] text-ink italic">{result.guidance}</p>
                )}
              </div>
            )}
          </div>

          {/* Coluna Direita: Folha Editorial Generosa para Digitação */}
          <div className="lg:col-span-7 flex flex-col justify-between bg-paper p-5 sm:p-6 lg:overflow-y-auto space-y-4">
            {isCompleted ? (
              <div className="my-auto rounded-[14px] border border-done/40 bg-surface p-6 space-y-4 text-center">
                <p className="font-editorial text-[22px] text-ink">
                  {result.outcome === "liberar"
                    ? "Etapa validada pelo orientador"
                    : "Etapa pulada com registro de justificativa"}
                </p>
                <p className="text-[15px] text-locked max-w-[46ch] mx-auto">
                  O registro completo e os argumentos apresentados já estão disponíveis no roteiro e no relatório ao orientador.
                </p>
                <div className="pt-2">
                  <Button type="button" variant="primary" onClick={onClose}>
                    Concluir e retornar à árvore
                  </Button>
                </div>
              </div>
            ) : showSkipConfirm ? (
              <div className="rounded-[14px] border border-[var(--border)] bg-surface p-6 space-y-4 shadow-[var(--shadow-sheet)]">
                <div>
                  <h3 className="font-editorial text-[20px] text-ink">
                    Justificativa para pular esta etapa
                  </h3>
                  <p className="mt-1 text-[14px] text-locked leading-relaxed">
                    As próximas etapas serão liberadas, mas esta decisão ficará registrada no relatório ao orientador como &quot;etapa pulada sem validação socrática&quot;.
                  </p>
                </div>
                <div>
                  <label htmlFor="gate-skip-reason" className="block text-[14px] font-medium text-ink mb-2">
                    Motivo detalhado:
                  </label>
                  <textarea
                    id="gate-skip-reason"
                    rows={5}
                    value={skipReason}
                    onChange={(e) => setSkipReason(e.target.value)}
                    placeholder="Ex: Tema e justificativa já validados diretamente com meu orientador na reunião semanal de 10/12; retomarei a formalização escrita na seção Metodologia."
                    className="w-full min-h-[140px] resize-y rounded-[12px] border border-[var(--border)] bg-[var(--surface-input)] p-4 font-serif-academic text-[16px] leading-[1.6] text-ink focus:bg-surface focus:border-purple outline-none"
                  />
                </div>
                {error && <AlertBanner variant="error">{error}</AlertBanner>}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowSkipConfirm(false)}
                    className="inline-flex min-h-[44px] items-center px-3 text-[14px] font-medium text-locked hover:text-ink underline underline-offset-4 cursor-pointer"
                  >
                    ← Voltar para a folha de resposta
                  </button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={loading || !skipReason.trim()}
                    onClick={handleSkip}
                  >
                    {loading ? "Registrando…" : "Confirmar e pular com registro"}
                  </Button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSend} className="flex flex-1 flex-col space-y-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <label htmlFor="gate-response-input" className="text-[14px] font-semibold text-ink">
                    Sua argumentação e evidências
                  </label>
                  <div className="flex items-center gap-3 text-[12px] text-locked tabular-nums">
                    {draftRestored && <span>Rascunho restaurado</span>}
                    <span>
                      {wordCount} {wordCount === 1 ? "palavra" : "palavras"} · {userInput.length} caracteres
                    </span>
                  </div>
                </div>

                {/* Folha de papel editorial confortável para digitação real */}
                <div className="flex-1 flex flex-col rounded-[14px] border border-[var(--border)] bg-surface shadow-[var(--shadow-sheet)] focus-within:border-purple transition-colors">
                  <textarea
                    id="gate-response-input"
                    value={userInput}
                    disabled={loading}
                    onChange={(e) => {
                      setUserInput(e.target.value);
                      if (draftRestored) setDraftRestored(false);
                    }}
                    placeholder="Escreva com clareza seu argumento, qual fonte ou recorte empírico o sustenta e por que esta decisão atende ao critério da etapa…"
                    className="min-h-[260px] lg:min-h-[320px] w-full flex-1 resize-y rounded-[14px] bg-transparent p-5 sm:p-6 font-serif-academic text-[17px] leading-[1.68] text-ink placeholder:text-locked/70 focus:outline-none"
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                        e.preventDefault();
                        void handleSend();
                      }
                    }}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] px-5 py-2.5 text-[12px] text-locked">
                    <span>Salvo automaticamente neste navegador · Atalho: Ctrl + Enter</span>
                    <span>Avaliado por Clareza, Justificativa e Coerência</span>
                  </div>
                </div>

                {error && (
                  <div className="space-y-2">
                    <AlertBanner variant="error">{error}</AlertBanner>
                    {gateMode === "ai" && (
                      <button
                        type="button"
                        onClick={() => {
                          setGateMode("offline");
                          setError(null);
                          if (lastFailedInput && !userInput.trim()) {
                            setUserInput(lastFailedInput);
                          }
                        }}
                        className="inline-flex min-h-[40px] items-center rounded-[8px] border border-purple bg-surface px-3.5 text-[13px] font-semibold text-purple hover:bg-skipped-bg transition-colors cursor-pointer"
                      >
                        Continuar no modo estruturado sem IA
                      </button>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowSkipConfirm(true)}
                    className="inline-flex min-h-[44px] items-center text-[14px] font-medium text-locked hover:text-purple underline underline-offset-4 cursor-pointer"
                  >
                    Pular etapa com justificativa
                  </button>
                  <Button
                    type="submit"
                    variant="primary"
                    disabled={loading || !userInput.trim()}
                  >
                    {loading ? "Enviando ao orientador…" : "Enviar resposta →"}
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
