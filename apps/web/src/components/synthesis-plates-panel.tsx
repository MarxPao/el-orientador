"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  MapNode,
  SynthesisPlate,
  SynthesisPlateKind,
  createSynthesisPlate,
  deleteSynthesisPlate,
  listSynthesisPlates,
} from "@/lib/api";
import { AlertBanner, Button } from "@/components/ui";

type Props = {
  projectId: string;
  concepts: MapNode[];
};

const KIND_LABELS: Record<SynthesisPlateKind, string> = {
  controversy_matrix: "Quadro de Tensão Teórica",
  concept_timeline: "Linha do Tempo Conceitual",
  method_pipeline: "Fluxograma Metodológico",
  evidence_gap_map: "Mapa de Estado da Arte & Lacunas",
};

function wrapText(text: string, maxChars: number, maxLines: number): string[] {
  const words = (text || "").trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (next.length > maxChars && cur) {
      lines.push(cur);
      cur = w;
      if (lines.length === maxLines - 1) break;
    } else {
      cur = next;
    }
  }
  if (cur && lines.length < maxLines) {
    lines.push(cur.length > maxChars ? cur.slice(0, maxChars - 1) + "…" : cur);
  }
  return lines;
}

function certaintyStroke(c?: string): { stroke: string; fill: string; text: string } {
  if (c === "demonstra") return { stroke: "#5F6E2F", fill: "#F1F5E8", text: "#3E4B1D" };
  if (c === "especula") return { stroke: "#C2590A", fill: "#FDF2EA", text: "#9A4205" };
  return { stroke: "#4B2A7B", fill: "#F3EFFA", text: "#4B2A7B" };
}

type CardItem = {
  claim_id?: string;
  citation?: string;
  statement?: string;
  certainty?: string;
  concept_label?: string;
  concept?: string;
  label?: string;
  step?: number;
};

