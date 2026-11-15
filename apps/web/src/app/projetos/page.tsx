"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { ApiError, api, clearToken, getToken, Project, TreeData, WORK_LABELS } from "@/lib/api";
import { AppHeader } from "@/components/app-header";
import { AlertBanner, Button } from "@/components/ui";
import { HomeCalendar, type CalendarEventItem } from "@/components/home-calendar";
import { HomeOpportunities, type OpportunityItem } from "@/components/home-opportunities";

type ProjectSummary = {
  doneCount: number;
  availableCount: number;
  totalCount: number;
  nextStepTitle: string | null;
  phase: string | null;
  unavailable?: boolean;
};

function phaseFromProgress(doneCount: number, totalCount: number): string {
  if (totalCount === 0) return "Não iniciado";
  const pct = doneCount / totalCount;
  if (pct === 0) return "Não iniciado";
  if (pct < 0.25) return "Ideia";
  if (pct < 0.5) return "Planejamento";
  if (pct < 0.85) return "Desenvolvimento";
  if (pct < 1) return "Finalização";
  return "Concluído";
}

const PHASE_COLORS: Record<string, string> = {
  "Não iniciado": "bg-borda/60 text-locked",
  "Ideia": "bg-skipped-bg text-purple",
  "Planejamento": "bg-orange/25 text-ink",
  "Desenvolvimento": "bg-done/15 text-done",
  "Finalização": "bg-purple/12 text-purple",
  "Concluído": "bg-done text-paper",
  "Indisponível": "border border-dashed border-purple/50 bg-paper text-purple",
};

const navLinkCls =
  "inline-flex min-h-[44px] items-center rounded-[8px] border border-[var(--border-subtle)] bg-surface-muted px-3.5 text-[14px] font-medium text-ink hover:border-purple/50 hover:text-purple transition-[border-color,color,background-color] duration-150";
const navLinkPrimaryCls =
  "inline-flex min-h-[44px] items-center rounded-[8px] border border-purple/60 bg-superficie px-3.5 text-[14px] font-medium text-purple hover:bg-purple/5 hover:border-purple transition-[border-color,color,background-color] duration-150";

