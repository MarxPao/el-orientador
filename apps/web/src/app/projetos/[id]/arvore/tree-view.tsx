"use client";

import "@xyflow/react/dist/style.css";

import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useEffect, useMemo, useState } from "react";
import {
  ApiError,
  api,
  getToken,
  ProgressNode,
  TreeData,
} from "@/lib/api";
import { AppHeader } from "@/components/app-header";
import {
  AlertBanner,
  ArrowRightIcon,
  Button,
  CheckIcon,
  GapIcon,
  LockIcon,
  SkipIcon,
  StatusBadge,
} from "@/components/ui";
import { GateDialog } from "./gate-dialog";
import { SchedulePanel } from "./schedule-panel";

type NodeStatus = ProgressNode["status"];

const STATUS_CARD_STYLE: Record<NodeStatus, string> = {
  done: "border-2 border-done bg-superficie text-ink",
  available: "border-2 border-orange bg-superficie text-ink",
  locked: "border border-dashed border-locked/60 bg-paper text-locked",
  skipped: "border border-purple/40 bg-skipped-bg text-ink",
  needs_review: "border-2 border-dotted border-purple bg-superficie text-ink",
};

type FlowNodeData = {
  title: string;
  status: NodeStatus;
  typicalTime: string;
  queued: boolean;
  isSelected: boolean;
};

function TreeNodeIcon({ status }: { status: NodeStatus }) {
  if (status === "done") return <CheckIcon className="h-3.5 w-3.5 text-done shrink-0" />;
  if (status === "available") return <ArrowRightIcon className="h-3.5 w-3.5 text-ink shrink-0" />;
  if (status === "skipped") return <SkipIcon className="h-3.5 w-3.5 text-purple shrink-0" />;
  if (status === "needs_review") return <GapIcon className="h-3.5 w-3.5 text-purple shrink-0" />;
  return <LockIcon className="h-3.5 w-3.5 text-locked shrink-0" />;
}

function TreeFlowNode({ data }: NodeProps<Node<FlowNodeData>>) {
  const { title, status, typicalTime, queued, isSelected } = data;

  const surfaceCls =
    status === "available"
      ? "bg-orange border-2 border-ink text-ink"
      : status === "done"
      ? "bg-superficie border-2 border-done text-ink"
      : status === "skipped"
      ? "bg-skipped-bg border-2 border-purple/70 text-ink"
      : status === "needs_review"
      ? "bg-superficie border-2 border-dotted border-purple text-ink"
      : "bg-paper border border-dashed border-locked text-locked";

  return (
    <div
      className={`w-[220px] rounded-[12px] px-3.5 py-2.5 text-left transition-[box-shadow,border-color] duration-150 ${surfaceCls} ${
        isSelected ? "ring-2 ring-purple ring-offset-2 ring-offset-superficie shadow-[var(--shadow-sheet)]" : ""
      }`}
    >
      <Handle type="target" position={Position.Left} className="!h-2 !w-2 !border-0 !bg-locked/60" />
      <div className="flex items-start gap-2">
        <span className="mt-0.5">
          <TreeNodeIcon status={status} />
        </span>
        <span className="text-[14px] font-semibold leading-snug">{title}</span>
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-2 pl-5 text-[12px] tabular-nums opacity-85">
        <span>{typicalTime}</span>
        {queued && (
          <span className="rounded bg-ink/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider">
            Na fila
          </span>
        )}
      </div>
      <Handle type="source" position={Position.Right} className="!h-2 !w-2 !border-0 !bg-locked/60" />
    </div>
  );
}

const NODE_TYPES = { treeNode: TreeFlowNode };

