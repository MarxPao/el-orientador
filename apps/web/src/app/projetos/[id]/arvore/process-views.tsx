"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import type { ProgressNode, ScheduleData, Section } from "@/lib/api";
import { computePertCpm } from "./dag-analysis";
import { ArrowRightIcon, CheckIcon, GapIcon, LockIcon, SkipIcon } from "@/components/ui";

type SharedProps = {
  projectId: string;
  nodes: ProgressNode[];
  phases: { key: string; label: string; order: number }[];
  schedule: ScheduleData | null;
  sections: Section[];
  selectedKey: string | null;
  onSelectNode: (key: string) => void;
  matchSectionsForNode: (node: ProgressNode, sections: Section[]) => Section[];
};

function shortDate(iso: string): string {
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}`;
}

function StatusTinyIcon({ status }: { status: ProgressNode["status"] }) {
  if (status === "done") return <CheckIcon className="h-3.5 w-3.5 text-done shrink-0" />;
  if (status === "available") return <ArrowRightIcon className="h-3.5 w-3.5 text-ink shrink-0" />;
  if (status === "skipped") return <SkipIcon className="h-3.5 w-3.5 text-purple shrink-0" />;
  if (status === "needs_review") return <GapIcon className="h-3.5 w-3.5 text-purple shrink-0" />;
  return <LockIcon className="h-3.5 w-3.5 text-locked shrink-0" />;
}

// ── 1. Matriz Espaço-Tempo Gantt ──────────────────────────────────────────────

export function GanttTimelineView({
  projectId,
  nodes,
  phases,
  schedule,
  sections,
  selectedKey,
  onSelectNode,
  matchSectionsForNode,
}: SharedProps) {
  const analysis = useMemo(
    () => computePertCpm(nodes, schedule?.items),
    [nodes, schedule]
  );

  const phaseLabel = useMemo(
    () => new Map(phases.map((p) => [p.key, p.label])),
    [phases]
  );
  const schedItemByKey = useMemo(
    () => new Map((schedule?.items ?? []).map((s) => [s.node_key, s])),
    [schedule]
  );

  const horizonWeeks = Math.max(1, Math.ceil(analysis.totalWeeks));
  const weekTicks = Array.from({ length: Math.min(horizonWeeks + 1, 20) }, (_, i) => i);

  // Calcula posição da linha do deadline em semanas a partir de start_date
  const deadlineWeekOffset = useMemo(() => {
    if (!schedule?.deadline || !schedule.start_date) return null;
    const start = new Date(schedule.start_date).getTime();
    const dead = new Date(schedule.deadline).getTime();
    if (Number.isNaN(start) || Number.isNaN(dead)) return null;
    return Math.max(0, (dead - start) / (7 * 86400 * 1000));
  }, [schedule]);

  const sortedNodes = useMemo(
    () =>
      analysis.topoOrder
        .map((k) => nodes.find((n) => n.key === k))
        .filter((n): n is ProgressNode => Boolean(n)),
    [analysis.topoOrder, nodes]
  );

  return (
    <div className="space-y-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-paper/55 px-4 py-2.5 text-[12px] text-locked tabular-nums">
        <span>
          Horizonte crítico estimado: <strong className="text-ink">{analysis.totalWeeks} semanas</strong>
          {schedule?.estimated_completion_date && (
            <> · Previsão: <strong className="text-ink">{shortDate(schedule.estimated_completion_date)}</strong></>
          )}
        </span>
        {schedule?.deadline && (
          <span className={schedule.is_at_risk ? "font-semibold text-purple" : "text-done font-semibold"}>
            Prazo definido: {shortDate(schedule.deadline)}
          </span>
        )}
      </div>

      <div className="overflow-x-auto bg-paper/25">
        <div className="min-w-[600px] divide-y divide-[var(--border-subtle)]">
          {/* Cabeçalho da escala temporal */}
          <div className="grid grid-cols-12 items-center bg-surface-muted px-4 py-2 text-[11px] font-semibold text-locked tabular-nums">
            <div className="col-span-5">Etapa e fase</div>
            <div className="col-span-7 relative flex justify-between">
              {weekTicks.filter((_, idx) => weekTicks.length <= 10 || idx % 2 === 0).map((w) => (
                <span key={w}>S{w}</span>
              ))}
            </div>
          </div>

          {/* Linhas do Gantt */}
          {sortedNodes.map((node) => {
            const m = analysis.metrics.get(node.key)!;
            const sched = schedItemByKey.get(node.key);
            const leftPct = (m.es / horizonWeeks) * 100;
            const widthPct = Math.max(4, ((m.ef - m.es) / horizonWeeks) * 100);
            const isSelected = selectedKey === node.key;
            const linkedSec = matchSectionsForNode(node, sections)[0];

            const barCls =
              node.status === "done"
                ? "bg-done"
                : node.status === "available"
                ? "bg-orange border border-ink/50"
                : node.status === "skipped" || node.status === "needs_review"
                ? "bg-purple"
                : "bg-locked/35";

            return (
              <div
                key={node.key}
                onClick={() => onSelectNode(node.key)}
                className={`grid grid-cols-12 items-center gap-3 px-4 py-2.5 cursor-pointer transition-colors ${
                  isSelected ? "bg-surface ring-1 ring-inset ring-purple/50" : "hover:bg-surface/65"
                }`}
              >
                <div className="col-span-5 min-w-0 flex items-center gap-2">
                  <StatusTinyIcon status={node.status} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-semibold text-ink">{node.title}</div>
                    <div className="flex items-center gap-2 text-[11px] text-locked tabular-nums">
                      <span className="truncate">{phaseLabel.get(node.phase)}</span>
                      {m.isCritical && <span className="font-semibold text-ink">· Crítica</span>}
                      {linkedSec && (
                        <Link
                          href={`/projetos/${projectId}/editor?section=${linkedSec.id}`}
                          onClick={(e) => e.stopPropagation()}
                          className="font-semibold text-purple hover:underline"
                        >
                          Editor →
                        </Link>
                      )}
                    </div>
                  </div>
                </div>

                <div className="col-span-7 relative h-7 rounded-[6px] bg-paper/70 border border-[var(--border-subtle)] overflow-hidden">
                  {/* Linha do deadline */}
                  {deadlineWeekOffset !== null && deadlineWeekOffset <= horizonWeeks && (
                    <div
                      title={`Prazo final: ${shortDate(schedule!.deadline!)}`}
                      className="absolute top-0 bottom-0 z-10 w-[2px] bg-purple"
                      style={{ left: `${Math.min(99, (deadlineWeekOffset / horizonWeeks) * 100)}%` }}
                    />
                  )}

                  {/* Barra temporal da etapa */}
                  <div
                    title={
                      sched
                        ? `${shortDate(sched.estimated_start)} → ${shortDate(sched.estimated_end)} (${m.durationWeeks} sem)`
                        : `Semana ${m.es.toFixed(1)} → ${m.ef.toFixed(1)}`
                    }
                    className={`absolute top-1 bottom-1 rounded-[4px] ${barCls}`}
                    style={{
                      left: `${Math.min(96, leftPct)}%`,
                      width: `${Math.min(100 - leftPct, widthPct)}%`,
                    }}
                  />
                  <span className="relative z-20 flex h-full items-center justify-end pr-2 text-[10px] font-medium text-ink tabular-nums">
                    {sched ? `${shortDate(sched.estimated_start)}–${shortDate(sched.estimated_end)}` : `${m.durationWeeks} sem`}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ── 2. Quadro Kanban por Estado Acionável ─────────────────────────────────────

export function KanbanBoardView({
  projectId,
  nodes,
  phases,
  sections,
  selectedKey,
  onSelectNode,
  matchSectionsForNode,
}: SharedProps) {
  const phaseLabel = useMemo(() => new Map(phases.map((p) => [p.key, p.label])), [phases]);

  const columns: {
    key: string;
    title: string;
    items: ProgressNode[];
    tone: string;
  }[] = useMemo(() => {
    return [
      {
        key: "available",
        title: "Disponíveis agora",
        items: nodes.filter((n) => n.status === "available"),
        tone: "border-ink/35 bg-surface",
      },
      {
        key: "review",
        title: "Revisar ou puladas",
        items: nodes.filter((n) => n.status === "needs_review" || n.status === "skipped"),
        tone: "border-purple/35 bg-skipped-bg/45",
      },
      {
        key: "done",
        title: "Concluídas",
        items: nodes.filter((n) => n.status === "done"),
        tone: "border-done/45 bg-surface",
      },
      {
        key: "locked",
        title: "Aguardando requisitos",
        items: nodes.filter((n) => n.status === "locked"),
        tone: "border-dashed border-locked/40 bg-paper/75 text-locked",
      },
    ];
  }, [nodes]);

  return (
    <div className="bg-paper/25 p-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {columns.map((col) => (
          <div
            key={col.key}
            className="rounded-[12px] border border-[var(--border-subtle)] bg-paper/70 p-3 space-y-2.5"
          >
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
              <h3 className="text-[13px] font-semibold text-ink">{col.title}</h3>
              <span className="rounded-full bg-surface px-2 py-0.5 text-[11px] font-semibold text-locked tabular-nums">
                {col.items.length}
              </span>
            </div>

            {col.items.length === 0 ? (
              <p className="py-4 text-center text-[12px] text-locked">Nenhuma etapa neste estado.</p>
            ) : (
              <div className="space-y-2">
                {col.items.map((node) => {
                  const isSelected = selectedKey === node.key;
                  const linkedSec = matchSectionsForNode(node, sections)[0];
                  return (
                    <div
                      key={node.key}
                      onClick={() => onSelectNode(node.key)}
                      className={`rounded-[10px] border p-3 cursor-pointer transition-shadow ${col.tone} ${
                        isSelected ? "ring-2 ring-purple shadow-xs" : "hover:shadow-xs"
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        <span className="mt-0.5">
                          <StatusTinyIcon status={node.status} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="text-[13.5px] font-semibold leading-snug text-ink">
                            {node.title}
                          </div>
                          <div className="mt-0.5 text-[11px] text-locked tabular-nums">
                            {phaseLabel.get(node.phase)} · {node.typical_time}
                          </div>
                        </div>
                      </div>

                      <div className="mt-2 flex items-center justify-between border-t border-[var(--border-subtle)] pt-1.5 text-[11px]">
                        <span className="text-locked tabular-nums">
                          {node.prerequisites.length > 0
                            ? `${node.prerequisites.length} requisito(s)`
                            : "Etapa inicial"}
                        </span>
                        {linkedSec ? (
                          <Link
                            href={`/projetos/${projectId}/editor?section=${linkedSec.id}`}
                            onClick={(e) => e.stopPropagation()}
                            className="font-semibold text-purple hover:underline"
                          >
                            Abrir seção →
                          </Link>
                        ) : (
                          <span className="font-medium text-purple">Inspecionar</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// ── 3. Matriz de Dependências (DSM — Ghoniem & Shneiderman) ───────────────────

export function DependencyMatrixView({
  nodes,
  schedule,
  selectedKey,
  onSelectNode,
}: SharedProps) {
  const [hoverPair, setHoverPair] = useState<{ row: number; col: number } | null>(null);

  const analysis = useMemo(
    () => computePertCpm(nodes, schedule?.items),
    [nodes, schedule]
  );

  const ordered = useMemo(
    () =>
      analysis.topoOrder
        .map((k) => nodes.find((n) => n.key === k))
        .filter((n): n is ProgressNode => Boolean(n)),
    [analysis.topoOrder, nodes]
  );

  const fanOutCount = useMemo(() => {
    const map = new Map<string, number>();
    for (const n of ordered) {
      map.set(n.key, ordered.filter((other) => other.prerequisites.includes(n.key)).length);
    }
    return map;
  }, [ordered]);

  const transitiveByRow = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const n of ordered) map.set(n.key, analysis.ancestorsOf(n.key));
    return map;
  }, [ordered, analysis]);

  const hoverDesc =
    hoverPair && ordered[hoverPair.row] && ordered[hoverPair.col]
      ? `Coluna ${hoverPair.col + 1} (${ordered[hoverPair.col].title}) → Linha ${hoverPair.row + 1} (${ordered[hoverPair.row].title})`
      : "Passe o cursor sobre uma célula: coluna j desbloqueia linha i (zero cruzamento de linhas).";

  return (
    <div className="space-y-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-paper/55 px-4 py-2.5 text-[12px]">
        <span className="text-ink font-medium">{hoverDesc}</span>
        <div className="flex items-center gap-3 text-[11px] text-locked shrink-0">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-3 w-3 rounded-[3px] bg-done" /> Concluído
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-3 w-3 rounded-[3px] bg-purple" /> Selecionado
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-locked/60" /> Indireto
          </span>
        </div>
      </div>

      <div className="overflow-x-auto bg-paper/25 p-3 sm:p-4">
        <table className="w-full border-collapse text-[12px] tabular-nums">
          <thead>
            <tr>
              <th className="py-1.5 pr-3 text-left font-semibold text-locked">Etapa (Ordem topológica)</th>
              {ordered.map((colNode, cIdx) => (
                <th
                  key={colNode.key}
                  title={colNode.title}
                  onClick={() => onSelectNode(colNode.key)}
                  className={`h-7 w-7 text-center font-mono text-[11px] cursor-pointer ${
                    selectedKey === colNode.key || hoverPair?.col === cIdx
                      ? "font-bold text-purple bg-purple/10 rounded-t"
                      : "text-locked"
                  }`}
                >
                  {cIdx + 1}
                </th>
              ))}
              <th className="pl-2 text-right font-semibold text-locked" title="Pré-requisitos diretos">
                Req.
              </th>
              <th className="pl-2 text-right font-semibold text-locked" title="Etapas desbloqueadas diretamente">
                Lib.
              </th>
            </tr>
          </thead>
          <tbody>
            {ordered.map((rowNode, rIdx) => {
              const isRowSelected = selectedKey === rowNode.key;
              const isRowHovered = hoverPair?.row === rIdx;
              const rowTrans = transitiveByRow.get(rowNode.key) ?? new Set<string>();
              const reqCount = rowNode.prerequisites.length;
              const libCount = fanOutCount.get(rowNode.key) ?? 0;

              return (
                <tr
                  key={rowNode.key}
                  onClick={() => onSelectNode(rowNode.key)}
                  className={`border-t border-[var(--border-subtle)] cursor-pointer transition-colors ${
                    isRowSelected
                      ? "bg-surface ring-1 ring-inset ring-purple/40"
                      : isRowHovered
                      ? "bg-surface/70"
                      : "hover:bg-surface/50"
                  }`}
                >
                  <td className="py-1.5 pr-3 whitespace-nowrap">
                    <div className="flex items-center gap-1.5">
                      <span className="inline-block w-5 font-mono text-[11px] text-locked">
                        {rIdx + 1}.
                      </span>
                      <StatusTinyIcon status={rowNode.status} />
                      <span
                        className={`max-w-[200px] truncate font-medium ${
                          rowNode.status === "locked" ? "text-locked" : "text-ink"
                        }`}
                      >
                        {rowNode.title}
                      </span>
                    </div>
                  </td>

                  {ordered.map((colNode, cIdx) => {
                    const isSelf = rIdx === cIdx;
                    const isDirect = rowNode.prerequisites.includes(colNode.key);
                    const isIndirect = !isDirect && !isSelf && rowTrans.has(colNode.key);
                    const isCrossHighlighted =
                      selectedKey === rowNode.key || selectedKey === colNode.key;
                    const colDone = colNode.status === "done";

                    return (
                      <td
                        key={colNode.key}
                        onMouseEnter={() => setHoverPair({ row: rIdx, col: cIdx })}
                        onMouseLeave={() => setHoverPair(null)}
                        className={`h-7 w-7 border border-[var(--border-subtle)] text-center align-middle ${
                          isSelf
                            ? "bg-surface-muted"
                            : hoverPair?.col === cIdx || isRowHovered
                            ? "bg-purple/5"
                            : ""
                        }`}
                      >
                        {isSelf ? (
                          <span className="text-[10px] text-locked/40">·</span>
                        ) : isDirect ? (
                          <span
                            title={`${colNode.title} → ${rowNode.title}`}
                            className={`mx-auto block h-3.5 w-3.5 rounded-[3px] ${
                              isCrossHighlighted
                                ? "bg-purple"
                                : colDone
                                ? "bg-done"
                                : "bg-ink/70"
                            }`}
                          />
                        ) : isIndirect ? (
                          <span
                            title={`Dependência indireta: ${colNode.title}`}
                            className="mx-auto block h-1.5 w-1.5 rounded-full bg-locked/45"
                          />
                        ) : null}
                      </td>
                    );
                  })}

                  <td className="pl-2 text-right font-mono text-locked">{reqCount}</td>
                  <td
                    className={`pl-2 text-right font-mono ${
                      libCount >= 2 ? "font-bold text-purple" : "text-locked"
                    }`}
                  >
                    {libCount}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ── 4. Lista Linear por Fase ─────────────────────────────────────────────────

const STATUS_SHORT_LABEL: Record<ProgressNode["status"], string> = {
  done: "Concluída",
  available: "Disponível",
  locked: "Bloqueada",
  skipped: "Pulada",
  needs_review: "Revisar",
};

export function PhaseListView({
  projectId,
  nodes,
  phases,
  sections,
  selectedKey,
  onSelectNode,
  matchSectionsForNode,
}: SharedProps) {
  const groupedPhases = useMemo(() => {
    return phases
      .map((phase) => ({
        phase,
        items: nodes.filter((n) => n.phase === phase.key),
      }))
      .filter((group) => group.items.length > 0);
  }, [phases, nodes]);

  return (
    <div className="divide-y divide-[var(--border-subtle)] bg-paper/20">
      {groupedPhases.map(({ phase, items }, idx) => {
        const doneCount = items.filter((n) => n.status === "done").length;

        return (
          <div key={phase.key}>
            <div className="flex items-center justify-between gap-2 bg-surface-muted px-5 py-2.5">
              <h3 className="text-[13px] font-semibold text-ink">
                {idx + 1}. {phase.label}
              </h3>
              <span className="text-[12px] text-locked tabular-nums">
                {doneCount} de {items.length} concluídas
              </span>
            </div>

            <ul className="divide-y divide-[var(--border-subtle)] bg-surface">
              {items.map((node) => {
                const isSelected = selectedKey === node.key;
                const matched = matchSectionsForNode(node, sections);
                const prereqCount = node.prerequisites.length;

                return (
                  <li
                    key={node.key}
                    className={`flex items-center justify-between gap-3 px-5 py-3 transition-colors ${
                      isSelected
                        ? "bg-purple/6 ring-1 ring-inset ring-purple/35"
                        : "hover:bg-paper/60"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectNode(node.key)}
                      className="flex min-w-0 flex-1 items-start gap-3 text-left cursor-pointer"
                    >
                      <span className="mt-0.5">
                        <StatusTinyIcon status={node.status} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <span
                            className={`text-[14px] font-medium leading-snug ${
                              node.status === "locked" ? "text-locked" : "text-ink"
                            }`}
                          >
                            {node.title}
                          </span>
                          {node.queued && (
                            <span className="rounded bg-orange px-1.5 py-0.5 text-[11px] font-semibold text-ink">
                              Na fila
                            </span>
                          )}
                        </span>
                        <span className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[12px] text-locked tabular-nums">
                          <span>{node.typical_time}</span>
                          <span>· {STATUS_SHORT_LABEL[node.status]}</span>
                          {prereqCount > 0 && (
                            <span>
                              · {prereqCount} pré-requisito{prereqCount > 1 ? "s" : ""}
                            </span>
                          )}
                        </span>
                      </span>
                    </button>

                    {matched.length > 0 && (
                      <Link
                        href={`/projetos/${projectId}/editor?section=${matched[0].id}`}
                        className="inline-flex min-h-[36px] shrink-0 items-center text-[12px] font-medium text-purple hover:underline underline-offset-2 whitespace-nowrap"
                      >
                        Abrir seção →
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
