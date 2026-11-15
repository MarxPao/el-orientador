"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ApiError,
  ContractDetail,
  ContractGap,
  ContractItem,
  ContractItemKind,
  ContractItemState,
  createContract,
  getContractDetail,
  listContracts,
  patchContractItem,
} from "@/lib/api";
import { Button } from "@/components/ui";

// ── Labels ────────────────────────────────────────────────────────────────────

const KIND_LABELS: Record<ContractItemKind, string> = {
  section: "Seção",
  limit: "Limite",
  criterion: "Critério",
  deadline: "Prazo",
  ai_rule: "Regra de IA",
  format: "Formato",
  other: "Outro",
};

const SOURCE_KIND_LABELS: Record<string, string> = {
  edital: "Edital",
  enunciado: "Enunciado",
  plano_ensino: "Plano de Ensino",
};

const RESTRICTION_LABELS: Record<string, string> = {
  proibida: "IA proibida (Zona 1 — 0–15%)",
  auxiliar_ortografia: "Apenas ortografia (Zona 2 — 0–35%)",
  auxiliar_coesao: "Coesão e estilo (Zona 3 — 0–60%)",
  com_declaracao: "Permitida com declaração (Zonas 1–5)",
};

// ── Active ai_rule detection ──────────────────────────────────────────────────

function findActiveAiRule(details: ContractDetail[]): ContractItem | null {
  const rules = details
    .flatMap((d) => d.items)
    .filter((i) => i.kind === "ai_rule" && i.state === "confirmed");
  if (rules.length === 0) return null;
  const restrictionOrder = ["proibida", "auxiliar_ortografia", "auxiliar_coesao", "com_declaracao"];
  rules.sort((a, b) => {
    const aLvl = (a.value as Record<string, unknown> | null)?.restriction_level as string | undefined;
    const bLvl = (b.value as Record<string, unknown> | null)?.restriction_level as string | undefined;
    return restrictionOrder.indexOf(aLvl ?? "") - restrictionOrder.indexOf(bLvl ?? "");
  });
  return rules[0];
}

// ── Item action state ─────────────────────────────────────────────────────────

type ItemAction =
  | { type: "confirming"; userInput: string }
  | { type: "rejecting"; userInput: string }
  | null;

// ── Single item row ───────────────────────────────────────────────────────────

