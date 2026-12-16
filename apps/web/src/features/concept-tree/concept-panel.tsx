"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { api, type Concept, type ConceptBranch, type ConceptSectionPath, type ConceptTreeData } from "@/lib/api";
import { EvidenceList } from "./concept-evidence";
import type { EvidenceState } from "./evidence";
import { StateIcon, stateLabel } from "./parts";
import { SuggestedLink } from "./suggested-link";

const MAX_THEME_BRANCHES = 4;
const H3 = "mt-5 mb-2 text-[13px] font-semibold uppercase tracking-[.04em] text-ink";
const ROW = "flex items-center gap-2 py-2 border-t border-[var(--border-subtle)] first:border-0";

const errorText = (e: unknown) => (e instanceof Error ? e.message : "Algo deu errado. Tente novamente.");

function PrerequisitePicker({
  concept,
  options,
  projectId,
  onChanged,
}: {
  concept: Concept;
  options: Concept[];
  projectId: string;
  onChanged: () => void;
}) {
  const id = useId();
  const [chosen, setChosen] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (options.length === 0) return null;

  async function add() {
    if (!chosen) return;
    setBusy(true);
    setErr(null);
    try {
      await api(`/projects/${projectId}/prerequisites`, {
        method: "POST",
        body: { concept_id: concept.id, requires_concept_id: chosen },
      });
      setChosen("");
      onChanged();
    } catch (e) {
      setErr(errorText(e)); // the server explains cycles in plain Portuguese
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-2">
      <label htmlFor={id} className="mb-1 block text-[13px] text-locked">
        Para entender este conceito, é preciso conhecer
      </label>
      <div className="flex gap-2">
        <select
          id={id}
          value={chosen}
          onChange={(e) => setChosen(e.target.value)}
          className="min-h-[44px] min-w-0 flex-1 rounded-[8px] border border-[var(--border)] bg-[var(--surface-input)] px-3 text-[14px] text-ink focus:bg-surface"
        >
          <option value="">Escolher conceito…</option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={!chosen || busy}
          onClick={add}
          className="min-h-[44px] rounded-[10px] border border-purple px-4 text-[14px] font-medium text-purple transition-[background-color,transform] duration-150 active:scale-[0.98] disabled:opacity-50"
        >
          {busy ? "Aguarde…" : "Adicionar"}
        </button>
      </div>
      {err && (
        <p role="alert" className="mt-2 text-[13px] text-red-700">
          {err}
        </p>
      )}
    </div>
  );
}

export function ConceptPanel({
  concept,
  branch,
  data,
  evidence,
  projectId,
  onChanged,
}: {
  concept: Concept;
  branch: ConceptBranch | null;
  data: ConceptTreeData;
  evidence: EvidenceState;
  projectId: string;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const byId = new Map(data.concepts.map((c) => [c.id, c]));
  const live = data.prerequisites.filter((p) => p.status !== "rejected");
  const requires = live
    .filter((p) => p.concept_id === concept.id)
    .map((p) => ({ concept: byId.get(p.requires_concept_id), status: p.status, id: p.id, claimId: p.evidence_claim_id }))
    .filter((r): r is { concept: Concept; status: typeof r.status; id: string; claimId: string | null } => !!r.concept);
  const neededFor = live
    .filter((p) => p.requires_concept_id === concept.id)
    .map((p) => byId.get(p.concept_id))
    .filter((c): c is Concept => !!c);
  const sections = data.sections.filter((s) => s.path_concept_ids.includes(concept.id));

  const alreadyRequired = new Set(requires.map((r) => r.concept.id));
  const options = data.concepts.filter((c) => c.id !== concept.id && !alreadyRequired.has(c.id));

  const themeBranches = data.branches.filter((b) => b.kind === "theme");
  const isCentral = data.branches.some((b) => b.central_concept_id === concept.id);
  const canBeCentral = !isCentral && themeBranches.length < MAX_THEME_BRANCHES;

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setErr(null);
    try {
      await action();
      onChanged();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const setMastery = (status: string) =>
    run(() => api(`/projects/${projectId}/concepts/${concept.id}/mastery`, { method: "PUT", body: { status, method: "self" } }));
  const makeCentral = () =>
    run(() =>
      api(`/projects/${projectId}/branches`, {
        method: "POST",
        body: { kind: "theme", label: concept.label, position: themeBranches.length, central_concept_id: concept.id },
      }),
    );

  const chipCls =
    concept.state === "available"
      ? "bg-orange text-ink"
      : concept.state === "understood"
        ? "bg-transparent border border-done text-done"
        : concept.state === "locked"
          ? "bg-transparent border border-dashed border-locked text-locked"
          : "bg-transparent border border-purple/60 text-purple";

  return (
    <div>
      <h2 className="mb-1 font-editorial text-[26px] leading-[1.1] tracking-[-0.02em] text-ink">{concept.label}</h2>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-[3px] text-[13px] font-medium ${chipCls}`}>
          <StateIcon state={concept.state} className="h-[13px] w-[13px]" />
          {stateLabel(concept.state)}
        </span>
        <span className="text-[13px] text-locked">{branch ? `Ramo ${branch.label}` : "Sem ramo"}</span>
      </div>

      <EvidenceList concept={concept} evidence={evidence} projectId={projectId} />

      <h3 className={H3}>Requer</h3>
      {requires.length === 0 && <p className="text-[14px] text-locked">Nenhum pré-requisito ainda.</p>}
      <ul className="m-0 list-none p-0 text-[14px]">
        {requires.map((r) => (
          <li key={r.concept.id} className="border-t border-[var(--border-subtle)] first:border-0">
            <div className="flex items-center gap-2 py-2">
              <StateIcon state={r.concept.state} className="h-[14px] w-[14px] shrink-0" />
              <span>{r.concept.label}</span>
              {r.status === "suggested" && (
                <span className="rounded-full border border-purple/40 px-1.5 text-[12px] text-purple">sugerido</span>
              )}
              <span className="ml-auto text-[13px] text-locked">{stateLabel(r.concept.state)}</span>
            </div>
            {r.status === "suggested" && (
              <SuggestedLink
                linkId={r.id}
                conceptLabel={concept.label}
                requiresLabel={r.concept.label}
                claim={(typeof evidence !== "string" && evidence.find((c) => c.id === r.claimId)) || null}
                evidenceLoaded={typeof evidence !== "string"}
                projectId={projectId}
                onChanged={onChanged}
              />
            )}
          </li>
        ))}
      </ul>
      <PrerequisitePicker concept={concept} options={options} projectId={projectId} onChanged={onChanged} />

      {(neededFor.length > 0 || sections.length > 0) && (
        <>
          <h3 className={H3}>Necessário para</h3>
          <ul className="m-0 list-none p-0 text-[14px]">
            {neededFor.map((c) => (
              <li key={c.id} className={ROW}>
                <StateIcon state={c.state} className="h-[14px] w-[14px] shrink-0" />
                <span>{c.label}</span>
                <span className="ml-auto text-[13px] text-locked">{stateLabel(c.state)}</span>
              </li>
            ))}
            {sections.map((s) => (
              <li key={s.section_id} className={ROW}>
                <Link
                  href={`/projetos/${projectId}/editor?section=${s.section_id}`}
                  className="font-medium text-ink hover:text-purple underline decoration-[var(--border)] underline-offset-2"
                >
                  {s.title}
                </Link>
                <Link
                  href={`/projetos/${projectId}/editor?section=${s.section_id}`}
                  className="ml-auto text-[13px] font-medium text-purple hover:underline"
                >
                  Abrir seção →
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}

      {err && (
        <p role="alert" className="mt-3 text-[13px] text-red-700">
          {err}
        </p>
      )}

      {concept.state !== "understood" && concept.state !== "locked" && (
        <button
          type="button"
          disabled={busy}
          onClick={() => setMastery("understood")}
          className="mt-5 min-h-[52px] w-full rounded-[10px] bg-purple text-[15px] font-medium text-paper transition-transform duration-150 active:scale-[0.98] disabled:opacity-60"
        >
          {busy ? "Aguarde…" : "Marcar como compreendido"}
        </button>
      )}
      {concept.state === "understood" && (
        <button
          type="button"
          disabled={busy}
          onClick={() => setMastery("none")}
          className="mt-5 min-h-[44px] w-full rounded-[10px] border border-purple font-medium text-purple disabled:opacity-60"
        >
          {busy ? "Aguarde…" : "Desmarcar"}
        </button>
      )}
      {canBeCentral && (
        <button
          type="button"
          disabled={busy}
          onClick={makeCentral}
          className="mt-2.5 min-h-[44px] w-full rounded-[10px] border border-[var(--border)] text-[14px] font-medium text-ink disabled:opacity-60"
        >
          Tornar conceito central de um ramo
        </button>
      )}
      <p className="mt-2.5 text-[13px] text-locked">Toda marcação fica registrada no relatório ao orientador.</p>
    </div>
  );
}

export function SectionPanel({ section, projectId }: { section: ConceptSectionPath; projectId: string }) {
  return (
    <div className="space-y-4">
      <div>
        <h2 className="mb-1.5 font-editorial text-[24px] leading-[1.15] text-ink">{section.title}</h2>
        <p className="text-[14px] tabular-nums text-locked">
          Seção do manuscrito · {section.understood} de {section.total} conceitos do caminho compreendidos
        </p>
      </div>
      {section.path_concept_ids.length === 0 && (
        <p className="text-[14px] text-locked">Nenhum conceito vinculado a esta seção ainda.</p>
      )}
      <Link
        href={`/projetos/${projectId}/editor?section=${section.section_id}`}
        className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[10px] bg-purple px-4 text-[15px] font-medium text-paper transition-transform duration-150 active:scale-[0.98]"
      >
        Abrir seção no Editor →
      </Link>
    </div>
  );
}
