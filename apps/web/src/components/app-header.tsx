"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import React, { useCallback, useState } from "react";
import { clearToken } from "@/lib/api";
import { Logo } from "./logo";
import { AiHealthDialog } from "./ai-health-dialog";
import { BetaFeedbackDialog } from "./beta-feedback-dialog";
import { CloseIcon } from "./ui";

export type AppHeaderProps = {
  projectId?: string;
  projectTitle?: string;
  onLeave?: () => void;
};

export function AppHeader({ projectId, projectTitle, onLeave }: AppHeaderProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLeave = useCallback(() => {
    if (onLeave) {
      onLeave();
      return;
    }
    clearToken();
    router.replace("/entrar");
  }, [onLeave, router]);

  const navItems = projectId
    ? [
        { label: "Árvore", fullLabel: "Árvore", href: `/projetos/${projectId}/arvore` },
        { label: "Mapa", fullLabel: "Mapa de conhecimento", href: `/projetos/${projectId}/mapa` },
        { label: "Referências", fullLabel: "Referências", href: `/projetos/${projectId}/referencias` },
        { label: "Editor", fullLabel: "Editor", href: `/projetos/${projectId}/editor` },
        { label: "Defesa", fullLabel: "Defesa", href: `/projetos/${projectId}/defesa` },
        { label: "Relatório", fullLabel: "Relatório", href: `/projetos/${projectId}/relatorio` },
      ]
    : [];

  return (
    <>
      <header className="sticky top-0 z-40 h-[68px] w-full border-b border-[var(--border-subtle)] bg-paper/95 backdrop-blur-sm print:hidden">
        <div className="mx-auto flex h-full w-full max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-8 lg:px-10">
          {/* Logo + breadcrumb */}
          <div className="flex items-center gap-3 min-w-0 shrink">
            <Link
              href="/projetos"
              aria-label="El Orientador — Ir para seus projetos"
              className="flex shrink-0 min-h-[44px] items-center py-2 rounded-[8px] transition-opacity duration-150 hover:opacity-85"
            >
              <Logo withSignature={false} className="w-[142px] sm:w-[172px] h-auto" />
            </Link>

            {projectId && projectTitle && (
              <>
                <span aria-hidden="true" className="hidden xl:block h-4 w-px bg-borda shrink-0" />
                <span className="hidden xl:block text-[13px] text-locked truncate max-w-[220px]">
                  {projectTitle}
                </span>
              </>
            )}
          </div>

          {/* Nav desktop — colapsa abaixo de lg (1024px) para evitar colisão em zoom 200% (720px) */}
          <nav aria-label="Navegação principal" className="flex items-center gap-1.5 text-[15px] shrink-0">
            {!projectId && (
              <div className="hidden lg:flex items-center gap-1">
                <Link
                  href="/projetos"
                  aria-current={pathname === "/projetos" ? "page" : undefined}
                  className={`flex min-h-[44px] items-center whitespace-nowrap rounded-[8px] px-3 text-[14px] font-medium transition-[background-color,color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] ${
                    pathname === "/projetos"
                      ? "bg-purple text-paper"
                      : "text-purple hover:bg-purple/10"
                  }`}
                >
                  Meus Projetos
                </Link>
                <Link
                  href="/orientador/painel"
                  aria-current={pathname?.startsWith("/orientador/painel") ? "page" : undefined}
                  className={`flex min-h-[44px] items-center whitespace-nowrap rounded-[8px] px-3 text-[14px] font-medium transition-[background-color,color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] ${
                    pathname?.startsWith("/orientador/painel")
                      ? "bg-purple text-paper"
                      : "text-purple hover:bg-purple/10"
                  }`}
                >
                  Painel de Turmas
                </Link>
                <span aria-hidden="true" className="mx-1 h-4 w-px bg-borda" />
              </div>
            )}

            {projectId && (
              <div className="hidden lg:flex items-center gap-1">
                {navItems.map((item) => {
                  const active = pathname?.startsWith(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-label={item.fullLabel}
                      aria-current={active ? "page" : undefined}
                      className={`flex min-h-[44px] items-center whitespace-nowrap rounded-[8px] px-3 text-[14px] font-medium transition-[background-color,color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] ${
                        active
                          ? "bg-purple text-paper"
                          : "text-purple hover:bg-purple/10"
                      }`}
                    >
                      <span className="xl:hidden">{item.label}</span>
                      <span className="hidden xl:inline">{item.fullLabel}</span>
                    </Link>
                  );
                })}
                <span aria-hidden="true" className="mx-1 h-4 w-px bg-borda" />
                <Link
                  href="/projetos"
                  className="flex min-h-[44px] items-center whitespace-nowrap rounded-[8px] px-2.5 text-[14px] font-medium text-locked hover:text-ink hover:bg-borda/35 transition-[background-color,color] duration-150"
                >
                  Projetos
                </Link>
                <span aria-hidden="true" className="mx-1 h-4 w-px bg-borda" />
              </div>
            )}

            <div className="hidden lg:flex items-center gap-1.5">
              <AiHealthDialog />
              <BetaFeedbackDialog projectId={projectId} />
            </div>
            <button
              type="button"
              onClick={handleLeave}
              className="hidden lg:flex min-h-[44px] items-center whitespace-nowrap px-3 text-[14px] font-medium text-purple rounded-[8px] hover:bg-purple/10 transition-[background-color,transform] duration-150 active:scale-[0.98] cursor-pointer"
            >
              Sair
            </button>

            {/* Menu compacto abaixo de lg (inclui 720px / zoom 200% e mobile 390px) */}
            <button
              type="button"
              aria-label={mobileOpen ? "Fechar menu" : "Abrir menu"}
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen((v) => !v)}
              className="lg:hidden flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[8px] text-ink hover:bg-borda/50 transition-[background-color,transform] duration-150 active:scale-[0.97] cursor-pointer"
            >
              {mobileOpen ? (
                <CloseIcon className="h-5 w-5" />
              ) : (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className="h-5 w-5" aria-hidden="true">
                  <line x1="4" y1="8" x2="20" y2="8" />
                  <line x1="4" y1="16" x2="20" y2="16" />
                </svg>
              )}
            </button>
          </nav>
        </div>
      </header>

      {/* Drawer compacto (< 1024px) */}
      {mobileOpen && (
        <div
          className="lg:hidden fixed inset-0 z-30 bg-ink/25 backdrop-blur-[1px] pt-[68px]"
          onClick={() => setMobileOpen(false)}
        >
          <nav
            aria-label="Menu de navegação"
            className="bg-paper border-b border-borda shadow-[var(--shadow-popover)] px-5 py-4 space-y-1 max-h-[calc(100vh-68px)] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {!projectId && (
              <>
                <Link
                  href="/projetos"
                  aria-current={pathname === "/projetos" ? "page" : undefined}
                  onClick={() => setMobileOpen(false)}
                  className={`flex min-h-[48px] items-center rounded-[10px] px-4 text-[15px] font-medium transition-[background-color,color] duration-150 ${
                    pathname === "/projetos" ? "bg-purple text-paper" : "text-purple hover:bg-purple/10"
                  }`}
                >
                  Meus Projetos
                </Link>
                <Link
                  href="/orientador/painel"
                  aria-current={pathname?.startsWith("/orientador/painel") ? "page" : undefined}
                  onClick={() => setMobileOpen(false)}
                  className={`flex min-h-[48px] items-center rounded-[10px] px-4 text-[15px] font-medium transition-[background-color,color] duration-150 ${
                    pathname?.startsWith("/orientador/painel") ? "bg-purple text-paper" : "text-purple hover:bg-purple/10"
                  }`}
                >
                  Painel de Turmas
                </Link>
                <div className="my-1.5 h-px bg-borda" />
              </>
            )}
            {projectId && (
              <>
                {navItems.map((item) => {
                  const active = pathname?.startsWith(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-label={item.fullLabel}
                      onClick={() => setMobileOpen(false)}
                      aria-current={active ? "page" : undefined}
                      className={`flex min-h-[48px] items-center rounded-[10px] px-4 text-[15px] font-medium transition-[background-color,color] duration-150 ${
                        active ? "bg-purple text-paper" : "text-purple hover:bg-purple/10"
                      }`}
                    >
                      {item.fullLabel}
                    </Link>
                  );
                })}
                <Link
                  href="/projetos"
                  onClick={() => setMobileOpen(false)}
                  className="flex min-h-[48px] items-center rounded-[10px] px-4 text-[15px] font-medium text-locked hover:text-ink hover:bg-borda/40 transition-[background-color,color] duration-150"
                >
                  Todos os projetos
                </Link>
                <div className="my-1.5 h-px bg-borda" />
              </>
            )}
            <div className="py-1.5 flex flex-wrap gap-2">
              <AiHealthDialog />
              <BetaFeedbackDialog projectId={projectId} />
            </div>
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                handleLeave();
              }}
              className="flex w-full min-h-[48px] items-center rounded-[10px] px-4 text-[15px] font-medium text-purple hover:bg-purple/10 transition-[background-color] duration-150 cursor-pointer"
            >
              Sair
            </button>
          </nav>
        </div>
      )}
    </>
  );
}
