// Pure layout and edge routing for the concept tree canvas (Sprint 9, T9.13).
// No React and no DOM, so it is unit tested. Lanes run left to right, tiers top to bottom, and the
// manuscript sections sit in a band below the last concept row.
import type { Concept, ConceptBranch, ConceptPrerequisite, ConceptSectionPath } from "@/lib/api";

export const L = {
  BW: 340, // lane width
  NW: 148, // node width
  NWC: 174, // central node width
  NH: 88, // node height
  ROW_GAP: 14, // between rows of nodes sharing a tier cell
  TIER_GAP: 40, // between tiers
  TOP: 90, // below the lane headers
  SECT_W: 248,
  SECT_H: 72,
  SECT_ROW: 90,
  BAND_GAP: 30,
} as const;

export const NO_BRANCH_ID = "__none__";

export type Lane = {
  id: string;
  label: string;
  kind: "theme" | "method" | "none";
  centralConceptId: string | null;
};
export type NodePos = { x: number; y: number; w: number; h: number; isCentral: boolean; lane: number; tier: number };
export type SectPos = { x: number; y: number };
export type TreeLayout = {
  lanes: Lane[];
  npos: Map<string, NodePos>;
  sectPos: Map<string, SectPos>;
  sectionBandY: number | null;
  canvasW: number;
  canvasH: number;
};
export type LayoutInput = {
  branches: ConceptBranch[];
  concepts: Concept[];
  sections: ConceptSectionPath[];
};

export function buildLanes(branches: ConceptBranch[], concepts: Concept[]): Lane[] {
  const known = new Set(branches.map((b) => b.id));
  const themes = branches.filter((b) => b.kind === "theme").sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  const method = branches.filter((b) => b.kind === "method");
  const lanes: Lane[] = [...themes, ...method].map((b) => ({
    id: b.id,
    label: b.label,
    kind: b.kind,
    centralConceptId: b.central_concept_id ?? null,
  }));
  if (concepts.some((c) => !c.branch_id || !known.has(c.branch_id))) {
    lanes.push({ id: NO_BRANCH_ID, label: "Sem ramo", kind: "none", centralConceptId: null });
  }
  return lanes;
}

export function computeLayout({ branches, concepts, sections }: LayoutInput): TreeLayout {
  const lanes = buildLanes(branches, concepts);
  const laneIndex = new Map(lanes.map((l, i) => [l.id, i]));
  const laneOf = (c: Concept) => laneIndex.get(c.branch_id ?? NO_BRANCH_ID) ?? laneIndex.get(NO_BRANCH_ID) ?? 0;

  const cells = new Map<string, Concept[]>();
  for (const c of concepts) {
    const key = `${laneOf(c)}:${c.tier ?? 0}`;
    const list = cells.get(key) ?? [];
    list.push(c);
    cells.set(key, list);
  }

  // A tier is as tall as its fullest lane, so a crowded cell never runs into the next tier.
  const rowsOf = (n: number) => Math.ceil(n / 2);
  const cellHeight = (n: number) => (n <= 1 ? L.NH : rowsOf(n) * L.NH + (rowsOf(n) - 1) * L.ROW_GAP);
  const tierHeight = new Map<number, number>();
  for (const [key, list] of cells) {
    const tier = Number(key.split(":")[1]);
    tierHeight.set(tier, Math.max(tierHeight.get(tier) ?? 0, cellHeight(list.length)));
  }
  const tierY = new Map<number, number>();
  let cursor: number = L.TOP;
  for (const tier of [...tierHeight.keys()].sort((a, b) => a - b)) {
    tierY.set(tier, cursor);
    cursor += tierHeight.get(tier)! + L.TIER_GAP;
  }

  const centrals = new Set(lanes.map((l) => l.centralConceptId).filter((id): id is string => !!id));
  const npos = new Map<string, NodePos>();
  let bottom: number = L.TOP;
  for (const [key, list] of cells) {
    const [lane, tier] = key.split(":").map(Number);
    const left = lane * L.BW;
    list.forEach((c, i) => {
      const alone = list.length === 1;
      const isCentral = centrals.has(c.id);
      const w = isCentral && alone ? L.NWC : L.NW;
      const x = alone ? left + (L.BW - w) / 2 : left + 8 + (i % 2) * (L.NW + 10);
      const y = tierY.get(tier)! + (alone ? 0 : Math.floor(i / 2) * (L.NH + L.ROW_GAP));
      npos.set(c.id, { x, y, w, h: L.NH, isCentral, lane, tier });
      bottom = Math.max(bottom, y + L.NH);
    });
  }

  // Each section sits under the lane most of its path belongs to.
  const conceptLane = new Map(concepts.map((c) => [c.id, laneOf(c)]));
  const sectPos = new Map<string, SectPos>();
  const perLane = new Map<number, number>();
  const sectionBandY = sections.length > 0 ? bottom + L.BAND_GAP : null;
  for (const s of sections) {
    const votes = new Map<number, number>();
    for (const cid of s.path_concept_ids) {
      const lane = conceptLane.get(cid);
      if (lane !== undefined) votes.set(lane, (votes.get(lane) ?? 0) + 1);
    }
    let best = 0;
    let bestCount = 0;
    for (const [lane, count] of [...votes].sort((a, b) => a[0] - b[0])) {
      if (count > bestCount) {
        best = lane;
        bestCount = count;
      }
    }
    const row = perLane.get(best) ?? 0;
    perLane.set(best, row + 1);
    sectPos.set(s.section_id, { x: best * L.BW + 26, y: sectionBandY! + 80 + row * L.SECT_ROW });
  }

  const maxRows = perLane.size > 0 ? Math.max(...perLane.values()) : 0;
  return {
    lanes,
    npos,
    sectPos,
    sectionBandY,
    canvasW: Math.max(lanes.length, 1) * L.BW,
    canvasH: sectionBandY === null ? bottom + 60 : sectionBandY + 80 + maxRows * L.SECT_ROW + 20,
  };
}

