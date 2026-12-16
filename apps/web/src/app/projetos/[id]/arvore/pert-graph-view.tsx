"use client";

import "@xyflow/react/dist/style.css";

import {
  Background,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import Link from "next/link";
import React, { useEffect, useMemo, useState } from "react";
import type { ProgressNode, ScheduleData, Section } from "@/lib/api";
import { ArrowRightIcon, CheckIcon, GapIcon, LockIcon, SkipIcon } from "@/components/ui";
import { computePertCpm, computeSugiyamaPositions } from "./dag-analysis";

type NodeStatus = ProgressNode["status"];

type PertFlowData = {
  projectId: string;
  title: string;
  status: NodeStatus;
  durationWeeks: number;
  slack: number;
  isCritical: boolean;
  highlightCritical: boolean;
  isSelected: boolean;
  isRelated: boolean;
  hasSelection: boolean;
  linkedSectionId: string | null;
};

function PertStatusIcon({ status }: { status: NodeStatus }) {
  if (status === "done") return <CheckIcon className="h-3.5 w-3.5 text-done shrink-0" />;
  if (status === "available") return <ArrowRightIcon className="h-3.5 w-3.5 text-ink shrink-0" />;
  if (status === "skipped") return <SkipIcon className="h-3.5 w-3.5 text-purple shrink-0" />;
  if (status === "needs_review") return <GapIcon className="h-3.5 w-3.5 text-purple shrink-0" />;
  return <LockIcon className="h-3.5 w-3.5 text-locked shrink-0" />;
}

function PertFlowNode({ data }: NodeProps<Node<PertFlowData>>) {
  const {
    projectId,
    title,
    status,
    durationWeeks,
    slack,
    isCritical,
    highlightCritical,
    isSelected,
    isRelated,
    hasSelection,
    linkedSectionId,
  } = data;

  const surfaceCls =
    status === "done"
      ? "border-done/75 bg-surface text-ink"
      : status === "available"
      ? "border-ink/45 bg-surface text-ink"
      : status === "skipped"
      ? "border-purple/45 bg-skipped-bg text-ink"
      : status === "needs_review"
      ? "border-dotted border-purple bg-surface text-ink"
      : "border-dashed border-locked/50 bg-paper text-locked";

  const dimmed = hasSelection && !isSelected && !isRelated;

  return (
    <div
      className={`w-[236px] rounded-[11px] border px-3.5 py-2.5 text-left transition-[box-shadow,opacity,border-color] duration-150 ${surfaceCls} ${
        isSelected
          ? "ring-2 ring-purple ring-offset-2 ring-offset-paper shadow-[var(--shadow-sheet)]"
          : isRelated
          ? "ring-1 ring-purple/55"
          : ""
      } ${dimmed ? "opacity-45" : "opacity-100"}`}
    >
      <Handle type="target" position={Position.Left} className="!h-2 !w-2 !border-0 !bg-locked/60" />

      <div className="flex items-start gap-2">
        <span className="mt-0.5">
          <PertStatusIcon status={status} />
        </span>
        <span className="text-[13.5px] font-semibold leading-snug line-clamp-2">{title}</span>
      </div>

      <div className="mt-2 flex items-center justify-between gap-1.5 border-t border-[var(--border-subtle)] pt-1.5 text-[11px] tabular-nums">
        <span className="text-locked">
          {durationWeeks} sem · {slack <= 0.15 ? "folga 0" : `folga +${slack}s`}
        </span>
        {linkedSectionId ? (
          <Link
            href={`/projetos/${projectId}/editor?section=${linkedSectionId}`}
            onClick={(e) => e.stopPropagation()}
            className="font-semibold text-purple hover:underline"
          >
            Editor →
          </Link>
        ) : highlightCritical && isCritical ? (
          <span className="rounded bg-ink/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-ink">
            Crítico
          </span>
        ) : null}
      </div>

      <Handle type="source" position={Position.Right} className="!h-2 !w-2 !border-0 !bg-locked/60" />
    </div>
  );
}

const NODE_TYPES = { pertNode: PertFlowNode };

function PertInner({
  projectId,
  nodes,
  schedule,
  sections,
  selectedKey,
  onSelectNode,
  matchSectionsForNode,
}: {
  projectId: string;
  nodes: ProgressNode[];
  schedule: ScheduleData | null;
  sections: Section[];
  selectedKey: string | null;
  onSelectNode: (key: string) => void;
  matchSectionsForNode: (node: ProgressNode, sections: Section[]) => Section[];
}) {
  const { fitView } = useReactFlow();
  const [highlightCritical, setHighlightCritical] = useState(true);

  const analysis = useMemo(
    () => computePertCpm(nodes, schedule?.items),
    [nodes, schedule]
  );

  const positions = useMemo(
    () => computeSugiyamaPositions(nodes, analysis.rankOf, 285, 126),
    [nodes, analysis.rankOf]
  );

  const causalSet = useMemo(() => {
    if (!selectedKey) return new Set<string>();
    const s = new Set<string>([selectedKey]);
    analysis.ancestorsOf(selectedKey).forEach((k) => s.add(k));
    analysis.descendantsOf(selectedKey).forEach((k) => s.add(k));
    return s;
  }, [selectedKey, analysis]);

  const { flowNodes, flowEdges } = useMemo(() => {
    const fNodes: Node<PertFlowData>[] = nodes.map((n) => {
      const m = analysis.metrics.get(n.key);
      const pos = positions.get(n.key) ?? { x: 0, y: 0 };
      const linked = matchSectionsForNode(n, sections)[0]?.id ?? null;
      return {
        id: n.key,
        type: "pertNode",
        position: pos,
        data: {
          projectId,
          title: n.title,
          status: n.status,
          durationWeeks: m?.durationWeeks ?? 1.5,
          slack: m?.slack ?? 0,
          isCritical: m?.isCritical ?? false,
          highlightCritical,
          isSelected: selectedKey === n.key,
          isRelated: selectedKey !== null && causalSet.has(n.key),
          hasSelection: selectedKey !== null,
          linkedSectionId: linked,
        },
      };
    });

    const nodeByKey = new Map(nodes.map((n) => [n.key, n]));
    const fEdges: Edge[] = [];
    for (const target of nodes) {
      for (const pre of target.prerequisites) {
        if (!nodeByKey.has(pre)) continue;
        const isCausal =
          selectedKey !== null && causalSet.has(pre) && causalSet.has(target.key);
        const isCritEdge =
          highlightCritical &&
          analysis.criticalPathKeys.has(pre) &&
          analysis.criticalPathKeys.has(target.key);
        const isDone = nodeByKey.get(pre)?.status === "done";

        const stroke = isCausal
          ? "#4B2A7B"
          : isDone
          ? "#5F6E2F"
          : isCritEdge
          ? "#241E1A"
          : "rgba(36, 30, 26, 0.28)";

        fEdges.push({
          id: `pert-${pre}-${target.key}`,
          source: pre,
          target: target.key,
          type: "smoothstep",
          markerEnd: { type: MarkerType.ArrowClosed, color: stroke },
          style: {
            stroke,
            strokeWidth: isCausal ? 2.4 : isCritEdge ? 2 : 1.35,
            strokeDasharray: !isDone && !isCritEdge && !isCausal ? "5 4" : undefined,
            opacity: selectedKey && !isCausal ? 0.35 : 1,
          },
        });
      }
    }

    return { flowNodes: fNodes, flowEdges: fEdges };
  }, [
    nodes,
    analysis,
    positions,
    projectId,
    sections,
    matchSectionsForNode,
    highlightCritical,
    selectedKey,
    causalSet,
  ]);

  useEffect(() => {
    const t = setTimeout(() => {
      void fitView({ padding: 0.16, duration: 180 });
    }, 60);
    return () => clearTimeout(t);
  }, [fitView, nodes.length]);

  return (
    <div className="space-y-0">
      {/* Barra de controles PERT/CPM */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-paper/55 px-4 py-2.5 text-[12px]">
        <div className="flex flex-wrap items-center gap-4 text-locked tabular-nums">
          <span>
            Algoritmo: <strong className="text-ink">Sugiyama (camadas) + CPM</strong>
          </span>
          <span>
            Duração crítica: <strong className="text-ink">{analysis.totalWeeks} sem</strong>
          </span>
          <span>
            <strong className="text-ink">{analysis.criticalPathKeys.size}</strong> etapas sem folga
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={highlightCritical}
              onChange={(e) => setHighlightCritical(e.target.checked)}
              className="h-3.5 w-3.5 accent-purple"
            />
            <span>Destacar caminho crítico</span>
          </label>
          <button
            type="button"
            onClick={() => void fitView({ padding: 0.16, duration: 200 })}
            className="rounded-[7px] border border-[var(--border)] bg-surface px-2.5 py-1 font-medium text-purple hover:border-purple cursor-pointer"
          >
            Enquadrar tudo
          </button>
        </div>
      </div>

      <div
        className="h-[520px] w-full bg-paper/35"
        role="region"
        aria-label="Grafo PERT/CPM em camadas topológicas"
      >
        <ReactFlow
          nodes={flowNodes}
          edges={flowEdges}
          nodeTypes={NODE_TYPES}
          fitView
          fitViewOptions={{ padding: 0.16 }}
          minZoom={0.12}
          maxZoom={1.5}
          nodesConnectable={false}
          onNodeClick={(_, node) => onSelectNode(node.id)}
          proOptions={{ hideAttribution: true }}
        >
          <Background color="#D9CDB4" gap={20} />
          <Controls showInteractive={false} />
          <MiniMap
            pannable
            zoomable
            nodeStrokeWidth={2}
            nodeColor={(n) => {
              const st = (n.data as PertFlowData | undefined)?.status;
              if (st === "done") return "#5F6E2F";
              if (st === "available") return "#E8761E";
              if (st === "skipped" || st === "needs_review") return "#4B2A7B";
              return "#D9CDB4";
            }}
            style={{ background: "#FAF4E6", border: "1px solid rgba(36, 30, 26, 0.14)" }}
          />
        </ReactFlow>
      </div>
    </div>
  );
}

export function PertGraphView(props: {
  projectId: string;
  nodes: ProgressNode[];
  schedule: ScheduleData | null;
  sections: Section[];
  selectedKey: string | null;
  onSelectNode: (key: string) => void;
  matchSectionsForNode: (node: ProgressNode, sections: Section[]) => Section[];
}) {
  return (
    <ReactFlowProvider>
      <PertInner {...props} />
    </ReactFlowProvider>
  );
}
