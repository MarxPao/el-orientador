import React from "react";
import { AuthorshipPrism, ProgressNode } from "@/lib/api";

export type NodeStatus = ProgressNode["status"];

export function AlertIcon({ className = "h-5 w-5 shrink-0 text-purple" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
      <line x1="12" y1="9" x2="12" y2="13" />
      <line x1="12" y1="17" x2="12.01" y2="17" />
    </svg>
  );
}

export function CheckIcon({ className = "h-4 w-4 shrink-0" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

export function ArrowRightIcon({ className = "h-4 w-4 shrink-0" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <circle cx="12" cy="12" r="9" />
      <polyline points="12 8 16 12 12 16" />
      <line x1="8" y1="12" x2="16" y2="12" />
    </svg>
  );
}

export function LockIcon({ className = "h-4 w-4 shrink-0" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </svg>
  );
}

export function GapIcon({ className = "h-4 w-4 shrink-0" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="8" x2="12" y2="12" />
      <line x1="12" y1="16" x2="12.01" y2="16" />
    </svg>
  );
}

export function CloseIcon({ className = "h-5 w-5 shrink-0" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}

export function SkipIcon({ className = "h-4 w-4 shrink-0" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <polyline points="15 14 20 9 15 4" />
      <path d="M4 20v-7a4 4 0 0 1 4-4h12" />
    </svg>
  );
}

export function ClockIcon({ className = "h-4 w-4 shrink-0" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <circle cx="12" cy="12" r="9" />
      <polyline points="12 7 12 12 15 14" />
    </svg>
  );
}

/**
 * Alerta / Erro padronizado (Manual v2): nunca só cor, sem emoji e sem vermelho.
 * Usa ícone SVG (triângulo com "!") em roxo ou tinta acompanhado de texto claro.
 */
export function AlertBanner({
  children,
  variant = "error",
  className = "",
}: {
  children: React.ReactNode;
  variant?: "error" | "notice" | "gap";
  className?: string;
}) {
  if (variant === "notice") {
    return (
      <div
        role="status"
        className={`flex items-start gap-3 rounded-[10px] border border-done bg-superficie px-4 py-3 text-[15px] text-ink shadow-[0_1px_2px_rgba(36,30,26,0.04)] ${className}`}
      >
        <CheckIcon className="mt-0.5 h-5 w-5 shrink-0 text-done" />
        <div>{children}</div>
      </div>
    );
  }

  return (
    <div
      role="alert"
      className={`flex items-start gap-3 rounded-[10px] border-2 ${
        variant === "gap" ? "border-dashed border-purple" : "border-purple"
      } bg-superficie px-4 py-3 text-[15px] text-ink shadow-[0_1px_2px_rgba(36,30,26,0.04)] ${className}`}
    >
      <AlertIcon className="mt-0.5 h-5 w-5 shrink-0 text-purple" />
      <div className="leading-snug">{children}</div>
    </div>
  );
}

/**
 * Botão padronizado (Manual v2 + Design Eng):
 * - primary: roxo (#4B2A7B), texto papel (#F6EEDC), 52 px de altura, raio 10 px. UM por tela.
 * - secondary: contorno roxo, fundo superfície ou transparente, altura mínima 44 px, raio 10 px.
 */
export function Button({
  variant = "primary",
  className = "",
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary";
}) {
  const base =
    "inline-flex items-center justify-center gap-2 rounded-[10px] px-5 text-[15px] font-medium cursor-pointer transition-[transform,background-color,border-color,opacity,box-shadow] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100";
  const styles =
    variant === "primary"
      ? "h-[52px] bg-purple text-paper shadow-[0_1px_2px_rgba(36,30,26,0.12)] hover:bg-purple/92"
      : "min-h-[44px] border border-purple/70 bg-superficie text-purple hover:bg-purple/5 hover:border-purple";

  return (
    <button className={`${base} ${styles} ${className}`} {...props}>
      {children}
    </button>
  );
}

/**
 * Balão de pergunta / comentário do orientador: fundo roxo com texto papel crema, raio 12 px.
 */
export function AdvisorBubble({
  children,
  label = "Orientador",
  className = "",
}: {
  children: React.ReactNode;
  label?: string;
  className?: string;
}) {
  return (
    <div className={`rounded-[12px] bg-purple p-4 text-paper ${className}`}>
      {label && (
        <div className="mb-1 text-[13px] font-bold uppercase tracking-wider text-paper/85">
          {label}
        </div>
      )}
      <div className="text-[15px] leading-relaxed">{children}</div>
    </div>
  );
}

/**
 * Cartão de resposta / comentário do aluno: superfície branca com borda crema.
 */
export function StudentCard({
  children,
  label = "Sua resposta",
  className = "",
}: {
  children: React.ReactNode;
  label?: string;
  className?: string;
}) {
  return (
    <div className={`rounded-[12px] border border-borda bg-superficie p-4 text-ink ${className}`}>
      {label && (
        <div className="mb-1 text-[13px] font-bold uppercase tracking-wider text-locked">
          {label}
        </div>
      )}
      <div className="text-[15px] leading-relaxed">{children}</div>
    </div>
  );
}

export const STATUS_LABELS: Record<NodeStatus | "gap", string> = {
  done: "Concluído",
  available: "Disponível",
  locked: "Bloqueado",
  skipped: "Pulado",
  needs_review: "Revisar",
  gap: "Lacuna",
};

/**
 * Crachá de estado padronizado (mesmo código em árvore, contadores, relatório e mapa):
 * - concluído = oliva, com ícone e rótulo
 * - disponível = fundo laranja com texto tinta, com ícone e rótulo
 * - lacuna / needs_review = borda roxa pontilhada, com ícone e rótulo
 * - bloqueado = cinza quente
 * - pulado = roxo claro com rótulo
 */
export function StatusBadge({
  status,
  label,
  className = "",
}: {
  status: NodeStatus | "gap";
  label?: string;
  className?: string;
}) {
  const text = label ?? STATUS_LABELS[status] ?? status;

  if (status === "done") {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-[6px] bg-done px-2.5 py-0.5 text-[13px] font-medium text-paper ${className}`}
      >
        <CheckIcon className="h-3.5 w-3.5" />
        <span>{text}</span>
      </span>
    );
  }

  if (status === "available") {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-[6px] bg-orange px-2.5 py-0.5 text-[13px] font-medium text-ink ${className}`}
      >
        <ArrowRightIcon className="h-3.5 w-3.5" />
        <span>{text}</span>
      </span>
    );
  }

  if (status === "needs_review" || status === "gap") {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-[6px] border-2 border-dotted border-purple bg-superficie px-2.5 py-0.5 text-[13px] font-medium text-purple ${className}`}
      >
        <GapIcon className="h-3.5 w-3.5" />
        <span>{text}</span>
      </span>
    );
  }

  if (status === "skipped") {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-[6px] bg-skipped-bg px-2.5 py-0.5 text-[13px] font-medium text-purple ${className}`}
      >
        <SkipIcon className="h-3.5 w-3.5" />
        <span>{text}</span>
      </span>
    );
  }

  // locked
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[6px] border border-dashed border-locked/50 bg-paper px-2.5 py-0.5 text-[13px] font-medium text-locked ${className}`}
    >
      <LockIcon className="h-3.5 w-3.5" />
      <span>{text}</span>
    </span>
  );
}

/**
 * Prisma de Autoria: composição do texto segundo o REGISTRO de proveniência (o que a IA inseriu no editor,
 * o que foi colado e o que o autor declarou como seu). Não há nota estilométrica de "% IA".
 * Laranja só como preenchimento, nunca como cor de texto.
 * Nunca exibe "100% autoral" quando o registro estiver ausente (prism === null) ou vazio (0 palavras).
 */
const PRISM_SEGMENTS: {
  key: "human" | "declared_own" | "quoted" | "polished" | "ai_revised" | "ai_drafted" | "pasted";
  label: string;
  fill: string;
}[] = [
  { key: "human", label: "Autoral", fill: "#5F6E2F" },
  { key: "declared_own", label: "Colado, declarado do autor", fill: "#8A9A4B" },
  { key: "quoted", label: "Citação verificada", fill: "#7C8F9E" },
  { key: "polished", label: "Revisão leve de IA", fill: "#4B2A7B" },
  { key: "ai_revised", label: "Derivado de rascunho de IA, editado", fill: "#A5683A" },
  { key: "ai_drafted", label: "Redigido por IA", fill: "#E8761E" },
  { key: "pasted", label: "Colado de fora", fill: "#B5471F" },
];

export function AuthorshipPrismBar({
  prism,
  title = "Prisma de autoria",
  onRetry,
}: {
  prism: AuthorshipPrism | null;
  title?: string;
  onRetry?: () => void;
}) {
  if (!prism) {
    return (
      <div
        aria-label="Prisma de autoria indisponível"
        className="rounded-[12px] border border-dashed border-purple/60 bg-surface-muted p-4 space-y-2"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[13px] font-bold uppercase tracking-wider text-locked">
            {title}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-[6px] border border-dashed border-purple bg-superficie px-2.5 py-0.5 text-[13px] font-medium text-purple">
            <AlertIcon className="h-3.5 w-3.5 shrink-0 text-purple" />
            <span>Registro de autoria indisponível</span>
          </span>
        </div>
        <p className="text-[13px] leading-snug text-locked">
          Não foi possível carregar o registro de proveniência do servidor. Nenhum dado de autoria está sendo inferido.
        </p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex min-h-[44px] items-center text-[13px] font-medium text-purple underline cursor-pointer"
          >
            Tentar carregar registro novamente
          </button>
        )}
      </div>
    );
  }

  const rec = prism as unknown as Record<string, number | undefined>;
  const segs = PRISM_SEGMENTS.map((s) => ({
    ...s,
    pct: rec[`${s.key}_pct`] ?? 0,
    words: rec[`${s.key}_words`] ?? 0,
  }));
  const visible = segs.filter((s) => s.pct > 0);
  const isEmpty = prism.total_words === 0;
  const summary = segs
    .filter((s) => s.words > 0)
    .map((s) => `${s.pct}% ${s.label.toLowerCase()}`)
    .join(" · ");

  return (
    <div
      aria-label="Prisma de autoria"
      className="rounded-[12px] border border-[var(--border-subtle)] bg-superficie p-4 space-y-3 shadow-[0_1px_2px_rgba(36,30,26,0.04)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[13px] font-bold uppercase tracking-wider text-locked tabular-nums">
          {title} ({prism.total_words} palavras)
        </span>

        {isEmpty ? (
          <span className="inline-flex items-center gap-1.5 rounded-[6px] border border-dashed border-purple/60 bg-paper px-2.5 py-0.5 text-[13px] font-medium text-purple">
            <span>Indisponível (sem texto registrado)</span>
          </span>
        ) : prism.requires_disclosure ? (
          <span className="inline-flex items-center gap-1.5 rounded-[6px] bg-orange px-2.5 py-0.5 text-[13px] font-bold text-ink">
            <AlertIcon className="h-3.5 w-3.5 shrink-0 text-ink" />
            <span>Declaração de uso de IA ou de texto externo necessária</span>
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-[6px] bg-done px-2.5 py-0.5 text-[13px] font-bold text-paper">
            <CheckIcon className="h-3.5 w-3.5" />
            <span>Nenhum texto de IA ou colagem registrado</span>
          </span>
        )}
      </div>

      <div
        role="img"
        aria-label={isEmpty ? "Sem palavras registradas" : summary || "Registro sem trechos de IA"}
        className="flex h-3 w-full overflow-hidden rounded-full border border-[var(--border-subtle)] bg-paper"
      >
        {isEmpty || visible.length === 0 ? (
          <div className="h-full w-full bg-borda/60" />
        ) : (
          visible.map((s) => (
            <div
              key={s.key}
              className="h-full transition-[width] duration-300 ease-[cubic-bezier(0.23,1,0.32,1)]"
              style={{ width: `${s.pct}%`, background: s.fill }}
              title={`${s.label}: ${s.pct}% (${s.words} pal.)`}
            />
          ))
        )}
      </div>

      {!isEmpty && (
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] font-medium text-ink tabular-nums">
          {segs
            .filter((s) => s.key === "human" || s.words > 0)
            .map((s) => (
              <li key={s.key} className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: s.fill }} />
                <span>
                  <strong>{s.pct}%</strong> {s.label} ({s.words} pal.)
                </span>
              </li>
            ))}
        </ul>
      )}

      {prism.notes && prism.notes.length > 0 && (
        <ul className="space-y-1 rounded-[8px] border border-[var(--border-subtle)] bg-paper px-3 py-2 text-[13px] text-ink">
          {prism.notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      )}

      {prism.limits && prism.limits.length > 0 && (
        <p className="text-[12px] leading-snug text-locked">{prism.limits.join(" ")}</p>
      )}
    </div>
  );
}
