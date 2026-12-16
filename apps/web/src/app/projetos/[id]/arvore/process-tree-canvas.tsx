"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import type { ProgressNode, Section, TreeData } from "@/lib/api";
import { ArrowRightIcon, CheckIcon, GapIcon, LockIcon, SkipIcon } from "@/components/ui";

type NodeStatus = ProgressNode["status"];

type Props = {
  projectId: string;
  tree: TreeData;
  sections: Section[];
  selectedKey: string | null;
  onSelectNode: (key: string) => void;
  matchSectionsForNode: (node: ProgressNode, sections: Section[]) => Section[];
};

const CANVAS_W = 620;
const PAD_X = 36; // Reserva calha lateral esquerda/direita para desvios longos sem cruzar cards
const PHASE_HEADER_H = 38;
const ROW_GAP = 32;
const CARD_H = 98;
const PHASE_PAD_BOTTOM = 24;

type PositionedNode = {
  node: ProgressNode;
  bandIndex: number;
  x: number;
  y: number;
  w: number;
  h: number;
};

type PhaseBand = {
  phase: TreeData["phases"][number];
  index: number;
  top: number;
  height: number;
  doneCount: number;
  totalCount: number;
  hasAvailable: boolean;
};

type ProcessLayout = {
  bands: PhaseBand[];
  nodes: PositionedNode[];
  posByKey: Map<string, PositionedNode>;
  edges: { from: PositionedNode; to: PositionedNode; key: string }[];
  totalHeight: number;
};

function computeProcessLayout(tree: TreeData): ProcessLayout {
  const byKey = new Map(tree.nodes.map((n) => [n.key, n]));
  const orderedPhases = [...tree.phases].sort((a, b) => a.order - b.order);

  const bands: PhaseBand[] = [];
  const positioned: PositionedNode[] = [];
  const posByKey = new Map<string, PositionedNode>();

  let curY = 12;

  orderedPhases.forEach((phase, idx) => {
    const phaseNodes = tree.nodes.filter((n) => n.phase === phase.key);
    const phaseKeySet = new Set(phaseNodes.map((n) => n.key));

    const tierOf = new Map<string, number>();
    const calcTier = (key: string, seen = new Set<string>()): number => {
      const cached = tierOf.get(key);
      if (cached !== undefined) return cached;
      if (seen.has(key)) return 0;
      seen.add(key);
      const node = byKey.get(key);
      if (!node) return 0;
      let t = 0;
      for (const pre of node.prerequisites) {
        if (phaseKeySet.has(pre)) {
          t = Math.max(t, calcTier(pre, seen) + 1);
        }
      }
      tierOf.set(key, t);
      return t;
    };

    phaseNodes.forEach((n) => calcTier(n.key));
    const maxTier = phaseNodes.reduce((acc, n) => Math.max(acc, tierOf.get(n.key) ?? 0), 0);

    const bandTop = curY;
    curY += PHASE_HEADER_H;

    for (let t = 0; t <= maxTier; t++) {
      const rowNodes = phaseNodes.filter((n) => (tierOf.get(n.key) ?? 0) === t);
      if (rowNodes.length === 0) continue;

      const count = rowNodes.length;
      const gap = count >= 3 ? 14 : 20;
      const availW = CANVAS_W - PAD_X * 2 - gap * (count - 1);
      const cardW = Math.min(280, Math.floor(availW / count));
      const rowTotalW = cardW * count + gap * (count - 1);
      const startX = Math.round((CANVAS_W - rowTotalW) / 2);

      rowNodes.forEach((n, colIdx) => {
        const pn: PositionedNode = {
          node: n,
          bandIndex: idx,
          x: startX + colIdx * (cardW + gap),
          y: curY,
          w: cardW,
          h: CARD_H,
        };
        positioned.push(pn);
        posByKey.set(n.key, pn);
      });

      curY += CARD_H + (t < maxTier ? ROW_GAP : 0);
    }

    curY += PHASE_PAD_BOTTOM;
    bands.push({
      phase,
      index: idx,
      top: bandTop,
      height: curY - bandTop,
      doneCount: phaseNodes.filter((n) => n.status === "done").length,
      totalCount: phaseNodes.length,
      hasAvailable: phaseNodes.some((n) => n.status === "available" || n.status === "needs_review"),
    });
  });

  const edges: { from: PositionedNode; to: PositionedNode; key: string }[] = [];
  for (const target of positioned) {
    for (const preKey of target.node.prerequisites) {
      const source = posByKey.get(preKey);
      if (source) {
        edges.push({ from: source, to: target, key: `${source.node.key}->${target.node.key}` });
      }
    }
  }

  return { bands, nodes: positioned, posByKey, edges, totalHeight: Math.max(curY + 8, 320) };
}