// ── Edges ─────────────────────────────────────────────────────────────────────

export type EdgeKind = "default" | "suggested" | "highlighted";
export type EdgeDef = { d: string; kind: EdgeKind; key: string };

type Link = Pick<ConceptPrerequisite, "concept_id" | "requires_concept_id" | "status">;

function walk(start: string, next: Map<string, string[]>): Set<string> {
  const seen = new Set<string>();
  const stack = [...(next.get(start) ?? [])];
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id) || id === start) continue;
    seen.add(id);
    stack.push(...(next.get(id) ?? []));
  }
  return seen;
}

function push(map: Map<string, string[]>, key: string, value: string) {
  const list = map.get(key) ?? [];
  list.push(value);
  map.set(key, list);
}

/** What `selectedId` needs (directly or not) and what it unlocks, over non-rejected links. */
export function pathOf(selectedId: string | null, links: Link[]) {
  const requires = new Map<string, string[]>();
  const unlocks = new Map<string, string[]>();
  for (const p of links) {
    if (p.status === "rejected") continue;
    push(requires, p.concept_id, p.requires_concept_id);
    push(unlocks, p.requires_concept_id, p.concept_id);
  }
  if (!selectedId) return { needs: new Set<string>(), unlocks: new Set<string>() };
  return { needs: walk(selectedId, requires), unlocks: walk(selectedId, unlocks) };
}

const elbow = (x1: number, y1: number, x2: number, y2: number, my = Math.round(y1 + (y2 - y1) / 2)) =>
  `M${x1} ${y1} V${my} H${x2} V${y2}`;

export function buildEdges(
  links: Link[],
  sections: ConceptSectionPath[],
  layout: TreeLayout,
  selectedId: string | null,
): EdgeDef[] {
  const { npos, sectPos, lanes } = layout;
  const path = pathOf(selectedId, links);
  const inUp = (id: string) => id === selectedId || path.needs.has(id);
  const inDown = (id: string) => id === selectedId || path.unlocks.has(id);
  const onChain = (a: string, b: string) => selectedId !== null && ((inUp(a) && inUp(b)) || (inDown(a) && inDown(b)));

  const out: EdgeDef[] = [];
  for (const p of links) {
    if (p.status === "rejected") continue;
    const src = npos.get(p.requires_concept_id);
    const tgt = npos.get(p.concept_id);
    if (!src || !tgt) continue;
    const kind: EdgeKind =
      p.status === "suggested" ? "suggested" : onChain(p.requires_concept_id, p.concept_id) ? "highlighted" : "default";
    out.push({
      d: elbow(src.x + src.w / 2, src.y + src.h, tgt.x + tgt.w / 2, tgt.y),
      kind,
      key: `${p.requires_concept_id}->${p.concept_id}`,
    });
  }

  const centrals = lanes.map((l) => l.centralConceptId).filter((id): id is string => !!id);
  for (const s of sections) {
    const sp = sectPos.get(s.section_id);
    if (!sp) continue;
    const mine = centrals.filter((id) => s.path_concept_ids.includes(id) && npos.has(id));
    mine.forEach((cid, i) => {
      const src = npos.get(cid)!;
      const x2 = sp.x + L.SECT_W * (mine.length === 1 ? 0.5 : 0.3 + (0.4 * i) / (mine.length - 1));
      out.push({
        d: elbow(src.x + src.w / 2, src.y + src.h, x2, sp.y, sp.y - 30 + i * 14),
        kind: selectedId === cid ? "highlighted" : "default",
        key: `sect-${cid}-${s.section_id}`,
      });
    });
  }
  return out;
}

// ── Keyboard navigation ───────────────────────────────────────────────────────

export type Direction = "up" | "down" | "left" | "right";

/** The node an arrow key should move to: in that direction, preferring the one most in line with `fromId`. */
export function nearestInDirection(npos: Map<string, NodePos>, fromId: string, dir: Direction): string | null {
  const from = npos.get(fromId);
  if (!from) return null;
  const cx = from.x + from.w / 2;
  const cy = from.y + from.h / 2;
  let best: string | null = null;
  let bestScore = Infinity;
  for (const [id, p] of npos) {
    if (id === fromId) continue;
    const dx = p.x + p.w / 2 - cx;
    const dy = p.y + p.h / 2 - cy;
    const along = dir === "down" ? dy : dir === "up" ? -dy : dir === "right" ? dx : -dx;
    const across = dir === "up" || dir === "down" ? Math.abs(dx) : Math.abs(dy);
    if (along <= 1) continue; // not in that direction
    const score = along + across * 3; // off-axis distance costs more than distance along the axis
    if (score < bestScore) {
      bestScore = score;
      best = id;
    }
  }
  return best;
}
