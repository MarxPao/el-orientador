"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { AppHeader } from "@/components/app-header";
import { AlertBanner, CheckIcon, LockIcon } from "@/components/ui";
import { CandidatesPanel } from "@/features/concept-tree/candidates-panel";
import { CentralPicker } from "@/features/concept-tree/central-picker";
import { ConceptCanvas } from "@/features/concept-tree/concept-canvas";
import { ConceptPanel, SectionPanel } from "@/features/concept-tree/concept-panel";
import { buildEdges, computeLayout } from "@/features/concept-tree/layout";
import { MobileList } from "@/features/concept-tree/mobile-list";
import { DotIcon, SearchSmIcon, cardCls } from "@/features/concept-tree/parts";
import { SuggestLinks } from "@/features/concept-tree/suggest-links";
import { pendingReview } from "@/features/concept-tree/suggest-result";
import { useConceptTree } from "@/features/concept-tree/use-concept-tree";

const LEGEND = [
  { label: "Compreendido", cls: "border-[1.5px] border-done" },
  { label: "Disponível", cls: "bg-orange border-[1.5px] border-ink" },
  { label: "Bloqueado", cls: "border-[1.5px] border-dashed border-locked" },
  { label: "Ponto de busca", cls: "border-[1.5px] border-dotted border-purple" },
];

