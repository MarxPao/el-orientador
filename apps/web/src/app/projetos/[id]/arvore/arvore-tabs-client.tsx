"use client";

import { useSearchParams } from "next/navigation";
import ConceptTreeView from "./concept-tree-view";
import TreeView from "./tree-view";

export function ArvoreTabsClient({ id }: { id: string }) {
  const searchParams = useSearchParams();
  if (searchParams.get("view") === "conceitos") {
    return <ConceptTreeView id={id} />;
  }
  return <TreeView id={id} />;
}
