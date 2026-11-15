"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";

export interface CalendarEventItem {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  layer: "deadline" | "opportunity" | "custom";
  href?: string;
  meta?: string;
}

const PINS_STORAGE_KEY = "orientador_calendar_pins_v1";

function loadCustomPins(): CalendarEventItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(PINS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveCustomPins(items: CalendarEventItem[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PINS_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

const WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const MONTHS = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

function formatDateBr(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

export function HomeCalendar({ events }: { events: CalendarEventItem[] }) {
  const today = new Date();
  const [viewYear, setViewYear] = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth());
  const [showDeadlines, setShowDeadlines] = useState(true);
  const [showOpportunities, setShowOpportunities] = useState(true);
  const [showCustom, setShowCustom] = useState(true);
  const [customPins, setCustomPins] = useState<CalendarEventItem[]>(() => loadCustomPins());
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [pinTitle, setPinTitle] = useState("");
  const [pinMeta, setPinMeta] = useState("");

  const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

  const allEvents = useMemo(() => [...events, ...customPins], [events, customPins]);

  const filteredEvents = useMemo(
    () =>
      allEvents.filter(
        (ev) =>
          (ev.layer === "deadline" && showDeadlines) ||
          (ev.layer === "opportunity" && showOpportunities) ||
          (ev.layer === "custom" && showCustom)
      ),
    [allEvents, showDeadlines, showOpportunities, showCustom]
  );

  function addCustomPin(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedDate || !pinTitle.trim()) return;
    const next: CalendarEventItem = {
      id: `pin-${Date.now()}`,
      date: selectedDate,
      title: pinTitle.trim(),
      layer: "custom",
      meta: pinMeta.trim() || undefined,
    };
    const updated = [...customPins, next];
    setCustomPins(updated);
    saveCustomPins(updated);
    setPinTitle("");
    setPinMeta("");
  }

  function removeCustomPin(id: string) {
    const updated = customPins.filter((p) => p.id !== id);
    setCustomPins(updated);
    saveCustomPins(updated);
  }

  const upcoming = useMemo(
    () =>
      [...filteredEvents]
        .filter((ev) => ev.date >= todayIso)
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(0, 5),
    [filteredEvents, todayIso]
  );

  const eventsByDay = useMemo(() => {
    const map = new Map<string, CalendarEventItem[]>();
    for (const ev of filteredEvents) {
      const key = ev.date.slice(0, 10);
      const list = map.get(key) ?? [];
      list.push(ev);
      map.set(key, list);
    }
    return map;
  }, [filteredEvents]);

  const firstDayOfMonth = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

  function prevMonth() {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  }

  function nextMonth() {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  }

  return (
    <section aria-label="Esta semana e calendário" className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Esta semana: próximos prazos */}
      <div className="sheet-elevated lg:col-span-5 rounded-[16px] p-6 flex flex-col justify-between gap-4">
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-editorial text-[20px] font-semibold text-ink">
              Esta semana & próximos prazos
            </h2>
            <span className="rounded-full bg-[var(--surface-muted)] border border-[var(--border-subtle)] px-2.5 py-0.5 text-[12px] font-semibold tabular-nums text-locked">
              {upcoming.length}
            </span>
          </div>
          <p className="text-[13px] text-locked">
            Prazos dos seus projetos e oportunidades que você escolheu acompanhar.
          </p>

          {upcoming.length === 0 ? (
            <div className="panel-recessed rounded-[12px] p-4 text-[13px] text-locked">
              Nenhum prazo futuro cadastrado. Defina um prazo ao criar um projeto ou salve uma
              oportunidade abaixo.
            </div>
          ) : (
            <ul className="space-y-2">
              {upcoming.map((ev) => (
                <li
                  key={ev.id}
                  className="flex items-center justify-between gap-3 rounded-[10px] border border-[var(--border-subtle)] bg-paper/60 px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          ev.layer === "deadline"
                            ? "bg-purple"
                            : ev.layer === "opportunity"
                            ? "bg-orange"
                            : "bg-emerald-600"
                        }`}
                      />
                      {ev.href ? (
                        <Link
                          href={ev.href}
                          className="truncate text-[14px] font-semibold text-ink hover:text-purple transition"
                        >
                          {ev.title}
                        </Link>
                      ) : (
                        <span className="truncate text-[14px] font-semibold text-ink">
                          {ev.title}
                        </span>
                      )}
                    </div>
                    {ev.meta && (
                      <p className="mt-0.5 pl-4 text-[12px] text-locked truncate">{ev.meta}</p>
                    )}
                  </div>
                  <span className="shrink-0 text-[12px] font-bold tabular-nums text-locked">
                    {formatDateBr(ev.date)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-4 border-t border-[var(--border-subtle)] pt-3 text-[12px] text-locked">
          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showDeadlines}
              onChange={(e) => setShowDeadlines(e.target.checked)}
              className="h-3.5 w-3.5 accent-purple"
            />
            <span className="h-2 w-2 rounded-full bg-purple" />
            <span>Prazos de projetos</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showOpportunities}
              onChange={(e) => setShowOpportunities(e.target.checked)}
              className="h-3.5 w-3.5 accent-purple"
            />
            <span className="h-2 w-2 rounded-full bg-orange" />
            <span>Oportunidades salvas</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showCustom}
              onChange={(e) => setShowCustom(e.target.checked)}
              className="h-3.5 w-3.5 accent-purple"
            />
            <span className="h-2 w-2 rounded-full bg-emerald-600" />
            <span>Compromissos fixados</span>
          </label>
        </div>
      </div>

      {/* Calendário mensal */}
      <div className="sheet-elevated lg:col-span-7 rounded-[16px] p-6">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="font-editorial text-[20px] font-semibold text-ink tabular-nums">
            {MONTHS[viewMonth]} {viewYear}
          </h2>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={prevMonth}
              aria-label="Mês anterior"
              className="inline-flex h-9 w-9 items-center justify-center rounded-[8px] border border-[var(--border-subtle)] bg-paper text-ink hover:border-purple transition cursor-pointer"
            >
              ‹
            </button>
            <button
              type="button"
              onClick={() => {
                const now = new Date();
                setViewYear(now.getFullYear());
                setViewMonth(now.getMonth());
              }}
              className="min-h-[36px] rounded-[8px] border border-[var(--border-subtle)] bg-paper px-3 text-[12px] font-semibold text-ink hover:border-purple transition cursor-pointer"
            >
              Hoje
            </button>
            <button
              type="button"
              onClick={nextMonth}
              aria-label="Próximo mês"
              className="inline-flex h-9 w-9 items-center justify-center rounded-[8px] border border-[var(--border-subtle)] bg-paper text-ink hover:border-purple transition cursor-pointer"
            >
              ›
            </button>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold uppercase tracking-wider text-locked mb-1.5">
          {WEEKDAYS.map((w) => (
            <div key={w} className="py-1">
              {w}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1">
          {Array.from({ length: firstDayOfMonth }).map((_, idx) => (
            <div key={`empty-${idx}`} className="h-12 rounded-[8px]" />
          ))}

          {Array.from({ length: daysInMonth }).map((_, idx) => {
            const day = idx + 1;
            const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
            const dayEvents = eventsByDay.get(iso) ?? [];
            const isToday = iso === todayIso;
            const isSelected = iso === selectedDate;
            const hasEvents = dayEvents.length > 0;

            return (
              <button
                key={iso}
                type="button"
                onClick={() => setSelectedDate(isSelected ? null : iso)}
                title={
                  hasEvents
                    ? dayEvents.map((e) => e.title).join(" · ")
                    : "Clique para adicionar compromisso"
                }
                className={`h-12 rounded-[8px] border p-1.5 flex flex-col justify-between text-left transition cursor-pointer ${
                  isSelected
                    ? "border-purple ring-2 ring-purple/25 bg-skipped-bg/60"
                    : isToday
                    ? "border-purple bg-skipped-bg/50 font-bold"
                    : hasEvents
                    ? "border-[var(--border-strong)] bg-paper/70 hover:border-purple/50"
                    : "border-[var(--border-subtle)] bg-paper/25 hover:border-[var(--border-strong)]"
                }`}
              >
                <div className="flex items-center justify-between w-full">
                  <span className="text-[12px] tabular-nums text-ink leading-none">{day}</span>
                  {hasEvents && (
                    <svg
                      aria-label="Dia com compromisso"
                      viewBox="0 0 16 16"
                      className="h-3 w-3 shrink-0 text-purple"
                      fill="currentColor"
                    >
                      <path d="M9.828.722a.5.5 0 0 1 .354.146l4.95 4.95a.5.5 0 0 1 0 .707c-.48.48-1.072.588-1.503.588-.177 0-.335-.018-.46-.039l-3.134 3.134a5.927 5.927 0 0 1 .16 1.013c.046.702-.032 1.687-.72 2.375a.5.5 0 0 1-.707 0l-2.829-2.828-3.182 3.182c-.195.195-1.219.902-1.414.707-.195-.195.512-1.22.707-1.414l3.182-3.182-2.828-2.829a.5.5 0 0 1 0-.707c.688-.688 1.673-.767 2.375-.72a5.922 5.922 0 0 1 1.013.16l3.134-3.133a2.772 2.772 0 0 1-.04-.461c0-.43.108-1.022.589-1.503a.5.5 0 0 1 .353-.146z" />
                    </svg>
                  )}
                </div>
                {hasEvents && (
                  <div className="flex items-center gap-1">
                    {dayEvents.slice(0, 3).map((ev) => (
                      <span
                        key={ev.id}
                        className={`h-1.5 w-1.5 rounded-full ${
                          ev.layer === "deadline"
                            ? "bg-purple"
                            : ev.layer === "opportunity"
                            ? "bg-orange"
                            : "bg-emerald-600"
                        }`}
                      />
                    ))}
                  </div>
                )}
              </button>
            );
          })}
        </div>

        {selectedDate && (
          <div className="mt-4 rounded-[12px] border border-[var(--border-strong)] bg-paper/80 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[13px] font-semibold text-ink">
                Compromissos em {formatDateBr(selectedDate)}
              </p>
              <button
                type="button"
                onClick={() => setSelectedDate(null)}
                className="text-[12px] text-locked hover:text-ink cursor-pointer"
              >
                Fechar
              </button>
            </div>

            {(eventsByDay.get(selectedDate) ?? []).length > 0 && (
              <ul className="space-y-1.5">
                {(eventsByDay.get(selectedDate) ?? []).map((ev) => (
                  <li
                    key={ev.id}
                    className="flex items-center justify-between gap-2 rounded-[8px] border border-[var(--border-subtle)] bg-superficie px-2.5 py-1.5 text-[12px]"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold text-ink">{ev.title}</span>
                      {ev.meta && <span className="ml-1.5 text-locked">· {ev.meta}</span>}
                    </div>
                    {ev.layer === "custom" && (
                      <button
                        type="button"
                        onClick={() => removeCustomPin(ev.id)}
                        className="shrink-0 text-[11px] font-semibold text-red-600 hover:underline cursor-pointer"
                      >
                        Remover
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}

            <form onSubmit={addCustomPin} className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={pinTitle}
                onChange={(e) => setPinTitle(e.target.value)}
                placeholder="Novo compromisso (ex.: Reunião com orientador)"
                className="flex-1 h-9 rounded-[8px] border border-[var(--border-strong)] bg-superficie px-3 text-[13px] text-ink outline-none focus:border-purple"
              />
              <input
                type="text"
                value={pinMeta}
                onChange={(e) => setPinMeta(e.target.value)}
                placeholder="Horário/local (opcional)"
                className="sm:w-40 h-9 rounded-[8px] border border-[var(--border-strong)] bg-superficie px-3 text-[13px] text-ink outline-none focus:border-purple"
              />
              <button
                type="submit"
                className="h-9 rounded-[8px] bg-purple px-3.5 text-[12px] font-semibold text-paper hover:opacity-90 transition cursor-pointer"
              >
                Fixar pin
              </button>
            </form>
          </div>
        )}
      </div>
    </section>
  );
}
