"use client";

import { useState } from "react";
import { CATEGORY_BY_ID, CATEGORY_KEYS, CATEGORY_LIST } from "@/lib/categories";
import type {
  AgencyAnalyticsRow,
  CategoryAnalyticsRow,
  DailyPulsePoint,
} from "@/lib/analyticsTypes";

export function formatDurationHours(hours: number | null): string {
  if (hours === null || !Number.isFinite(hours)) return "—";
  if (hours < 1) {
    return `${Math.max(1, Math.round(hours * 60))}m`;
  }
  if (hours < 48) {
    return `${hours.toFixed(1)}h`;
  }
  return `${(hours / 24).toFixed(1)}d`;
}

function formatShortIsoDate(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

interface DailyTrendChartProps {
  daily: DailyPulsePoint[];
}

export function DailyTrendChart({ daily }: DailyTrendChartProps) {
  const [mode, setMode] = useState<"status" | "category">("status");
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (daily.length === 0) return null;

  const maxTotal = Math.max(1, ...daily.map((d) => d.total));
  const activePoint = hoverIdx !== null ? daily[hoverIdx] : daily[daily.length - 1];
  const chartHeight = 200;
  const chartWidth = 760;
  const padTop = 10;
  const padBottom = 26;
  const plotHeight = chartHeight - padTop - padBottom;
  const slotWidth = chartWidth / daily.length;
  const barWidth = Math.max(6, Math.min(26, slotWidth * 0.72));

  return (
    <section
      aria-labelledby="daily-trend-heading"
      className="solid-surface rounded-2xl p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="daily-trend-heading" className="font-display text-base font-bold">
            Daily Service Request Volume
          </h2>
          <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
            {activePoint ? (
              <>
                <strong style={{ color: "var(--text-primary)" }}>
                  {formatShortIsoDate(activePoint.date)}
                </strong>
                {" · "}
                <span className="font-mono-code font-semibold" style={{ color: "var(--text-primary)" }}>
                  {activePoint.total.toLocaleString()}
                </span>{" "}
                reports ({activePoint.closed.toLocaleString()} closed,{" "}
                {activePoint.open.toLocaleString()} open)
              </>
            ) : (
              "Hover or focus a day to inspect volume breakdown"
            )}
          </p>
        </div>

        <div
          className="inline-flex rounded-xl p-1 text-xs font-medium"
          style={{ backgroundColor: "var(--surface-subtle)" }}
          role="group"
          aria-label="Daily chart stacking mode"
        >
          <button
            type="button"
            aria-pressed={mode === "status"}
            onClick={() => setMode("status")}
            className={`rounded-lg px-2.5 py-1 transition ${
              mode === "status"
                ? "bg-slate-900 text-white shadow-sm dark:bg-slate-100 dark:text-slate-950"
                : "hover:opacity-80"
            }`}
          >
            Open vs Closed
          </button>
          <button
            type="button"
            aria-pressed={mode === "category"}
            onClick={() => setMode("category")}
            className={`rounded-lg px-2.5 py-1 transition ${
              mode === "category"
                ? "bg-slate-900 text-white shadow-sm dark:bg-slate-100 dark:text-slate-950"
                : "hover:opacity-80"
            }`}
          >
            By Category
          </button>
        </div>
      </div>

      {/* Responsive Accessible SVG Chart */}
      <figure className="mt-4">
        <svg
          viewBox={`0 0 ${chartWidth} ${chartHeight}`}
          className="h-52 w-full overflow-visible"
          role="img"
          aria-label={`Daily SF 311 request volume across ${daily.length} days, peaking at ${maxTotal.toLocaleString()} reports`}
          onMouseLeave={() => setHoverIdx(null)}
        >
          {/* Subtle horizontal gridlines */}
          {[0.25, 0.5, 0.75, 1].map((frac) => {
            const y = padTop + plotHeight * (1 - frac);
            return (
              <g key={frac}>
                <line
                  x1={0}
                  x2={chartWidth}
                  y1={y}
                  y2={y}
                  stroke="currentColor"
                  strokeOpacity={0.09}
                  strokeDasharray="3 4"
                />
                <text
                  x={2}
                  y={y - 3}
                  fontSize="10"
                  fill="currentColor"
                  opacity={0.45}
                  className="font-mono-code"
                >
                  {Math.round(maxTotal * frac).toLocaleString()}
                </text>
              </g>
            );
          })}

          {/* Stacked bars */}
          {daily.map((point, idx) => {
            const x = idx * slotWidth + (slotWidth - barWidth) / 2;
            const isActive = hoverIdx === idx;
            const totalH = (point.total / maxTotal) * plotHeight;
            const step = Math.ceil(daily.length / 6);
            const showLabel =
              idx === 0 ||
              idx === daily.length - 1 ||
              (daily.length <= 10
                ? true
                : idx % step === 0 && daily.length - 1 - idx >= Math.max(2, Math.floor(step / 2)));

            let segments: { y: number; h: number; color: string }[] = [];
            if (mode === "status") {
              const closedH = (point.closed / maxTotal) * plotHeight;
              const openH = Math.max(0, totalH - closedH);
              segments = [
                { y: padTop + plotHeight - closedH, h: closedH, color: "#0d9488" },
                { y: padTop + plotHeight - closedH - openH, h: openH, color: "#f97316" },
              ];
            } else {
              let cursorY = padTop + plotHeight;
              segments = CATEGORY_KEYS.map((catId, catIdx) => {
                const count = point.byCat[catIdx] ?? 0;
                const segH = (count / maxTotal) * plotHeight;
                cursorY -= segH;
                return { y: cursorY, h: segH, color: CATEGORY_BY_ID[catId].color };
              });
            }

            return (
              <g
                key={point.date}
                onMouseEnter={() => setHoverIdx(idx)}
                className="cursor-pointer"
              >
                <rect
                  x={idx * slotWidth}
                  y={padTop}
                  width={slotWidth}
                  height={plotHeight}
                  fill="currentColor"
                  fillOpacity={isActive ? 0.06 : 0}
                  rx={4}
                />
                {segments.map((seg, sIdx) =>
                  seg.h > 0.2 ? (
                    <rect
                      key={sIdx}
                      x={x}
                      y={seg.y}
                      width={barWidth}
                      height={seg.h}
                      fill={seg.color}
                      fillOpacity={hoverIdx === null || isActive ? 0.92 : 0.45}
                      rx={sIdx === segments.length - 1 ? 2.5 : 0}
                    />
                  ) : null,
                )}
                {showLabel ? (
                  <text
                    x={idx * slotWidth + slotWidth / 2}
                    y={chartHeight - 6}
                    textAnchor="middle"
                    fontSize="10"
                    fill="currentColor"
                    opacity={isActive ? 0.95 : 0.55}
                    className="font-mono-code"
                  >
                    {formatShortIsoDate(point.date)}
                  </text>
                ) : null}
              </g>
            );
          })}
        </svg>

        {/* Legend */}
        <figcaption className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px]" style={{ color: "var(--text-secondary)" }}>
          {mode === "status" ? (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-teal-600" aria-hidden="true" />
                Closed / Resolved
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-orange-500" aria-hidden="true" />
                Still Open
              </span>
            </>
          ) : (
            CATEGORY_LIST.map((cat) => (
              <span key={cat.id} className="inline-flex items-center gap-1.5">
                <span
                  className="h-2.5 w-2.5 rounded-sm"
                  style={{ backgroundColor: cat.color }}
                  aria-hidden="true"
                />
                {cat.shortLabel}
              </span>
            ))
          )}
        </figcaption>
      </figure>
    </section>
  );
}

