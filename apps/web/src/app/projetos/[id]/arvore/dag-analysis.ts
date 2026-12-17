import type { ProgressNode, ScheduleItem } from "@/lib/api";

export type NodeCpmMetrics = {
  key: string;
  rank: number;
  durationWeeks: number;
  es: number;
  ef: number;
  ls: number;
  lf: number;
  slack: number;
  isCritical: boolean;
};

export type PertCpmAnalysis = {
  metrics: Map<string, NodeCpmMetrics>;
  rankOf: Map<string, number>;
  criticalPathKeys: Set<string>;
  totalWeeks: number;
  topoOrder: string[];
  ancestorsOf: (key: string) => Set<string>;
  descendantsOf: (key: string) => Set<string>;
  transitiveDepsOf: (key: string) => Set<string>;
};

export function parseTypicalWeeks(typicalTime: string): number {
  const txt = (typicalTime || "").toLowerCase();
  const range = txt.match(/(\d+(?:[.,]\d+)?)\s*(?:a|[-–])\s*(\d+(?:[.,]\d+)?)/);
  const single = txt.match(/(\d+(?:[.,]\d+)?)/);
  let val = 1.5;
  if (range) {
    val = (parseFloat(range[1].replace(",", ".")) + parseFloat(range[2].replace(",", "."))) / 2;
  } else if (single) {
    val = parseFloat(single[1].replace(",", "."));
  }
  if (/dia|day/.test(txt)) return Math.max(0.5, Number((val / 7).toFixed(1)));
  if (/m[eê]s|meses|month/.test(txt)) return Number((val * 4).toFixed(1));
  return Math.max(0.5, Number(val.toFixed(1)));
}

export function computePertCpm(
  nodes: ProgressNode[],
  scheduleItems?: ScheduleItem[]
): PertCpmAnalysis {
  const byKey = new Map(nodes.map((n) => [n.key, n]));
  const schedByKey = new Map((scheduleItems ?? []).map((s) => [s.node_key, s]));

  // Ordem topológica (Kahn) garantindo que pré-requisitos venham sempre antes
  const inDegree = new Map<string, number>();
  const childrenOf = new Map<string, string[]>();
  for (const n of nodes) {
    inDegree.set(n.key, 0);
    childrenOf.set(n.key, []);
  }
  for (const n of nodes) {
    for (const pre of n.prerequisites) {
      if (byKey.has(pre)) {
        inDegree.set(n.key, (inDegree.get(n.key) ?? 0) + 1);
        childrenOf.get(pre)!.push(n.key);
      }
    }
  }

  const queue: string[] = [];
  for (const n of nodes) {
    if ((inDegree.get(n.key) ?? 0) === 0) queue.push(n.key);
  }
  const topoOrder: string[] = [];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    topoOrder.push(cur);
    for (const ch of childrenOf.get(cur) ?? []) {
      const nextDeg = (inDegree.get(ch) ?? 1) - 1;
      inDegree.set(ch, nextDeg);
      if (nextDeg === 0) queue.push(ch);
    }
  }
  for (const n of nodes) {
    if (!topoOrder.includes(n.key)) topoOrder.push(n.key);
  }

  const rankOf = new Map<string, number>();
  const durationOf = new Map<string, number>();
  const esOf = new Map<string, number>();
  const efOf = new Map<string, number>();

  for (const key of topoOrder) {
    const n = byKey.get(key)!;
    const sched = schedByKey.get(key);
    const dur =
      sched && sched.estimated_weeks > 0
        ? sched.estimated_weeks
        : parseTypicalWeeks(n.typical_time);
    durationOf.set(key, dur);

    let rank = 0;
    let es = 0;
    for (const pre of n.prerequisites) {
      if (!byKey.has(pre)) continue;
      rank = Math.max(rank, (rankOf.get(pre) ?? 0) + 1);
      es = Math.max(es, efOf.get(pre) ?? 0);
    }
    rankOf.set(key, rank);
    esOf.set(key, es);
    efOf.set(key, Number((es + dur).toFixed(2)));
  }

  const totalWeeks = Math.max(
    0,
    ...Array.from(efOf.values()).map((v) => Number(v.toFixed(1)))
  );

  // Backward pass (LS, LF, Slack)
  const lfOf = new Map<string, number>();
  const lsOf = new Map<string, number>();
  for (let i = topoOrder.length - 1; i >= 0; i--) {
    const key = topoOrder[i];
    const children = (childrenOf.get(key) ?? []).filter((c) => byKey.has(c));
    const lf =
      children.length === 0
        ? totalWeeks
        : Math.min(...children.map((c) => lsOf.get(c) ?? totalWeeks));
    const dur = durationOf.get(key) ?? 1;
    lfOf.set(key, Number(lf.toFixed(2)));
    lsOf.set(key, Number((lf - dur).toFixed(2)));
  }

  const metrics = new Map<string, NodeCpmMetrics>();
  const criticalPathKeys = new Set<string>();
  for (const key of topoOrder) {
    const es = esOf.get(key) ?? 0;
    const ef = efOf.get(key) ?? 0;
    const ls = lsOf.get(key) ?? 0;
    const lf = lfOf.get(key) ?? 0;
    const slack = Math.max(0, Number((ls - es).toFixed(1)));
    const isCritical = slack <= 0.15;
    if (isCritical) criticalPathKeys.add(key);
    metrics.set(key, {
      key,
      rank: rankOf.get(key) ?? 0,
      durationWeeks: durationOf.get(key) ?? 1,
      es,
      ef,
      ls,
      lf,
      slack,
      isCritical,
    });
  }

  const ancestorsOf = (target: string): Set<string> => {
    const res = new Set<string>();
    const stack = [...(byKey.get(target)?.prerequisites ?? [])];
    while (stack.length > 0) {
      const k = stack.pop()!;
      if (!byKey.has(k) || res.has(k)) continue;
      res.add(k);
      for (const p of byKey.get(k)?.prerequisites ?? []) stack.push(p);
    }
    return res;
  };

  const descendantsOf = (source: string): Set<string> => {
    const res = new Set<string>();
    const stack = [...(childrenOf.get(source) ?? [])];
    while (stack.length > 0) {
      const k = stack.pop()!;
      if (!byKey.has(k) || res.has(k)) continue;
      res.add(k);
      for (const ch of childrenOf.get(k) ?? []) stack.push(ch);
    }
    return res;
  };

  return {
    metrics,
    rankOf,
    criticalPathKeys,
    totalWeeks,
    topoOrder,
    ancestorsOf,
    descendantsOf,
    transitiveDepsOf: ancestorsOf,
  };
}

