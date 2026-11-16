"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import type { ConceptTreeData } from "@/lib/api";
import { L, nearestInDirection, type Direction, type EdgeDef, type TreeLayout } from "./layout";
import { StateIcon, badgeCls, cardCls, stateLabel } from "./parts";

const ARROWS: Record<string, Direction> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
};
const LANE_TAG = { theme: "Tema", method: "Fixo", none: "A organizar" } as const;

function edgeStroke(kind: EdgeDef["kind"]) {
  return kind === "default" ? "rgba(36,30,26,.4)" : "var(--purple)";
}

export function ConceptCanvas({
  data,
  layout,
  edges,
  selectedId,
  selectedSectionId,
  onSelectConcept,
  onSelectSection,
}: {
  data: ConceptTreeData;
  layout: TreeLayout;
  edges: EdgeDef[];
  selectedId: string | null;
  selectedSectionId: string | null;
  onSelectConcept: (id: string) => void;
  onSelectSection: (id: string) => void;
}) {
  const nodeRefs = useRef(new Map<string, HTMLButtonElement>());
  const [focusId, setFocusId] = useState<string | null>(null);
  // One tab stop for the whole graph; arrow keys move inside it.
  const tabStop = [focusId, selectedId].find((id) => id && layout.npos.has(id)) ?? data.concepts[0]?.id ?? null;

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>, id: string) {
    const dir = ARROWS[e.key];
    if (!dir) return;
    const next = nearestInDirection(layout.npos, id, dir);
    if (!next) return;
    e.preventDefault();
    nodeRefs.current.get(next)?.focus();
  }

  return (
    <div className="overflow-x-auto">
      <div
        className="relative mx-6"
        style={{ width: layout.canvasW, height: layout.canvasH }}
        role="group"
        aria-label="Grafo de conceitos. Use as setas para mover entre conceitos."
      >
        <svg
          className="pointer-events-none absolute inset-0"
          style={{ width: layout.canvasW, height: layout.canvasH }}
          aria-hidden="true"
        >
          {edges.map((e) => (
            <path
              key={e.key}
              d={e.d}
              fill="none"
              stroke={edgeStroke(e.kind)}
              strokeWidth={e.kind === "highlighted" ? 2.5 : 1.5}
              strokeDasharray={e.kind === "suggested" ? "5 4" : undefined}
            />
          ))}
        </svg>

        {layout.lanes.map((lane, i) => (
          <div key={`bg-${lane.id}`}>
            <div
              className="pointer-events-none absolute bottom-0 top-0"
              style={{ left: i * L.BW, width: L.BW - 1, borderRight: "1px dashed rgba(36,30,26,.1)" }}
            />
            <div className="absolute" style={{ top: 14, left: i * L.BW + 10, width: L.BW - 20 }}>
              <div className="flex w-full items-center gap-2 border-b border-[var(--border)] pb-2.5">
                <div className="h-px flex-1 bg-[var(--border)]" />
                <span className="shrink-0 whitespace-nowrap font-editorial text-[16px] text-ink">{lane.label}</span>
                <span className="shrink-0 whitespace-nowrap rounded-full border border-[var(--border)] bg-paper px-2 py-[1px] text-[11px] text-locked">
                  {LANE_TAG[lane.kind]}
                </span>
                <div className="h-px flex-1 bg-[var(--border)]" />
              </div>
            </div>
          </div>
        ))}

        {data.concepts.map((concept) => {
          const pos = layout.npos.get(concept.id);
          if (!pos) return null;
          const selected = selectedId === concept.id;
          return (
            <button
              key={concept.id}
              ref={(el) => {
                if (el) nodeRefs.current.set(concept.id, el);
                else nodeRefs.current.delete(concept.id);
              }}
              type="button"
              tabIndex={tabStop === concept.id ? 0 : -1}
              onFocus={() => setFocusId(concept.id)}
              onKeyDown={(e) => onKeyDown(e, concept.id)}
              onClick={() => onSelectConcept(concept.id)}
              aria-pressed={selected}
              aria-label={`${concept.label}. ${stateLabel(concept.state)}.${pos.isCentral ? " Conceito central." : ""}`}
              className={[
                "absolute flex cursor-pointer flex-col items-center justify-start gap-[7px] overflow-hidden rounded-[10px] pb-2.5 pt-3",
                "transition-[box-shadow,transform] duration-150",
                cardCls(concept.state),
                selected
                  ? "shadow-[0_4px_16px_rgba(78,52,135,.2)] outline outline-2 outline-offset-[3px] outline-purple"
                  : "hover:-translate-y-0.5 hover:shadow-[0_4px_12px_rgba(36,30,26,.18)]",
              ].join(" ")}
              style={{ left: pos.x, top: pos.y, width: pos.w, minHeight: pos.h }}
            >
              <div className={`flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full ${badgeCls(concept.state)}`}>
                <StateIcon state={concept.state} className="h-[18px] w-[18px]" />
              </div>
              <span
                className={[
                  "w-full px-2 text-center leading-[1.3]",
                  pos.isCentral ? "font-editorial text-[13px]" : "text-[12px] font-medium",
                  concept.state === "locked" ? "text-locked" : "text-ink",
                ].join(" ")}
              >
                {concept.label}
              </span>
              {pos.isCentral && <span className="absolute left-2 top-1.5 text-[10px] leading-none text-locked">central</span>}
            </button>
          );
        })}

        {layout.sectionBandY !== null && (
          <div className="absolute left-0 right-0 flex items-center gap-3" style={{ top: layout.sectionBandY }} aria-hidden="true">
            <span className="bg-surface-muted py-[2px] pr-1.5 text-[13px] font-semibold uppercase tracking-[.04em] text-ink">
              O que escrever
            </span>
            <div className="h-px flex-1 bg-[var(--border)]" />
            <span className="bg-surface-muted py-[2px] pl-1.5 text-[13px] text-locked">seções do manuscrito</span>
          </div>
        )}

        {data.sections.map((sect) => {
          const sp = layout.sectPos.get(sect.section_id);
          if (!sp) return null;
          const selected = selectedSectionId === sect.section_id;
          return (
            <button
              key={sect.section_id}
              type="button"
              onClick={() => onSelectSection(sect.section_id)}
              aria-pressed={selected}
              className={[
                "absolute cursor-pointer rounded-[6px] bg-surface px-[14px] py-[11px] text-left shadow-[var(--shadow-sheet)]",
                "transition-transform duration-150 hover:-translate-y-px",
                selected ? "border-2 border-purple" : "border border-[rgba(36,30,26,.18)]",
              ].join(" ")}
              style={{
                left: sp.x,
                top: sp.y,
                width: L.SECT_W,
                minHeight: L.SECT_H,
                paddingRight: 30,
                clipPath: "polygon(0 0,calc(100% - 18px) 0,100% 18px,100% 100%,0 100%)",
              }}
            >
              <span className="block font-editorial text-[15px] leading-[1.25]">{sect.title}</span>
              <span className="mt-1 block text-[13px] tabular-nums text-locked">
                {sect.understood} de {sect.total} conceitos do caminho
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