export default function ConceptTreeView({ id }: { id: string }) {
  const { data, error, evidence, reload } = useConceptTree(id);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(null);
  const [listView, setListView] = useState(false);

  const layout = useMemo(() => (data ? computeLayout(data) : null), [data]);
  const edges = useMemo(
    () => (data && layout ? buildEdges(data.prerequisites, data.sections, layout, selectedId) : []),
    [data, layout, selectedId],
  );

  const selectedConcept = data?.concepts.find((c) => c.id === selectedId) ?? null;
  const selectedSection = data?.sections.find((s) => s.section_id === selectedSectionId) ?? null;
  const candidates = data?.candidates ?? []; // an API from before T9.10 has none
  const needsCentral = !!data && data.concepts.length > 0 && !data.branches.some((b) => b.kind === "theme");
  const counts = data?.counts ?? { understood: 0, available: 0, locked: 0 };
  const openSearchPoints = data?.search_points.length ?? 0;
  const toReview = data ? pendingReview(data.prerequisites) : 0;

  const selectConcept = (cid: string | null) => {
    setSelectedId(cid);
    setSelectedSectionId(null);
  };

  return (
    <div className="flex min-h-screen flex-col bg-paper text-ink">
      <AppHeader projectId={id} />

      <main className="mx-auto w-full max-w-[1440px] flex-1 space-y-5 px-4 py-6 sm:px-8 sm:py-8">
        <div className="flex flex-wrap items-end gap-6 border-b border-[var(--border-subtle)] pb-4">
          <div>
            <h1 className="font-editorial text-[30px] leading-tight text-ink sm:text-[36px]">
              {data ? "Árvore de conceitos" : "Carregando…"}
            </h1>
            <div
              role="tablist"
              aria-label="Visão da árvore"
              className="mt-3 inline-flex rounded-[10px] border border-[var(--border)] bg-surface-muted p-[3px]"
            >
              <Link
                role="tab"
                aria-selected="false"
                href="?view=roteiro"
                className="inline-flex h-[38px] items-center rounded-[7px] px-4 text-[14px] text-locked"
              >
                Roteiro e prazos
              </Link>
              <span
                role="tab"
                aria-selected="true"
                className="inline-flex h-[38px] items-center rounded-[7px] bg-surface px-4 text-[14px] font-medium text-ink shadow-[0_1px_2px_rgba(36,30,26,.08)]"
              >
                Conceitos
              </span>
            </div>
          </div>

          {data && (
            <div className="ml-auto flex flex-wrap gap-4 text-[14px] text-locked">
              <span className="flex items-center gap-1.5">
                <CheckIcon className="h-[14px] w-[14px] text-done" />
                <b className="font-semibold tabular-nums text-ink">{counts.understood}</b> compreendidos
              </span>
              <span className="flex items-center gap-1.5">
                <DotIcon className="h-[14px] w-[14px]" />
                <b className="font-semibold tabular-nums text-ink">{counts.available}</b> disponíveis
              </span>
              <span className="flex items-center gap-1.5">
                <LockIcon className="h-[14px] w-[14px]" />
                <b className="font-semibold tabular-nums text-ink">{counts.locked}</b> bloqueados
              </span>
              {toReview > 0 && (
                <span className="flex items-center gap-1.5 text-purple">
                  <b className="font-semibold tabular-nums">{toReview}</b>
                  {toReview === 1 ? " ligação para revisar" : " ligações para revisar"}
                </span>
              )}
              {openSearchPoints > 0 && (
                <span className="flex items-center gap-1.5 text-purple">
                  <SearchSmIcon className="h-[14px] w-[14px]" />
                  <b className="font-semibold tabular-nums">{openSearchPoints}</b>
                  {openSearchPoints === 1 ? " ponto de busca" : " pontos de busca"}
                </span>
              )}
            </div>
          )}
        </div>

        {error && <AlertBanner variant="error">{error}</AlertBanner>}
        {!data && !error && <p className="py-8 text-[15px] text-locked">Carregando conceitos…</p>}

        {data && (
          <div className="md:hidden">
            <MobileList
              data={data}
              evidence={evidence}
              projectId={id}
              selectedId={selectedId}
              needsCentral={needsCentral}
              onSelect={selectConcept}
              onChanged={reload}
            />
            <div className="mt-4 rounded-[12px] border border-[var(--border-subtle)] bg-surface-muted">
              <CandidatesPanel
                candidates={candidates}
                evidence={evidence}
                projectId={id}
                defaultOpen={data.concepts.length === 0}
                onChanged={reload}
              />
            </div>
          </div>
        )}

        {data && layout && (
          <div className="hidden items-start gap-6 md:grid" style={{ gridTemplateColumns: "minmax(0,1fr) 380px" }}>
            <section className="rounded-[12px] border border-[var(--border-subtle)] bg-surface-muted" aria-label="Árvore de conceitos">
              <div className="flex flex-wrap items-center gap-3 border-b border-[var(--border-subtle)] px-4 py-3">
                <div className="flex flex-wrap gap-4 text-[13px] text-locked">
                  {LEGEND.map((l) => (
                    <span key={l.label} className="flex items-center gap-1.5">
                      <i className={`inline-block h-3 w-[18px] rounded-[3px] ${l.cls}`} />
                      {l.label}
                    </span>
                  ))}
                </div>
                <div className="ml-auto flex flex-wrap items-center gap-x-3">
                  <SuggestLinks projectId={id} conceptCount={data.concepts.length} onChanged={reload} />
                  <button
                    type="button"
                    onClick={() => setListView((v) => !v)}
                    className="min-h-[44px] px-2 text-[14px] text-purple underline underline-offset-[3px]"
                  >
                    {listView ? "Ver como grafo" : "Ver como lista"}
                  </button>
                </div>
              </div>

              {data.concepts.length > 0 && !listView && (
                <ConceptCanvas
                  data={data}
                  layout={layout}
                  edges={edges}
                  selectedId={selectedId}
                  selectedSectionId={selectedSectionId}
                  onSelectConcept={selectConcept}
                  onSelectSection={(sid) => {
                    setSelectedSectionId(sid);
                    setSelectedId(null);
                  }}
                />
              )}

              {data.concepts.length > 0 && listView && (
                <div className="space-y-2 p-4">
                  {data.concepts.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      aria-pressed={selectedId === c.id}
                      onClick={() => selectConcept(c.id)}
                      className={[
                        "min-h-[48px] w-full rounded-[10px] px-4 py-3 text-left text-[14px] font-medium",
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
                  <p className="mb-2 text-[15px] font-semibold">Nenhuma fonte sua lista ou define conceitos ainda.</p>
                  <p className="text-[14px] text-locked">
                    Quando uma fonte tiver palavras-chave ou definir um termo com trecho verificado, ele aparece aqui.
                    {candidates.length > 0 && " Você também pode adicionar à mão um dos termos abaixo."}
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
              )}

              <CandidatesPanel
                candidates={candidates}
                evidence={evidence}
                projectId={id}
                defaultOpen={data.concepts.length === 0}
                onChanged={reload}
              />
            </section>

            <aside
              className="sticky top-4 max-h-[calc(100vh-2rem)] overflow-y-auto rounded-[12px] border border-[var(--border-subtle)] bg-surface p-[22px] pb-6 shadow-[var(--shadow-sheet)]"
              aria-label="Detalhe do conceito"
            >
              {selectedConcept && (
                <ConceptPanel
                  concept={selectedConcept}
                  branch={data.branches.find((b) => b.id === selectedConcept.branch_id) ?? null}
                  data={data}
                  evidence={evidence}
                  projectId={id}
                  onChanged={reload}
                />
              )}
              {!selectedConcept && selectedSection && <SectionPanel section={selectedSection} projectId={id} />}
              {!selectedConcept && !selectedSection && needsCentral && (
                <CentralPicker concepts={data.concepts} projectId={id} onChanged={reload} />
              )}
              {!selectedConcept && !selectedSection && !needsCentral && (
                <p className="text-[15px] text-locked">Selecione um conceito para ver detalhes.</p>
              )}
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}
