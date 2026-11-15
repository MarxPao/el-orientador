"use client";

import React, { useEffect, useState } from "react";
import { api, ScheduleData } from "@/lib/api";
import { AlertBanner, AlertIcon, CheckIcon, ClockIcon } from "@/components/ui";

function formatDate(isoStr: string | null | undefined): string {
  if (!isoStr) return "-";
  const [year, month, day] = isoStr.split("-");
  return `${day}/${month}/${year}`;
}

export function SchedulePanel({
  projectId,
  reloadKey,
  onSelectNode,
}: {
  projectId: string;
  reloadKey: number;
  onSelectNode?: (key: string) => void;
}) {
  const [schedule, setSchedule] = useState<ScheduleData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    api<ScheduleData>(`/projects/${projectId}/schedule`)
      .then((data) => {
        if (!cancelled) {
          setError(null);
          setSchedule(data);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Não foi possível carregar o cronograma.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [projectId, reloadKey]);

  if (error) {
    return <AlertBanner variant="error">{error}</AlertBanner>;
  }

  if (!schedule && loading) {
    return (
      <div className="panel-recessed rounded-[12px] px-4 py-3 text-[14px] text-locked">
        Calculando cronograma e estimativas de prazo…
      </div>
    );
  }

  if (!schedule) return null;

  const queuedItems = schedule.items.filter((item) => item.queued);

  return (
    <section
      aria-label="Cronograma e Fila de Pesquisa"
      className="sheet-elevated rounded-[14px] px-4 py-3 sm:px-5"
    >
      {/* Faixa compacta de 1 linha no topo — mantém o grafo acima da dobra */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <span
            className={`inline-flex items-center gap-1.5 rounded-[6px] px-2.5 py-0.5 text-[12px] font-bold uppercase tracking-wider shrink-0 ${
              schedule.is_at_risk
                ? "border border-dotted border-purple bg-skipped-bg/50 text-purple"
                : schedule.deadline
                ? "bg-done text-paper"
                : "border border-borda bg-paper text-locked"
            }`}
          >
            {schedule.is_at_risk ? (
              <>
                <AlertIcon className="h-3.5 w-3.5 text-purple" />
                <span>Atenção ao prazo</span>
              </>
            ) : schedule.deadline ? (
              <>
                <CheckIcon className="h-3.5 w-3.5 text-paper" />
                <span>No prazo</span>
              </>
            ) : (
              <>
                <ClockIcon className="h-3.5 w-3.5 text-locked" />
                <span>Sem prazo definido</span>
              </>
            )}
          </span>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[14px] text-ink tabular-nums">
            <span>
              <span className="text-locked">Dedicação: </span>
              <strong>{schedule.weekly_hours}h/sem</strong>
            </span>
            <span>
              <span className="text-locked">Previsão: </span>
              <strong>{formatDate(schedule.estimated_completion_date)}</strong>
            </span>
            {schedule.is_at_risk && schedule.suggested_weekly_hours && (
              <span className="text-purple font-medium">
                Meta {formatDate(schedule.deadline)} pede ~{schedule.suggested_weekly_hours}h/sem
              </span>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-[8px] px-3 text-[14px] font-medium text-purple hover:bg-purple/8 transition-[background-color] duration-150 cursor-pointer shrink-0 tabular-nums"
        >
          <span>{expanded ? "Ocultar projeção" : `Projeção (${schedule.items.length} etapas)`}</span>
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className={`h-4 w-4 transition-transform duration-150 ${expanded ? "rotate-180" : ""}`}
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </button>
      </div>

      {/* Detalhes expandidos sob demanda */}
      {expanded && (
        <div className="mt-4 border-t border-[var(--border-subtle)] pt-4 space-y-4">
          <p className="text-[14px] leading-relaxed text-locked">{schedule.alert}</p>

          {queuedItems.length > 0 && (
            <div className="panel-recessed rounded-[12px] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[12px] font-bold uppercase tracking-wider text-ink tabular-nums">
                  Fila de pesquisa prioritária ({queuedItems.length})
                </span>
                <span className="text-[13px] text-locked">Clique para inspecionar na árvore</span>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-3">
                {queuedItems.map((item) => (
                  <button
                    type="button"
                    key={item.node_key}
                    onClick={() => onSelectNode?.(item.node_key)}
                    className="text-left cursor-pointer rounded-[10px] border border-[var(--border-subtle)] bg-superficie p-3 transition-[border-color] duration-150 hover:border-purple min-h-[44px]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <mark className="mark-orange text-[14px] font-medium truncate">{item.title}</mark>
                      <span className="shrink-0 text-[12px] font-medium text-locked tabular-nums">
                        {item.typical_time}
                      </span>
                    </div>
                    <div className="mt-1.5 text-[13px] text-locked tabular-nums">
                      {formatDate(item.estimated_start)} → {formatDate(item.estimated_end)}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-1">
            {schedule.items.map((item, idx) => (
              <button
                type="button"
                key={item.node_key}
                onClick={() => onSelectNode?.(item.node_key)}
                className="flex min-h-[44px] w-full flex-wrap items-center justify-between gap-2 rounded-[8px] px-3 py-2 text-left text-[14px] hover:bg-surface-muted cursor-pointer transition-[background-color] duration-150"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-6 text-[13px] text-locked tabular-nums">{idx + 1}.</span>
                  <span className="font-medium text-ink truncate">{item.title}</span>
                  {item.queued && (
                    <mark className="mark-orange text-[11px] font-bold uppercase tracking-wider">fila</mark>
                  )}
                </div>
                <div className="flex items-center gap-4 text-[13px] text-locked tabular-nums">
                  <span>{item.typical_time}</span>
                  <span>
                    {formatDate(item.estimated_start)} → {formatDate(item.estimated_end)}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
