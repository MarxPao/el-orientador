"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError, getToken, type ConceptTreeData, type ProjectClaim } from "@/lib/api";
import type { EvidenceState } from "./evidence";

/** Loads the tree and the project's verified quotes, and exposes `reload` for after a change. */
export function useConceptTree(projectId: string) {
  const router = useRouter();
  const [data, setData] = useState<ConceptTreeData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [evidence, setEvidence] = useState<EvidenceState>("loading");
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    if (!getToken()) {
      router.replace("/entrar");
      return;
    }
    api<ConceptTreeData>(`/projects/${projectId}/concept-tree`)
      .then((d) => {
        if (cancelled) return;
        setData(d);
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 401) return router.replace("/entrar");
        setError(err instanceof Error ? err.message : "Não foi possível carregar a árvore de conceitos.");
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, router, tick]);

  // The quotes only change when sources change, so they load once per project, not on every edit.
  useEffect(() => {
    let cancelled = false;
    if (!getToken()) return;
    api<ProjectClaim[]>(`/projects/${projectId}/claims`)
      .then((c) => {
        if (!cancelled) setEvidence(c);
      })
      .catch(() => {
        if (!cancelled) setEvidence("error");
      });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, evidence, reload };
}