function buildConnectorPath(
  from: PositionedNode,
  to: PositionedNode,
  allNodes: PositionedNode[]
): string {
  const x1 = from.x + from.w / 2;
  const y1 = from.y + from.h;
  const x2 = to.x + to.w / 2;
  const y2 = to.y - 4;

  // Verifica se a curva direta cruzaria o corpo de algum cartão intermediário
  const minY = y1 + 4;
  const maxY = y2 - 4;
  const minX = Math.min(x1, x2) - 12;
  const maxX = Math.max(x1, x2) + 12;
  const collidesIntermediate = allNodes.some((other) => {
    if (other.node.key === from.node.key || other.node.key === to.node.key) return false;
    const oy1 = other.y;
    const oy2 = other.y + other.h;
    const ox1 = other.x;
    const ox2 = other.x + other.w;
    return oy2 > minY && oy1 < maxY && ox2 > minX && ox1 < maxX;
  });

  if (collidesIntermediate) {
    // Desvia elegantemente pela calha lateral mais próxima (esquerda ou direita) sem cruzar cartões
    const midX = (x1 + x2) / 2;
    const useRight = midX >= CANVAS_W / 2;
    const gutterX = useRight ? CANVAS_W - 14 : 14;
    const startSideX = useRight ? from.x + from.w : from.x;
    const startSideY = from.y + from.h / 2;
    const endSideX = useRight ? to.x + to.w + 4 : to.x - 4;
    const endSideY = to.y + to.h / 2;
    const r = 12;
    const dir = useRight ? 1 : -1;
    return [
      `M ${startSideX} ${startSideY}`,
      `L ${gutterX - dir * r} ${startSideY}`,
      `Q ${gutterX} ${startSideY} ${gutterX} ${startSideY + r}`,
      `L ${gutterX} ${endSideY - r}`,
      `Q ${gutterX} ${endSideY} ${gutterX - dir * r} ${endSideY}`,
      `L ${endSideX} ${endSideY}`,
    ].join(" ");
  }

  const dy = Math.max(20, Math.abs(y2 - y1) * 0.5);
  return `M ${x1} ${y1} C ${x1} ${y1 + dy}, ${x2} ${y2 - dy}, ${x2} ${y2}`;
}

function NodeStatusIcon({ status }: { status: NodeStatus }) {
  if (status === "done") {
    return (
      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-done bg-done/15 text-done">
        <CheckIcon className="h-3 w-3" />
      </span>
    );
  }
  if (status === "available") {
    return (
      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-ink bg-orange text-ink">
        <ArrowRightIcon className="h-3 w-3" />
      </span>
    );
  }
  if (status === "skipped") {
    return (
      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-purple/50 bg-skipped-bg text-purple">
        <SkipIcon className="h-3 w-3" />
      </span>
    );
  }
  if (status === "needs_review") {
    return (
      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-dotted border-purple bg-surface text-purple">
        <GapIcon className="h-3 w-3" />
      </span>
    );
  }
  return (
    <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-dashed border-locked/60 bg-paper text-locked">
      <LockIcon className="h-3 w-3" />
    </span>
  );
}

function statusBorder(status: NodeStatus): string {
  if (status === "done") return "border-done/75 bg-surface";
  if (status === "available") return "border-ink/45 bg-surface";
  if (status === "skipped") return "border-purple/45 bg-skipped-bg";
  if (status === "needs_review") return "border-dotted border-purple bg-surface";
  return "border-dashed border-locked/45 bg-paper text-locked";
}