function PlateSvgCanvas({ plate, index }: { plate: SynthesisPlate; index: number }) {
  const spec = plate.spec as Record<string, unknown>;
  const svgId = `plate-svg-${plate.id}`;
  const footerLines = wrapText(plate.citation_footer, 112, 2);

  return (
    <svg
      id={svgId}
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 960 540"
      className="w-full h-auto rounded-[10px] border border-[var(--border-subtle)] bg-[#FAF6EE]"
      role="img"
      aria-label={`Figura ${index + 1} — ${plate.title}`}
    >
      <rect x="0" y="0" width="960" height="540" fill="#FAF6EE" />
      <rect x="16" y="16" width="928" height="508" rx="12" fill="#FFFFFF" stroke="#E4DDD0" strokeWidth="1.5" />

      {/* Cabeçalho normativo */}
      <text x="36" y="48" fontSize="11" fontWeight="700" fill="#4B2A7B" fontFamily="system-ui, sans-serif">
        {`FIGURA ${index + 1} · ${KIND_LABELS[plate.kind].toUpperCase()} (${plate.citation_style.toUpperCase()})`}
      </text>
      <text x="36" y="72" fontSize="18" fontWeight="700" fill="#1C1917" fontFamily="Georgia, serif">
        {plate.title.slice(0, 78)}
      </text>
      <line x1="36" y1="86" x2="924" y2="86" stroke="#E4DDD0" strokeWidth="1" />

      {/* Corpo vetorial conforme o molde */}
      {plate.kind === "controversy_matrix" && (() => {
        const cols = (spec.columns as { key: string; label: string; items: CardItem[] }[] | undefined) || [];
        const left = cols[0]?.items || [];
        const right = cols[1]?.items || [];
        return (
          <g>
            <rect x="36" y="102" width="434" height="360" rx="8" fill="#FAF6EE" stroke="#E4DDD0" />
            <text x="52" y="124" fontSize="12" fontWeight="700" fill="#3E4B1D" fontFamily="system-ui, sans-serif">
              {cols[0]?.label || "Fundamentação & Apoios"}
            </text>
            {left.slice(0, 3).map((item, k) => {
              const y = 138 + k * 104;
              const tone = certaintyStroke(item.certainty);
              const lines = wrapText(item.statement || "", 54, 3);
              return (
                <g key={k}>
                  <rect x="52" y={y} width="402" height="92" rx="6" fill="#FFFFFF" stroke={tone.stroke} strokeWidth="1.2" />
                  <text x="64" y={y + 20} fontSize="11" fontWeight="700" fill={tone.text} fontFamily="system-ui, sans-serif">
                    {`${item.citation || ""} · ${(item.certainty || "sugere").toUpperCase()}`}
                  </text>
                  {lines.map((ln, li) => (
                    <text key={li} x="64" y={y + 40 + li * 16} fontSize="12" fill="#1C1917" fontFamily="system-ui, sans-serif">
                      {ln}
                    </text>
                  ))}
                </g>
              );
            })}

            <rect x="490" y="102" width="434" height="360" rx="8" fill="#FAF6EE" stroke="#E4DDD0" />
            <text x="506" y="124" fontSize="12" fontWeight="700" fill="#9A4205" fontFamily="system-ui, sans-serif">
              {cols[1]?.label || "Contrastes & Contrapontos"}
            </text>
            {right.length === 0 ? (
              <text x="506" y="160" fontSize="12" fill="#6F665D" fontFamily="system-ui, sans-serif">
                Nenhum contraponto mapeado com contraste ainda.
              </text>
            ) : (
              right.slice(0, 3).map((item, k) => {
                const y = 138 + k * 104;
                const tone = certaintyStroke(item.certainty);
                const lines = wrapText(item.statement || "", 54, 3);
                return (
                  <g key={k}>
                    <rect x="506" y={y} width="402" height="92" rx="6" fill="#FFFFFF" stroke={tone.stroke} strokeWidth="1.2" />
                    <text x="518" y={y + 20} fontSize="11" fontWeight="700" fill={tone.text} fontFamily="system-ui, sans-serif">
                      {`${item.citation || ""} · ${(item.certainty || "sugere").toUpperCase()}`}
                    </text>
                    {lines.map((ln, li) => (
                      <text key={li} x="518" y={y + 40 + li * 16} fontSize="12" fill="#1C1917" fontFamily="system-ui, sans-serif">
                        {ln}
                      </text>
                    ))}
                  </g>
                );
              })
            )}
          </g>
        );
      })()}

      {plate.kind === "concept_timeline" && (() => {
        const milestones = (spec.milestones as CardItem[] | undefined) || [];
        return (
          <g>
            <line x1="60" y1="265" x2="900" y2="265" stroke="#4B2A7B" strokeWidth="2.5" />
            {milestones.slice(0, 4).map((m, k) => {
              const x = 52 + k * 218;
              const isTop = k % 2 === 0;
              const boxY = isTop ? 112 : 292;
              const tone = certaintyStroke(m.certainty);
              const lines = wrapText(m.statement || "", 27, 4);
              return (
                <g key={k}>
                  <circle cx={x + 95} cy="265" r="7" fill="#4B2A7B" />
                  <line x1={x + 95} y1={isTop ? 242 : 265} x2={x + 95} y2={isTop ? 265 : 292} stroke="#4B2A7B" strokeWidth="1.5" />
                  <rect x={x} y={boxY} width="198" height="130" rx="8" fill="#FAF6EE" stroke={tone.stroke} strokeWidth="1.2" />
                  <text x={x + 12} y={boxY + 20} fontSize="11" fontWeight="700" fill={tone.text} fontFamily="system-ui, sans-serif">
                    {`${m.citation || ""}`.slice(0, 30)}
                  </text>
                  {lines.map((ln, li) => (
                    <text key={li} x={x + 12} y={boxY + 42 + li * 17} fontSize="11.5" fill="#1C1917" fontFamily="system-ui, sans-serif">
                      {ln}
                    </text>
                  ))}
                </g>
              );
            })}
          </g>
        );
      })()}

      {plate.kind === "method_pipeline" && (() => {
        const stages = (spec.stages as CardItem[] | undefined) || [];
        return (
          <g>
            {stages.slice(0, 4).map((st, k) => {
              const x = 44 + k * 224;
              const tone = certaintyStroke(st.certainty);
              const lines = wrapText(st.statement || "", 26, 6);
              return (
                <g key={k}>
                  <rect x={x} y="130" width="200" height="295" rx="10" fill="#FAF6EE" stroke={tone.stroke} strokeWidth="1.4" />
                  <text x={x + 14} y="156" fontSize="11" fontWeight="700" fill="#4B2A7B" fontFamily="system-ui, sans-serif">
                    {`ETAPA ${st.step ?? k + 1}`}
                  </text>
                  <text x={x + 14} y="178" fontSize="13" fontWeight="700" fill="#1C1917" fontFamily="Georgia, serif">
                    {(st.label || "").slice(0, 24)}
                  </text>
                  <text x={x + 14} y="200" fontSize="10.5" fill={tone.text} fontFamily="system-ui, sans-serif">
                    {(st.citation || "").slice(0, 28)}
                  </text>
                  {lines.map((ln, li) => (
                    <text key={li} x={x + 14} y={230 + li * 18} fontSize="11.5" fill="#1C1917" fontFamily="system-ui, sans-serif">
                      {ln}
                    </text>
                  ))}
                  {k < Math.min(stages.length, 4) - 1 && (
                    <path d={`M ${x + 202} 275 L ${x + 222} 275`} stroke="#4B2A7B" strokeWidth="2" />
                  )}
                </g>
              );
            })}
          </g>
        );
      })()}

      {plate.kind === "evidence_gap_map" && (() => {
        const covered = (spec.covered as CardItem[] | undefined) || [];
        const openGaps = (spec.open_gaps as { pair: string; note: string }[] | undefined) || [];
        return (
          <g>
            <rect x="36" y="102" width="434" height="360" rx="8" fill="#FAF6EE" stroke="#E4DDD0" />
            <text x="52" y="124" fontSize="12" fontWeight="700" fill="#3E4B1D" fontFamily="system-ui, sans-serif">
              Evidências Consolidadas ({covered.length})
            </text>
            {covered.slice(0, 3).map((c, k) => {
              const y = 138 + k * 104;
              const lines = wrapText(c.statement || "", 54, 3);
              return (
                <g key={k}>
                  <rect x="52" y={y} width="402" height="92" rx="6" fill="#FFFFFF" stroke="#5F6E2F" strokeWidth="1.2" />
                  <text x="64" y={y + 20} fontSize="11" fontWeight="700" fill="#3E4B1D" fontFamily="system-ui, sans-serif">
                    {`${c.concept || ""} · ${c.citation || ""}`.slice(0, 62)}
                  </text>
                  {lines.map((ln, li) => (
                    <text key={li} x="64" y={y + 40 + li * 16} fontSize="12" fill="#1C1917" fontFamily="system-ui, sans-serif">
                      {ln}
                    </text>
                  ))}
                </g>
              );
            })}

            <rect x="490" y="102" width="434" height="360" rx="8" fill="#FAF6EE" stroke="#E4DDD0" />
            <text x="506" y="124" fontSize="12" fontWeight="700" fill="#9A4205" fontFamily="system-ui, sans-serif">
              Lacunas &amp; Pontos de Busca ({openGaps.length})
            </text>
            {openGaps.slice(0, 3).map((g, k) => {
              const y = 138 + k * 104;
              const lines = wrapText(g.note || "", 54, 3);
              return (
                <g key={k}>
                  <rect x="506" y={y} width="402" height="92" rx="6" fill="#FFFFFF" stroke="#C2590A" strokeWidth="1.2" strokeDasharray="4 3" />
                  <text x="518" y={y + 20} fontSize="11" fontWeight="700" fill="#9A4205" fontFamily="system-ui, sans-serif">
                    {g.pair.slice(0, 58)}
                  </text>
                  {lines.map((ln, li) => (
                    <text key={li} x="518" y={y + 40 + li * 16} fontSize="12" fill="#1C1917" fontFamily="system-ui, sans-serif">
                      {ln}
                    </text>
                  ))}
                </g>
              );
            })}
          </g>
        );
      })()}

      {/* Rodapé normativo automático ABNT / APA */}
      <line x1="36" y1="476" x2="924" y2="476" stroke="#E4DDD0" strokeWidth="1" />
      {footerLines.map((ln, li) => (
        <text key={li} x="36" y={496 + li * 15} fontSize="11" fill="#6F665D" fontFamily="system-ui, sans-serif">
          {ln}
        </text>
      ))}
    </svg>
  );
}

