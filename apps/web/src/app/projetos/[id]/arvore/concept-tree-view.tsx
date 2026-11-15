"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  api,
  getToken,
  ApiError,
  type ConceptTreeData,
  type Concept,
  type ConceptBranch,
  type ConceptSectionPath,
} from "@/lib/api";
import { AppHeader } from "@/components/app-header";
import { AlertBanner, CheckIcon, LockIcon } from "@/components/ui";

// ── Layout constants ───────────────────────────────────────────────────────────
const BW = 340;    // branch column width
const NW = 148;    // regular node width
const NWC = 174;   // central node width
const NH = 88;     // node height (badge 38px + label ~30px + padding)
const TIER_H = 128;
const TIER_T = 90;

type NodePos = { x: number; y: number; w: number; h: number; isCentral: boolean };
type EdgeDef = { d: string; kind: "default" | "suggested" | "highlighted"; key: string };

function computeLayout(data: ConceptTreeData) {
  const sorted = [...data.branches].sort((a, b) =>
    a.kind === "method" ? 1 : b.kind === "method" ? -1 : (a.position ?? 0) - (b.position ?? 0)
  );
  const bIdx = new Map(sorted.map((b, i) => [b.id, i]));

  const maxTierPerBranch = new Map<string, number>();
  for (const c of data.concepts) {
    if (!c.branch_id) continue;
    const cur = maxTierPerBranch.get(c.branch_id) ?? 0;
    if ((c.tier ?? 0) > cur) maxTierPerBranch.set(c.branch_id, c.tier ?? 0);
  }

  const cells = new Map<string, Concept[]>();
  for (const c of data.concepts) {
    const bi = c.branch_id != null ? (bIdx.get(c.branch_id) ?? sorted.length) : sorted.length;
    const key = `${bi}:${c.tier ?? 0}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key)!.push(c);
  }

  const npos = new Map<string, NodePos>();
  let maxY = 0;

  for (const [key, nodes] of cells) {
    const parts = key.split(":");
    const bi = Number(parts[0]);
    const tier = Number(parts[1]);
    const branchLeft = bi * BW;
    const y = TIER_T + tier * TIER_H;
    const branch = sorted[bi];
    const maxTier = branch ? (maxTierPerBranch.get(branch.id) ?? 0) : 0;

    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const isCentral = tier === maxTier && nodes.length === 1;
      const nw = isCentral ? NWC : NW;
      let nx: number, ny: number;

      if (nodes.length === 1) {
        nx = branchLeft + (BW - nw) / 2;
        ny = y;
      } else {
        const col = i % 2;
        const row = Math.floor(i / 2);
        nx = col === 0 ? branchLeft + 8 : branchLeft + 8 + NW + 10;
        ny = y + row * (NH + 14);
      }

      npos.set(node.id, { x: nx, y: ny, w: nw, h: NH, isCentral });
      if (ny + NH > maxY) maxY = ny + NH;
    }
  }

  // Find central concept per branch
  const centralConceptId = new Map<string, string>();
  for (const [key, nodes] of cells) {
    if (nodes.length !== 1) continue;
    const parts = key.split(":");
    const bi = Number(parts[0]);
    const tier = Number(parts[1]);
    const branch = sorted[bi];
    if (!branch) continue;
    if (tier === (maxTierPerBranch.get(branch.id) ?? -1)) {
      centralConceptId.set(branch.id, nodes[0].id);
    }
  }

  const sectionBandY = maxY > 0 ? maxY + 30 : TIER_T + TIER_H;

  // Map sections to branches
  const conceptBranch = new Map(data.concepts.map(c => [
    c.id,
    c.branch_id != null ? (bIdx.get(c.branch_id) ?? 0) : 0,
  ]));
  const sectBranchIdx = new Map<string, number>();
  for (const s of data.sections) {
    const votes = new Map<number, number>();
    for (const cid of s.path_concept_ids) {
      const bi = conceptBranch.get(cid) ?? 0;
      votes.set(bi, (votes.get(bi) ?? 0) + 1);
    }
    let best = 0, bestCount = 0;
    for (const [bi, count] of votes) {
      if (count > bestCount) { best = bi; bestCount = count; }
    }
    sectBranchIdx.set(s.section_id, best);
  }

  const sectPos = new Map<string, { x: number; y: number }>();
  const perBranch = new Map<number, number>();
  for (const s of data.sections) {
    const bi = sectBranchIdx.get(s.section_id) ?? 0;
    const idx = perBranch.get(bi) ?? 0;
    perBranch.set(bi, idx + 1);
    sectPos.set(s.section_id, { x: bi * BW + 26, y: sectionBandY + 80 + idx * 90 });
  }

  const maxSectRows = perBranch.size > 0 ? Math.max(...perBranch.values()) : 0;
  const canvasW = Math.max(sorted.length, 1) * BW;
  const canvasH = data.sections.length > 0
    ? sectionBandY + 80 + maxSectRows * 90 + 20
    : maxY + 60;

  return {
    npos, bIdx, sortedBranches: sorted, sectionBandY,
    sectPos, sectBranchIdx, centralConceptId, canvasW, canvasH,
  };
}

// ── Small icons ────────────────────────────────────────────────────────────────
function DotIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="6.5" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="8" cy="8" r="2.6" fill="currentColor" />
    </svg>
  );
}

function SearchSmIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="7" cy="7" r="4.5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M10.4 10.4L14 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function StateIcon({ state, className }: { state: string; className?: string }) {
  if (state === "understood") return <CheckIcon className={className ?? "h-[14px] w-[14px] text-done"} />;
  if (state === "available") return <DotIcon className={className ?? "h-[14px] w-[14px]"} />;
  if (state === "locked") return <LockIcon className={className ?? "h-[14px] w-[14px] text-locked"} />;
  if (state === "skipped" || state === "needs_review")
    return <DotIcon className={className ?? "h-[14px] w-[14px] text-purple"} />;
  return null;
}

const STATE_LABEL: Record<string, string> = {
  understood: "Compreendido",
  available: "Disponível",
  locked: "Bloqueado",
  skipped: "Pulado",
  needs_review: "Revisar",
};

function cardCls(state: string): string {
  switch (state) {
    case "understood":   return "bg-surface border border-done/60 shadow-[0_1px_3px_rgba(36,30,26,.07)]";
    case "available":    return "bg-surface border border-[rgba(36,30,26,.22)] shadow-[0_2px_6px_rgba(36,30,26,.13)]";
    case "locked":       return "bg-surface-muted border border-dashed border-locked/50 opacity-75";
    case "skipped":      return "bg-surface border border-purple/30 shadow-[0_1px_3px_rgba(36,30,26,.06)]";
    case "needs_review": return "bg-surface border border-dotted border-purple/60 shadow-[0_1px_3px_rgba(36,30,26,.06)]";
    default:             return "bg-surface border border-[rgba(36,30,26,.2)]";
  }
}

function badgeCls(state: string): string {
  switch (state) {
    case "understood":   return "border-2 border-done bg-done/10 text-done";
    case "available":    return "border-2 border-orange/70 bg-orange/15 text-ink";
    case "locked":       return "border-2 border-dashed border-locked/60 text-locked";
    case "skipped":      return "border-2 border-purple/40 bg-purple/10 text-purple";
    case "needs_review": return "border-dotted border-2 border-purple/60 bg-purple/10 text-purple";
    default:             return "border-2 border-locked/50 text-locked";
  }
}

// ── Concept panel ──────────────────────────────────────────────────────────────
function ConceptPanel({
  concept,
  branch,
  data,
  projectId,
  onRefresh,
}: {
  concept: Concept;
  branch: ConceptBranch | null;
  data: ConceptTreeData;
  projectId: string;
  onRefresh: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const requires = data.prerequisites
    .filter(p => p.concept_id === concept.id && p.status !== "rejected")
    .map(p => ({ concept: data.concepts.find(c => c.id === p.requires_concept_id), status: p.status }))
    .filter(r => r.concept != null) as { concept: Concept; status: string }[];

  const neededFor = data.prerequisites
    .filter(p => p.requires_concept_id === concept.id && p.status !== "rejected")
    .map(p => ({ concept: data.concepts.find(c => c.id === p.concept_id), status: p.status }))
    .filter(r => r.concept != null) as { concept: Concept; status: string }[];

  const sections = data.sections.filter(s => s.path_concept_ids.includes(concept.id));

  async function setMastery(status: string) {
    setBusy(true);
    setErr(null);
    try {
      await api(`/projects/${projectId}/concepts/${concept.id}/mastery`, {
        method: "PUT",
        body: { status, method: "self" },
      });
      onRefresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Erro ao atualizar.");
    } finally {
      setBusy(false);
    }
  }

  const chipCls =
    concept.state === "available" ? "bg-orange text-ink" :
    concept.state === "understood" ? "bg-transparent border border-done text-done" :
    concept.state === "locked" ? "bg-transparent border border-dashed border-locked text-locked" :
    "bg-transparent border border-purple/60 text-purple";

  return (
    <div>
      {branch && (
        <p className="text-[13px] text-locked mb-1">Ramo {branch.label}</p>
      )}
      <h2 className="font-editorial text-[26px] leading-[1.1] tracking-[-0.02em] text-ink mb-2">
        {concept.label}
      </h2>
      <span className={`inline-flex items-center gap-1.5 text-[13px] font-medium rounded-full px-2.5 py-[3px] ${chipCls}`}>
        <StateIcon state={concept.state} className="h-[13px] w-[13px]" />
        {STATE_LABEL[concept.state] ?? concept.state}
      </span>

      {concept.n_claims > 0 && (
        <p className="mt-3 text-[13px] text-locked">
          {concept.n_claims} {concept.n_claims === 1 ? "fonte verificada" : "fontes verificadas"} no mapa de conhecimento
        </p>
      )}

      {requires.length > 0 && (
        <>
          <p className="mt-5 mb-2 text-[13px] font-semibold uppercase tracking-[.04em] text-ink">Requer</p>
          <ul className="list-none p-0 m-0 text-[14px]">
            {requires.map(r => (
              <li key={r.concept.id} className="flex items-center gap-2 py-2 border-t border-[var(--border-subtle)] first:border-0">
                <StateIcon state={r.concept.state} className="h-[14px] w-[14px] shrink-0" />
                <span>{r.concept.label}</span>
                {r.status === "suggested" && (
                  <span className="ml-auto text-[12px] text-purple border border-purple/40 rounded-full px-1.5">sugerido</span>
                )}
                <span className="ml-auto text-[13px] text-locked">{STATE_LABEL[r.concept.state] ?? ""}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      {(neededFor.length > 0 || sections.length > 0) && (
        <>
          <p className="mt-5 mb-2 text-[13px] font-semibold uppercase tracking-[.04em] text-ink">Necessário para</p>
          <ul className="list-none p-0 m-0 text-[14px]">
            {neededFor.map(r => (
              <li key={r.concept.id} className="flex items-center gap-2 py-2 border-t border-[var(--border-subtle)] first:border-0">
                <StateIcon state={r.concept.state} className="h-[14px] w-[14px] shrink-0" />
                <span>{r.concept.label}</span>
                <span className="ml-auto text-[13px] text-locked">{STATE_LABEL[r.concept.state] ?? ""}</span>
              </li>
            ))}
            {sections.map(s => (
              <li key={s.section_id} className="flex items-center gap-2 py-2 border-t border-[var(--border-subtle)]">
                <svg className="h-[14px] w-[14px] text-locked shrink-0" viewBox="0 0 16 16" fill="none">
                  <path d="M3.5 1.5h6l3 3v10h-9z" stroke="currentColor" strokeWidth="1.3" />
                </svg>
                <span>{s.title}</span>
                <span className="ml-auto text-[13px] text-locked">Seção</span>
              </li>
            ))}
          </ul>
        </>
      )}

      {err && <p className="mt-3 text-[13px] text-red-700">{err}</p>}

      {concept.state !== "understood" && concept.state !== "locked" && (
        <button
          type="button"
          disabled={busy}
          onClick={() => setMastery("understood")}
          className="mt-5 w-full min-h-[52px] rounded-[10px] bg-purple text-paper font-medium text-[15px] disabled:opacity-60"
        >
          {busy ? "Aguarde…" : "Marcar como compreendido"}
        </button>
      )}
      {concept.state === "understood" && (
        <button
          type="button"
          disabled={busy}
          onClick={() => setMastery("none")}
          className="mt-5 w-full min-h-[44px] rounded-[10px] border border-purple text-purple font-medium disabled:opacity-60"
        >
          {busy ? "Aguarde…" : "Desmarcar"}
        </button>
      )}
      {concept.requires_gate && concept.state === "available" && (
        <button
          type="button"
          className="mt-2.5 w-full min-h-[44px] rounded-[10px] border border-purple text-purple font-medium text-[15px]"
        >
          Explicar com minhas palavras
        </button>
      )}
      <p className="mt-2.5 text-[13px] text-locked">
        Toda marcação fica registrada no relatório ao orientador.
      </p>
    </div>
  );
}

// ── Section panel ──────────────────────────────────────────────────────────────
function SectionPanel({ section }: { section: ConceptSectionPath }) {
  return (
    <div>
      <p className="text-[13px] text-locked mb-1">Seção do manuscrito</p>
      <h2 className="font-editorial text-[24px] leading-[1.15] text-ink mb-3">{section.title}</h2>
      <p className="text-[15px] text-locked tabular-nums">
        {section.understood} de {section.total} conceitos do caminho compreendidos
      </p>
      {section.path_concept_ids.length === 0 && (
        <p className="mt-3 text-[14px] text-locked">Nenhum conceito vinculado a esta seção ainda.</p>
      )}
    </div>
  );
}

// ── Mobile list ────────────────────────────────────────────────────────────────
function MobileList({
  data,
  nextConcept,
}: {
  data: ConceptTreeData;
  nextConcept: Concept | null;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const toggle = (id: string) =>
    setExpanded(prev => {
      const s = new Set(prev);
      if (s.has(id)) { s.delete(id); } else { s.add(id); }
      return s;
    });

  const conceptById = new Map(data.concepts.map(c => [c.id, c]));

  if (data.concepts.length === 0) {
    return (
      <div className="rounded-[12px] border border-[var(--border-subtle)] bg-surface p-4">
        <p className="font-semibold text-[15px] mb-2">Nenhuma fonte sua define conceitos ainda.</p>
        <p className="text-[14px] text-locked mb-3">
          Os termos abaixo foram sugeridos a partir do tema. Viram nós da árvore quando uma fonte sua os definir com trecho verificado.
        </p>
        {data.search_points.map(sp => (
          <div key={sp.id} className="flex items-center gap-2 min-h-[44px] border-[1.5px] border-dotted border-purple rounded-[8px] px-3 mt-2 text-purple italic font-serif text-[15px]">
            <SearchSmIcon className="h-[14px] w-[14px] shrink-0" />
            <span>{sp.term}</span>
            <span className="ml-auto font-sans not-italic text-[13px] underline underline-offset-[3px]">Buscar</span>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-0">
      {nextConcept && (
        <div className="rounded-[12px] border border-[var(--border-subtle)] bg-surface p-3.5 mb-4 shadow-[var(--shadow-sheet)]">
          <p className="text-[13px] text-locked">Próximo para compreender</p>
          <p className="font-editorial text-[19px] mt-[2px]">{nextConcept.label}</p>
        </div>
      )}

      {data.sections.map(sect => {
        const isOpen = expanded.has(sect.section_id);
        const conceptsInPath = sect.path_concept_ids
          .map(cid => conceptById.get(cid))
          .filter(Boolean) as Concept[];

        return (
          <div key={sect.section_id} className="border-t border-[var(--border)]">
            <button
              type="button"
              onClick={() => toggle(sect.section_id)}
              aria-expanded={isOpen}
              className="flex items-center gap-2 min-h-[52px] w-full text-left px-0 bg-transparent border-0"
            >
              <span className="font-editorial text-[16px]">{sect.title}</span>
              <span className="ml-auto text-[13px] text-locked tabular-nums">{sect.understood} de {sect.total}</span>
            </button>
            {isOpen && conceptsInPath.length > 0 && (
              <ol className="list-none m-0 pb-2 pl-1.5">
                {conceptsInPath.map(c => (
                  <li
                    key={c.id}
                    className={`relative flex items-center gap-2.5 min-h-[44px] pl-5 text-[15px] before:absolute before:left-1.5 before:top-0 before:bottom-0 before:w-px before:bg-[var(--border)] first:before:top-1/2 last:before:bottom-1/2 ${
                      c.state === "locked" ? "text-locked" : "text-ink"
                    }`}
                  >
                    <i className={`absolute left-0 w-[13px] h-[13px] rounded-full ${
                      c.state === "understood" ? "bg-done" :
                      c.state === "available" ? "bg-orange border-[1.5px] border-ink" :
                      "border-[1.5px] border-dashed border-locked bg-paper"
                    }`} />
                    {c.label}
                    <span className={`ml-auto text-[12px] tabular-nums ${
                      c.state === "available" ? "bg-orange text-ink rounded-full px-2 py-[1px]" : "text-locked"
                    }`}>
                      {STATE_LABEL[c.state] ?? c.state}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ── Main view ──────────────────────────────────────────────────────────────────
export default function ConceptTreeView({ id }: { id: string }) {
  const router = useRouter();
  const [data, setData] = useState<ConceptTreeData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(null);
  const [listView, setListView] = useState(false);

  const load = () => {
    if (!getToken()) { router.replace("/entrar"); return; }
    api<ConceptTreeData>(`/projects/${id}/concept-tree`)
      .then(d => setData(d))
      .catch(err => {
        if (err instanceof ApiError && err.status === 401) return router.replace("/entrar");
        setError(err instanceof Error ? err.message : "Não foi possível carregar a árvore de conceitos.");
      });
  };

  useEffect(() => {
    let cancelled = false;
    if (!getToken()) { router.replace("/entrar"); return; }
    api<ConceptTreeData>(`/projects/${id}/concept-tree`)
      .then(d => { if (!cancelled) setData(d); })
      .catch(err => {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 401) return router.replace("/entrar");
        setError(err instanceof Error ? err.message : "Não foi possível carregar a árvore de conceitos.");
      });
    return () => { cancelled = true; };
  }, [id, router]);

  const layout = useMemo(() => data ? computeLayout(data) : null, [data]);

  const edges = useMemo((): EdgeDef[] => {
    if (!data || !layout) return [];
    const { npos, sectPos, centralConceptId } = layout;
    const result: EdgeDef[] = [];

    for (const prereq of data.prerequisites) {
      if (prereq.status === "rejected") continue;
      const src = npos.get(prereq.requires_concept_id);
      const tgt = npos.get(prereq.concept_id);
      if (!src || !tgt) continue;
      const x1 = src.x + src.w / 2;
      const y1 = src.y + src.h;
      const x2 = tgt.x + tgt.w / 2;
      const y2 = tgt.y;
      const my = Math.round(y1 + (y2 - y1) / 2);
      const isHl = selectedId === prereq.concept_id || selectedId === prereq.requires_concept_id;
      result.push({
        d: `M${x1} ${y1} V${my} H${x2} V${y2}`,
        kind: prereq.status === "suggested" ? "suggested" : isHl ? "highlighted" : "default",
        key: prereq.id,
      });
    }

    // Central concept → section edges
    for (const sect of data.sections) {
      const sp = sectPos.get(sect.section_id);
      if (!sp) continue;
      const SECT_W = 248;
      const centralCids = [...centralConceptId.values()].filter(cid =>
        sect.path_concept_ids.includes(cid)
      );
      centralCids.forEach((cid, i) => {
        const src = npos.get(cid);
        if (!src) return;
        const x1 = src.x + src.w / 2;
        const y1 = src.y + src.h;
        const n = centralCids.length;
        const x2 = sp.x + SECT_W * (n === 1 ? 0.5 : 0.3 + 0.4 * i / (n - 1));
        const y2 = sp.y;
        const my = y2 - 30 + i * 14;
        result.push({
          d: `M${x1} ${y1} V${my} H${x2} V${y2}`,
          kind: selectedId === cid ? "highlighted" : "default",
          key: `sect-${cid}-${sect.section_id}`,
        });
      });
    }

    return result;
  }, [data, layout, selectedId]);

  const selectedConcept = data?.concepts.find(c => c.id === selectedId) ?? null;
  const selectedSection = data?.sections.find(s => s.section_id === selectedSectionId) ?? null;
  const selectedBranch = selectedConcept?.branch_id
    ? data?.branches.find(b => b.id === selectedConcept.branch_id) ?? null
    : null;

  const nextConcept = data?.concepts.find(c => c.state === "available") ?? null;
  const counts = data?.counts ?? { understood: 0, available: 0, locked: 0 };
  const openSpCount = data?.search_points.length ?? 0;

  return (
    <div className="min-h-screen flex flex-col bg-paper text-ink">
      <AppHeader projectId={id} />

      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-8 sm:py-8 space-y-5">
        {/* Page header */}
        <div className="flex flex-wrap items-end gap-6 border-b border-[var(--border-subtle)] pb-4">
          <div>
            <h1 className="font-editorial text-[30px] sm:text-[36px] leading-tight text-ink">
              {data ? "Árvore de conceitos" : "Carregando…"}
            </h1>
            {/* Segmented tab switcher */}
            <div
              role="tablist"
              aria-label="Visão da árvore"
              className="mt-3 inline-flex border border-[var(--border)] rounded-[10px] p-[3px] bg-surface-muted"
            >
              <span
                role="tab"
                aria-selected="true"
                className="rounded-[7px] px-4 h-[38px] font-medium text-[14px] bg-surface text-ink shadow-[0_1px_2px_rgba(36,30,26,.08)] inline-flex items-center"
              >
                Conceitos
              </span>
              <Link
                role="tab"
                aria-selected="false"
                href="?view=roteiro"
                className="rounded-[7px] px-4 h-[38px] text-[14px] text-locked inline-flex items-center"
              >
                Roteiro e prazos
              </Link>
            </div>
          </div>

          {data && (
            <div className="ml-auto flex flex-wrap gap-4 text-[14px] text-locked">
              <span className="flex items-center gap-1.5">
                <CheckIcon className="h-[14px] w-[14px] text-done" />
                <b className="text-ink font-semibold tabular-nums">{counts.understood}</b> compreendidos
              </span>
              <span className="flex items-center gap-1.5">
                <DotIcon className="h-[14px] w-[14px]" />
                <b className="text-ink font-semibold tabular-nums">{counts.available}</b> disponíveis
              </span>
              <span className="flex items-center gap-1.5">
                <LockIcon className="h-[14px] w-[14px]" />
                <b className="text-ink font-semibold tabular-nums">{counts.locked}</b> bloqueados
              </span>
              {openSpCount > 0 && (
                <span className="flex items-center gap-1.5 text-purple">
                  <SearchSmIcon className="h-[14px] w-[14px]" />
                  <b className="font-semibold tabular-nums">{openSpCount}</b>
                  {openSpCount === 1 ? " ponto de busca" : " pontos de busca"}
                </span>
              )}
            </div>
          )}
        </div>

        {error && <AlertBanner variant="error">{error}</AlertBanner>}

        {!data && !error && (
          <p className="py-8 text-[15px] text-locked">Carregando conceitos…</p>
        )}

        {/* Mobile */}
        {data && (
          <div className="md:hidden">
            <MobileList data={data} nextConcept={nextConcept} />
          </div>
        )}

        {/* Desktop: canvas + panel */}
        {data && layout && (
          <div
            className="hidden md:grid gap-6 items-start"
            style={{ gridTemplateColumns: "minmax(0,1fr) 380px" }}
          >
            {/* Canvas section */}
            <section
              className="rounded-[12px] border border-[var(--border-subtle)] bg-surface-muted"
              aria-label="Árvore de conceitos"
            >
              {/* Toolbar */}
              <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-[var(--border-subtle)]">
                <div className="flex flex-wrap gap-4 text-[13px] text-locked">
                  <span className="flex items-center gap-1.5">
                    <i className="inline-block w-[18px] h-3 rounded-[3px] border-[1.5px] border-done" />
                    Compreendido
                  </span>
                  <span className="flex items-center gap-1.5">
                    <i className="inline-block w-[18px] h-3 rounded-[3px] bg-orange border-[1.5px] border-ink" />
                    Disponível
                  </span>
                  <span className="flex items-center gap-1.5">
                    <i className="inline-block w-[18px] h-3 rounded-[3px] border-[1.5px] border-dashed border-locked" />
                    Bloqueado
                  </span>
                  <span className="flex items-center gap-1.5">
                    <i className="inline-block w-[18px] h-3 rounded-[3px] border-[1.5px] border-dotted border-purple" />
                    Ponto de busca
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setListView(v => !v)}
                  className="ml-auto text-[14px] text-purple underline underline-offset-[3px] min-h-[44px] px-2"
                >
                  {listView ? "Ver como grafo" : "Ver como lista"}
                </button>
              </div>

              {/* Graph canvas */}
              {!listView && (
                <div className="overflow-x-auto">
                  <div
                    className="relative mx-6"
                    style={{ width: layout.canvasW, height: layout.canvasH }}
                    role="region"
                    aria-label="Grafo de conceitos; use a lista para navegação por teclado"
                  >
                    {/* SVG edges */}
                    <svg
                      className="absolute inset-0 pointer-events-none"
                      style={{ width: layout.canvasW, height: layout.canvasH }}
                      aria-hidden="true"
                    >
                      {edges.map(e => (
                        <path
                          key={e.key}
                          d={e.d}
                          fill="none"
                          stroke={
                            e.kind === "highlighted" ? "var(--purple)" :
                            e.kind === "suggested" ? "var(--purple)" :
                            "rgba(36,30,26,.4)"
                          }
                          strokeWidth={e.kind === "highlighted" ? 2.5 : e.kind === "suggested" ? 1.5 : 1.5}
                          strokeDasharray={e.kind === "suggested" ? "5 4" : undefined}
                        />
                      ))}
                    </svg>

                    {/* Branch column backgrounds */}
                    {layout.sortedBranches.map((branch, bi) => (
                      <div
                        key={`col-bg-${branch.id}`}
                        className="absolute top-0 bottom-0 pointer-events-none"
                        style={{
                          left: bi * BW,
                          width: BW - 1,
                          borderRight: "1px dashed rgba(36,30,26,.1)",
                        }}
                      />
                    ))}

                    {/* Branch headers */}
                    {layout.sortedBranches.map((branch, bi) => (
                      <div
                        key={branch.id}
                        className="absolute flex flex-col items-center"
                        style={{ top: 14, left: bi * BW + 10, width: BW - 20 }}
                        aria-label={`Ramo ${branch.label}`}
                      >
                        <div className="w-full flex items-center gap-2 pb-2.5 border-b border-[var(--border)]">
                          <div className="flex-1 h-px bg-[var(--border)]" />
                          <span className="font-editorial text-[16px] text-ink whitespace-nowrap shrink-0">
                            {branch.label}
                          </span>
                          <span className="text-[11px] text-locked border border-[var(--border)] rounded-full px-2 py-[1px] bg-paper whitespace-nowrap shrink-0">
                            {branch.kind === "method" ? "Fixo" : "Tema"}
                          </span>
                          <div className="flex-1 h-px bg-[var(--border)]" />
                        </div>
                      </div>
                    ))}

                    {/* Concept nodes */}
                    {data.concepts.map(concept => {
                      const pos = layout.npos.get(concept.id);
                      if (!pos) return null;
                      const isSelected = selectedId === concept.id;

                      return (
                        <button
                          key={concept.id}
                          type="button"
                          onClick={() => {
                            setSelectedId(concept.id);
                            setSelectedSectionId(null);
                          }}
                          aria-pressed={isSelected}
                          className={[
                            "absolute flex flex-col items-center justify-start pt-3 pb-2.5 gap-[7px]",
                            "rounded-[10px] cursor-pointer overflow-hidden",
                            "transition-[box-shadow,transform] duration-150",
                            cardCls(concept.state),
                            isSelected
                              ? "outline outline-2 outline-purple outline-offset-[3px] shadow-[0_4px_16px_rgba(78,52,135,.2)]"
                              : "hover:-translate-y-0.5 hover:shadow-[0_4px_12px_rgba(36,30,26,.18)]",
                          ].join(" ")}
                          style={{ left: pos.x, top: pos.y, width: pos.w, minHeight: pos.h }}
                        >
                          {/* Badge circle */}
                          <div className={[
                            "w-[38px] h-[38px] rounded-full flex items-center justify-center shrink-0",
                            badgeCls(concept.state),
                          ].join(" ")}>
                            <StateIcon state={concept.state} className="h-[18px] w-[18px]" />
                          </div>
                          {/* Label */}
                          <span
                            className={[
                              "w-full text-center leading-[1.3] px-2",
                              pos.isCentral ? "font-editorial text-[13px]" : "text-[12px] font-medium",
                              concept.state === "locked" ? "text-locked" : "text-ink",
                            ].join(" ")}
                          >
                            {concept.label}
                          </span>
                          {pos.isCentral && (
                            <span className="absolute top-1.5 left-2 text-[10px] text-locked leading-none">
                              central
                            </span>
                          )}
                        </button>
                      );
                    })}

                    {/* Section band */}
                    {data.sections.length > 0 && (
                      <div
                        className="absolute left-0 right-0 flex items-center gap-3"
                        style={{ top: layout.sectionBandY }}
                        aria-hidden="true"
                      >
                        <span className="text-[13px] font-semibold uppercase tracking-[.04em] text-ink bg-surface-muted pr-1.5 py-[2px]">
                          O que escrever
                        </span>
                        <div className="flex-1 h-px bg-[var(--border)]" />
                        <span className="text-[13px] text-locked bg-surface-muted pl-1.5 py-[2px]">
                          seções do manuscrito
                        </span>
                      </div>
                    )}

                    {/* Section cards */}
                    {data.sections.map(sect => {
                      const sp = layout.sectPos.get(sect.section_id);
                      if (!sp) return null;
                      const isSelected = selectedSectionId === sect.section_id;
                      return (
                        <button
                          key={sect.section_id}
                          type="button"
                          onClick={() => {
                            setSelectedSectionId(sect.section_id);
                            setSelectedId(null);
                          }}
                          className={[
                            "absolute text-left rounded-[6px] px-[14px] py-[11px] bg-surface",
                            "shadow-[var(--shadow-sheet)] cursor-pointer transition-transform hover:-translate-y-px",
                            isSelected ? "border-2 border-purple" : "border border-[rgba(36,30,26,.18)]",
                          ].join(" ")}
                          style={{
                            left: sp.x,
                            top: sp.y,
                            width: 248,
                            minHeight: 72,
                            paddingRight: 30,
                            clipPath: "polygon(0 0,calc(100% - 18px) 0,100% 18px,100% 100%,0 100%)",
                          }}
                        >
                          <span className="block font-editorial text-[15px] leading-[1.25]">{sect.title}</span>
                          <span className="block text-[13px] text-locked mt-1 tabular-nums">
                            {sect.understood} de {sect.total} conceitos do caminho
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* List view */}
              {listView && (
                <div className="p-4 space-y-2">
                  {data.concepts.map(c => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedId(c.id)}
                      className={[
                        "w-full min-h-[48px] text-left rounded-[10px] px-4 py-3 text-[14px] font-medium",
                        cardCls(c.state),
                        selectedId === c.id ? "ring-2 ring-purple ring-offset-2" : "",
                        c.state === "locked" ? "text-locked" : "text-ink",
                      ].join(" ")}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              )}

              {data.concepts.length === 0 && (
                <div className="p-6">
                  <p className="font-semibold text-[15px] mb-2">Nenhum conceito adicionado ainda.</p>
                  <p className="text-[14px] text-locked">
                    Os pontos de busca abaixo viram nós da árvore quando uma fonte sua os definir com trecho verificado.
                  </p>
                  {data.search_points.map(sp => (
                    <div
                      key={sp.id}
                      className="flex items-center gap-2 mt-2 min-h-[44px] border-[1.5px] border-dotted border-purple rounded-[8px] px-3 text-purple italic font-serif text-[15px]"
                    >
                      <SearchSmIcon className="h-[14px] w-[14px] shrink-0" />
                      <span>{sp.term}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Detail panel */}
            <aside
              className="sticky top-4 bg-surface border border-[var(--border-subtle)] shadow-[var(--shadow-sheet)] rounded-[12px] p-[22px] pb-6"
              aria-label="Detalhe do conceito"
            >
              {!selectedConcept && !selectedSection && (
                <p className="text-[15px] text-locked">Selecione um conceito para ver detalhes.</p>
              )}
              {selectedConcept && (
                <ConceptPanel
                  concept={selectedConcept}
                  branch={selectedBranch}
                  data={data}
                  projectId={id}
                  onRefresh={load}
                />
              )}
              {!selectedConcept && selectedSection && (
                <SectionPanel section={selectedSection} />
              )}
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}
