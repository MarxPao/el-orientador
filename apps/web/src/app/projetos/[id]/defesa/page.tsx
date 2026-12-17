"use client";

import { useParams, useRouter } from "next/navigation";
import React, { Suspense, useCallback, useEffect, useState } from "react";
import {
  ApiError,
  BancaContextSummary,
  BancaSession,
  BancaTurn,
  DevilsAdvocateResult,
  JudgmentFinding,
  JudgmentMet,
  Project,
  api,
  concludeBancaSession,
  createBancaSession,
  getBancaSession,
  getToken,
  listBancaSessions,
  runDevilsAdvocate,
  submitBancaTurn,
} from "@/lib/api";
import { AppHeader } from "@/components/app-header";
import { AlertBanner, Button } from "@/components/ui";
import { AudioBriefPlayer } from "@/components/audio-brief-player";

function Spinner({ size = 16 }: { size?: number }) {
  return (
    <svg
      className="animate-spin text-purple"
      style={{ width: size, height: size }}
      viewBox="0 0 24 24"
      fill="none"
    >
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" strokeDasharray="40 60" strokeLinecap="round" />
    </svg>
  );
}

/** Points grouped by the student's sentence they quote, so one sentence is shown once with every criterion it
 * misses. No score, no verdict: the judgment harness only returns findings tied to a literal quote. */
function groupByQuote(findings: JudgmentFinding[]): { quote: string; items: JudgmentFinding[] }[] {
  const groups: { quote: string; items: JudgmentFinding[] }[] = [];
  for (const f of findings) {
    const g = groups.find((x) => x.quote === f.quote);
    if (g) g.items.push(f);
    else groups.push({ quote: f.quote, items: [f] });
  }
  return groups;
}

function FindingGroup({ quote, items }: { quote: string; items: JudgmentFinding[] }) {
  return (
    <li className="space-y-3">
      {/* global .font-editorial and mark rules are unlayered, hence the "!" overrides: a light highlighter stroke,
          not a solid orange block */}
      <blockquote className="font-editorial !font-normal !tracking-normal text-[17px] leading-[1.65] text-ink">
        <mark className="!bg-transparent !p-0 !rounded-none bg-[linear-gradient(transparent_58%,rgba(232,118,30,0.42)_58%)] text-ink [box-decoration-break:clone]">
          &ldquo;{quote}&rdquo;
        </mark>
      </blockquote>
      <ul className="space-y-3 border-l-2 border-borda pl-4">
        {items.map((f, i) => (
          <li key={`${f.criterion}-${i}`} className="space-y-1">
            <span className="text-[13px] font-medium text-locked">{f.criterion_label}</span>
            {f.issue && <p className="text-[14px] text-ink leading-relaxed">{f.issue}</p>}
            <p className="text-[14px] text-purple leading-relaxed">{f.question}</p>
          </li>
        ))}
      </ul>
    </li>
  );
}

function FindingList({ findings, className = "space-y-6" }: { findings: JudgmentFinding[]; className?: string }) {
  return (
    <ul className={className}>
      {groupByQuote(findings).map((g, i) => (
        <FindingGroup key={i} quote={g.quote} items={g.items} />
      ))}
    </ul>
  );
}

function MetItem({ met }: { met: JudgmentMet }) {
  return (
    <li className="text-[14px] text-ink leading-relaxed">
      <span className="font-medium text-done">{met.criterion_label}:</span>{" "}
      <span className="font-editorial">&ldquo;{met.quote}&rdquo;</span>
    </li>
  );
}

function TurnCheck({ turn }: { turn: BancaTurn }) {
  if (turn.findings && turn.findings.length > 0) {
    return (
      <div className="mt-4 pt-4 border-t border-borda/60">
        <p className="text-[13px] font-medium text-[#9A4205] mb-3">
          {turn.findings.length === 1 ? "1 ponto a reforçar" : `${turn.findings.length} pontos a reforçar`} nesta resposta
        </p>
        <FindingList findings={turn.findings} className="space-y-4" />
      </div>
    );
  }
  if (!turn.feedback) return null;
  return (
    <p className="mt-4 pt-4 border-t border-borda/60 text-[13px] text-locked leading-relaxed">{turn.feedback}</p>
  );
}