const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const HOUR_LABELS = ["12a", "3a", "6a", "9a", "12p", "3p", "6p", "9p"];

function formatHourAmPm(hour: number): string {
  if (hour === 0) return "12:00 AM";
  if (hour < 12) return `${hour}:00 AM`;
  if (hour === 12) return "12:00 PM";
  return `${hour - 12}:00 PM`;
}

interface RhythmHeatmapProps {
  matrix: number[][];
}

export function RhythmHeatmap({ matrix }: RhythmHeatmapProps) {
  const [hovered, setHovered] = useState<{ day: number; hour: number; count: number } | null>(null);

  let maxCell = 1;
  let peak = { day: 0, hour: 9, count: 0 };
  for (let d = 0; d < matrix.length; d++) {
    for (let h = 0; h < (matrix[d]?.length ?? 0); h++) {
      const val = matrix[d][h] ?? 0;
      if (val > maxCell) maxCell = val;
      if (val > peak.count) peak = { day: d, hour: h, count: val };
    }
  }

  const display = hovered ?? peak;

  return (
    <section
      aria-labelledby="rhythm-heatmap-heading"
      className="solid-surface rounded-2xl p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="rhythm-heatmap-heading" className="font-display text-base font-bold">
            When San Francisco Calls 311
          </h2>
          <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
            {hovered ? "Selected slot: " : "Peak hour: "}
            <strong style={{ color: "var(--text-primary)" }}>
              {DAY_LABELS[display.day]} at {formatHourAmPm(display.hour)} PT
            </strong>{" "}
            (<span className="font-mono-code font-semibold">{display.count.toLocaleString()}</span>{" "}
            reports)
          </p>
        </div>
        <div className="flex items-center gap-1 text-[10px]" style={{ color: "var(--text-secondary)" }}>
          <span>Quiet</span>
          {[0.12, 0.32, 0.56, 0.8, 1].map((alpha) => (
            <span
              key={alpha}
              className="h-3 w-3 rounded-[3px]"
              style={{ backgroundColor: `rgba(234, 88, 12, ${alpha})` }}
              aria-hidden="true"
            />
          ))}
          <span>Busy</span>
        </div>
      </div>

      <div className="mt-4 overflow-x-auto pb-1">
        <div className="min-w-[28rem]">
          {/* Hour axis */}
          <div className="mb-1.5 grid grid-cols-[2.5rem_repeat(24,minmax(0,1fr))] gap-1 text-[10px]" style={{ color: "var(--text-secondary)" }}>
            <span />
            {Array.from({ length: 24 }, (_, hour) => (
              <span key={hour} className="font-mono-code text-center">
                {hour % 3 === 0 ? HOUR_LABELS[hour / 3] : ""}
              </span>
            ))}
          </div>

          {/* 7 day rows */}
          <div className="space-y-1">
            {DAY_LABELS.map((dayName, dIdx) => (
              <div
                key={dayName}
                className="grid grid-cols-[2.5rem_repeat(24,minmax(0,1fr))] items-center gap-1"
              >
                <span className="text-[11px] font-medium" style={{ color: "var(--text-secondary)" }}>
                  {dayName}
                </span>
                {Array.from({ length: 24 }, (_, hour) => {
                  const val = matrix[dIdx]?.[hour] ?? 0;
                  const ratio = val / maxCell;
                  const opacity = val === 0 ? 0.06 : 0.14 + ratio * 0.86;
                  return (
                    <button
                      key={hour}
                      type="button"
                      onMouseEnter={() => setHovered({ day: dIdx, hour, count: val })}
                      onFocus={() => setHovered({ day: dIdx, hour, count: val })}
                      aria-label={`${dayName} ${formatHourAmPm(hour)} Pacific: ${val} reports`}
                      className="h-5 w-full rounded-[4px] transition hover:ring-2 hover:ring-slate-900 dark:hover:ring-white"
                      style={{
                        backgroundColor:
                          val === 0
                            ? "var(--surface-subtle)"
                            : `rgba(234, 88, 12, ${opacity.toFixed(2)})`,
                      }}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

interface CategorySlaPanelProps {
  categories: CategoryAnalyticsRow[];
}

export function CategorySlaPanel({ categories }: CategorySlaPanelProps) {
  const maxTotal = Math.max(1, ...categories.map((c) => c.total));

  return (
    <section
      aria-labelledby="category-sla-heading"
      className="solid-surface rounded-2xl p-5"
    >
      <h2 id="category-sla-heading" className="font-display text-base font-bold">
        Category Volume &amp; Resolution Speed
      </h2>
      <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
        Median time from submission to closure across closed cases
      </p>

      <ul className="mt-4 space-y-3.5" role="list">
        {[...categories]
          .sort((a, b) => b.total - a.total)
          .map((row) => {
            const meta = CATEGORY_BY_ID[row.id];
            const widthPct = Math.max(3, Math.round((row.total / maxTotal) * 100));
            return (
              <li key={row.id} className="text-xs">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="inline-flex items-center gap-2 font-semibold">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: meta.color }}
                      aria-hidden="true"
                    />
                    {meta.label}
                  </span>
                  <span className="font-mono-code text-[11px]" style={{ color: "var(--text-secondary)" }}>
                    <strong style={{ color: "var(--text-primary)" }}>
                      {row.total.toLocaleString()}
                    </strong>{" "}
                    · {row.resolutionRatePct}% closed · median{" "}
                    <strong style={{ color: "var(--text-primary)" }}>
                      {formatDurationHours(row.medianCloseHours)}
                    </strong>
                  </span>
                </div>
                <div
                  className="mt-1.5 h-2 w-full overflow-hidden rounded-full"
                  style={{ backgroundColor: "var(--surface-subtle)" }}
                >
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${widthPct}%`, backgroundColor: meta.color }}
                  />
                </div>
              </li>
            );
          })}
      </ul>
    </section>
  );
}

interface AgencyLeaderboardProps {
  agencies: AgencyAnalyticsRow[];
}

export function AgencyLeaderboard({ agencies }: AgencyLeaderboardProps) {
  const maxTotal = Math.max(1, ...agencies.map((a) => a.total));

  return (
    <section
      aria-labelledby="agency-sla-heading"
      className="solid-surface rounded-2xl p-5"
    >
      <h2 id="agency-sla-heading" className="font-display text-base font-bold">
        City Agency Workload &amp; Turnaround
      </h2>
      <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
        Top responsible San Francisco departments by volume and median resolution time
      </p>

      <ul className="mt-4 space-y-3" role="list">
        {agencies.slice(0, 7).map((ag) => {
          const widthPct = Math.max(3, Math.round((ag.total / maxTotal) * 100));
          return (
            <li key={ag.code} className="text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2">
                  <span className="rounded-md bg-slate-900 px-1.5 py-0.5 font-mono-code text-[10px] font-semibold text-white dark:bg-slate-100 dark:text-slate-950">
                    {ag.code}
                  </span>
                  <span className="font-medium">{ag.name}</span>
                </span>
                <span className="font-mono-code text-[11px]" style={{ color: "var(--text-secondary)" }}>
                  <strong style={{ color: "var(--text-primary)" }}>
                    {ag.total.toLocaleString()}
                  </strong>{" "}
                  · {ag.resolutionRatePct}% · median{" "}
                  <strong style={{ color: "var(--text-primary)" }}>
                    {formatDurationHours(ag.medianCloseHours)}
                  </strong>
                </span>
              </div>
              <div
                className="mt-1.5 flex h-2 w-full overflow-hidden rounded-full"
                style={{ backgroundColor: "var(--surface-subtle)" }}
              >
                <div
                  className="h-full bg-teal-600 transition-all duration-300 dark:bg-teal-400"
                  style={{ width: `${Math.round(widthPct * (ag.resolutionRatePct / 100))}%` }}
                />
                <div
                  className="h-full bg-orange-500 transition-all duration-300"
                  style={{ width: `${Math.round(widthPct * (1 - ag.resolutionRatePct / 100))}%` }}
                />
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
