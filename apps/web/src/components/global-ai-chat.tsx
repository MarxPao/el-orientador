"use client";

import React, { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { api } from "@/lib/api";
import { CloseIcon } from "@/components/ui";

interface WebSource {
  title: string;
  url: string;
  snippet: string;
}

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  sources?: WebSource[];
}

export function GlobalAiChat() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [useWeb, setUseWeb] = useState(true);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, busy, open]);

  if (pathname === "/entrar") {
    return null;
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text || busy) return;

    const nextMessages: ChatMessage[] = [...messages, { role: "user", content: text }];
    setMessages(nextMessages);
    setInput("");
    setError(null);
    setBusy(true);

    try {
      const res = await api<{
        reply: string;
        sources: WebSource[];
        used_web: boolean;
        used_llm: boolean;
      }>("/assistant/chat", {
        method: "POST",
        body: {
          messages: nextMessages.map((m) => ({ role: m.role, content: m.content })),
          use_web: useWeb,
        },
      });
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: res.reply, sources: res.sources },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível consultar agora.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed bottom-5 right-5 z-40 print:hidden">
      {open && (
        <section
          role="dialog"
          aria-label="Pesquisa rápida com IA e Web"
          className="mb-3 flex h-[min(560px,calc(100vh-110px))] w-[min(420px,calc(100vw-24px))] flex-col overflow-hidden rounded-[18px] border border-[var(--border-subtle)] bg-paper shadow-[var(--shadow-popover)]"
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-superficie px-4 py-3">
            <div>
              <h2 className="font-editorial text-[16px] font-semibold text-ink leading-tight">
                Pesquisa rápida (IA + Web)
              </h2>
              <p className="text-[11px] text-locked">
                Consulta aberta · não substitui citações verificadas
              </p>
            </div>
            <div className="flex items-center gap-1">
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setMessages([]);
                    setError(null);
                  }}
                  className="min-h-[36px] rounded-[8px] px-2 text-[12px] font-medium text-locked hover:bg-borda/30 hover:text-ink transition cursor-pointer"
                >
                  Limpar
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Fechar pesquisa rápida"
                className="inline-flex h-9 w-9 items-center justify-center rounded-[8px] text-locked hover:bg-borda/30 hover:text-ink transition cursor-pointer"
              >
                <CloseIcon className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Messages */}
          <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto p-4">
            {messages.length === 0 && (
              <div className="panel-recessed rounded-[12px] p-3.5 text-[13px] text-locked leading-relaxed">
                Pergunte qualquer dado, conceito, estatística, norma ou dúvida geral. Com{" "}
                <strong className="text-ink">Buscar na web</strong> ativo, o assistente consulta
                fontes online em tempo real.
              </div>
            )}

            {messages.map((m, idx) => (
              <div
                key={idx}
                className={
                  m.role === "user"
                    ? "ml-8 rounded-[12px] bg-purple px-3.5 py-2.5 text-[14px] text-paper"
                    : "mr-4 rounded-[12px] border border-[var(--border-subtle)] bg-superficie px-3.5 py-2.5 text-[14px] text-ink space-y-2"
                }
              >
                <p className="whitespace-pre-wrap leading-relaxed">{m.content}</p>
                {m.sources && m.sources.length > 0 && (
                  <div className="border-t border-[var(--border-subtle)] pt-2 space-y-1">
                    <span className="block text-[11px] font-bold uppercase tracking-wider text-locked">
                      Fontes web
                    </span>
                    <ul className="space-y-1">
                      {m.sources.map((s, si) => (
                        <li key={si} className="text-[12px] truncate">
                          <a
                            href={s.url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-purple hover:underline"
                          >
                            [{si + 1}] {s.title}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ))}

            {busy && (
              <div className="mr-4 rounded-[12px] border border-[var(--border-subtle)] bg-superficie px-3.5 py-2.5 text-[13px] text-locked">
                Consultando{useWeb ? " a web e a IA" : " a IA"}…
              </div>
            )}

            {error && (
              <div className="rounded-[10px] border border-brand-red/30 bg-brand-red/10 px-3 py-2 text-[13px] text-brand-red">
                {error}
              </div>
            )}
          </div>

          {/* Composer */}
          <form
            onSubmit={handleSend}
            className="border-t border-[var(--border-subtle)] bg-superficie p-3 space-y-2"
          >
            <label className="inline-flex items-center gap-2 text-[12px] font-medium text-locked cursor-pointer select-none">
              <input
                type="checkbox"
                checked={useWeb}
                onChange={(e) => setUseWeb(e.target.checked)}
                className="h-3.5 w-3.5 accent-purple"
              />
              <span>Buscar na web</span>
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Pergunte algo ou busque um dado na web…"
                className="h-[42px] flex-1 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-input)] px-3 text-[14px] text-ink focus:border-purple outline-none"
              />
              <button
                type="submit"
                disabled={busy || !input.trim()}
                className="h-[42px] rounded-[10px] bg-purple px-3.5 text-[13px] font-bold text-paper hover:opacity-90 disabled:opacity-50 transition cursor-pointer"
              >
                Enviar
              </button>
            </div>
          </form>
        </section>
      )}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={open ? "Fechar pesquisa rápida" : "Abrir pesquisa rápida na web com IA"}
        className="ml-auto flex min-h-[44px] items-center gap-2 rounded-full bg-purple px-4 py-2.5 text-[14px] font-bold text-paper shadow-[var(--shadow-popover)] hover:opacity-95 active:scale-[0.98] transition cursor-pointer"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-4 w-4 shrink-0"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="M2 12h20" />
          <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
        </svg>
        <span>{open ? "Fechar chat" : "Pesquisa IA + Web"}</span>
      </button>
    </div>
  );
}
