"use client";

import React, { useEffect, useState } from "react";
import { McpServerInfo, McpToolInfo, callMcpRpc, getMcpInfo, getToken } from "@/lib/api";
import { AlertBanner, Button } from "@/components/ui";

export function McpConnectCard() {
  const [info, setInfo] = useState<McpServerInfo | null>(null);
  const [clientKind, setClientKind] = useState<"stdio" | "http">("stdio");
  const [includeToken, setIncludeToken] = useState(false);
  const [copied, setCopied] = useState(false);
  const [testing, setTesting] = useState(false);
  const [tools, setTools] = useState<McpToolInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getMcpInfo()
      .then(setInfo)
      .catch(() => {});
  }, []);

  const token = includeToken ? getToken() || "<COLE_SEU_TOKEN_JWT_AQUI>" : "<COLE_SEU_TOKEN_JWT_AQUI>";

  const stdioConfig = JSON.stringify(
    {
      mcpServers: {
        "el-orientador": {
          command: "C:\\Users\\rafae\\.gemini\\antigravity\\scratch\\el-orientador\\.venv\\Scripts\\python.exe",
          args: ["-m", "app.mcp_stdio"],
          cwd: "C:\\Users\\rafae\\.gemini\\antigravity\\scratch\\el-orientador\\services\\pipeline",
          env: {
            PYTHONPATH: "C:\\Users\\rafae\\.gemini\\antigravity\\scratch\\el-orientador\\services\\pipeline",
            ORIENTADOR_API_URL: "http://127.0.0.1:8000",
            ORIENTADOR_TOKEN: token,
          },
        },
      },
    },
    null,
    2
  );

  const httpConfig = JSON.stringify(
    {
      mcpServers: {
        "el-orientador": {
          url: "http://localhost:3000/api/mcp",
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      },
    },
    null,
    2
  );

  const activeConfig = clientKind === "stdio" ? stdioConfig : httpConfig;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(activeConfig);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Não foi possível copiar a configuração.");
    }
  }

  async function handleTestHandshake() {
    setTesting(true);
    setError(null);
    try {
      const res = await callMcpRpc<{ tools: McpToolInfo[] }>("tools/list");
      if (res.error) {
        setError(res.error.message);
        return;
      }
      setTools(res.result?.tools || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao testar endpoint MCP.");
    } finally {
      setTesting(false);
    }
  }

  return (
    <section
      aria-label="Servidor MCP Local el-orientador-mcp"
      className="rounded-[14px] border border-[var(--border-subtle)] bg-superficie p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-block h-2.5 w-2.5 rounded-full ${info?.online ? "bg-done" : "bg-orange"}`}
              aria-hidden="true"
            />
            <h2 className="text-[15px] font-semibold text-ink">
              Servidor MCP Local (<code className="font-mono text-purple">el-orientador-mcp</code>)
            </h2>
            {info && (
              <span className="rounded border border-[var(--border-subtle)] bg-paper px-2 py-0.5 text-[11px] font-mono text-locked">
                MCP {info.protocol_version} · {info.tools_count} ferramentas
              </span>
            )}
          </div>
          <p className="text-[13px] text-locked leading-relaxed max-w-[68ch]">
            Conecte Claude Desktop, Cursor, Windsurf ou Antigravity aos seus fichamentos verificados, Contrato do edital e buscas abertas mantendo as travas determinísticas por código.
          </p>
        </div>

        <Button type="button" variant="secondary" disabled={testing} onClick={() => void handleTestHandshake()}>
          {testing ? "Testando MCP…" : "Testar conexão MCP"}
        </Button>
      </div>

      {info && (
        <ul className="grid gap-1.5 sm:grid-cols-2 text-[12px] text-locked">
          {info.guardrails.map((g, i) => (
            <li key={i} className="rounded-[8px] border border-[var(--border-subtle)] bg-paper px-3 py-1.5">
              {g}
            </li>
          ))}
        </ul>
      )}

      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 rounded-[10px] border border-[var(--border-subtle)] bg-paper p-1 text-[12px]">
            <button
              type="button"
              onClick={() => setClientKind("stdio")}
              className={`rounded-[7px] px-3 py-1 font-medium cursor-pointer transition ${
                clientKind === "stdio" ? "bg-purple text-paper" : "text-locked hover:text-ink"
              }`}
            >
              Claude Desktop / Antigravity (stdio)
            </button>
            <button
              type="button"
              onClick={() => setClientKind("http")}
              className={`rounded-[7px] px-3 py-1 font-medium cursor-pointer transition ${
                clientKind === "http" ? "bg-purple text-paper" : "text-locked hover:text-ink"
              }`}
            >
              Cursor (HTTP /api/mcp)
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5 text-[12px] text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={includeToken}
                onChange={(e) => setIncludeToken(e.target.checked)}
                className="rounded border-[var(--border-subtle)]"
              />
              <span>Incluir meu token atual</span>
            </label>
            <Button type="button" variant="secondary" onClick={() => void handleCopy()}>
              {copied ? "Configuração copiada" : "Copiar JSON"}
            </Button>
          </div>
        </div>

        <pre className="overflow-x-auto rounded-[10px] border border-[var(--border-subtle)] bg-paper p-3 text-[12px] font-mono text-ink leading-relaxed">
          {activeConfig}
        </pre>
      </div>

      {error && <AlertBanner variant="error">{error}</AlertBanner>}

      {tools && (
        <div className="rounded-[10px] border border-done/30 bg-done/10 p-3 space-y-2">
          <p className="text-[12px] font-semibold text-done">
            Handshake MCP autenticado: {tools.length} ferramenta(s) disponível(is) para este projeto.
          </p>
          <div className="flex flex-wrap gap-1.5">
            {tools.map((t) => (
              <span
                key={t.name}
                title={t.description}
                className="rounded border border-done/30 bg-paper px-2 py-0.5 text-[11px] font-mono text-ink"
              >
                {t.name}
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
