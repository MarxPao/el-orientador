import { describe, expect, it } from "vitest";
import type { Concept, ConceptBranch, ConceptSectionPath } from "@/lib/api";
import { L, NO_BRANCH_ID, buildEdges, buildLanes, computeLayout, nearestInDirection, pathOf } from "./layout";

const concept = (id: string, over: Partial<Concept> = {}): Concept => ({
  id,
  label: id,
  state: "available",
  tier: 0,
  branch_id: null,
  requires_gate: false,
  created_by: "ai",
  n_claims: 1,
  ...over,
});
const branch = (id: string, over: Partial<ConceptBranch> = {}): ConceptBranch => ({
  id,
  kind: "theme",
  label: id,
  position: 0,
  central_concept_id: null,
  ...over,
});
const section = (id: string, path: string[]): ConceptSectionPath => ({
  section_id: id,
  title: id,
  parent_id: null,
  position: 0,
  direct_concept_ids: path.slice(-1),
  path_concept_ids: path,
  understood: 0,
  total: path.length,
});
const link = (concept_id: string, requires_concept_id: string, status: "confirmed" | "suggested" | "rejected" = "confirmed") => ({
  concept_id,
  requires_concept_id,
  status,
});

type Rect = { x: number; y: number; w: number; h: number };
function overlaps(a: Rect, b: Rect) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}
function anyOverlap(rects: Rect[]) {
  return rects.some((a, i) => rects.slice(i + 1).some((b) => overlaps(a, b)));
}

describe("buildLanes", () => {
  it("orders themes by position, then the fixed Método lane", () => {
    const lanes = buildLanes(
      [
        branch("m", { kind: "method", position: 99, label: "Método" }),
        branch("b", { position: 2 }),
        branch("a", { position: 1 }),
      ],
      [],
    );
    expect(lanes.map((l) => l.id)).toEqual(["a", "b", "m"]);
  });

  it("adds an explicit 'Sem ramo' lane only when some concept has no branch", () => {
    const branches = [branch("a")];
    expect(buildLanes(branches, [concept("x", { branch_id: "a" })]).map((l) => l.id)).toEqual(["a"]);
    const lanes = buildLanes(branches, [concept("x", { branch_id: "a" }), concept("y")]);
    expect(lanes.at(-1)).toMatchObject({ id: NO_BRANCH_ID, label: "Sem ramo", kind: "none" });
  });

  it("treats a branch id the tree does not know as branchless", () => {
    expect(buildLanes([], [concept("x", { branch_id: "gone" })]).map((l) => l.id)).toEqual([NO_BRANCH_ID]);
  });
});

