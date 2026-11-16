import { CheckIcon, LockIcon } from "@/components/ui";
import type { ConceptState } from "@/lib/api";

export function DotIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="6.5" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="8" cy="8" r="2.6" fill="currentColor" />
    </svg>
  );
}

export function SearchSmIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="7" cy="7" r="4.5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M10.4 10.4L14 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export function StateIcon({ state, className }: { state: string; className?: string }) {
  if (state === "understood") return <CheckIcon className={className ?? "h-[14px] w-[14px] text-done"} />;
  if (state === "available") return <DotIcon className={className ?? "h-[14px] w-[14px]"} />;
  if (state === "locked") return <LockIcon className={className ?? "h-[14px] w-[14px] text-locked"} />;
  if (state === "skipped" || state === "needs_review") {
    return <DotIcon className={className ?? "h-[14px] w-[14px] text-purple"} />;
  }
  return null;
}

export const STATE_LABEL: Record<ConceptState, string> = {
  understood: "Compreendido",
  available: "Disponível",
  locked: "Bloqueado",
  skipped: "Pulado",
  needs_review: "Revisar",
};

export function stateLabel(state: string): string {
  return STATE_LABEL[state as ConceptState] ?? state;
}

export function cardCls(state: string): string {
  switch (state) {
    case "understood":
      return "bg-surface border border-done/60 shadow-[0_1px_3px_rgba(36,30,26,.07)]";
    case "available":
      return "bg-surface border border-[rgba(36,30,26,.22)] shadow-[0_2px_6px_rgba(36,30,26,.13)]";
    case "locked":
      return "bg-surface-muted border border-dashed border-locked/50 opacity-75";
    case "skipped":
      return "bg-surface border border-purple/30 shadow-[0_1px_3px_rgba(36,30,26,.06)]";
    case "needs_review":
      return "bg-surface border border-dotted border-purple/60 shadow-[0_1px_3px_rgba(36,30,26,.06)]";
    default:
      return "bg-surface border border-[rgba(36,30,26,.2)]";
  }
}

export function badgeCls(state: string): string {
  switch (state) {
    case "understood":
      return "border-2 border-done bg-done/10 text-done";
    case "available":
      return "border-2 border-orange/70 bg-orange/15 text-ink";
    case "locked":
      return "border-2 border-dashed border-locked/60 text-locked";
    case "skipped":
      return "border-2 border-purple/40 bg-purple/10 text-purple";
    case "needs_review":
      return "border-dotted border-2 border-purple/60 bg-purple/10 text-purple";
    default:
      return "border-2 border-locked/50 text-locked";
  }
}
