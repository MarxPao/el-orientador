"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useEffect, useMemo, useState } from "react";
import {
  ApiError,
  api,
  Document,
  getToken,
  listDocuments,
  openPdfAtPage,
  ProgressNode,
  ScheduleData,
  Section,
  TreeData,
} from "@/lib/api";
import { AppHeader } from "@/components/app-header";
import {
  AlertBanner,
  Button,
  StatusBadge,
} from "@/components/ui";
import { GateDialog } from "./gate-dialog";
import { PertGraphView } from "./pert-graph-view";
import { ProcessTreeCanvas } from "./process-tree-canvas";
import {
  DependencyMatrixView,
  GanttTimelineView,
  KanbanBoardView,
  PhaseListView,
} from "./process-views";
import { SchedulePanel } from "./schedule-panel";

type NodeStatus = ProgressNode["status"];
type TrackMode = "mapa" | "lista" | "pert" | "gantt" | "kanban" | "matriz";

const VIEW_MODES: { key: TrackMode; label: string; hint: string }[] = [
  { key: "mapa", label: "Fluxo", hint: "Progressão visual vertical por fases, sem corte lateral." },
  { key: "lista", label: "Lista", hint: "Lista linear simples agrupada por fase para leitura e acesso rápido às seções." },
  { key: "pert", label: "PERT / Grafo", hint: "Camadas Sugiyama da esquerda para a direita com cálculo de caminho crítico (CPM)." },
  { key: "gantt", label: "Gantt", hint: "Linha temporal em semanas com folgas e marcação do prazo final." },
  { key: "kanban", label: "Kanban", hint: "Agrupamento acionável por estado para foco imediato no próximo passo." },
  { key: "matriz", label: "Matriz DSM", hint: "Matriz de adjacência sem cruzamentos de arestas (linhas = dependentes, colunas = requisitos)." },
];