describe("computeLayout", () => {
  it("puts branchless concepts in their own labeled lane, not in a phantom column", () => {
    const concepts = [concept("a"), concept("b")];
    const layout = computeLayout({ branches: [branch("m", { kind: "method", label: "Método" })], concepts, sections: [] });
    expect(layout.lanes.map((l) => l.label)).toEqual(["Método", "Sem ramo"]);
    expect(layout.npos.get("a")!.lane).toBe(1);
    expect(layout.canvasW).toBe(2 * L.BW);
  });

  it("never overlaps nodes, even with a crowded tier above another tier", () => {
    const flat = Array.from({ length: 7 }, (_, i) => concept(`c${i}`));
    const below = concept("next", { tier: 1 });
    const layout = computeLayout({ branches: [], concepts: [...flat, below], sections: [] });
    expect(anyOverlap([...layout.npos.values()])).toBe(false);
    const flatBottom = Math.max(...flat.map((c) => layout.npos.get(c.id)!.y + L.NH));
    expect(layout.npos.get("next")!.y).toBeGreaterThanOrEqual(flatBottom + L.TIER_GAP);
  });

  it("keeps every node inside its lane", () => {
    const concepts = [concept("a", { branch_id: "a" }), concept("b", { branch_id: "a" }), concept("c", { branch_id: "b" })];
    const layout = computeLayout({ branches: [branch("a"), branch("b", { position: 1 })], concepts, sections: [] });
    for (const p of layout.npos.values()) {
      expect(p.x).toBeGreaterThanOrEqual(p.lane * L.BW);
      expect(p.x + p.w).toBeLessThanOrEqual((p.lane + 1) * L.BW);
    }
  });

  it("places a deeper tier below a shallower one", () => {
    const layout = computeLayout({
      branches: [],
      concepts: [concept("base"), concept("top", { tier: 1 })],
      sections: [],
    });
    expect(layout.npos.get("top")!.y).toBeGreaterThan(layout.npos.get("base")!.y);
  });

  it("marks only the branch's central concept, wider and centered when alone", () => {
    const layout = computeLayout({
      branches: [branch("a", { central_concept_id: "c" })],
      concepts: [concept("c", { branch_id: "a" }), concept("x", { branch_id: "a", tier: 1 })],
      sections: [],
    });
    const c = layout.npos.get("c")!;
    expect(c).toMatchObject({ isCentral: true, w: L.NWC });
    expect(c.x + c.w / 2).toBe(L.BW / 2);
    expect(layout.npos.get("x")!.isCentral).toBe(false);
  });

  it("puts sections in a band below every concept, under the lane most of their path belongs to", () => {
    const concepts = [
      concept("a1", { branch_id: "a" }),
      concept("b1", { branch_id: "b" }),
      concept("b2", { branch_id: "b", tier: 1 }),
    ];
    const layout = computeLayout({
      branches: [branch("a"), branch("b", { position: 1 })],
      concepts,
      sections: [section("s", ["b1", "b2", "a1"])],
    });
    const bottom = Math.max(...[...layout.npos.values()].map((p) => p.y + p.h));
    expect(layout.sectionBandY).toBeGreaterThan(bottom);
    expect(layout.sectPos.get("s")!.x).toBe(1 * L.BW + 26);
    expect(layout.sectPos.get("s")!.y).toBeGreaterThan(layout.sectionBandY!);
    expect(layout.canvasH).toBeGreaterThan(layout.sectPos.get("s")!.y + L.SECT_H);
  });

  it("has no section band and a tight canvas when there are no sections", () => {
    const layout = computeLayout({ branches: [], concepts: [concept("a")], sections: [] });
    expect(layout.sectionBandY).toBeNull();
    expect(layout.canvasH).toBeLessThan(300);
  });

  it("is deterministic and survives an empty tree", () => {
    const empty = computeLayout({ branches: [], concepts: [], sections: [] });
    expect(empty.npos.size).toBe(0);
    expect(empty.canvasW).toBe(L.BW);
    const input = { branches: [], concepts: [concept("a"), concept("b", { tier: 1 })], sections: [] };
    expect(JSON.stringify([...computeLayout(input).npos])).toBe(JSON.stringify([...computeLayout(input).npos]));
  });
});

describe("pathOf", () => {
  const links = [link("b", "a"), link("c", "b"), link("d", "c"), link("z", "a", "rejected")];

  it("returns everything the selection needs and everything it unlocks", () => {
    const p = pathOf("c", links);
    expect([...p.needs].sort()).toEqual(["a", "b"]);
    expect([...p.unlocks]).toEqual(["d"]);
  });

  it("ignores rejected links and an empty selection", () => {
    expect([...pathOf("z", links).needs]).toEqual([]);
    expect(pathOf(null, links).needs.size).toBe(0);
  });

  it("does not loop on a cycle in bad data", () => {
    const p = pathOf("a", [link("a", "b"), link("b", "a")]);
    expect([...p.needs]).toEqual(["b"]);
  });
});