export function ProcessTreeCanvas({
  projectId,
  tree,
  sections,
  selectedKey,
  onSelectNode,
  matchSectionsForNode,
}: Props) {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const layout = useMemo(() => computeProcessLayout(tree), [tree]);
  const activeKey = hoveredKey ?? selectedKey;

  function scrollToPhase(phaseKey: string) {
    const el = document.getElementById(`phase-band-${phaseKey}`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  return (
    <div className="space-y-0">
      {/* Faixa horizontal de macro-fases do processo */}
      <div className="border-b border-[var(--border-subtle)] bg-paper/55 px-4 py-3 sm:px-5">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {layout.bands.map((band, idx) => {
            const allDone = band.totalCount > 0 && band.doneCount === band.totalCount;
            return (
              <React.Fragment key={band.phase.key}>
                <button
                  type="button"
                  onClick={() => scrollToPhase(band.phase.key)}
                  className={`group flex shrink-0 items-center gap-2 rounded-[8px] border px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                    allDone
                      ? "border-done/40 bg-done/10 text-ink"
                      : band.hasAvailable
                      ? "border-ink/30 bg-surface text-ink shadow-2xs"
                      : "border-[var(--border-subtle)] bg-surface-muted text-locked hover:text-ink"
                  }`}
                >
                  <span
                    className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold tabular-nums ${
                      allDone
                        ? "bg-done text-paper"
                        : band.hasAvailable
                        ? "bg-orange text-ink"
                        : "bg-paper text-locked border border-[var(--border)]"
                    }`}
                  >
                    {idx + 1}
                  </span>
                  <div className="leading-tight">
                    <div className="text-[12px] font-semibold whitespace-nowrap">{band.phase.label}</div>
                    <div className="text-[11px] text-locked tabular-nums">
                      {band.doneCount}/{band.totalCount}
                    </div>
                  </div>
                </button>
                {idx < layout.bands.length - 1 && (
                  <span
                    aria-hidden="true"
                    className={`h-[2px] w-3.5 shrink-0 rounded-full ${
                      allDone ? "bg-done/70" : "bg-[var(--border)]"
                    }`}
                  />
                )}
              </React.Fragment>
            );
          })}
        </div>
      </div>

      {/* Diagrama SVG + Nós Posicionados (Desktop / Tablet >= 640px) */}
      <div className="hidden sm:block overflow-x-auto bg-paper/30 p-3">
        <div
          className="relative mx-auto"
          style={{ width: CANVAS_W, height: layout.totalHeight }}
          role="region"
          aria-label="Diagrama visual do processo de pesquisa"
        >
          {/* Bandas horizontais discretas por fase */}
          {layout.bands.map((band) => (
            <div
              key={band.phase.key}
              id={`phase-band-${band.phase.key}`}
              className="pointer-events-none absolute left-0 right-0 border-t border-[var(--border-subtle)] first:border-t-0"
              style={{ top: band.top, height: band.height }}
            >
              <div className="flex items-center justify-between px-4 pt-2.5">
                <span className="text-[12px] font-semibold uppercase tracking-[0.04em] text-locked">
                  {band.index + 1}. {band.phase.label}
                </span>
                <span className="text-[11px] text-locked tabular-nums">
                  {band.doneCount} de {band.totalCount} concluída{band.doneCount === 1 ? "" : "s"}
                </span>
              </div>
            </div>
          ))}

          {/* Camada SVG (z-0, atrás dos cards opacos) com desvios de calha e curvas Bézier */}
          <svg
            className="pointer-events-none absolute inset-0 z-0"
            width={CANVAS_W}
            height={layout.totalHeight}
            aria-hidden="true"
          >
            <defs>
              <marker id="proc-arrow-done" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M 0 1 L 9 5 L 0 9 z" fill="#5F6E2F" />
              </marker>
              <marker id="proc-arrow-active" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M 0 1 L 9 5 L 0 9 z" fill="#4B2A7B" />
              </marker>
              <marker id="proc-arrow-muted" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto">
                <path d="M 0 1 L 9 5 L 0 9 z" fill="rgba(36, 30, 26, 0.35)" />
              </marker>
            </defs>

            {layout.edges.map(({ from, to, key }) => {
              const d = buildConnectorPath(from, to, layout.nodes);
              const isRelated =
                activeKey !== null && (from.node.key === activeKey || to.node.key === activeKey);
              const isDoneEdge = from.node.status === "done";
              const stroke = isRelated
                ? "#4B2A7B"
                : isDoneEdge
                ? "#5F6E2F"
                : "rgba(36, 30, 26, 0.28)";
              const markerEnd = isRelated
                ? "url(#proc-arrow-active)"
                : isDoneEdge
                ? "url(#proc-arrow-done)"
                : "url(#proc-arrow-muted)";

              return (
                <path
                  key={key}
                  d={d}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={isRelated ? 2.4 : isDoneEdge ? 2 : 1.4}
                  strokeDasharray={!isDoneEdge && !isRelated ? "5 4" : undefined}
                  markerEnd={markerEnd}
                />
              );
            })}
          </svg>

          {/* Cards de cada etapa (z-10 opacos) com seleção no cartão inteiro */}
          {layout.nodes.map(({ node, x, y, w, h }) => {
            const isSelected = selectedKey === node.key;
            const linkedSec = matchSectionsForNode(node, sections)[0] ?? null;

            return (
              <div
                key={node.key}
                onClick={() => onSelectNode(node.key)}
                onMouseEnter={() => setHoveredKey(node.key)}
                onMouseLeave={() => setHoveredKey(null)}
                style={{ left: x, top: y, width: w, height: h }}
                className={`absolute z-10 rounded-[11px] border transition-[box-shadow,border-color] duration-150 flex flex-col justify-between p-3 cursor-pointer ${statusBorder(
                  node.status
                )} ${
                  isSelected
                    ? "ring-2 ring-purple ring-offset-2 ring-offset-paper shadow-[var(--shadow-sheet)] z-20"
                    : "hover:shadow-sm"
                }`}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectNode(node.key);
                  }}
                  aria-pressed={isSelected}
                  className="flex items-start gap-2 text-left cursor-pointer focus:outline-none"
                >
                  <span className="mt-0.5">
                    <NodeStatusIcon status={node.status} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-[14px] font-semibold leading-snug line-clamp-2 ${
                        node.status === "locked" ? "text-locked" : "text-ink"
                      }`}
                    >
                      {node.title}
                    </div>
                  </div>
                </button>

                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[var(--border-subtle)] text-[11px] tabular-nums">
                  <span className="text-locked truncate">{node.typical_time}</span>
                  {linkedSec ? (
                    <Link
                      href={`/projetos/${projectId}/editor?section=${linkedSec.id}`}
                      onClick={(e) => e.stopPropagation()}
                      title={`Abrir "${linkedSec.title}" no Editor`}
                      className="shrink-0 font-semibold text-purple hover:underline"
                    >
                      Abrir seção →
                    </Link>
                  ) : node.status === "available" ? (
                    <span className="shrink-0 rounded bg-orange px-1.5 py-0.5 font-semibold text-ink">
                      Etapa atual
                    </span>
                  ) : (
                    <span className="shrink-0 text-locked">Selecionar</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Fluxo vertical conectado no mobile (< 640px) */}
      <div className="sm:hidden divide-y divide-[var(--border-subtle)] bg-paper/30">
        {layout.bands.map((band) => {
          const phaseNodes = tree.nodes.filter((n) => n.phase === band.phase.key);
          return (
            <div key={band.phase.key} className="px-4 py-3.5 space-y-2">
              <div className="flex items-center justify-between text-[12px] font-semibold uppercase tracking-[0.04em] text-locked">
                <span>
                  {band.index + 1}. {band.phase.label}
                </span>
                <span className="tabular-nums">
                  {band.doneCount}/{band.totalCount}
                </span>
              </div>
              <div className="relative pl-3 before:absolute before:left-[10px] before:top-2 before:bottom-2 before:w-px before:bg-[var(--border)] space-y-2">
                {phaseNodes.map((node) => {
                  const isSelected = selectedKey === node.key;
                  const linkedSec = matchSectionsForNode(node, sections)[0] ?? null;
                  return (
                    <div
                      key={node.key}
                      onClick={() => onSelectNode(node.key)}
                      className={`rounded-[10px] border p-3 space-y-1.5 cursor-pointer ${statusBorder(node.status)} ${
                        isSelected ? "ring-2 ring-purple" : ""
                      }`}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectNode(node.key);
                        }}
                        aria-pressed={isSelected}
                        className="flex w-full items-start gap-2.5 text-left cursor-pointer"
                      >
                        <NodeStatusIcon status={node.status} />
                        <div className="min-w-0 flex-1">
                          <div className="text-[14px] font-semibold text-ink">{node.title}</div>
                          <div className="text-[12px] text-locked tabular-nums">{node.typical_time}</div>
                        </div>
                      </button>
                      {linkedSec && (
                        <div className="pl-7 text-[12px]">
                          <Link
                            href={`/projetos/${projectId}/editor?section=${linkedSec.id}`}
                            onClick={(e) => e.stopPropagation()}
                            className="font-semibold text-purple hover:underline"
                          >
                            Abrir seção “{linkedSec.title}” →
                          </Link>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