function DefesaInner() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();

  const [project, setProject] = useState<Project | null>(null);
  const [sessions, setSessions] = useState<BancaSession[]>([]);
  const [activeSession, setActiveSession] = useState<BancaSession | null>(null);
  const [contextSummary, setContextSummary] = useState<BancaContextSummary | null>(null);

  const [selectedProfile, setSelectedProfile] = useState<"estrito" | "construtivo">("estrito");
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [concluding, setConcluding] = useState(false);
  const [answerInput, setAnswerInput] = useState("");
  const [error, setError] = useState<string | null>(null);

  const [devilsThesis, setDevilsThesis] = useState("");
  const [devilsLoading, setDevilsLoading] = useState(false);
  const [devilsResult, setDevilsResult] = useState<DevilsAdvocateResult | null>(null);

  async function handleRunDevilsAdvocate(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = devilsThesis.trim();
    if (cleaned.length < 10) {
      setError("Escreva sua tese ou afirmação com pelo menos 10 caracteres para acionar o Advogado do Diabo.");
      return;
    }
    setDevilsLoading(true);
    setError(null);
    try {
      const res = await runDevilsAdvocate(id, { thesis: cleaned, limit: 5 });
      setDevilsResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao confrontar tese com as fontes.");
    } finally {
      setDevilsLoading(false);
    }
  }

  const leave = useCallback(() => {
    router.replace("/entrar");
  }, [router]);

  // Load project & sessions on mount
  useEffect(() => {
    if (!getToken()) { leave(); return; }

    api<Project>(`/projects/${id}`)
      .then(setProject)
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) leave();
      });

    listBancaSessions(id)
      .then((res) => {
        setSessions(res.sessions);
        setLoading(false);
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) return leave();
        setError(e instanceof Error ? e.message : "Erro ao carregar sessões de banca.");
        setLoading(false);
      });
  }, [id, leave]);

  async function handleStartSession() {
    setStarting(true);
    setError(null);
    try {
      const res = await createBancaSession(id, selectedProfile);
      setActiveSession(res.session);
      setContextSummary(res.context_summary);
      setSessions((prev) => [res.session, ...prev.filter((s) => s.id !== res.session.id)]);
      setAnswerInput("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao iniciar simulação de banca.");
    } finally {
      setStarting(false);
    }
  }

  async function handleOpenSession(sessionId: string) {
    setLoading(true);
    setError(null);
    try {
      const res = await getBancaSession(id, sessionId);
      setActiveSession(res.session);
      setContextSummary(res.context_summary);
      setAnswerInput("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao abrir sessão.");
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmitTurn(e?: React.FormEvent) {
    e?.preventDefault();
    if (!activeSession || !answerInput.trim() || submitting) return;

    setSubmitting(true);
    setError(null);
    try {
      const res = await submitBancaTurn(id, activeSession.id, answerInput.trim());
      setActiveSession(res.session);
      setAnswerInput("");
      setSessions((prev) => prev.map((s) => (s.id === res.session.id ? res.session : s)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao submeter resposta.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConcludeSession() {
    if (!activeSession || concluding) return;
    if (!confirm("Deseja encerrar a arguição e emitir o Parecer Final (Ata de Defesa)?")) return;

    setConcluding(true);
    setError(null);
    try {
      const res = await concludeBancaSession(id, activeSession.id);
      setActiveSession(res.session);
      setSessions((prev) => prev.map((s) => (s.id === res.session.id ? res.session : s)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao concluir sessão de defesa.");
    } finally {
      setConcluding(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-paper text-ink">
      <AppHeader onLeave={leave} />

      <main className="mx-auto w-full max-w-[880px] flex-1 px-6 py-10 sm:px-8">
        {/* Breadcrumb */}
        <nav className="mb-6 flex items-center gap-2 text-[13px] text-locked">
          <button onClick={() => router.push("/projetos")} className="min-h-[44px] px-1 hover:text-purple transition">
            Projetos
          </button>
          <span>›</span>
          {project && (
            <button
              onClick={() => router.push(`/projetos/${id}/arvore`)}
              className="min-h-[44px] px-1 hover:text-purple transition truncate max-w-[200px]"
            >
              {project.title}
            </button>
          )}
          {project && <span>›</span>}
          <span className="text-ink font-medium">Simulador de Banca</span>
        </nav>

        {error && (
          <AlertBanner variant="error" className="mb-6">
            {error}
            <button onClick={() => setError(null)} className="ml-3 underline font-medium">
              Fechar
            </button>
          </AlertBanner>
        )}

        {/* ── TELA 1: Lobby de Configuração / Histórico ── */}
        {!activeSession && !loading && (
          <div className="space-y-8">
            <div>
              <h1 className="font-editorial font-bold text-[30px] sm:text-[34px] text-ink leading-tight tracking-tight">
                Simulador de Defesa de Banca Acadêmica
              </h1>
              <p className="mt-2 text-[15px] text-locked leading-relaxed">
                Treine sua sustentação oral diante de um examinador acadêmico. A banca formula perguntas afiadas baseadas
                diretamente no texto que você escreveu no manuscrito e nas evidências verificadas na literatura.
              </p>
              {contextSummary && (
                <div className="mt-3 inline-flex items-center gap-2 rounded-[8px] bg-purple/10 px-3 py-1 text-[12px] font-medium tabular-nums text-purple">
                  <span>Base compilada: {contextSummary.sections_count} seções do manuscrito e {contextSummary.claims_count} alegações verificadas</span>
                </div>
              )}
            </div>

            {/* Painel de seleção de examinador */}
            <div className="sheet-elevated rounded-[16px] p-6">
              <h2 className="font-editorial text-[18px] font-semibold text-ink mb-1">
                Escolha o Perfil do Membro da Banca
              </h2>
              <p className="text-[13px] text-locked mb-5">
                Selecione o perfil de examinador que deseja enfrentar para calibrar sua preparação:
              </p>

              <div className="grid gap-4 sm:grid-cols-2">
                {/* Perfil Estrito */}
                <button
                  type="button"
                  aria-pressed={selectedProfile === "estrito"}
                  onClick={() => setSelectedProfile("estrito")}
                  className={[
                    "rounded-[12px] border p-4 cursor-pointer transition select-none text-left flex flex-col justify-between",
                    selectedProfile === "estrito"
                      ? "border-purple bg-purple/5 ring-1 ring-purple"
                      : "border-[var(--border-subtle)] hover:border-purple/40 bg-paper/40",
                  ].join(" ")}
                >
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-semibold text-[15px] text-ink">Examinador Metodológico</span>
                      <span className="text-[11px] font-bold uppercase tracking-wider rounded px-2 py-0.5 bg-orange/15 text-[#9A4205]">
                        Estrito
                      </span>
                    </div>
                    <p className="text-[13px] text-locked leading-relaxed">
                      Foco incisivo em validade metodológica, tamanho e representatividade da amostra, inferência causal,
                      risco de viés e contraexemplos não respondidos.
                    </p>
                  </div>
                  <div className="mt-4 pt-3 border-t border-[var(--border-subtle)] text-[12px] text-locked italic">
                    Ideal para testar a solidez dos seus dados e métodos.
                  </div>
                </button>

                {/* Perfil Construtivo */}
                <button
                  type="button"
                  aria-pressed={selectedProfile === "construtivo"}
                  onClick={() => setSelectedProfile("construtivo")}
                  className={[
                    "rounded-[12px] border p-4 cursor-pointer transition select-none text-left flex flex-col justify-between",
                    selectedProfile === "construtivo"
                      ? "border-purple bg-purple/5 ring-1 ring-purple"
                      : "border-[var(--border-subtle)] hover:border-purple/40 bg-paper/40",
                  ].join(" ")}
                >
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-semibold text-[15px] text-ink">Examinador Temático</span>
                      <span className="text-[11px] font-bold uppercase tracking-wider rounded px-2 py-0.5 bg-purple/15 text-purple">
                        Construtivo
                      </span>
                    </div>
                    <p className="text-[13px] text-locked leading-relaxed">
                      Foco no diálogo teórico entre autores, relevância social e formativa do problema, originalidade da
                      contribuição e perspectivas futuras.
                    </p>
                  </div>
                  <div className="mt-4 pt-3 border-t border-[var(--border-subtle)] text-[12px] text-locked italic">
                    Ideal para testar o domínio teórico e o impacto prático.
                  </div>
                </button>
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-borda">
                <p className="text-[12px] text-locked">
                  A IA não dá nota nem prevê o resultado da banca real: cada resposta é conferida contra três critérios (responder à pergunta, citar fonte, reconhecer limites), sempre citando o que você disse.</p>
                <Button type="button" variant="primary" onClick={handleStartSession} disabled={starting}>
                  {starting ? (
                    <>
                      <Spinner size={15} /> Preparando banca…
                    </>
                  ) : (
                    "Iniciar Sessão de Arguição →"
                  )}
                </Button>
              </div>
            </div>

            <AudioBriefPlayer projectId={id} examinerStyle={selectedProfile} />

            {/* Advogado do Diabo: Contra-argumentos e divergências nas próprias fontes */}
            <section className="sheet-elevated rounded-[16px] p-6 space-y-4">
              <div>
                <h2 className="font-editorial text-[20px] font-semibold text-ink">
                  Advogado do Diabo — Teste sua tese contra suas fontes
                </h2>
                <p className="mt-1 text-[13px] text-locked leading-relaxed">
                  Escreva uma afirmação central da sua defesa. O sistema localiza ressalvas e divergências numéricas diretamente nos trechos verificados do seu acervo para você preparar a delimitação metodológica.
                </p>
              </div>

              <form onSubmit={(e) => void handleRunDevilsAdvocate(e)} className="space-y-3">
                <div className="space-y-1.5">
                  <label htmlFor="devils-thesis" className="block text-[13px] font-medium text-ink">
                    Afirmação ou tese que pretende defender
                  </label>
                  <textarea
                    id="devils-thesis"
                    rows={3}
                    value={devilsThesis}
                    onChange={(e) => setDevilsThesis(e.target.value)}
                    placeholder="Ex.: A implementação de monitorias ativas reduziu a evasão em 45% no ciclo básico..."
                    className="w-full rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-input)] px-3.5 py-2.5 text-[14px] text-ink focus:bg-surface focus:border-purple outline-none"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[12px] text-locked">
                    Toda contestação cita apenas trechos e páginas do seu projeto.
                  </span>
                  <Button type="submit" variant="secondary" disabled={devilsLoading}>
                    {devilsLoading ? "Vasculhando fontes…" : "Buscar contra-argumentos nas minhas fontes"}
                  </Button>
                </div>
              </form>

              {devilsResult && (
                <div className="space-y-4 pt-3 border-t border-[var(--border-subtle)]">
                  <div className="rounded-[12px] border border-purple/30 bg-purple/5 p-4 space-y-1">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-purple">
                      Pergunta de arguição ({devilsResult.mode === "llm_grounded" ? "ancorada em IA + citações" : "determinística"})
                    </div>
                    <p className="text-[15px] font-medium text-ink leading-relaxed">
                      {devilsResult.examiner_challenge}
                    </p>
                  </div>

                  {devilsResult.numeric_contradictions.length > 0 && (
                    <div className="rounded-[12px] border border-orange/40 bg-orange/10 p-4 space-y-2">
                      <div className="text-[12px] font-bold uppercase tracking-wider text-[#9A4205]">
                        Divergências numéricas detectadas ({devilsResult.numeric_contradictions.length})
                      </div>
                      <ul className="space-y-2 text-[13px] text-ink">
                        {devilsResult.numeric_contradictions.map((nc, i) => (
                          <li key={i} className="rounded-[8px] bg-paper/70 px-3 py-2 border border-orange/25 space-y-1">
                            <div className="font-semibold">
                              Sua tese: {nc.thesis_value} · Fonte ({nc.document_title}, p. {nc.page}): {nc.source_value}
                            </div>
                            <p className="italic text-locked">&ldquo;{nc.source_excerpt}&rdquo;</p>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {devilsResult.attacks.length > 0 && (
                    <div className="space-y-3">
                      <div className="text-[12px] font-bold uppercase tracking-wider text-locked">
                        Contra-argumentos ancorados ({devilsResult.attacks.length})
                      </div>
                      <ul className="space-y-3">
                        {devilsResult.attacks.map((atk) => (
                          <li
                            key={atk.id}
                            className="rounded-[12px] border border-[var(--border-subtle)] bg-paper/45 p-4 space-y-2"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                              <span className="font-semibold text-purple">{atk.attack_angle}</span>
                              <span className="font-medium text-locked tabular-nums">
                                {atk.document_title} · p. {atk.page}
                              </span>
                            </div>
                            <blockquote className="font-serif-academic text-[15px] leading-relaxed text-ink border-l-2 border-purple/40 pl-3">
                              &ldquo;{atk.quote}&rdquo;
                            </blockquote>
                            <div className="text-[13px] text-locked whitespace-pre-line">
                              <strong className="text-ink">Como responder na banca:</strong>{" "}
                              {atk.distinguishing_prompt}
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Histórico de Simulações */}
            {sessions.length > 0 && (
              <section className="space-y-4">
                <h2 className="text-[16px] font-semibold text-ink">Simulações Anteriores ({sessions.length})</h2>
                <div className="space-y-3">
                  {sessions.map((s) => {
                    const studentTurns = s.turns.filter((t) => t.speaker === "student").length;
                    return (
                      <div
                        key={s.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-borda bg-superficie px-5 py-4 transition hover:border-purple/30"
                      >
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1">
                            <span className="text-[12px] font-bold uppercase tracking-wider rounded px-2 py-0.5 bg-purple/10 text-purple">
                              {s.examiner_profile === "estrito" ? "Perfil Estrito" : "Perfil Construtivo"}
                            </span>
                            <span className="text-[12px] text-locked font-mono">
                              {new Date(s.created_at).toLocaleDateString("pt-BR")} às{" "}
                              {new Date(s.created_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                            </span>
                          </div>
                          <p className="text-[14px] text-ink truncate">
                            {s.final_report ? (
                              <span className="font-medium text-ink">
                                Concluída
                                {s.final_report.pontos_a_reforcar
                                  ? ` · ${s.final_report.pontos_a_reforcar.length} ${
                                      s.final_report.pontos_a_reforcar.length === 1 ? "ponto" : "pontos"
                                    } a reforçar`
                                  : ""}
                              </span>
                            ) : (
                              <span className="text-locked">
                                Em andamento · {studentTurns} resposta{studentTurns === 1 ? "" : "s"} fornecida{studentTurns === 1 ? "" : "s"}
                              </span>
                            )}
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => handleOpenSession(s.id)}
                          className="shrink-0"
                        >
                          {s.status === "completed" ? "Ver Ata de Defesa" : "Continuar Arguição →"}
                        </Button>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        )}

        {/* ── TELA 2: Arguição em Andamento ── */}
        {activeSession && activeSession.status !== "completed" && (
          <div className="space-y-6">
            {/* Header da Sessão */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-borda bg-superficie px-5 py-3">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-done animate-pulse" />
                <span className="text-[13px] font-semibold text-ink">
                  {activeSession.examiner_profile === "estrito"
                    ? "Examinador Metodológico (Perfil Estrito)"
                    : "Examinador Temático (Perfil Construtivo)"}
                </span>
                <span className="text-[12px] text-locked">
                  · {activeSession.turns.filter((t) => t.speaker === "examiner").length}ª pergunta
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setActiveSession(null)}
                  className="text-[12px]"
                >
                  Pausar
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  onClick={handleConcludeSession}
                  disabled={concluding}
                  className="text-[12px]"
                >
                  {concluding ? <Spinner size={13} /> : "Encerrar & Emitir Ata"}
                </Button>
              </div>
            </div>

            {/* Timeline da Arguição */}
            <div className="space-y-4">
              {activeSession.turns.map((turn: BancaTurn, idx: number) => {
                const isExaminer = turn.speaker === "examiner";
                return (
                  <div
                    key={idx}
                    className={[
                      "rounded-[14px] border p-5 transition leading-relaxed",
                      isExaminer
                        ? "border-purple/30 bg-purple/5 text-ink ml-0 mr-8"
                        : "border-borda bg-superficie text-ink ml-8 mr-0",
                    ].join(" ")}
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="text-[12px] font-semibold uppercase tracking-wider text-purple">
                        {isExaminer ? "Banca Examinadora" : "Sua Resposta"}
                      </span>
                      {turn.focus_area && (
                        <span className="text-[11px] font-mono text-locked bg-borda/40 px-2 py-0.5 rounded">
                          Foco: {turn.focus_area}
                        </span>
                      )}
                    </div>

                    <p className="text-[15px] leading-relaxed whitespace-pre-wrap">{turn.content}</p>

                    {/* Conferência da resposta: pontos presos ao texto do aluno, sem nota */}
                    {!isExaminer && <TurnCheck turn={turn} />}
                  </div>
                );
              })}
            </div>

            {/* Campo de resposta do aluno */}
            <form onSubmit={handleSubmitTurn} className="rounded-[14px] border border-borda bg-superficie p-5 space-y-3 shadow-sm">
              <label htmlFor="student-defense-input" className="block text-[14px] font-medium text-ink">
                Sua resposta à questão da banca:
              </label>
              <textarea
                id="student-defense-input"
                value={answerInput}
                onChange={(e) => setAnswerInput(e.target.value)}
                rows={4}
                placeholder="Defenda sua tese: cite nominalmente os autores do seu trabalho, reconheça delimitações de escopo e mantenha firmeza acadêmica..."
                className="w-full rounded-[10px] border border-borda bg-paper/60 p-3.5 text-[14px] text-ink focus:border-purple outline-none resize-y transition placeholder:text-locked"
              />
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <span className="text-[12px] text-locked">
                  {answerInput.trim().split(/\s+/).filter(Boolean).length} palavras
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="submit"
                    variant="primary"
                    disabled={submitting || !answerInput.trim()}
                  >
                    {submitting ? (
                      <>
                        <Spinner size={14} /> Conferindo resposta…
                      </>
                    ) : (
                      "Responder à Banca →"
                    )}
                  </Button>
                </div>
              </div>
            </form>
          </div>
        )}

        {/* ── TELA 3: Ata de Simulação / Parecer Final ── */}
        {activeSession && activeSession.status === "completed" && activeSession.final_report && (
          <div className="space-y-6">
            <div className="sheet-elevated rounded-[16px] p-8 space-y-6">
              {/* Cabeçalho da Ata */}
              <div className="text-center border-b border-[var(--border-subtle)] pb-6">
                <span className="text-[11px] font-bold uppercase tracking-widest text-locked">
                  Simulação formativa, sem nota
                </span>
                <h2 className="mt-1 font-editorial text-[24px] font-bold text-ink tracking-tight">
                  Ata de Simulação de Defesa Acadêmica
                </h2>
                {project && (
                  <p className="mt-1 text-[14px] text-locked italic">
                    Trabalho: &quot;{project.title}&quot; · {project.institution || "Instituição de Ensino"}
                  </p>
                )}
              </div>

              {(() => {
                const report = activeSession.final_report;
                if (!report.pontos_a_reforcar) {
                  return (
                    <p className="panel-recessed rounded-[12px] p-5 text-[14px] text-ink leading-relaxed">
                      Esta ata foi gerada antes de 14/12/2026 com nota e veredito. Eles deixaram de ser exibidos porque
                      eram uma previsão da banca real, que o El Orientador não faz. Inicie uma nova simulação para ver os
                      pontos a reforçar presos às suas respostas.
                    </p>
                  );
                }
                const points = report.pontos_a_reforcar;
                const met = report.criterios_atendidos ?? [];
                const advisor = report.perguntas_para_o_orientador ?? [];
                return (
                  <>
                    <p className="text-[14px] text-locked leading-relaxed">
                      {report.aviso}{" "}
                      <span className="tabular-nums">
                        {report.respostas_conferidas ?? 0} de {report.respostas ?? 0}{" "}
                        {report.respostas === 1 ? "resposta conferida" : "respostas conferidas"}.
                      </span>
                    </p>

                    {/* Protagonista: as frases do próprio aluno que pedem reforço */}
                    <section>
                      <h3 className="font-editorial text-[20px] font-semibold text-ink tracking-tight mb-4">
                        {points.length === 0
                          ? "Nenhum ponto a reforçar nos critérios conferidos"
                          : points.length === 1
                            ? "1 ponto a reforçar antes da banca real"
                            : `${points.length} pontos a reforçar antes da banca real`}
                      </h3>
                      {points.length > 0 ? (
                        <FindingList findings={points} />
                      ) : (
                        <p className="text-[14px] text-locked leading-relaxed">
                          Os critérios conferidos foram: responder à pergunta, sustentar afirmações com fonte e
                          reconhecer limites. Isso não diz se a banca real vai aprovar o trabalho.
                        </p>
                      )}
                    </section>

                    {met.length > 0 && (
                      <section className="border-t border-borda pt-5">
                        <h3 className="text-[14px] font-medium text-ink mb-3">Critérios atendidos, com o seu trecho</h3>
                        <ul className="space-y-2">
                          {met.map((m, i) => (
                            <MetItem key={`${m.criterion}-${i}`} met={m} />
                          ))}
                        </ul>
                      </section>
                    )}

                    {advisor.length > 0 && (
                      <section className="border-t border-borda pt-5">
                        <h3 className="text-[14px] font-medium text-ink mb-1">Leve ao seu orientador</h3>
                        <p className="text-[13px] text-locked mb-3">
                          A IA não julga estes pontos: dependem de conhecer a área e o programa.
                        </p>
                        <ul className="space-y-1.5">
                          {advisor.map((q, i) => (
                            <li key={i} className="text-[14px] text-purple leading-relaxed">
                              {q}
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}
                  </>
                );
              })()}

              {/* Ações da Ata */}
              <div className="pt-6 border-t border-borda flex flex-wrap items-center justify-between gap-3">
                <Button type="button" variant="secondary" onClick={() => setActiveSession(null)}>
                  ← Voltar ao Início do Simulador
                </Button>
                <div className="flex items-center gap-2">
                  <Button type="button" variant="secondary" onClick={() => window.print()}>
                    Imprimir Ata
                  </Button>
                  <Button type="button" variant="primary" onClick={handleStartSession} disabled={starting}>
                    Nova Simulação de Banca
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Navegação inferior */}
        <div className="mt-10 pt-6 border-t border-borda flex flex-wrap gap-3">
          <Button type="button" variant="secondary" onClick={() => router.push(`/projetos/${id}/editor`)}>
            ← Editor
          </Button>
          <Button type="button" variant="secondary" onClick={() => router.push(`/projetos/${id}/relatorio`)}>
            Relatório do Orientador →
          </Button>
        </div>
      </main>
    </div>
  );
}

export default function DefesaPage() {
  return (
    <Suspense fallback={<main className="p-8 text-sm">Carregando simulador de defesa…</main>}>
      <DefesaInner />
    </Suspense>
  );
}