function ContractItemRow({
  item,
  onTransition,
}: {
  item: ContractItem;
  onTransition: (itemId: string, state: ContractItemState, userInput?: string) => Promise<void>;
}) {
  const [action, setAction] = useState<ItemAction>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const needsUserInputForConfirm =
    item.kind === "deadline" || item.kind === "ai_rule";

  const aiRuleLabel =
    item.kind === "ai_rule" && item.value
      ? (RESTRICTION_LABELS[(item.value as Record<string, unknown>).restriction_level as string] ??
         String((item.value as Record<string, unknown>).restriction_level ?? "—"))
      : null;

  async function submit(toState: ContractItemState) {
    setErr(null);
    if (toState === "confirmed" && needsUserInputForConfirm) {
      const ui = action?.type === "confirming" ? action.userInput : "";
      if (!ui.trim()) {
        setErr("Informe o valor confirmado antes de confirmar (GP2).");
        return;
      }
    }
    if (toState === "rejected" && item.kind === "ai_rule") {
      const ui = action?.type === "rejecting" ? action.userInput : "";
      if (!ui.trim()) {
        setErr("Rejeição de regra de IA exige justificativa (GP4).");
        return;
      }
    }
    const userInput =
      action?.type === "confirming" || action?.type === "rejecting"
        ? action.userInput || undefined
        : undefined;
    setBusy(true);
    try {
      await onTransition(item.id, toState, userInput);
      setAction(null);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Erro ao atualizar item.");
    } finally {
      setBusy(false);
    }
  }

  const stateBadge = {
    suggested: "border border-[var(--border-subtle)] bg-superficie text-locked",
    confirmed: "bg-done text-paper",
    rejected: "border border-orange/40 bg-skipped-bg/50 text-locked line-through",
  }[item.state];

  const stateLabel = { suggested: "Sugerido", confirmed: "Confirmado", rejected: "Rejeitado" }[
    item.state
  ];

  return (
    <li className="rounded-[10px] border border-borda bg-paper/50 px-3.5 py-3 space-y-2 text-[14px]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5 flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className="shrink-0 rounded-[5px] px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide border border-borda bg-superficie text-locked"
            >
              {KIND_LABELS[item.kind] ?? item.kind}
            </span>
            <span className={`shrink-0 rounded-[5px] px-2 py-0.5 text-[11px] font-bold ${stateBadge}`}>
              {stateLabel}
            </span>
            {item.evidence?.verified === false && (
              <span className="shrink-0 rounded-[5px] border border-orange/40 bg-skipped-bg/40 px-2 py-0.5 text-[11px] font-bold text-[#8C3B00]">
                Loose
              </span>
            )}
          </div>
          <p className="font-medium text-ink truncate">{item.label}</p>
          {aiRuleLabel && (
            <p className="text-[13px] text-locked">{aiRuleLabel}</p>
          )}
        </div>

        <div className="flex flex-wrap gap-1 shrink-0">
          {item.state === "suggested" && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  setAction(
                    action?.type === "confirming"
                      ? null
                      : { type: "confirming", userInput: "" }
                  )
                }
                className="min-h-[32px] rounded-[7px] border border-done/50 bg-done/10 px-2.5 text-[12px] font-bold text-done hover:bg-done hover:text-paper transition cursor-pointer disabled:opacity-50"
              >
                Confirmar
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  setAction(
                    action?.type === "rejecting"
                      ? null
                      : { type: "rejecting", userInput: "" }
                  )
                }
                className="min-h-[32px] rounded-[7px] border border-orange/40 px-2.5 text-[12px] font-bold text-locked hover:bg-orange/10 transition cursor-pointer disabled:opacity-50"
              >
                Rejeitar
              </button>
            </>
          )}
          {(item.state === "confirmed" || item.state === "rejected") && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void submit("suggested")}
              className="min-h-[32px] rounded-[7px] border border-[var(--border-subtle)] bg-superficie px-2.5 text-[12px] font-bold text-locked hover:text-ink transition cursor-pointer disabled:opacity-50"
            >
              {busy ? "…" : "Reabrir"}
            </button>
          )}
        </div>
      </div>

      {/* Evidence */}
      {item.evidence && (
        <blockquote className="rounded-[7px] border-l-2 border-purple pl-3 py-1 font-serif-academic text-[13px] leading-snug text-ink">
          <p className="text-locked text-[11px] font-bold uppercase tracking-wide mb-0.5">
            p. {item.evidence.page}
          </p>
          &ldquo;{item.evidence.quote}&rdquo;
        </blockquote>
      )}

      {/* Inline action forms */}
      {action?.type === "confirming" && (
        <div className="space-y-2 pt-1">
          {needsUserInputForConfirm && (
            <div className="space-y-1">
              <label className="block text-[12px] font-bold uppercase tracking-wide text-locked">
                {item.kind === "deadline"
                  ? "Digite a data exata (ex.: 15/03/2027):"
                  : "Confirme o nível de restrição de IA:"}
              </label>
              {item.kind === "ai_rule" ? (
                <select
                  value={action.userInput}
                  onChange={(e) =>
                    setAction({ type: "confirming", userInput: e.target.value })
                  }
                  className="w-full h-[38px] rounded-[8px] border border-borda bg-superficie px-2.5 text-[14px] text-ink"
                >
                  <option value="">Selecione o nível…</option>
                  {Object.entries(RESTRICTION_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={action.userInput}
                  onChange={(e) =>
                    setAction({ type: "confirming", userInput: e.target.value })
                  }
                  placeholder={item.kind === "deadline" ? "DD/MM/AAAA" : "Valor confirmado…"}
                  className="w-full h-[38px] rounded-[8px] border border-borda bg-superficie px-2.5 text-[14px] text-ink"
                />
              )}
            </div>
          )}
          {err && <p className="text-[12px] text-brand-red">{err}</p>}
          <div className="flex gap-2">
            <Button
              type="button"
              variant="primary"
              disabled={busy || (needsUserInputForConfirm && !action.userInput.trim())}
              onClick={() => void submit("confirmed")}
            >
              {busy ? "Confirmando…" : "Confirmar"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => setAction(null)}
            >
              Cancelar
            </Button>
          </div>
        </div>
      )}

      {action?.type === "rejecting" && (
        <div className="space-y-2 pt-1">
          <div className="space-y-1">
            <label className="block text-[12px] font-bold uppercase tracking-wide text-locked">
              {item.kind === "ai_rule"
                ? "Justificativa para rejeitar (obrigatório — GP4):"
                : "Motivo da rejeição (opcional):"}
            </label>
            <textarea
              value={action.userInput}
              onChange={(e) =>
                setAction({ type: "rejecting", userInput: e.target.value })
              }
              placeholder={
                item.kind === "ai_rule"
                  ? "Ex.: Orientador confirmou que esta restrição não se aplica a este formato."
                  : "Motivo (opcional)…"
              }
              rows={2}
              className="w-full rounded-[8px] border border-borda bg-superficie px-2.5 py-2 text-[14px] text-ink resize-none"
            />
          </div>
          {err && <p className="text-[12px] text-brand-red">{err}</p>}
          <div className="flex gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={
                busy ||
                (item.kind === "ai_rule" && !action.userInput.trim())
              }
              onClick={() => void submit("rejected")}
            >
              {busy ? "Rejeitando…" : "Rejeitar"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => setAction(null)}
            >
              Cancelar
            </Button>
          </div>
        </div>
      )}

      {err && !action && (
        <p className="text-[12px] text-brand-red">{err}</p>
      )}
    </li>
  );
}

