"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  SourceXRayResponse,
  WebBookOffer,
  WebQuoteVerifyResult,
  WebScannerStatus,
  WebSource,
  deleteWebSource,
  dismissWebOffer,
  generateSourceXRay,
  getToken,
  getWebScannerStatus,
  importWebSource,
  listWebOffers,
  listWebSources,
  verifyWebSourceQuote,
} from "@/lib/api";
import { AlertBanner, Button } from "@/components/ui";
import { SourceXRayDrawer } from "@/components/source-xray-drawer";
import { McpConnectCard } from "@/components/mcp-connect-card";

type Props = {
  projectId: string;
  onDocumentsChanged: () => void;
};

export function WebScannerPanel({ projectId, onDocumentsChanged }: Props) {
  const [status, setStatus] = useState<WebScannerStatus | null>(null);
  const [offers, setOffers] = useState<WebBookOffer[]>([]);
  const [sources, setSources] = useState<WebSource[]>([]);
  const [loading, setLoading] = useState(true);
  const [importingUrl, setImportingUrl] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);
  const [showInstallHelp, setShowInstallHelp] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Estado do verificador literal por fonte
  const [verifyTargetId, setVerifyTargetId] = useState<string | null>(null);
  const [quoteText, setQuoteText] = useState("");
  const [expectedPage, setExpectedPage] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] = useState<WebQuoteVerifyResult | null>(null);

  // Raio-X 15s da fonte web
  const [xrayData, setXrayData] = useState<SourceXRayResponse | null>(null);
  const [xrayLoading, setXrayLoading] = useState(false);
  const [xrayError, setXrayError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [st, off, ws] = await Promise.all([
        getWebScannerStatus(),
        listWebOffers(),
        listWebSources(projectId),
      ]);
      setStatus(st);
      setOffers(off.offers);
      setSources(ws.web_sources);
    } catch {
      // Falha silenciosa em polling periódico
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      void refresh();
    }, 4000);
    return () => clearInterval(timer);
  }, [refresh]);

  async function handleCopyToken() {
    const token = getToken();
    if (!token) {
      setError("Sessão expirada. Entre novamente para copiar o token.");
      return;
    }
    try {
      await navigator.clipboard.writeText(token);
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 2500);
    } catch {
      setError("Não foi possível copiar automaticamente.");
    }
  }

  async function handleImportOffer(offer: WebBookOffer) {
    setImportingUrl(offer.reader_url);
    setError(null);
    setNotice(null);
    try {
      const res = await importWebSource(projectId, {
        reader_url: offer.reader_url,
        title: offer.title,
        platform: offer.platform,
        page_count: offer.page_count ?? undefined,
        scan_pages: true,
        max_pages: 16,
      });
      setNotice(
        `Índice de "${res.web_source.title}" salvo no projeto (${res.cached_pages} página(s) em cache RAM temporário).`
      );
      await refresh();
      onDocumentsChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao importar livro web.");
    } finally {
      setImportingUrl(null);
    }
  }

  async function handleDismissOffer(readerUrl: string) {
    try {
      await dismissWebOffer(readerUrl);
      setOffers((prev) => prev.filter((o) => o.reader_url !== readerUrl));
    } catch {
      setError("Não foi possível dispensar a oferta.");
    }
  }

  async function handleDeleteSource(wsId: string) {
    if (!confirm("Remover o índice desta fonte web? Nenhuma cópia integral foi salva em disco.")) return;
    setDeletingId(wsId);
    setError(null);
    try {
      await deleteWebSource(projectId, wsId);
      setSources((prev) => prev.filter((s) => s.id !== wsId));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao remover fonte web.");
    } finally {
      setDeletingId(null);
    }
  }

  async function handleXRayWeb(wsId: string) {
    setXrayLoading(true);
    setXrayError(null);
    setXrayData(null);
    try {
      const res = await generateSourceXRay(projectId, { web_source_id: wsId });
      setXrayData(res);
    } catch (e) {
      setXrayError(e instanceof Error ? e.message : "Erro ao gerar Raio-X.");
    } finally {
      setXrayLoading(false);
    }
  }

  async function handleVerifyQuote(wsId: string, saveClaim: boolean) {
    if (!quoteText.trim()) return;
    setVerifying(true);
    setError(null);
    setVerifyResult(null);
    try {
      const parsedPage = expectedPage.trim() ? Number(expectedPage.trim()) : null;
      const res = await verifyWebSourceQuote(projectId, wsId, {
        quote: quoteText.trim(),
        expected_page: parsedPage && !Number.isNaN(parsedPage) ? parsedPage : null,
        for_ai: false,
        save_claim: saveClaim,
      });
      setVerifyResult(res);
      if (saveClaim && res.saved_claim) {
        setNotice(`Citação verificada na p. ${res.printed_page ?? "?"} e salva na árvore de alegações.`);
        onDocumentsChanged();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao verificar citação na fonte web.");
    } finally {
      setVerifying(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Barra de conexão com a extensão Chrome */}
      <div className="rounded-[14px] border border-[var(--border-subtle)] bg-superficie p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span
                className={[
                  "inline-block h-2.5 w-2.5 rounded-full",
                  status?.online ? "bg-done" : "bg-orange",
                ].join(" ")}
                aria-hidden="true"
              />
              <h2 className="text-[15px] font-semibold text-ink">
                Scanner Web &amp; Clipper no Chrome{" "}
                <span className="font-normal text-locked">
                  ({status?.online ? "Extensão conectada" : "Extensão offline"})
                </span>
              </h2>
            </div>
            <p className="text-[13px] text-locked leading-relaxed">
              Leia livros de bibliotecas universitárias (Minha Biblioteca, Pearson, Pressbooks) na sua aba já logada.
              O banco guarda apenas o sumário e hashes; o texto fica em RAM por 30 min e nunca vai para o disco.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="secondary" onClick={handleCopyToken}>
              {copiedToken ? "Token copiado" : "Copiar token para o Clipper"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setShowInstallHelp((v) => !v)}
            >
              {showInstallHelp ? "Ocultar instalação" : "Como instalar extensão"}
            </Button>
          </div>
        </div>

        {status && (
          <div className="flex flex-wrap gap-4 pt-1 text-[12px] text-locked font-mono tabular-nums">
            <span>Cache RAM: {status.cached_pages}/{status.cache_max_pages} páginas</span>
            <span>TTL: {Math.round(status.cache_ttl_sec / 60)} min</span>
            <span>Ofertas ativas: {offers.length}</span>
          </div>
        )}

        {showInstallHelp && (
          <div className="rounded-[10px] border border-[var(--border-subtle)] bg-paper px-4 py-3 text-[13px] text-ink space-y-1.5">
            <p className="font-semibold">Instalação local da extensão MV3 (Chrome):</p>
            <ol className="list-decimal pl-5 space-y-1 text-locked">
              <li>Abra <code className="font-mono text-ink">chrome://extensions</code> e ative o <strong>Modo do desenvolvedor</strong>.</li>
              <li>Clique em <strong>Carregar sem compactação</strong> e selecione a pasta <code className="font-mono text-ink">extensions/orientador-chrome</code> do repositório.</li>
              <li>Abra o livro na sua biblioteca ou artigo no Google Acadêmico e use o ícone da extensão.</li>
            </ol>
          </div>
        )}
      </div>

      {notice && (
        <div className="rounded-[10px] border border-done/30 bg-done/15 px-4 py-3 text-[13px] text-done">
          {notice}
        </div>
      )}
      {error && <AlertBanner variant="error">{error}</AlertBanner>}

      {/* Livros oferecidos pela aba do Chrome */}
      {offers.length > 0 && (
        <section className="space-y-2.5">
          <h3 className="text-[13px] font-bold uppercase tracking-wider text-locked">
            Abertos no Chrome agora ({offers.length})
          </h3>
          {offers.map((offer) => (
            <div
              key={offer.reader_url}
              className="rounded-[12px] border border-purple/30 bg-purple/5 p-4 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="min-w-0 flex-1">
                <p className="font-medium text-[15px] text-ink truncate">{offer.title}</p>
                <p className="text-[12px] text-locked truncate">
                  {offer.platform}
                  {offer.page_count ? ` · ${offer.page_count} páginas estimadas` : ""}
                  {" · "}
                  {offer.reader_url}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  type="button"
                  variant="primary"
                  disabled={importingUrl === offer.reader_url}
                  onClick={() => void handleImportOffer(offer)}
                >
                  {importingUrl === offer.reader_url ? "Lendo índice…" : "Importar índice"}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={importingUrl === offer.reader_url}
                  onClick={() => void handleDismissOffer(offer.reader_url)}
                >
                  Agora não
                </Button>
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Livros web já indexados no projeto */}
      <section className="space-y-3">
        <h3 className="text-[13px] font-bold uppercase tracking-wider text-locked">
          Livros e leitores web indexados ({sources.length})
        </h3>
        {loading ? (
          <p className="text-[13px] text-locked py-4">Carregando índices web…</p>
        ) : sources.length === 0 ? (
          <div className="rounded-[12px] border border-[var(--border-subtle)] bg-superficie p-6 text-center">
            <p className="text-[14px] text-ink font-medium">Nenhum livro web indexado neste projeto</p>
            <p className="mt-1 text-[13px] text-locked max-w-[50ch] mx-auto">
              Abra um capítulo na sua biblioteca digital pelo Chrome, clique em “Oferecer livro aberto ao Scanner” na extensão e importe apenas a estrutura de páginas.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {sources.map((ws) => {
              const parts = ws.book_map?.parts || [];
              const isExpanded = expandedId === ws.id;
              const isVerifyOpen = verifyTargetId === ws.id;
              return (
                <div
                  key={ws.id}
                  className="rounded-[12px] border border-[var(--border-subtle)] bg-superficie p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="rounded border border-purple/30 bg-purple/10 px-1.5 py-0.5 font-semibold uppercase tracking-wider text-purple">
                          {ws.platform}
                        </span>
                        <span className="font-mono text-locked">
                          {ws.page_index.length} pág. indexadas · {ws.cached_pages ?? 0} em RAM
                        </span>
                        {ws.ai_blocked && (
                          <span className="rounded border border-orange/40 bg-orange/15 px-1.5 py-0.5 font-semibold text-[#9A4205]">
                            IA bloqueada pela licença
                          </span>
                        )}
                      </div>
                      <h4 className="font-medium text-[15px] text-ink leading-snug">{ws.title}</h4>
                      {ws.ai_blocked && ws.license_excerpt && (
                        <p className="text-[12px] text-[#9A4205] bg-orange/10 border border-orange/25 rounded-[8px] px-2.5 py-1.5">
                          Cláusula detectada: “{ws.license_excerpt}”
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleXRayWeb(ws.id)}
                        className="rounded-[8px] border border-purple/30 bg-purple/5 px-3 py-1.5 text-[12px] font-medium text-purple hover:bg-purple/10 transition cursor-pointer"
                      >
                        Raio-X 15s
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setVerifyTargetId(isVerifyOpen ? null : ws.id);
                          setVerifyResult(null);
                        }}
                        className="rounded-[8px] border border-[var(--border-subtle)] bg-paper px-3 py-1.5 text-[12px] font-medium text-ink hover:border-purple transition cursor-pointer"
                      >
                        Verificar citação
                      </button>
                      {parts.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setExpandedId(isExpanded ? null : ws.id)}
                          className="rounded-[8px] border border-[var(--border-subtle)] bg-paper px-3 py-1.5 text-[12px] font-medium text-locked hover:text-ink transition cursor-pointer"
                        >
                          {isExpanded ? "Ocultar sumário" : `Sumário (${parts.length})`}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={deletingId === ws.id}
                        onClick={() => void handleDeleteSource(ws.id)}
                        className="rounded-[8px] px-2.5 py-1.5 text-[12px] font-medium text-brand-red hover:bg-brand-red/10 disabled:opacity-50 transition cursor-pointer"
                      >
                        {deletingId === ws.id ? "Removendo…" : "Remover"}
                      </button>
                    </div>
                  </div>

                  {isExpanded && parts.length > 0 && (
                    <ul className="rounded-[8px] border border-[var(--border-subtle)] bg-paper/70 px-3 py-2 space-y-1 text-[12px]">
                      {parts.map((part) => (
                        <li key={part.id} className="flex items-center justify-between gap-2 text-ink">
                          <span className="truncate">{part.title}</span>
                          {part.printed_start != null && (
                            <span className="shrink-0 font-mono text-locked">
                              p. {part.printed_start}
                              {part.printed_end && part.printed_end !== part.printed_start ? `–${part.printed_end}` : ""}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}

                  {isVerifyOpen && (
                    <div className="rounded-[10px] border border-[var(--border-subtle)] bg-paper p-3 space-y-2.5">
                      <p className="text-[12px] font-semibold text-ink">
                        Verificador determinístico de citação literal (preserva numeração impressa)
                      </p>
                      <textarea
                        value={quoteText}
                        onChange={(e) => setQuoteText(e.target.value)}
                        rows={2}
                        placeholder="Cole um trecho literal (mín. 20 caracteres) presente na página lida…"
                        className="w-full rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-input)] px-3 py-2 text-[13px] text-ink focus:border-purple outline-none"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="number"
                          min={1}
                          value={expectedPage}
                          onChange={(e) => setExpectedPage(e.target.value)}
                          placeholder="Página impressa (opcional)"
                          className="w-48 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-input)] px-3 py-1.5 text-[12px] text-ink focus:border-purple outline-none"
                        />
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={verifying || quoteText.trim().length < 20}
                          onClick={() => void handleVerifyQuote(ws.id, false)}
                        >
                          {verifying ? "Conferindo…" : "Conferir trecho"}
                        </Button>
                        <Button
                          type="button"
                          variant="primary"
                          disabled={verifying || quoteText.trim().length < 20}
                          onClick={() => void handleVerifyQuote(ws.id, true)}
                        >
                          Conferir e salvar alegação
                        </Button>
                      </div>
                      {verifyResult && (
                        <div
                          className={[
                            "rounded-[8px] px-3 py-2 text-[12px]",
                            verifyResult.found
                              ? "bg-done/15 text-done border border-done/30"
                              : "bg-brand-red/10 text-brand-red border border-brand-red/30",
                          ].join(" ")}
                        >
                          {verifyResult.found ? (
                            <>
                              <strong>Verificada ({verifyResult.method})</strong> na página impressa{" "}
                              <span className="font-mono">p. {verifyResult.printed_page}</span>.
                              {verifyResult.edition_changed && " Aviso: o hash da página difere do índice original."}
                            </>
                          ) : (
                            <span>
                              Trecho não encontrado nas páginas carregadas ({verifyResult.method}). Deixe a aba do livro aberta no Chrome para leitura sob demanda.
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <SourceXRayDrawer
          xray={xrayData}
          loading={xrayLoading}
          error={xrayError}
          onClose={() => {
            setXrayData(null);
            setXrayError(null);
          }}
        />
      </section>

      <McpConnectCard />
    </div>
  );
}
