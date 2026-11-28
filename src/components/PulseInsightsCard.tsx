"use client";

import { useMemo, useState } from "react";
import { BarChart3, Camera, Clock, MapPin, Radio, X } from "lucide-react";
import { CATEGORY_BY_ID, CATEGORY_LIST, formatSubtype } from "@/lib/categories";
import { SF_NEIGHBORHOODS } from "@/lib/neighborhoods";
import { formatCompactTimeDate, formatRelativeAge } from "@/lib/time";
import type { CategoryId, Incident } from "@/lib/types";

function isPreviewablePhoto(url: string): boolean {
  return Boolean(url) && /\.(jpe?g|png|webp|gif)(\?|#|$)/i.test(url);
}

interface PulseInsightsCardProps {
  open: boolean;
  onClose: () => void;
  incidents: Incident[];
  nowMs: number;
  categoryCounts: Record<CategoryId, number>;
  onJumpNeighborhood: (name: string, lng: number, lat: number) => void;
  onSelectIncident: (incident: Incident) => void;
}

export function PulseInsightsCard({
  open,
  onClose,
  incidents,
  nowMs,
  categoryCounts,
  onJumpNeighborhood,
  onSelectIncident,
}: PulseInsightsCardProps) {
  const [tab, setTab] = useState<"latest" | "neighborhoods">("latest");

  const stats = useMemo(() => {
    const sixHoursAgo = nowMs - 6 * 3600 * 1000;
    let openCount = 0;
    let freshCount = 0;
    const byNb = new Map<string, { count: number; latSum: number; lngSum: number }>();

    for (const item of incidents) {
      if (item.status === "Open") {
        openCount++;
        if (item.requestedEpochMs >= sixHoursAgo) {
          freshCount++;
        }
      }
      if (item.neighborhood) {
        const entry = byNb.get(item.neighborhood) ?? { count: 0, latSum: 0, lngSum: 0 };
        entry.count++;
        entry.latSum += item.lat;
        entry.lngSum += item.lng;
        byNb.set(item.neighborhood, entry);
      }
    }

    const topNeighborhoods = Array.from(byNb.entries())
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, 6)
      .map(([name, info]) => {
        const preset = SF_NEIGHBORHOODS.find((n) => n.name.toLowerCase() === name.toLowerCase());
        return {
          name,
          count: info.count,
          lat: preset?.lat ?? info.latSum / info.count,
          lng: preset?.lng ?? info.lngSum / info.count,
        };
      });

    const newestCases = [...incidents]
      .sort((a, b) => b.requestedEpochMs - a.requestedEpochMs)
      .slice(0, 15);

    const total = incidents.length || 1;
    return {
      total: incidents.length,
      openCount,
      openPct: Math.round((openCount / total) * 100),
      freshCount,
      topNeighborhoods,
      newestCases,
    };
  }, [incidents, nowMs]);

  if (!open) return null;

  const maxCat = Math.max(1, ...CATEGORY_LIST.map((c) => categoryCounts[c.id] ?? 0));

  return (
    <section
      aria-label="Neighborhood Pulse Summary"
      className="glass-surface pointer-events-auto flex max-h-[70vh] w-[min(22rem,calc(100dvw-1.5rem))] flex-col overflow-hidden rounded-2xl p-3.5 text-xs"
    >
      <div className="flex shrink-0 items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-orange-500" aria-hidden="true" />
          <h2 className="font-display text-sm font-bold">Neighborhood Pulse</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close pulse summary"
          className="inline-flex h-7 w-7 items-center justify-center rounded-full transition hover:opacity-80"
          style={{ backgroundColor: "var(--surface-subtle)" }}
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* KPI Strip */}
      <div className="mt-2.5 grid shrink-0 grid-cols-3 gap-2">
        <div className="rounded-xl p-2" style={{ backgroundColor: "var(--surface-subtle)" }}>
          <div className="text-[10px] uppercase" style={{ color: "var(--text-secondary)" }}>
            Visible
          </div>
          <div className="font-mono-code mt-0.5 text-sm font-bold">
            {stats.total.toLocaleString()}
          </div>
        </div>
        <div className="rounded-xl p-2" style={{ backgroundColor: "var(--surface-subtle)" }}>
          <div className="text-[10px] uppercase" style={{ color: "var(--text-secondary)" }}>
            Open Rate
          </div>
          <div className="font-mono-code mt-0.5 text-sm font-bold">{stats.openPct}%</div>
        </div>
        <div className="rounded-xl p-2" style={{ backgroundColor: "var(--surface-subtle)" }}>
          <div className="text-[10px] uppercase" style={{ color: "var(--text-secondary)" }}>
            Last 6h
          </div>
          <div className="font-mono-code mt-0.5 text-sm font-bold text-emerald-600 dark:text-emerald-400">
            {stats.freshCount.toLocaleString()}
          </div>
        </div>
      </div>

      {/* View Switcher: Latest Live Stream vs Neighborhood Breakdown */}
      <div
        className="mt-2.5 grid shrink-0 grid-cols-2 gap-1 rounded-xl p-1"
        style={{ backgroundColor: "var(--surface-subtle)" }}
        role="group"
        aria-label="Pulse panel view"
      >
        <button
          type="button"
          aria-pressed={tab === "latest"}
          onClick={() => setTab("latest")}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 font-semibold transition ${
            tab === "latest"
              ? "bg-slate-900 text-white shadow-sm dark:bg-slate-100 dark:text-slate-950"
              : "hover:opacity-80"
          }`}
        >
          <Radio className="h-3 w-3" aria-hidden="true" />
          Latest Feed
        </button>
        <button
          type="button"
          aria-pressed={tab === "neighborhoods"}
          onClick={() => setTab("neighborhoods")}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 font-semibold transition ${
            tab === "neighborhoods"
              ? "bg-slate-900 text-white shadow-sm dark:bg-slate-100 dark:text-slate-950"
              : "hover:opacity-80"
          }`}
        >
          <MapPin className="h-3 w-3" aria-hidden="true" />
          Neighborhoods
        </button>
      </div>

      <div className="thin-scrollbar mt-3 min-h-0 flex-1 overflow-y-auto pr-0.5">
        {tab === "latest" ? (
          <ul className="space-y-1.5" role="list">
            {stats.newestCases.map((item) => {
              const cat = CATEGORY_BY_ID[item.category];
              const title = formatSubtype(item.serviceSubtype) || item.serviceName || "311 Report";
              const hasThumb = isPreviewablePhoto(item.mediaUrl);
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => onSelectIncident(item)}
                    className="flex w-full items-start gap-2.5 rounded-xl border p-2 text-left transition hover:bg-black/5 dark:hover:bg-white/10"
                    style={{ borderColor: "var(--border-subtle)" }}
                  >
                    {hasThumb ? (
                      <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-black/10 bg-slate-200 dark:border-white/10 dark:bg-slate-800">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={item.mediaUrl}
                          alt=""
                          loading="lazy"
                          onError={(e) => {
                            e.currentTarget.style.display = "none";
                          }}
                          className="h-full w-full object-cover"
                        />
                        <span
                          className="absolute bottom-1 left-1 h-2 w-2 rounded-full ring-2 ring-white dark:ring-slate-900"
                          style={{ backgroundColor: cat.color }}
                          aria-hidden="true"
                        />
                      </span>
                    ) : (
                      <span
                        className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: cat.color }}
                        aria-hidden="true"
                      />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-1.5">
                        <span className="truncate font-semibold">{title}</span>
                        <span className="flex shrink-0 items-center gap-1">
                          {item.mediaUrl && !hasThumb ? (
                            <Camera className="h-3 w-3 text-orange-500" aria-hidden="true" />
                          ) : null}
                          {item.isLive || item.source === "SF311 Live" ? (
                            <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-emerald-700 dark:text-emerald-300">
                              Live
                            </span>
                          ) : null}
                        </span>
                      </span>
                      <span
                        className="mt-0.5 block truncate text-[11px]"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        {item.address || item.neighborhood || "San Francisco"}
                      </span>
                      <span
                        className="mt-0.5 inline-flex items-center gap-1 text-[10px]"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        <Clock className="h-2.5 w-2.5" aria-hidden="true" />
                        Posted {formatRelativeAge(item.requestedEpochMs, nowMs)} ·{" "}
                        {formatCompactTimeDate(item.requestedEpochMs)}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
            {stats.newestCases.length === 0 ? (
              <li className="py-4 text-center" style={{ color: "var(--text-secondary)" }}>
                No matching cases in this window.
              </li>
            ) : null}
          </ul>
        ) : (
          <div className="space-y-4">
            {stats.topNeighborhoods.length > 0 ? (
              <div>
                <div
                  className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Most Active Neighborhoods
                </div>
                <ul className="space-y-1" role="list">
                  {stats.topNeighborhoods.map((nb) => (
                    <li key={nb.name}>
                      <button
                        type="button"
                        onClick={() => onJumpNeighborhood(nb.name, nb.lng, nb.lat)}
                        className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left transition hover:bg-black/5 dark:hover:bg-white/10"
                      >
                        <span className="inline-flex min-w-0 items-center gap-1.5">
                          <MapPin className="h-3.5 w-3.5 shrink-0 text-orange-500" aria-hidden="true" />
                          <span className="truncate font-medium">{nb.name}</span>
                        </span>
                        <span
                          className="font-mono-code ml-2 rounded-md px-1.5 py-0.5 text-[11px]"
                          style={{
                            backgroundColor: "var(--surface-subtle)",
                            color: "var(--text-secondary)",
                          }}
                        >
                          {nb.count.toLocaleString()}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div>
              <div
                className="mb-2 text-[11px] font-semibold uppercase tracking-wide"
                style={{ color: "var(--text-secondary)" }}
              >
                Category Mix
              </div>
              <ul className="space-y-2" role="list">
                {CATEGORY_LIST.map((cat) => {
                  const count = categoryCounts[cat.id] ?? 0;
                  const pct = Math.round((count / maxCat) * 100);
                  return (
                    <li key={cat.id}>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="truncate font-medium">{cat.shortLabel}</span>
                        <span className="font-mono-code" style={{ color: "var(--text-secondary)" }}>
                          {count.toLocaleString()}
                        </span>
                      </div>
                      <div
                        className="mt-1 h-1.5 w-full overflow-hidden rounded-full"
                        style={{ backgroundColor: "var(--surface-subtle)" }}
                      >
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{ width: `${pct}%`, backgroundColor: cat.color }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