// ── Create contract form ──────────────────────────────────────────────────────

function CreateContractForm({
  projectId,
  onCreate,
}: {
  projectId: string;
  onCreate: (detail: ContractDetail) => void;
}) {
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<"edital" | "enunciado" | "plano_ensino">("edital");
  const [origin, setOrigin] = useState<"paste" | "url" | "upload">("paste");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      const res = await createContract(projectId, { kind, title: title.trim(), origin });
      const detail = await getContractDetail(projectId, res.contract.id);
      onCreate(detail);
    } catch (ex) {
      setErr(ex instanceof ApiError ? ex.message : "Erro ao criar Contrato.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3 py-2">
      <p className="text-[13px] text-locked leading-snug">
        Registre o documento de origem (edital, enunciado ou plano de ensino) para começar
        a mapear as exigências como itens verificados.
      </p>

      <div className="space-y-1">
        <label className="block text-[12px] font-bold uppercase tracking-wide text-locked">
          Título do documento
        </label>
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Ex.: Edital PPGE/UFMG 2027 — Seleção de Mestrado"
          className="w-full h-[40px] rounded-[8px] border border-borda bg-superficie px-3 text-[14px] text-ink focus:border-purple outline-none transition-[border-color]"
        />
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <label className="block text-[12px] font-bold uppercase tracking-wide text-locked">
            Tipo
          </label>
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as typeof kind)}
            className="w-full h-[38px] rounded-[8px] border border-borda bg-superficie px-2.5 text-[14px] text-ink"
          >
            <option value="edital">Edital</option>
            <option value="enunciado">Enunciado</option>
            <option value="plano_ensino">Plano de Ensino</option>
          </select>
        </div>

        <div className="space-y-1">
          <label className="block text-[12px] font-bold uppercase tracking-wide text-locked">
            Origem
          </label>
          <select
            value={origin}
            onChange={(e) => setOrigin(e.target.value as typeof origin)}
            className="w-full h-[38px] rounded-[8px] border border-borda bg-superficie px-2.5 text-[14px] text-ink"
          >
            <option value="paste">Colado</option>
            <option value="upload">Upload de PDF</option>
            <option value="url">URL</option>
          </select>
        </div>
      </div>

      {err && <p className="text-[12px] text-brand-red">{err}</p>}

      <Button type="submit" variant="secondary" disabled={busy || !title.trim()} className="w-full">
        {busy ? "Criando…" : "Registrar documento de origem"}
      </Button>
    </form>
  );
}

