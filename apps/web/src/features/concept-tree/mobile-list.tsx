"use client";

import type { Concept, ConceptTreeData } from "@/lib/api";
import { CentralPicker } from "./central-picker";
import { ConceptPanel } from "./concept-panel";
import type { EvidenceState } from "./evidence";
import { buildLanes, NO_BRANCH_ID } from "./layout";
import { SearchSmIcon, stateLabel } from "./parts";
import { SuggestLinks } from "./suggest-links";

type Group = { key: string; title: string; meta?: string; concepts: Concept[] };

function groupsOf(data: ConceptTreeData): Group[] {
  const byId = new Map(data.concepts.map((c) => [c.id, c]));
  if (data.sections.length > 0) {
    return data.sections.map((s) => ({
      key: s.section_id,
      title: s.title,
      meta: `${s.understood} de ${s.total}`,
      concepts: s.path_concept_ids.map((id) => byId.get(id)).filter((c): c is Concept => !!c),
    }));
  }
  const known = new Set(data.branches.map((b) => b.id));
  return buildLanes(data.branches, data.concepts)
    .map((lane) => ({
      key: lane.id,
      title: lane.label,
      concepts: data.concepts
        .filter((c) => (lane.id === NO_BRANCH_ID ? !c.branch_id || !known.has(c.branch_id) : c.branch_id === lane.id))
        .sort((a, b) => a.tier - b.tier),
    }))
    .filter((g) => g.concepts.length > 0);
}

export function MobileList({
  data,
  evidence,
  projectId,
  selectedId,
  needsCentral,
  onSelect,
  onChanged,
}: {
  data: ConceptTreeData;
  evidence: EvidenceState;
  projectId: string;
  selectedId: string | null;
  needsCentral: boolean;
  onSelect: (id: string | null) => void;
  onChanged: () => void;
}) {
  if (data.concepts.length === 0) {
    return (
      <div className="rounded-[12px] border border-[var(--border-subtle)] bg-surface p-4">
        <p className="mb-2 text-[15px] font-semibold">Nenhuma fonte sua lista ou define conceitos ainda.</p>
        <p className="mb-3 text-[14px] text-locked">
          Os termos de busca abaixo viram nós da árvore quando uma fonte sua os definir com trecho verificado.
        </p>
        {data.search_points.map((sp) => (
          <div
            key={sp.id}
            className="mt-2 flex min-h-[44px] items-center gap-2 rounded-[8px] border-[1.5px] border-dotted border-purple px-3 font-serif text-[15px] italic text-purple"
          >
            <SearchSmIcon className="h-[14px] w-[14px] shrink-0" />
            <span>{sp.term}</span>
          </div>
        ))}
      </div>
    );
  }

  const next = data.concepts.find((c) => c.state === "available") ?? null;
  const groups = groupsOf(data);
  const shown = new Set<string>(); // the selected concept's panel opens under its first row only

  const row = (c: Concept) => {
    const selected = selectedId === c.id;
    const showPanel = selected && !shown.has(c.id);
    if (selected) shown.add(c.id);
    return (
      <li key={c.id}>
        <button
          type="button"
          aria-expanded={selected}
          onClick={() => onSelect(selected ? null : c.id)}
          className={`relative flex min-h-[44px] w-full items-center gap-2.5 pl-5 pr-1 text-left text-[15px] ${
            c.state === "locked" ? "text-locked" : "text-ink"
          }`}
        >
          <i
            className={`absolute left-0 h-[13px] w-[13px] rounded-full ${
              c.state === "understood"
                ? "bg-done"
                : c.state === "available"
                  ? "border-[1.5px] border-ink bg-orange"
                  : "border-[1.5px] border-dashed border-locked bg-paper"
            }`}
          />
          <span className={selected ? "font-semibold" : ""}>{c.label}</span>
          <span className="ml-auto text-[12px] text-locked">{stateLabel(c.state)}</span>
        </button>
        {showPanel && (
          <div className="my-2 rounded-[12px] border border-[var(--border-subtle)] bg-surface p-4 shadow-[var(--shadow-sheet)]">
            <ConceptPanel
              concept={c}
              branch={data.branches.find((b) => b.id === c.branch_id) ?? null}
              data={data}
              evidence={evidence}
              projectId={projectId}
              onChanged={onChanged}
            />
          </div>
        )}
      </li>
    );
  };

  return (
    <div>
      {needsCentral && (
        <div className="mb-4 rounded-[12px] border border-[var(--border-subtle)] bg-surface p-4 shadow-[var(--shadow-sheet)]">
          <CentralPicker concepts={data.concepts} projectId={projectId} onChanged={onChanged} />
        </div>
      )}
      <SuggestLinks projectId={projectId} conceptCount={data.concepts.length} onChanged={onChanged} />
      {next && (
        <button
          type="button"
          onClick={() => onSelect(next.id)}
          className="mb-4 block min-h-[44px] w-full rounded-[12px] border border-[var(--border-subtle)] bg-surface p-3.5 text-left shadow-[var(--shadow-sheet)]"
        >
          <span className="block text-[13px] text-locked">Próximo para compreender</span>
          <span className="mt-[2px] block font-editorial text-[19px]">{next.label}</span>
        </button>
      )}
      {groups.map((g) => (
        <details key={g.key} open={data.sections.length === 0} className="border-t border-[var(--border)]">
          <summary className="flex min-h-[52px] cursor-pointer items-center gap-2">
            <span className="font-editorial text-[16px]">{g.title}</span>
            {g.meta && <span className="ml-auto text-[13px] tabular-nums text-locked">{g.meta}</span>}
          </summary>
          <ol className="m-0 list-none pb-2 pl-1.5">{g.concepts.map(row)}</ol>
        </details>
      ))}
    </div>
  );
}