export default function ProjetosPage() {
  const router = useRouter();
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [summaries, setSummaries] = useState<Record<string, ProjectSummary>>({});
  const [advisingProjects, setAdvisingProjects] = useState<Project[]>([]);
  const [advisingError, setAdvisingError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const leave = useCallback(() => {
    clearToken();
    router.replace("/entrar");
  }, [router]);

  useEffect(() => {
    if (!getToken()) {
      router.replace("/entrar");
      return;
    }
    let cancelled = false;
    api<Project[]>("/projects")
      .then(async (list) => {
        if (cancelled) return;
        const entries = await Promise.all(
          list.map(async (p) => {
            try {
              const tree = await api<TreeData>(`/projects/${p.id}/tree`);
              const doneCount = tree.nodes.filter(
                (n) => n.status === "done" || n.status === "skipped"
              ).length;
              const availableNodes = tree.nodes.filter((n) => n.status === "available");
              const queuedNext = availableNodes.find((n) => n.queued) ?? availableNodes[0] ?? null;
              return [
                p.id,
                {
                  doneCount,
                  availableCount: availableNodes.length,
                  totalCount: tree.nodes.length,
                  nextStepTitle: queuedNext ? queuedNext.title : null,
                  phase: phaseFromProgress(doneCount, tree.nodes.length),
                },
              ] as const;
            } catch {
              return [
                p.id,
                {
                  doneCount: 0,
                  availableCount: 0,
                  totalCount: 0,
                  nextStepTitle: null,
                  phase: "Indisponível",
                  unavailable: true,
                },
              ] as const;
            }
          })
        );
        if (!cancelled) {
          setSummaries(Object.fromEntries(entries));
          setProjects(list);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 401) return leave();
        setError(err instanceof Error ? err.message : "Não foi possível carregar seus projetos.");
      });

    api<Project[]>("/advising-projects")
      .then((list) => {
        if (!cancelled) setAdvisingProjects(list);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 401) return;
        setAdvisingError(
          err instanceof Error
            ? err.message
            : "Não foi possível verificar projetos sob sua orientação."
        );
      });

    return () => {
      cancelled = true;
    };
  }, [leave, router]);

  const totalDone = Object.values(summaries).reduce((acc, s) => acc + s.doneCount, 0);
  const totalSteps = Object.values(summaries).reduce((acc, s) => acc + s.totalCount, 0);
  const projectCount = projects?.length ?? 0;
  const activeCount = Object.values(summaries).filter(
    (s) => !s.unavailable && s.doneCount > 0 && s.doneCount < s.totalCount
  ).length;

  const [savedOpportunities, setSavedOpportunities] = useState<OpportunityItem[]>([]);

  const calendarEvents = useMemo<CalendarEventItem[]>(() => {
    const projectDeadlines: CalendarEventItem[] = (projects ?? [])
      .filter((p) => Boolean(p.deadline))
      .map((p) => ({
        id: `proj-${p.id}`,
        date: String(p.deadline).slice(0, 10),
        title: `Prazo: ${p.title}`,
        layer: "deadline",
        href: `/projetos/${p.id}/arvore`,
        meta: WORK_LABELS[p.work] ?? p.work,
      }));

    const oppEvents: CalendarEventItem[] = savedOpportunities.map((o) => ({
      id: `opp-${o.id}`,
      date: o.suggestedDeadline ?? o.capturedAt,
      title: o.title,
      layer: "opportunity",
      meta: `${o.institution} · Sugerido`,
    }));

    return [...projectDeadlines, ...oppEvents];
  }, [projects, savedOpportunities]);

  return (
    <div className="min-h-screen flex flex-col bg-paper text-ink">
      <AppHeader onLeave={leave} />

      <main className="mx-auto w-full max-w-[1120px] flex-1 px-4 py-8 sm:px-10 sm:py-10">
        {/* Cabeçalho editorial com resumo discreto em vez de KPI tiles vazios */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-6 mb-8">
          <div>
            <h1 className="font-editorial text-[32px] sm:text-[38px] text-ink leading-tight">
              Seus projetos
            </h1>
            {projects !== null && (
              <p className="mt-1.5 text-[15px] text-locked tabular-nums">
                {projectCount === 0
                  ? "Nenhum trabalho iniciado ainda."
                  : `${projectCount} ${projectCount === 1 ? "projeto" : "projetos"} · ${activeCount} em andamento${
                      totalSteps > 0 ? ` · ${totalDone} de ${totalSteps} etapas concluídas` : ""
                    }`}
              </p>
            )}
          </div>
          {projectCount > 0 && (
            <Button
              type="button"
              variant="secondary"
              onClick={() => router.push("/projetos/novo")}
              className="shrink-0"
            >
              + Novo projeto
            </Button>
          )}
        </div>

        {error && <AlertBanner variant="error" className="mb-6">{error}</AlertBanner>}

        {/* Loading skeleton */}
        {projects === null && !error && (
          <div className="space-y-4">
            {[1, 2].map((i) => (
              <div
                key={i}
                className="sheet-elevated rounded-[16px] p-6 sm:p-7 animate-pulse"
              >
                <div className="h-6 w-2/3 rounded bg-borda/60 mb-3" />
                <div className="h-3 w-1/3 rounded bg-borda/60 mb-5" />
                <div className="h-2 w-full rounded-full bg-borda/50" />
              </div>
            ))}
          </div>
        )}

        {/* Empty state — único botão principal da tela */}
        {projects?.length === 0 && !error && (
          <div className="sheet-elevated rounded-[16px] p-10 text-center max-w-[540px] mx-auto my-6">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-purple/10 text-purple">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.75}
                className="h-6 w-6"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 6v12m6-6H6"
                />
              </svg>
            </div>
            <h2 className="font-editorial text-2xl text-ink">Comece seu primeiro trabalho</h2>
            <p className="mt-2 text-[15px] text-locked leading-relaxed">
              Crie um projeto de TCC, mestrado ou doutorado para mapear referências, passar pelas perguntas do orientador e redigir com citações verificadas.
            </p>
            <Button
              type="button"
              variant="primary"
              className="mt-6"
              onClick={() => router.push("/projetos/novo")}
            >
              + Criar primeiro projeto
            </Button>
          </div>
        )}

        {/* Lista de projetos: o primeiro é o foco de retomada com CTA primário único */}
        <ul className="space-y-5">
          {projects?.map((p, index) => {
            const summary = summaries[p.id];
            const unavailable = summary?.unavailable === true;
            const doneCount = summary?.doneCount ?? 0;
            const availableCount = summary?.availableCount ?? 0;
            const totalCount = summary?.totalCount ?? 0;
            const progressPct =
              !unavailable && totalCount > 0
                ? Math.max(doneCount > 0 ? 4 : 0, Math.round((doneCount / totalCount) * 100))
                : 0;
            const phase = summary?.phase ?? "Não iniciado";
            const phaseClass = PHASE_COLORS[phase] ?? "bg-borda text-locked";
            const isLead = index === 0;

            return (
              <li
                key={p.id}
                className="sheet-elevated rounded-[16px] p-5 sm:p-7 transition-[border-color,box-shadow] duration-150 hover:border-purple/35"
              >
                {/* Topo: metadados + título + porcentagem */}
                <div className="flex flex-wrap items-start justify-between gap-4 mb-5">
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-2">
                      <span
                        className={`inline-flex items-center rounded-[6px] px-2.5 py-0.5 text-[12px] font-bold uppercase tracking-wider ${phaseClass}`}
                      >
                        {phase}
                      </span>
                      <span className="text-[13px] text-locked">
                        {WORK_LABELS[p.work] ?? p.work}
                        {p.institution ? ` · ${p.institution}` : ""}
                        {" · "}
                        {p.citation_style.toUpperCase()}
                      </span>
                    </div>
                    <h2 className="font-editorial text-[22px] sm:text-[26px] leading-snug text-ink">
                      {p.title}
                    </h2>
                  </div>

                  {!unavailable && (
                    <div className="text-right shrink-0 tabular-nums">
                      <span className="font-editorial text-[28px] text-ink">
                        {progressPct}
                        <span className="text-[15px] text-locked font-sans font-medium">%</span>
                      </span>
                      <p className="text-[12px] text-locked">concluído</p>
                    </div>
                  )}
                </div>

                {/* Progresso */}
                {unavailable ? (
                  <p className="mb-5 text-[14px] text-purple">
                    Não foi possível carregar o resumo da árvore deste projeto.
                  </p>
                ) : (
                  <div className="mb-5">
                    <div
                      role="progressbar"
                      aria-valuenow={progressPct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      className="h-2 w-full overflow-hidden rounded-full bg-paper"
                    >
                      <div
                        className="h-full rounded-full bg-done transition-[width] duration-500 ease-[cubic-bezier(0.23,1,0.32,1)]"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[13px] text-locked tabular-nums">
                      <span>
                        {doneCount} {doneCount === 1 ? "etapa concluída" : "etapas concluídas"} de{" "}
                        {totalCount}
                      </span>
                      {availableCount > 0 && (
                        <span className="text-purple font-medium">
                          {availableCount}{" "}
                          {availableCount === 1 ? "etapa disponível" : "etapas disponíveis"}
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {/* Próxima etapa + CTA de retomada */}
                <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border-subtle)] pt-4">
                  <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                    {summary?.nextStepTitle && (
                      <div className="flex items-center gap-2 text-[14px] text-ink">
                        <span className="font-medium text-locked">Próxima etapa:</span>
                        <mark className="mark-orange font-medium">{summary.nextStepTitle}</mark>
                      </div>
                    )}
                    {p.deadline && (
                      <span className="inline-flex items-center gap-1.5 text-[13px] text-locked tabular-nums">
                        <span aria-hidden="true">·</span>
                        Prazo {p.deadline.split("-").reverse().join("/")}
                      </span>
                    )}
                    {p.weekly_hours && (
                      <span className="inline-flex items-center gap-1.5 text-[13px] text-locked tabular-nums">
                        <span aria-hidden="true">·</span>
                        {p.weekly_hours} h/sem
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {isLead ? (
                      <Button
                        type="button"
                        variant="primary"
                        onClick={() => router.push(`/projetos/${p.id}/arvore`)}
                      >
                        {summary?.nextStepTitle ? "Continuar pesquisa" : "Abrir árvore"}
                      </Button>
                    ) : (
                      <Link href={`/projetos/${p.id}/arvore`} className={navLinkPrimaryCls}>
                        Árvore
                      </Link>
                    )}
                    <Link href={`/projetos/${p.id}/editor`} className={navLinkPrimaryCls}>
                      Editor
                    </Link>
                    <Link href={`/projetos/${p.id}/referencias`} className={navLinkCls}>
                      Referências
                    </Link>
                    <Link href={`/projetos/${p.id}/mapa`} className={navLinkCls}>
                      Mapa
                    </Link>
                    <Link href={`/projetos/${p.id}/relatorio`} className={navLinkCls}>
                      Relatório
                    </Link>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>

        {advisingError && (
          <AlertBanner variant="error" className="mt-8">
            {advisingError}
          </AlertBanner>
        )}

        {/* Projetos sob orientação */}
        {advisingProjects.length > 0 && (
          <section aria-label="Projetos sob orientação" className="mt-12">
            <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
              <div className="flex items-center gap-3">
                <h2 className="font-editorial text-2xl text-ink">Projetos sob sua orientação</h2>
                <span className="rounded-full bg-purple/10 px-2.5 py-0.5 text-[13px] font-bold text-purple tabular-nums">
                  {advisingProjects.length}
                </span>
              </div>
              <Link
                href="/orientador/painel"
                className="inline-flex min-h-[44px] items-center rounded-[10px] border border-purple/70 bg-superficie px-4 text-[14px] font-medium text-purple hover:bg-purple/5 transition-[background-color,border-color] duration-150"
              >
                Abrir Painel de Turmas
              </Link>
            </div>
            <ul className="space-y-4">
              {advisingProjects.map((p) => (
                <li
                  key={p.id}
                  className="sheet-elevated rounded-[16px] p-5 sm:p-6 transition-[border-color] duration-150 hover:border-purple/35"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
                    <div>
                      <div className="flex items-center gap-2 mb-1.5">
                        <span className="rounded-[6px] bg-skipped-bg px-2.5 py-0.5 text-[12px] font-bold uppercase tracking-wider text-purple">
                          Orientando
                        </span>
                        <span className="text-[13px] text-locked">
                          {WORK_LABELS[p.work] ?? p.work}
                          {p.institution ? ` · ${p.institution}` : ""} ·{" "}
                          {p.citation_style.toUpperCase()}
                        </span>
                      </div>
                      <h3 className="font-editorial text-xl text-ink">{p.title}</h3>
                    </div>
                    {p.deadline && (
                      <span className="text-[13px] text-locked tabular-nums">
                        Prazo: {p.deadline.split("-").reverse().join("/")}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/projetos/${p.id}/arvore`} className={navLinkPrimaryCls}>
                      Árvore
                    </Link>
                    <Link href={`/projetos/${p.id}/editor`} className={navLinkPrimaryCls}>
                      Editor
                    </Link>
                    <Link href={`/projetos/${p.id}/referencias`} className={navLinkCls}>
                      Referências
                    </Link>
                    <Link href={`/projetos/${p.id}/mapa`} className={navLinkCls}>
                      Mapa
                    </Link>
                    <Link href={`/projetos/${p.id}/relatorio`} className={navLinkCls}>
                      Relatório
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Calendário em camadas + Oportunidades da instituição */}
        <div className="mt-10 space-y-8">
          <Suspense fallback={null}>
            <HomeCalendar events={calendarEvents} />
          </Suspense>
          <HomeOpportunities
            defaultInstitution={projects?.[0]?.institution ?? ""}
            onCalendarChange={setSavedOpportunities}
          />
        </div>
      </main>
    </div>
  );
}