// ── Main panel ────────────────────────────────────────────────────────────────

export function ContractPanel({ projectId }: { projectId: string }) {
  const [details, setDetails] = useState<ContractDetail[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    listContracts(projectId)
      .then((summaries) =>
        Promise.all(summaries.map((s) => getContractDetail(projectId, s.id)))
      )
      .then((loaded) => {
        if (!cancelled) {
          setDetails(loaded);
          setLoading(false);
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setErr(e instanceof ApiError ? e.message : "Erro ao carregar Contratos.");
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, reloadCount]);

  const handleTransition = useCallback(
    async (itemId: string, state: ContractItemState, userInput?: string) => {
      await patchContractItem(itemId, state, userInput);
      setErr(null);
      setLoading(true);
      setReloadCount((n) => n + 1);
    },
    []
  );

  const handleCreated = useCallback(
    (detail: ContractDetail) => {
      setDetails((prev) => [...prev, detail]);
      setShowCreateForm(false);
    },
    []
  );

  const activeAiRule = findActiveAiRule(details);

  if (loading) {
    return (
      <p className="text-[13px] text-locked py-4 text-center">Carregando Contrato…</p>
    );
  }

  if (err) {
    return (
      <div className="space-y-2 py-2">
        <p className="text-[13px] text-brand-red">{err}</p>
        <Button type="button" variant="secondary" onClick={() => { setErr(null); setLoading(true); setReloadCount((n) => n + 1); }}>
          Tentar novamente
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4 text-[14px]">
      {/* GP4 banner: active confirmed ai_rule */}
      {activeAiRule && (
        <div
          role="status"
          className="rounded-[10px] border-2 border-orange bg-skipped-bg/60 px-3.5 py-3 space-y-1"
        >
          <p className="text-[12px] font-bold uppercase tracking-wide text-[#8C3B00]">
            Regra de IA confirmada — Gradiente restrito (GP4)
          </p>
          <p className="text-[13px] text-ink leading-snug">
            {RESTRICTION_LABELS[
              (activeAiRule.value as Record<string, unknown> | null)
                ?.restriction_level as string
            ] ?? "Restrição ativa"}
          </p>
          <p className="text-[12px] text-locked leading-snug">
            Solicitações de IA acima do teto permitido serão bloqueadas pelo servidor. Para
            alterar, rejeite o item de Regra de IA abaixo com justificativa.
          </p>
        </div>
      )}

      {/* Empty state */}
      {details.length === 0 && !showCreateForm && (
        <div className="rounded-[10px] border border-dashed border-borda px-4 py-5 text-center space-y-3">
          <p className="text-[14px] text-locked">
            Nenhum documento de origem registrado ainda.
          </p>
          <Button
            type="button"
            variant="secondary"
            onClick={() => setShowCreateForm(true)}
          >
            Registrar edital / enunciado
          </Button>
        </div>
      )}

      {/* Create form */}
      {showCreateForm && (
        <div className="rounded-[10px] border border-purple/40 bg-skipped-bg/30 px-3.5 py-3">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[13px] font-bold uppercase tracking-wide text-purple">
              Novo documento de origem
            </span>
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="text-[12px] text-locked hover:text-ink transition cursor-pointer"
            >
              Cancelar
            </button>
          </div>
          <CreateContractForm projectId={projectId} onCreate={handleCreated} />
        </div>
      )}

      {/* Contract list */}
      {details.map((detail) => (
        <ContractSection
          key={detail.contract.id}
          detail={detail}
          onTransition={handleTransition}
        />
      ))}

      {/* Add another document */}
      {details.length > 0 && !showCreateForm && (
        <button
          type="button"
          onClick={() => setShowCreateForm(true)}
          className="w-full min-h-[36px] rounded-[8px] border border-dashed border-borda text-[13px] text-locked hover:text-ink hover:border-purple/40 transition cursor-pointer"
        >
          + Registrar outro documento
        </button>
      )}
    </div>
  );
}

// ── Contract section (one source document) ───────────────────────────────────

function ContractSection({
  detail,
  onTransition,
}: {
  detail: ContractDetail;
  onTransition: (itemId: string, state: ContractItemState, userInput?: string) => Promise<void>;
}) {
  const { contract, items, gaps } = detail;
  const sdTitle = contract.source_document?.title ?? "Documento de origem";
  const sdKind = contract.source_document?.kind
    ? SOURCE_KIND_LABELS[contract.source_document.kind] ?? contract.source_document.kind
    : null;

  const confirmedCount = items.filter((i) => i.state === "confirmed").length;
  const totalItems = items.length;

  const kindOrder: ContractItemKind[] = [
    "deadline", "ai_rule", "criterion", "section", "limit", "format", "other",
  ];
  const grouped = kindOrder
    .map((kind) => ({ kind, items: items.filter((i) => i.kind === kind) }))
    .filter((g) => g.items.length > 0);

  return (
    <section className="space-y-3">
      {/* Source doc header */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          {sdKind && (
            <span className="shrink-0 rounded-[5px] border border-[var(--border-subtle)] bg-superficie px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-locked">
              {sdKind}
            </span>
          )}
          <span className="text-[13px] font-semibold text-ink truncate">{sdTitle}</span>
        </div>
        {totalItems > 0 && (
          <span className="shrink-0 text-[12px] text-locked tabular-nums">
            {confirmedCount}/{totalItems} confirmados
          </span>
        )}
      </div>

      {/* Items by kind */}
      {grouped.length === 0 && gaps.length === 0 ? (
        <p className="text-[13px] text-locked px-1 py-2">
          Nenhum item extraído ainda. Os itens aparecem aqui após a extração pelo pipeline (T8.3).
        </p>
      ) : (
        grouped.map(({ kind, items: kindItems }) => (
          <div key={kind} className="space-y-1.5">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-locked px-0.5">
              {KIND_LABELS[kind]} ({kindItems.length})
            </h3>
            <ul className="space-y-2">
              {kindItems.map((item) => (
                <ContractItemRow
                  key={item.id}
                  item={item}
                  onTransition={onTransition}
                />
              ))}
            </ul>
          </div>
        ))
      )}

      {/* Gaps */}
      {gaps.length > 0 && (
        <div className="space-y-1.5">
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-locked px-0.5">
            Lacunas ({gaps.length})
          </h3>
          <ul className="space-y-1.5">
            {gaps.map((gap) => (
              <GapRow key={gap.id} gap={gap} />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function GapRow({ gap }: { gap: ContractGap }) {
  return (
    <li className="rounded-[8px] border border-dashed border-borda px-3 py-2 text-[13px] text-locked space-y-0.5">
      {gap.expected_kind && (
        <span className="text-[11px] font-bold uppercase tracking-wide">
          {KIND_LABELS[gap.expected_kind] ?? gap.expected_kind}
        </span>
      )}
      <p>{gap.note}</p>
    </li>
  );
}