describe("buildEdges", () => {
  const concepts = [concept("a"), concept("b", { tier: 1 }), concept("c", { tier: 2 }), concept("x")];
  const layout = computeLayout({ branches: [], concepts, sections: [] });
  const kinds = (edges: ReturnType<typeof buildEdges>) => Object.fromEntries(edges.map((e) => [e.key, e.kind]));

  it("draws an edge from the required concept down to the one that needs it", () => {
    const [edge] = buildEdges([link("b", "a")], [], layout, null);
    const a = layout.npos.get("a")!;
    const b = layout.npos.get("b")!;
    expect(edge.d.startsWith(`M${a.x + a.w / 2} ${a.y + a.h}`)).toBe(true);
    expect(edge.d.endsWith(`V${b.y}`)).toBe(true);
  });

  it("skips rejected links and links to unknown concepts", () => {
    expect(buildEdges([link("b", "a", "rejected"), link("b", "ghost")], [], layout, null)).toEqual([]);
  });

  it("keeps suggested links dashed and never highlights them as confirmed", () => {
    expect(kinds(buildEdges([link("b", "a", "suggested")], [], layout, "b"))).toEqual({ "a->b": "suggested" });
  });

  it("highlights the whole chain through the selection, not just its neighbours", () => {
    const k = kinds(buildEdges([link("b", "a"), link("c", "b"), link("x", "ghost")], [], layout, "c"));
    expect(k["a->b"]).toBe("highlighted");
    expect(k["b->c"]).toBe("highlighted");
  });

  it("does not highlight an unrelated branch of the graph", () => {
    const wide = [concept("a"), concept("b", { tier: 1 }), concept("c", { tier: 1 }), concept("d", { tier: 2 })];
    const l = computeLayout({ branches: [], concepts: wide, sections: [] });
    const k = kinds(buildEdges([link("b", "a"), link("c", "a"), link("d", "b")], [], l, "d"));
    expect(k["b->d"]).toBe("highlighted");
    expect(k["a->b"]).toBe("highlighted");
    expect(k["a->c"]).toBe("default");
  });

  it("connects only central concepts to a section that needs them", () => {
    const cs = [concept("c", { branch_id: "a" }), concept("n", { branch_id: "a", tier: 1 })];
    const sections = [section("s", ["c", "n"])];
    const l = computeLayout({ branches: [branch("a", { central_concept_id: "c" })], concepts: cs, sections });
    const edges = buildEdges([], sections, l, null);
    expect(edges.map((e) => e.key)).toEqual(["sect-c-s"]);
  });
});

describe("nearestInDirection", () => {
  // lane 0: a (tier 0), b (tier 1) in a column; lane 1: c (tier 0)
  const concepts = [
    concept("a", { branch_id: "l0" }),
    concept("b", { branch_id: "l0", tier: 1 }),
    concept("c", { branch_id: "l1" }),
  ];
  const { npos } = computeLayout({ branches: [branch("l0"), branch("l1", { position: 1 })], concepts, sections: [] });

  it("moves down and up along a column", () => {
    expect(nearestInDirection(npos, "a", "down")).toBe("b");
    expect(nearestInDirection(npos, "b", "up")).toBe("a");
  });

  it("moves across lanes", () => {
    expect(nearestInDirection(npos, "a", "right")).toBe("c");
    expect(nearestInDirection(npos, "c", "left")).toBe("a");
  });

  it("returns null at an edge and for an unknown node", () => {
    expect(nearestInDirection(npos, "a", "up")).toBeNull();
    expect(nearestInDirection(npos, "c", "right")).toBeNull();
    expect(nearestInDirection(npos, "ghost", "down")).toBeNull();
  });

  it("prefers the node most in line, not merely the nearest", () => {
    const crowd = [concept("top"), concept("under", { tier: 1 }), concept("far", { tier: 1, branch_id: "l1" })];
    const l = computeLayout({ branches: [branch("l1", { position: 1 })], concepts: crowd, sections: [] });
    expect(nearestInDirection(l.npos, "top", "down")).toBe("under");
  });
});