export default function TreeView({ id }: { id: string }) {
  const router = useRouter();
  const [tree, setTree] = useState<TreeData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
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
    api<TreeData>(`/projects/${id}/tree`)
      .then((d) => {
        if (!cancelled) {
          setTree(d);
          if (d.nodes.length > 0) {
            setSelectedKey((prev) => {
              if (prev && d.nodes.some((n) => n.key === prev)) return prev;
              const firstAvail = d.nodes.find((n) => n.status === "available");
              return firstAvail ? firstAvail.key : d.nodes[0].key;
            });
          }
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

  const { flowNodes, flowEdges } = useMemo(() => {
    if (!tree) return { flowNodes: [] as Node[], flowEdges: [] as Edge[] };

    const phaseOrderMap = new Map(tree.phases.map((p, idx) => [p.key, idx]));
    const phaseCounters = new Map<string, number>();

    const fNodes: Node<FlowNodeData>[] = tree.nodes.map((n) => {
      const colIdx = phaseOrderMap.get(n.phase) ?? 0;
      const rowIdx = phaseCounters.get(n.phase) ?? 0;
      phaseCounters.set(n.phase, rowIdx + 1);

      return {
        id: n.key,
        type: "treeNode",
        position: { x: colIdx * 265, y: rowIdx * 112 },
        data: {
          title: n.title,
          status: n.status,
          typicalTime: n.typical_time,
          queued: n.queued,
          isSelected: selectedKey === n.key,
        },
      };
    });

    const fEdges: Edge[] = [];
    tree.nodes.forEach((targetNode) => {
      targetNode.prerequisites.forEach((sourceKey) => {
        const sourceNode = nodeMap.get(sourceKey);
        const isSourceDone = sourceNode?.status === "done";
        const isSourceSkipped = sourceNode?.status === "skipped";
        const strokeColor = isSourceDone
          ? "var(--done)"
          : isSourceSkipped
          ? "var(--purple)"
          : "var(--locked)";
        const dash = isSourceDone ? undefined : isSourceSkipped ? "6 4" : "4 4";

        fEdges.push({
          id: `dep-${sourceKey}-${targetNode.key}`,
          source: sourceKey,
          target: targetNode.key,
          markerEnd: { type: MarkerType.ArrowClosed, color: strokeColor },
          style: {
            stroke: strokeColor,
            strokeWidth: isSourceDone ? 2.25 : 1.5,
            strokeDasharray: dash,
          },
        });
      });
    });

    return { flowNodes: fNodes, flowEdges: fEdges };
  }, [tree, selectedKey, nodeMap]);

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

  return (
    <div className="min-h-screen flex flex-col bg-paper text-ink">
      <AppHeader projectId={id} />

      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-8 sm:py-8 lg:px-10 space-y-5">
        {/* Cabeçalho da página */}
        <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
          <div>
            <h1 className="font-editorial text-[30px] sm:text-[36px] text-ink leading-tight">
              Roteiro e prazos
            </h1>
            <p className="mt-1 text-[15px] text-locked">
              {tree?.template_title ?? "Plano Acadêmico"}
            </p>
            {/* Tab switcher */}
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
                Roteiro e prazos
              </span>
              <Link
                role="tab"
                aria-selected="false"
                href="?view=conceitos"
                className="rounded-[7px] px-4 h-[38px] text-[14px] text-locked inline-flex items-center"
              >
                Conceitos
              </Link>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 tabular-nums">
            <StatusBadge status="done" label={`${counts.done} Concluído(s)`} />
            <StatusBadge status="available" label={`${counts.available} Disponível(is)`} />
            {counts.needsReview > 0 && (
              <StatusBadge status="needs_review" label={`${counts.needsReview} Revisar`} />
            )}
            {counts.skipped > 0 && (
              <StatusBadge status="skipped" label={`${counts.skipped} Pulado(s)`} />
            )}
            <StatusBadge status="locked" label={`${counts.locked} Bloqueado(s)`} />
          </div>
        </div>

        {/* Fila de pesquisa destacada */}
        {queuedNodes.length > 0 && (
          <div className="panel-recessed flex flex-wrap items-center gap-2 rounded-[10px] px-4 py-2.5 text-[14px]">
            <span className="font-semibold text-ink">Na fila de pesquisa:</span>
            <div className="flex flex-wrap items-center gap-2">
              {queuedNodes.map((n) => (
                <button
                  type="button"
                  key={n.key}
                  onClick={() => setSelectedKey(n.key)}
                  className="cursor-pointer rounded bg-orange px-2 py-0.5 font-medium text-ink transition-opacity hover:opacity-90"
                >
                  {n.title}
                </button>
              ))}
            </div>
          </div>
        )}

        {error && <AlertBanner variant="error">{error}</AlertBanner>}
        {notice && <AlertBanner variant="notice">{notice}</AlertBanner>}

        {/* Cronograma compacto em 1 linha */}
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
            {/* Coluna Esquerda (8 colunas): Grafo + Fases */}
            <div className="lg:col-span-8 space-y-6">
              {/* Grafo Tecnológico Interativo (desktop/tablet) */}
              <section
                aria-label="Grafo da árvore tecnológica"
                className="sheet-elevated hidden overflow-hidden rounded-[16px] md:block"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-surface-muted px-5 py-3">
                  <div>
                    <h2 className="font-editorial text-lg text-ink">
                      Mapa de dependências
                    </h2>
                    <p className="text-[13px] text-locked">
                      Selecione uma etapa para ver critérios e responder ao orientador.
                    </p>
                  </div>
                  <div className="flex items-center gap-3 text-[13px] font-medium text-locked">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-block h-2.5 w-4 rounded bg-done" /> Concluído
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-block h-2.5 w-4 rounded bg-orange" /> Disponível
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-block h-2.5 w-4 rounded border border-dashed border-locked" /> Bloqueado
                    </span>
                  </div>
                </div>
                <div
                  className="h-[440px] w-full"
                  role="region"
                  aria-label="Grafo de dependências entre etapas; use a lista por fases abaixo para navegação linear"
                >
                  <ReactFlow
                    nodes={flowNodes}
                    edges={flowEdges}
                    nodeTypes={NODE_TYPES}
                    defaultViewport={{ x: 20, y: 20, zoom: 0.82 }}
                    minZoom={0.35}
                    nodesConnectable={false}
                    onNodeClick={(_, node) => setSelectedKey(node.id)}
                    proOptions={{ hideAttribution: true }}
                  >
                    <Background color="#D9CDB4" gap={20} />
                    <Controls showInteractive={false} />
                  </ReactFlow>
                </div>
              </section>

              {/* Mobile (< 768px): Lista vertical por fase sem scroll horizontal */}
              <section aria-label="Etapas do trabalho por fase (mobile)" className="space-y-4 md:hidden">
                {tree.phases.map((phase) => {
                  const phaseNodes = tree.nodes.filter((n) => n.phase === phase.key);
                  return (
                    <div
                      key={phase.key}
                      className="panel-recessed rounded-[14px] p-4 space-y-2.5"
                    >
                      <h2 className="font-editorial text-lg text-ink border-b border-[var(--border-subtle)] pb-2">
                        {phase.label}
                      </h2>
                      <div className="space-y-2.5">
                        {phaseNodes.map((node) => {
                          const isSelected = selectedKey === node.key;
                          return (
                            <button
                              type="button"
                              key={node.key}
                              onClick={() => setSelectedKey(node.key)}
                              className={`w-full min-h-[48px] text-left cursor-pointer rounded-[12px] p-3.5 transition-[box-shadow,border-color] duration-150 ${
                                STATUS_CARD_STYLE[node.status]
                              } ${isSelected ? "ring-2 ring-purple ring-offset-2 ring-offset-paper" : ""}`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span className="text-[15px] font-semibold leading-snug text-ink">
                                  {node.title}
                                </span>
                                <StatusBadge status={node.status} className="shrink-0" />
                              </div>
                              <div className="mt-1.5 flex items-center justify-between text-[13px] text-locked tabular-nums">
                                <span>{node.typical_time}</span>
                                {node.queued && (
                                  <mark className="mark-orange text-[11px] font-bold uppercase">
                                    Na fila
                                  </mark>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </section>

              {/* Desktop: Colunas de fases em grid responsivo (sem overflow lateral forçado em telas médias) */}
              <section
                aria-label="Fases do trabalho"
                className="hidden md:grid md:grid-cols-2 xl:grid-cols-3 gap-4"
              >
                {tree.phases.map((phase) => {
                  const phaseNodes = tree.nodes.filter((n) => n.phase === phase.key);
                  return (
                    <div
                      key={phase.key}
                      className="panel-recessed rounded-[14px] p-4 space-y-3"
                    >
                      <h2 className="border-b border-[var(--border-subtle)] pb-2 font-editorial text-lg text-ink">
                        {phase.label}
                      </h2>

                      <div className="space-y-2.5">
                        {phaseNodes.map((node) => {
                          const isSelected = selectedKey === node.key;
                          return (
                            <button
                              type="button"
                              key={node.key}
                              onClick={() => setSelectedKey(node.key)}
                              className={`w-full text-left cursor-pointer rounded-[12px] p-3.5 transition-[box-shadow,border-color] duration-150 ${
                                STATUS_CARD_STYLE[node.status]
                              } ${isSelected ? "ring-2 ring-purple ring-offset-2 ring-offset-paper" : ""}`}
                            >
                              <h3 className="text-[15px] font-semibold leading-snug text-ink">
                                {node.title}
                              </h3>

                              <div className="mt-2">
                                <StatusBadge status={node.status} />
                              </div>

                              <p className="mt-2 line-clamp-2 text-[14px] leading-snug text-locked">
                                {node.description}
                              </p>

                              <div className="mt-2.5 flex items-center justify-between text-[13px] text-locked tabular-nums">
                                <span>{node.typical_time}</span>
                                {node.queued && (
                                  <mark className="mark-orange text-[11px] font-bold uppercase">
                                    Na fila
                                  </mark>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </section>
            </div>

            {/* Painel Lateral de Detalhes da Etapa (4 colunas no desktop) */}
            <aside
              aria-label="Painel de detalhes do nó"
              className="sheet-elevated rounded-[16px] p-5 sm:p-6 lg:col-span-4 lg:sticky lg:top-[84px] space-y-5"
            >
              {selectedNode ? (
                <div className="space-y-5">
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[12px] font-bold uppercase tracking-wider text-locked">
                        {tree.phases.find((p) => p.key === selectedNode.phase)?.label}
                      </span>
                      <StatusBadge status={selectedNode.status} />
                    </div>
                    <h2 className="mt-2 font-editorial text-2xl leading-snug text-ink">
                      {selectedNode.title}
                    </h2>
                    <p className="mt-2 text-[15px] leading-relaxed text-ink">
                      {selectedNode.description}
                    </p>
                  </div>

                  {/* Pré-requisitos */}
                  <div className="border-t border-[var(--border-subtle)] pt-4">
                    <h3 className="text-[12px] font-bold uppercase tracking-wider text-locked">
                      Requisitos
                    </h3>
                    {selectedNode.prerequisites.length === 0 ? (
                      <p className="mt-1.5 text-[14px] text-locked">
                        Nenhum pré-requisito (etapa inicial).
                      </p>
                    ) : (
                      <ul className="mt-2 space-y-2 text-[14px]">
                        {selectedNode.prerequisites.map((reqKey) => {
                          const reqNode = nodeMap.get(reqKey);
                          return (
                            <li
                              key={reqKey}
                              className="flex items-center justify-between gap-2 text-ink"
                            >
                              <span>{reqNode?.title ?? reqKey}</span>
                              <StatusBadge status={reqNode?.status ?? "locked"} />
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>

                  {/* Tempo estimado e o que libera */}
                  <div className="border-t border-[var(--border-subtle)] pt-4 text-[14px] space-y-1.5 tabular-nums">
                    <div>
                      <span className="font-semibold text-ink">Tempo estimado: </span>
                      <span className="text-locked">{selectedNode.typical_time}</span>
                    </div>
                    {selectedNode.unlocks.length > 0 && (
                      <div>
                        <span className="font-semibold text-ink">Libera: </span>
                        <span className="text-locked">
                          {selectedNode.unlocks
                            .map((k) => nodeMap.get(k)?.title ?? k)
                            .join(", ")}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Critério de Desbloqueio */}
                  <div className="panel-recessed rounded-[12px] p-4 text-[15px]">
                    <h3 className="text-[12px] font-bold uppercase tracking-wider text-purple">
                      Critério de desbloqueio
                    </h3>
                    <p className="mt-1.5 font-serif-academic text-[16px] italic leading-relaxed text-ink">
                      {selectedNode.gate_criteria}
                    </p>
                  </div>

                  {/* Ações */}
                  <div className="border-t border-[var(--border-subtle)] pt-4 space-y-3">
                    <label className="flex min-h-[44px] items-center gap-2.5 text-[15px] font-medium text-ink cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedNode.queued}
                        disabled={busy}
                        onChange={(e) =>
                          void updateNode(selectedNode.key, { queued: e.target.checked })
                        }
                        className="h-4 w-4 accent-purple"
                      />
                      <span>Marcar na fila de pesquisa</span>
                    </label>

                    <div className="flex flex-col gap-2.5 pt-1">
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
                            Responder ao orientador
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
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={busy}
                          onClick={() => void updateNode(selectedNode.key, { status: "available" })}
                          className="w-full"
                        >
                          Reabrir etapa
                        </Button>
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
                        <p className="text-center text-[14px] text-locked py-2">
                          Conclua os pré-requisitos para liberar esta etapa.
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-[15px] text-locked">
                  Selecione uma etapa para visualizar os detalhes.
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