export function SynthesisPlatesPanel({ projectId, concepts }: Props) {
  const [plates, setPlates] = useState<SynthesisPlate[]>([]);
  const [loading, setLoading] = useState(true);
  const [kind, setKind] = useState<SynthesisPlateKind>("controversy_matrix");
  const [conceptId, setConceptId] = useState("");
  const [style, setStyle] = useState<"abnt" | "apa">("abnt");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await listSynthesisPlates(projectId);
      setPlates(res.plates);
    } catch {
      // Silencioso caso ainda sem acesso
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreate() {
    setCreating(true);
    setError(null);
    try {
      const res = await createSynthesisPlate(projectId, {
        kind,
        concept_id: conceptId || undefined,
        citation_style: style,
      });
      setPlates((prev) => [res.plate, ...prev]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao gerar prancha de síntese.");
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(plateId: string) {
    try {
      await deleteSynthesisPlate(projectId, plateId);
      setPlates((prev) => prev.filter((p) => p.id !== plateId));
    } catch {
      setError("Não foi possível remover a prancha.");
    }
  }

  function handleDownloadSvg(plate: SynthesisPlate) {
    const el = document.getElementById(`plate-svg-${plate.id}`);
    if (!el) return;
    const xml = new XMLSerializer().serializeToString(el);
    const blob = new Blob([xml], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${plate.kind}_${plate.id.slice(0, 8)}.svg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function handleDownloadPng(plate: SynthesisPlate) {
    const el = document.getElementById(`plate-svg-${plate.id}`);
    if (!el) return;
    const xml = new XMLSerializer().serializeToString(el);
    const svgBlob = new Blob([xml], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = 1920;
      canvas.height = 1080;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(img, 0, 0, 1920, 1080);
        canvas.toBlob((png) => {
          if (!png) return;
          const pngUrl = URL.createObjectURL(png);
          const a = document.createElement("a");
          a.href = pngUrl;
          a.download = `${plate.kind}_${plate.id.slice(0, 8)}.png`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          URL.revokeObjectURL(pngUrl);
        }, "image/png");
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  }

  async function handleCopyLegend(plate: SynthesisPlate) {
    try {
      await navigator.clipboard.writeText(`${plate.title}\n${plate.citation_footer}`);
      setCopiedId(plate.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {}
  }

  return (
    <section
      aria-label="Pranchas de Síntese Vetoriais"
      className="sheet-elevated rounded-[16px] p-6 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
        <div>
          <span className="rounded border border-purple/30 bg-purple/10 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-purple">
            Pranchas de Síntese · IG1
          </span>
          <h2 className="mt-1 font-editorial font-semibold text-[22px] text-ink">
            Infográficos Acadêmicos SVG/PNG com Fonte Normativa
          </h2>
          <p className="mt-0.5 text-[14px] text-locked">
            Cada bloco aponta para alegações literais verificadas no projeto e gera legenda ABNT ou APA automática.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Molde da prancha"
            value={kind}
            onChange={(e) => setKind(e.target.value as SynthesisPlateKind)}
            className="h-[40px] rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-input)] px-3 text-[13px] text-ink focus:border-purple outline-none"
          >
            {Object.entries(KIND_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>

          {concepts.length > 0 && (
            <select
              aria-label="Conceito central (opcional)"
              value={conceptId}
              onChange={(e) => setConceptId(e.target.value)}
              className="h-[40px] max-w-[200px] rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-input)] px-3 text-[13px] text-ink focus:border-purple outline-none"
            >
              <option value="">Conceito automático</option>
              {concepts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          )}

          <select
            aria-label="Norma da legenda"
            value={style}
            onChange={(e) => setStyle(e.target.value as "abnt" | "apa")}
            className="h-[40px] rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-input)] px-3 text-[13px] text-ink focus:border-purple outline-none"
          >
            <option value="abnt">ABNT</option>
            <option value="apa">APA</option>
          </select>

          <Button type="button" variant="primary" disabled={creating} onClick={() => void handleCreate()}>
            {creating ? "Gerando prancha…" : "+ Gerar Prancha"}
          </Button>
        </div>
      </div>

      {error && <AlertBanner variant="error">{error}</AlertBanner>}

      {loading ? (
        <p className="text-[13px] text-locked">Carregando pranchas salvas…</p>
      ) : plates.length === 0 ? (
        <p className="text-[13px] text-locked">
          Nenhuma prancha gerada ainda. Escolha um dos 4 moldes acima para transformar suas evidências verificadas em figura citável.
        </p>
      ) : (
        <div className="space-y-6">
          {plates.map((plate, idx) => (
            <div key={plate.id} className="space-y-2.5 rounded-[12px] border border-[var(--border-subtle)] bg-paper/60 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[12px] text-locked font-mono">
                  {plate.source_claim_ids.length} evidência(s) verificada(s) vinculada(s)
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleDownloadSvg(plate)}
                    className="rounded-[8px] border border-[var(--border-subtle)] bg-superficie px-3 py-1 text-[12px] font-medium text-ink hover:border-purple cursor-pointer"
                  >
                    ↓ SVG
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadPng(plate)}
                    className="rounded-[8px] border border-[var(--border-subtle)] bg-superficie px-3 py-1 text-[12px] font-medium text-ink hover:border-purple cursor-pointer"
                  >
                    ↓ PNG 2x
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyLegend(plate)}
                    className="rounded-[8px] border border-[var(--border-subtle)] bg-superficie px-3 py-1 text-[12px] font-medium text-purple hover:border-purple cursor-pointer"
                  >
                    {copiedId === plate.id ? "Legenda copiada" : "Copiar legenda"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(plate.id)}
                    className="rounded-[8px] px-2.5 py-1 text-[12px] font-medium text-brand-red hover:bg-brand-red/10 cursor-pointer"
                  >
                    Remover
                  </button>
                </div>
              </div>
              <PlateSvgCanvas plate={plate} index={idx} />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