/**
 * Sugiyama layered DAG positioning:
 * 1. Agrupa por camada topológica (`rank`).
 * 2. Aplica 2 passagens de ordenação por baricentro para minimizar cruzamento de arestas.
 * 3. Centraliza verticalmente cada coluna.
 */
export function computeSugiyamaPositions(
  nodes: ProgressNode[],
  rankOf: Map<string, number>,
  colGap = 285,
  rowGap = 128,
  orientation: "horizontal" | "vertical" = "horizontal"
): Map<string, { x: number; y: number }> {
  const byKey = new Map(nodes.map((n) => [n.key, n]));
  const maxRank = Math.max(0, ...nodes.map((n) => rankOf.get(n.key) ?? 0));
  const layers: string[][] = Array.from({ length: maxRank + 1 }, () => []);
  for (const n of nodes) {
    layers[rankOf.get(n.key) ?? 0].push(n.key);
  }

  const childrenOf = new Map<string, string[]>();
  for (const n of nodes) childrenOf.set(n.key, []);
  for (const n of nodes) {
    for (const p of n.prerequisites) {
      if (byKey.has(p)) childrenOf.get(p)!.push(n.key);
    }
  }

  const orderIndex = () => {
    const idx = new Map<string, number>();
    layers.forEach((layer) => layer.forEach((k, i) => idx.set(k, i)));
    return idx;
  };

  // Passagem de baricentro (frente e trás) para minimizar cruzamentos
  for (let pass = 0; pass < 2; pass++) {
    let idx = orderIndex();
    for (let r = 1; r <= maxRank; r++) {
      layers[r].sort((a, b) => {
        const pa = (byKey.get(a)?.prerequisites ?? []).filter((p) => idx.has(p));
        const pb = (byKey.get(b)?.prerequisites ?? []).filter((p) => idx.has(p));
        const ba = pa.length ? pa.reduce((s, p) => s + (idx.get(p) ?? 0), 0) / pa.length : 0;
        const bb = pb.length ? pb.reduce((s, p) => s + (idx.get(p) ?? 0), 0) / pb.length : 0;
        return ba - bb;
      });
      idx = orderIndex();
    }
    for (let r = maxRank - 1; r >= 0; r--) {
      layers[r].sort((a, b) => {
        const ca = (childrenOf.get(a) ?? []).filter((c) => idx.has(c));
        const cb = (childrenOf.get(b) ?? []).filter((c) => idx.has(c));
        const ba = ca.length ? ca.reduce((s, c) => s + (idx.get(c) ?? 0), 0) / ca.length : 0;
        const bb = cb.length ? cb.reduce((s, c) => s + (idx.get(c) ?? 0), 0) / cb.length : 0;
        return ba - bb;
      });
      idx = orderIndex();
    }
  }

  const maxRows = Math.max(1, ...layers.map((l) => l.length));
  const totalH = maxRows * rowGap;
  const totalW = maxRows * colGap;
  const coords = new Map<string, { x: number; y: number }>();

  layers.forEach((layer, col) => {
    if (orientation === "vertical") {
      const rowW = layer.length * colGap;
      const offsetX = Math.round((totalW - rowW) / 2);
      layer.forEach((key, row) => {
        coords.set(key, {
          x: offsetX + row * colGap,
          y: col * rowGap,
        });
      });
    } else {
      const colH = layer.length * rowGap;
      const offsetY = Math.round((totalH - colH) / 2);
      layer.forEach((key, row) => {
        coords.set(key, {
          x: col * colGap,
          y: offsetY + row * rowGap,
        });
      });
    }
  });

  return coords;
}