function foldText(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function countSectionWords(content: unknown): number {
  if (!content) return 0;
  if (typeof content === "string") {
    return content.trim() ? content.trim().split(/\s+/).length : 0;
  }
  if (typeof content === "object") {
    const obj = content as { text?: unknown; content?: unknown[] };
    let total =
      typeof obj.text === "string" && obj.text.trim()
        ? obj.text.trim().split(/\s+/).length
        : 0;
    if (Array.isArray(obj.content)) {
      for (const child of obj.content) total += countSectionWords(child);
    }
    return total;
  }
  return 0;
}

const NODE_SECTION_HINTS: { test: RegExp; match: RegExp }[] = [
  { test: /(tema|objeto|recorte|problema|lacuna)/, match: /(introducao|problema|tema|justificativa|objeto)/ },
  { test: /(hipotese|objetivo)/, match: /(objetivo|hipotese|introducao)/ },
  { test: /(estado|revisao|marco|teoric|conceit|aderencia)/, match: /(revisao|estado|referencial|marco|teoric|literatura)/ },
  { test: /(metodolog|delineamento|analise)/, match: /(metodolog|metodo|procediment|analise|dados)/ },
  { test: /(cronograma|viabilidade)/, match: /(cronograma|viabilidade|orcamento)/ },
  { test: /(redacao|escrita|conferencia|edital|introducao|conclusao)/, match: /(desenvolvimento|consideracoes|conclusao|resumo|introducao)/ },
];

function matchSectionsForNode(node: ProgressNode, sections: Section[]): Section[] {
  if (sections.length === 0) return [];
  const nodeFold = foldText(`${node.key} ${node.title} ${node.phase}`);
  const exact = sections.filter((s) => {
    const sf = foldText(s.title);
    const nf = foldText(node.title);
    return sf === nf || sf.includes(nf) || nf.includes(sf);
  });
  if (exact.length > 0) return exact;

  const hinted = sections.filter((s) => {
    const sf = foldText(s.title);
    return NODE_SECTION_HINTS.some((rule) => rule.test.test(nodeFold) && rule.match.test(sf));
  });
  if (hinted.length > 0) return hinted;

  return [];
}

export default function TreeView({ id }: { id: string }) {
  const router = useRouter();
  const [tree, setTree] = useState<TreeData | null>(null);
  const [schedule, setSchedule] = useState<ScheduleData | null>(null);
  const [sections, setSections] = useState<Section[]>([]);
  const [documents, setDocuments] = useState<Document[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [creatingSection, setCreatingSection] = useState(false);
  const [openingPdfId, setOpeningPdfId] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [trackMode, setTrackMode] = useState<TrackMode>("mapa");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [gateModal, setGateModal] = useState<{
    node: ProgressNode;
    initialShowSkip?: boolean;
  } | null>(null);

  useEffect(() => {
    if (!getToken()) {
      router.replace("/entrar");
      return;
    }
    let cancelled = false;
    Promise.all([
      api<TreeData>(`/projects/${id}/tree`),
      api<Section[]>(`/projects/${id}/sections`).catch(() => [] as Section[]),
      listDocuments(id).catch(() => [] as Document[]),
      api<ScheduleData>(`/projects/${id}/schedule`).catch(() => null),
    ])
      .then(([d, secs, docs, sched]) => {
        if (cancelled) return;
        setTree(d);
        setSections(secs);
        setDocuments(docs);
        setSchedule(sched);
        if (d.nodes.length > 0) {
          setSelectedKey((prev) => {
            if (prev && d.nodes.some((n) => n.key === prev)) return prev;
            const firstAvail = d.nodes.find((n) => n.status === "available");
            return firstAvail ? firstAvail.key : d.nodes[0].key;
          });
        }
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 401) return router.replace("/entrar");
        setError(err instanceof Error ? err.message : "Não foi possível carregar a árvore de progresso.");
      });
    return () => {
      cancelled = true;
    };
  }, [id, reloadKey, router]);

  const nodeMap = useMemo(() => new Map((tree?.nodes ?? []).map((n) => [n.key, n])), [tree]);
  const selectedNode = useMemo(
    () => (selectedKey ? nodeMap.get(selectedKey) ?? null : null),
    [selectedKey, nodeMap]
  );

  const matchedSections = useMemo(
    () => (selectedNode ? matchSectionsForNode(selectedNode, sections) : []),
    [selectedNode, sections]
  );

  const pdfDocuments = useMemo(
    () => documents.filter((d) => Boolean(d.storage_path)),
    [documents]
  );

  const counts = useMemo(() => {
    const list = tree?.nodes ?? [];
    return {
      done: list.filter((n) => n.status === "done").length,
      available: list.filter((n) => n.status === "available").length,
      locked: list.filter((n) => n.status === "locked").length,
      skipped: list.filter((n) => n.status === "skipped").length,
      needsReview: list.filter((n) => n.status === "needs_review").length,
      total: list.length,
    };
  }, [tree]);

  const queuedNodes = useMemo(() => (tree?.nodes ?? []).filter((n) => n.queued), [tree]);

  const activeViewMeta = VIEW_MODES.find((v) => v.key === trackMode) ?? VIEW_MODES[0];

  async function updateNode(
    nodeKey: string,
    payload: { status?: NodeStatus; queued?: boolean; skipped_reason?: string }
  ) {
    setBusy(true);
    setError(null);
    try {
      await api(`/projects/${id}/tree/nodes/${nodeKey}`, {
        method: "PATCH",
        body: payload,
      });
      if (payload.status === "available") {
        setNotice(`Etapa "${nodeMap.get(nodeKey)?.title}" reaberta para revisão.`);
      }
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Algo deu errado ao atualizar.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateAndOpenSection(node: ProgressNode) {
    setCreatingSection(true);
    setError(null);
    try {
      const created = await api<Section>(`/projects/${id}/sections`, {
        method: "POST",
        body: { title: node.title, position: sections.length },
      });
      setSections((prev) => [...prev, created]);
      router.push(`/projetos/${id}/editor?section=${created.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível criar a seção no Editor.");
      setCreatingSection(false);
    }
  }

  async function handleOpenPdf(doc: Document) {
    setOpeningPdfId(doc.id);
    setError(null);
    try {
      await openPdfAtPage(id, doc.id, 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível abrir o documento PDF.");
    } finally {
      setOpeningPdfId(null);
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-paper text-ink">
      <AppHeader projectId={id} />

      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-8 sm:py-8 lg:px-10 space-y-5">
        {/* Cabeçalho editorial focado */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
          <div>
            <h1 className="font-editorial text-[30px] sm:text-[36px] text-ink leading-tight">
              Roteiro e prazos
            </h1>
            <div
              role="tablist"
              aria-label="Visão da árvore"
              className="mt-3 inline-flex rounded-[10px] border border-[var(--border)] bg-surface-muted p-[3px]"
            >
              <span
                role="tab"
                aria-selected="true"
                className="inline-flex h-[38px] items-center rounded-[7px] bg-surface px-4 text-[14px] font-medium text-ink shadow-[0_1px_2px_rgba(36,30,26,.08)]"
              >
                Roteiro e prazos
              </span>
              <Link
                role="tab"
                aria-selected="false"
                href="?view=conceitos"
                className="inline-flex h-[38px] items-center rounded-[7px] px-4 text-[14px] text-locked hover:text-ink transition-colors"
              >
                Conceitos
              </Link>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[14px] text-locked tabular-nums">
            <span>
              <strong className="font-semibold text-ink">{counts.done}</strong> de {counts.total} concluídas
            </span>
            <span>
              <strong className="font-semibold text-ink">{counts.available}</strong> disponíve{counts.available === 1 ? "l" : "is"}
            </span>
            {counts.needsReview > 0 && (
              <span className="text-purple">
                <strong className="font-semibold">{counts.needsReview}</strong> em revisão
              </span>
            )}
            <span>
              <strong className="font-semibold text-ink">{counts.locked}</strong> bloqueada{counts.locked === 1 ? "" : "s"}
            </span>
          </div>
        </div>

        {/* Fila de pesquisa prioritária inline */}
        {queuedNodes.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-[10px] border border-[var(--border-subtle)] bg-surface-muted px-4 py-2.5 text-[14px]">
            <span className="font-semibold text-ink">Na fila de pesquisa:</span>
            {queuedNodes.map((n) => (
              <button
                type="button"
                key={n.key}
                onClick={() => setSelectedKey(n.key)}
                className="cursor-pointer rounded-[6px] bg-orange px-2.5 py-0.5 text-[13px] font-medium text-ink transition-opacity hover:opacity-90"
              >
                {n.title}
              </button>
            ))}
          </div>
        )}

        {error && <AlertBanner variant="error">{error}</AlertBanner>}
        {notice && <AlertBanner variant="notice">{notice}</AlertBanner>}

        {/* Cronograma em 1 linha compacta */}
        <SchedulePanel
          projectId={id}
          reloadKey={reloadKey}
          onSelectNode={(k) => setSelectedKey(k)}
        />

        {tree === null && !error && (
          <p className="py-8 text-[15px] text-locked">Carregando fases e etapas do trabalho…</p>
        )}

        {tree && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
            {/* Coluna Principal (7 colunas): Trilha por Fases OR Grafo (alternados, nunca duplicados) */}
            <section
              aria-label="Etapas do projeto"
              className="lg:col-span-7 rounded-[14px] border border-[var(--border-subtle)] bg-surface-muted overflow-hidden"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3">
                <div className="min-w-0">
                  <h2 className="font-editorial text-[19px] text-ink">
                    {tree.template_title}
                  </h2>
                  <p className="text-[13px] text-locked">
                    {activeViewMeta.hint}
                  </p>
                </div>

                <div
                  role="tablist"
                  aria-label="Modo de visualização do processo"
                  className="inline-flex flex-wrap rounded-[8px] border border-[var(--border)] bg-paper p-[2px] text-[13px]"
                >
                  {VIEW_MODES.map((mode) => (
                    <button
                      key={mode.key}
                      type="button"
                      role="tab"
                      aria-selected={trackMode === mode.key}
                      onClick={() => setTrackMode(mode.key)}
                      className={`min-h-[36px] rounded-[6px] px-3 font-medium cursor-pointer transition-colors ${
                        trackMode === mode.key
                          ? "bg-surface text-ink shadow-xs"
                          : "text-locked hover:text-ink"
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>

              {trackMode === "mapa" && (
                <ProcessTreeCanvas
                  projectId={id}
                  tree={tree}
                  sections={sections}
                  selectedKey={selectedKey}
                  onSelectNode={setSelectedKey}
                  matchSectionsForNode={matchSectionsForNode}
                />
              )}

              {trackMode === "lista" && (
                <PhaseListView
                  projectId={id}
                  nodes={tree.nodes}
                  phases={tree.phases}
                  schedule={schedule}
                  sections={sections}
                  selectedKey={selectedKey}
                  onSelectNode={setSelectedKey}
                  matchSectionsForNode={matchSectionsForNode}
                />
              )}

              {trackMode === "pert" && (
                <PertGraphView
                  projectId={id}
                  nodes={tree.nodes}
                  schedule={schedule}
                  sections={sections}
                  selectedKey={selectedKey}
                  onSelectNode={setSelectedKey}
                  matchSectionsForNode={matchSectionsForNode}
                />
              )}

              {trackMode === "gantt" && (
                <GanttTimelineView
                  projectId={id}
                  nodes={tree.nodes}
                  phases={tree.phases}
                  schedule={schedule}
                  sections={sections}
                  selectedKey={selectedKey}
                  onSelectNode={setSelectedKey}
                  matchSectionsForNode={matchSectionsForNode}
                />
              )}

              {trackMode === "kanban" && (
                <KanbanBoardView
                  projectId={id}
                  nodes={tree.nodes}
                  phases={tree.phases}
                  schedule={schedule}
                  sections={sections}
                  selectedKey={selectedKey}
                  onSelectNode={setSelectedKey}
                  matchSectionsForNode={matchSectionsForNode}
                />
              )}

              {trackMode === "matriz" && (
                <DependencyMatrixView
                  projectId={id}
                  nodes={tree.nodes}
                  phases={tree.phases}
                  schedule={schedule}
                  sections={sections}
                  selectedKey={selectedKey}
                  onSelectNode={setSelectedKey}
                  matchSectionsForNode={matchSectionsForNode}
                />
              )}
            </section>

            {/* Painel Lateral (5 colunas): Mesa de Ação, Manuscrito e Caderno de Resposta */}
            <aside
              aria-label="Mesa de trabalho da etapa selecionada"
              className="sheet-elevated rounded-[16px] p-5 sm:p-6 lg:col-span-5 lg:sticky lg:top-[84px] space-y-5"
            >
              {selectedNode ? (
                <div className="space-y-5">
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="font-editorial text-[24px] leading-snug text-ink">
                        {selectedNode.title}
                      </h2>
                      <StatusBadge status={selectedNode.status} />
                    </div>
                    <p className="mt-1 text-[13px] text-locked tabular-nums">
                      Fase: {tree.phases.find((p) => p.key === selectedNode.phase)?.label} · {selectedNode.typical_time}
                    </p>
                    <p className="mt-2.5 text-[15px] leading-relaxed text-ink">
                      {selectedNode.description}
                    </p>
                  </div>

                  {/* Documentos e Manuscrito ligados a esta etapa */}
                  <div className="rounded-[12px] border border-[var(--border-subtle)] bg-surface-muted p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-[13px] font-semibold uppercase tracking-[0.04em] text-ink">
                        Manuscrito e fontes desta etapa
                      </h3>
                      <Link
                        href={`/projetos/${id}/editor`}
                        className="text-[13px] font-medium text-purple underline underline-offset-2"
                      >
                        Ver todo o editor
                      </Link>
                    </div>

                    {matchedSections.length > 0 ? (
                      <div className="space-y-2">
                        {matchedSections.map((sec) => {
                          const words = countSectionWords(sec.content);
                          return (
                            <Link
                              key={sec.id}
                              href={`/projetos/${id}/editor?section=${sec.id}`}
                              className="flex items-center justify-between gap-3 rounded-[9px] border border-[var(--border)] bg-surface px-3.5 py-2.5 text-[14px] hover:border-purple transition-colors"
                            >
                              <div className="min-w-0">
                                <div className="font-semibold text-ink truncate">{sec.title}</div>
                                <div className="text-[12px] text-locked tabular-nums">
                                  {words} {words === 1 ? "palavra redigida" : "palavras redigidas"}
                                </div>
                              </div>
                              <span className="shrink-0 font-semibold text-purple">Abrir no Editor →</span>
                            </Link>
                          );
                        })}
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={creatingSection}
                        onClick={() => void handleCreateAndOpenSection(selectedNode)}
                        className="w-full min-h-[44px] rounded-[9px] border border-purple/50 bg-surface px-3.5 py-2 text-[14px] font-semibold text-purple hover:bg-skipped-bg/50 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {creatingSection
                          ? "Criando seção no Editor…"
                          : `Criar e abrir seção "${selectedNode.title}" no Editor →`}
                      </button>
                    )}

                    {pdfDocuments.length > 0 ? (
                      <div className="pt-1 border-t border-[var(--border-subtle)] space-y-1.5">
                        <p className="text-[12px] font-medium text-locked">
                          Abrir PDFs do projeto diretamente:
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {pdfDocuments.slice(0, 3).map((doc) => (
                            <button
                              key={doc.id}
                              type="button"
                              disabled={openingPdfId === doc.id}
                              onClick={() => void handleOpenPdf(doc)}
                              className="inline-flex items-center gap-1 rounded-[7px] border border-[var(--border)] bg-surface px-2.5 py-1 text-[12px] font-medium text-ink hover:border-purple hover:text-purple transition-colors cursor-pointer disabled:opacity-50 max-w-[220px]"
                            >
                              <span className="truncate">
                                {openingPdfId === doc.id ? "Abrindo…" : doc.title}
                              </span>
                              <span aria-hidden="true">↗</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div className="pt-1 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-[12px] text-locked">
                        <span>Nenhum PDF enviado ao acervo ainda.</span>
                        <Link href={`/projetos/${id}/referencias`} className="font-medium text-purple underline underline-offset-2">
                          Ir para Referências →
                        </Link>
                      </div>
                    )}
                  </div>

                  {/* Critério de Desbloqueio */}
                  <div className="rounded-[12px] border border-[var(--border-subtle)] bg-paper/70 p-4 text-[15px]">
                    <h3 className="text-[12px] font-semibold uppercase tracking-[0.04em] text-purple">
                      Critério para aprovação do orientador
                    </h3>
                    <p className="mt-1.5 font-serif-academic text-[16px] leading-relaxed text-ink">
                      {selectedNode.gate_criteria}
                    </p>
                  </div>

                  {/* Pré-requisitos clicáveis */}
                  <div className="border-t border-[var(--border-subtle)] pt-4 space-y-2">
                    <h3 className="text-[12px] font-semibold uppercase tracking-[0.04em] text-locked">
                      Dependências ({selectedNode.prerequisites.length})
                    </h3>
                    {selectedNode.prerequisites.length === 0 ? (
                      <p className="text-[14px] text-locked">Etapa inicial sem pré-requisitos anteriores.</p>
                    ) : (
                      <ul className="space-y-1.5 text-[14px]">
                        {selectedNode.prerequisites.map((reqKey) => {
                          const reqNode = nodeMap.get(reqKey);
                          return (
                            <li key={reqKey}>
                              <button
                                type="button"
                                onClick={() => setSelectedKey(reqKey)}
                                className="flex w-full items-center justify-between gap-2 rounded-[8px] px-2 py-1 text-left text-ink hover:bg-surface-muted transition-colors cursor-pointer"
                              >
                                <span className="underline decoration-[var(--border)] underline-offset-2">
                                  {reqNode?.title ?? reqKey}
                                </span>
                                <StatusBadge status={reqNode?.status ?? "locked"} />
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>

                  {/* Ações */}
                  <div className="border-t border-[var(--border-subtle)] pt-4 space-y-3">
                    <label className="flex min-h-[44px] items-center gap-2.5 text-[14px] font-medium text-ink cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedNode.queued}
                        disabled={busy}
                        onChange={(e) =>
                          void updateNode(selectedNode.key, { queued: e.target.checked })
                        }
                        className="h-4 w-4 accent-purple"
                      />
                      <span>Priorizar na fila de pesquisa</span>
                    </label>

                    <div className="flex flex-col gap-2.5">
                      {(selectedNode.status === "available" ||
                        selectedNode.status === "needs_review") && (
                        <>
                          <Button
                            type="button"
                            variant="primary"
                            disabled={busy}
                            onClick={() => setGateModal({ node: selectedNode, initialShowSkip: false })}
                            className="w-full"
                          >
                            Abrir caderno de resposta ao orientador
                          </Button>

                          {selectedNode.status === "available" && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setGateModal({ node: selectedNode, initialShowSkip: true })}
                              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[10px] text-[14px] font-medium text-purple hover:bg-purple/8 underline underline-offset-4 transition-[background-color] duration-150 cursor-pointer disabled:opacity-50"
                            >
                              Pular etapa com justificativa
                            </button>
                          )}
                        </>
                      )}

                      {selectedNode.status === "done" && (
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={busy}
                            onClick={() => setGateModal({ node: selectedNode, initialShowSkip: false })}
                            className="flex-1"
                          >
                            Ver / editar registro
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={busy}
                            onClick={() => void updateNode(selectedNode.key, { status: "available" })}
                          >
                            Reabrir etapa
                          </Button>
                        </div>
                      )}

                      {selectedNode.status === "skipped" && (
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={busy}
                          onClick={() => void updateNode(selectedNode.key, { status: "available" })}
                          className="w-full"
                        >
                          Retomar etapa pulada
                        </Button>
                      )}

                      {selectedNode.status === "locked" && (
                        <p className="rounded-[10px] border border-dashed border-locked/40 bg-paper/60 px-3 py-2.5 text-center text-[14px] text-locked">
                          Conclua os pré-requisitos acima para desbloquear o registro desta etapa.
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-[15px] text-locked">
                  Selecione uma etapa ao lado para ver os documentos ligados e abrir o caderno de resposta.
                </p>
              )}
            </aside>
          </div>
        )}

        {gateModal && (
          <GateDialog
            projectId={id}
            node={gateModal.node}
            initialShowSkip={gateModal.initialShowSkip}
            onClose={() => setGateModal(null)}
            onComplete={() => {
              setReloadKey((k) => k + 1);
              setGateModal(null);
            }}
          />
        )}
      </main>
    </div>
  );
}
