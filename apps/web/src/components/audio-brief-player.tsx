"use client";

import React, { useEffect, useRef, useState } from "react";
import { AudioBriefResponse, generateAudioBrief } from "@/lib/api";
import { AlertBanner, Button } from "@/components/ui";

type Props = {
  projectId: string;
  examinerStyle: "estrito" | "construtivo";
};

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function AudioBriefPlayer({ projectId, examinerStyle }: Props) {
  const [focus, setFocus] = useState<"geral" | "metodologia" | "tensoes">("geral");
  const [loading, setLoading] = useState(false);
  const [brief, setBrief] = useState<AudioBriefResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [activeIdx, setActiveIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState<1 | 1.25 | 1.5>(1);
  const [ttsSupported, setTtsSupported] = useState(true);
  const playingRef = useRef(false);

  useEffect(() => {
    setTtsSupported(typeof window !== "undefined" && "speechSynthesis" in window);
    return () => {
      playingRef.current = false;
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  function stopPlayback() {
    playingRef.current = false;
    setPlaying(false);
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }

  function speakTurn(idx: number, currentRate: number, turns: AudioBriefResponse["turns"]) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    if (idx < 0 || idx >= turns.length) {
      stopPlayback();
      return;
    }
    window.speechSynthesis.cancel();
    const turn = turns[idx];
    const utter = new SpeechSynthesisUtterance(`${turn.speaker_label}. ${turn.heading}. ${turn.text}`);
    utter.lang = "pt-BR";
    utter.rate = currentRate;
    utter.pitch = turn.speaker === "orientador" ? 1.02 : 0.92;
    setActiveIdx(idx);
    utter.onend = () => {
      if (!playingRef.current) return;
      if (idx + 1 < turns.length) {
        speakTurn(idx + 1, currentRate, turns);
      } else {
        stopPlayback();
      }
    };
    utter.onerror = () => {
      stopPlayback();
    };
    window.speechSynthesis.speak(utter);
  }

  function handleTogglePlay() {
    if (!brief || !ttsSupported || brief.turns.length === 0) return;
    if (playing) {
      stopPlayback();
      return;
    }
    playingRef.current = true;
    setPlaying(true);
    speakTurn(activeIdx, rate, brief.turns);
  }

  function handleStep(delta: number) {
    if (!brief) return;
    const nextIdx = Math.max(0, Math.min(brief.turns.length - 1, activeIdx + delta));
    setActiveIdx(nextIdx);
    if (playing) {
      speakTurn(nextIdx, rate, brief.turns);
    }
  }

  function handleCycleRate() {
    const nextRate: 1 | 1.25 | 1.5 = rate === 1 ? 1.25 : rate === 1.25 ? 1.5 : 1;
    setRate(nextRate);
    if (playing && brief) {
      speakTurn(activeIdx, nextRate, brief.turns);
    }
  }

  async function handleGenerate() {
    stopPlayback();
    setLoading(true);
    setError(null);
    try {
      const res = await generateAudioBrief(projectId, { focus, style: examinerStyle });
      setBrief(res);
      setActiveIdx(0);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao gerar briefing em áudio.");
    } finally {
      setLoading(false);
    }
  }

  function handleDownloadScript() {
    if (!brief) return;
    const blob = new Blob([brief.markdown_script], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `banca_4min_${brief.focus}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <section
      aria-label="Áudio Crítico Banca em 4 Minutos"
      className="sheet-elevated rounded-[16px] p-6 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="rounded border border-purple/30 bg-purple/10 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-purple">
              Banca em 4 Minutos
            </span>
            {brief && (
              <span className="text-[12px] font-mono text-locked tabular-nums">
                ~{formatDuration(brief.total_duration_sec_est)} · {brief.grounded_claims_count} evidência(s)
              </span>
            )}
          </div>
          <h2 className="font-editorial text-[19px] font-semibold text-ink">
            Áudio Crítico de Bolso (Orientador × Examinador)
          </h2>
          <p className="text-[13px] text-locked max-w-[62ch]">
            Diálogo curto de arguição ancorado apenas nas alegações verificadas, divergências e lacunas do seu projeto.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Foco do áudio crítico"
            value={focus}
            onChange={(e) => setFocus(e.target.value as typeof focus)}
            className="h-[40px] rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-input)] px-3 text-[13px] text-ink focus:border-purple outline-none"
          >
            <option value="geral">Foco: Visão geral</option>
            <option value="metodologia">Foco: Metodologia</option>
            <option value="tensoes">Foco: Tensões teóricas</option>
          </select>
          <Button type="button" variant="secondary" disabled={loading} onClick={() => void handleGenerate()}>
            {loading ? "Montando roteiro…" : brief ? "Atualizar áudio crítico" : "Gerar áudio crítico"}
          </Button>
        </div>
      </div>

      {error && <AlertBanner variant="error">{error}</AlertBanner>}

      {brief && (
        <div className="space-y-4 border-t border-[var(--border-subtle)] pt-4">
          {brief.status === "needs_evidence" && (
            <div className="rounded-[10px] border border-orange/35 bg-orange/10 px-4 py-3 text-[13px] text-[#9A4205]">
              Ainda não há alegações verificadas neste projeto — o briefing abaixo lista apenas o diagnóstico real de preparação.
            </div>
          )}

          {/* Barra de reprodução */}
          <div className="rounded-[12px] border border-[var(--border-subtle)] bg-paper px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="primary"
                disabled={!ttsSupported}
                onClick={handleTogglePlay}
              >
                {playing ? "Pausar áudio" : "Ouvir agora"}
              </Button>
              <button
                type="button"
                disabled={activeIdx <= 0}
                onClick={() => handleStep(-1)}
                className="rounded-[8px] border border-[var(--border-subtle)] bg-superficie px-2.5 py-1.5 text-[12px] font-medium text-ink disabled:opacity-40 cursor-pointer"
              >
                ← Anterior
              </button>
              <button
                type="button"
                disabled={activeIdx >= brief.turns.length - 1}
                onClick={() => handleStep(1)}
                className="rounded-[8px] border border-[var(--border-subtle)] bg-superficie px-2.5 py-1.5 text-[12px] font-medium text-ink disabled:opacity-40 cursor-pointer"
              >
                Próximo →
              </button>
              <button
                type="button"
                onClick={handleCycleRate}
                className="rounded-[8px] border border-[var(--border-subtle)] bg-superficie px-2.5 py-1.5 text-[12px] font-mono text-purple cursor-pointer"
              >
                {rate}x
              </button>
            </div>

            <div className="flex items-center gap-3">
              <span className="text-[12px] font-mono text-locked tabular-nums">
                Turno {activeIdx + 1}/{brief.turns.length}
              </span>
              <button
                type="button"
                onClick={handleDownloadScript}
                className="text-[12px] font-semibold text-purple hover:underline cursor-pointer"
              >
                ↓ Baixar roteiro (.md)
              </button>
            </div>
          </div>

          {!ttsSupported && (
            <p className="text-[12px] text-locked">
              Síntese de voz nativa indisponível neste navegador; acompanhe ou baixe o roteiro verificado abaixo.
            </p>
          )}

          {/* Lista de turnos */}
          <div className="space-y-2.5">
            {brief.turns.map((turn, idx) => {
              const isCurrent = idx === activeIdx;
              const isExaminer = turn.speaker === "examinador";
              return (
                <div
                  key={turn.turn_no}
                  onClick={() => {
                    setActiveIdx(idx);
                    if (playing) speakTurn(idx, rate, brief.turns);
                  }}
                  className={[
                    "rounded-[10px] border p-3.5 transition cursor-pointer space-y-1.5",
                    isCurrent
                      ? "border-purple bg-purple/5"
                      : "border-[var(--border-subtle)] bg-superficie hover:border-purple/35",
                  ].join(" ")}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span
                      className={[
                        "rounded px-2 py-0.5 font-bold uppercase tracking-wider",
                        isExaminer ? "bg-orange/15 text-[#9A4205]" : "bg-purple/10 text-purple",
                      ].join(" ")}
                    >
                      {turn.speaker_label}
                    </span>
                    <span className="font-mono text-locked tabular-nums">
                      Turno {turn.turn_no} · ~{turn.duration_sec_est}s
                    </span>
                  </div>
                  <p className="text-[13px] font-semibold text-ink">{turn.heading}</p>
                  <p className="text-[13px] text-ink leading-relaxed">{turn.text}</p>
                  {turn.citations.length > 0 && (
                    <div className="pt-1 border-t border-[var(--border-subtle)] space-y-1">
                      {turn.citations.map((c) => (
                        <p key={c.claim_id} className="text-[11px] text-locked">
                          <strong className="text-ink">
                            {c.author} ({c.year ?? "s.d."}, p. {c.page_no}, {c.certainty}):
                          </strong>{" "}
                          “{c.quote}”
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
