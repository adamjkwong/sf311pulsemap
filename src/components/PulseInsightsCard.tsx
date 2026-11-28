"use client";

import { useMemo } from "react";
import { BarChart3, MapPin, X } from "lucide-react";
import { CATEGORY_LIST } from "@/lib/categories";
import { SF_NEIGHBORHOODS } from "@/lib/neighborhoods";
import type { CategoryId, Incident } from "@/lib/types";

interface PulseInsightsCardProps {
  open: boolean;
  onClose: () => void;
  incidents: Incident[];
  categoryCounts: Record<CategoryId, number>;
  onJumpNeighborhood: (name: string, lng: number, lat: number) => void;
}

export function PulseInsightsCard({
  open,
  onClose,
  incidents,
  categoryCounts,
  onJumpNeighborhood,
}: PulseInsightsCardProps) {
  const stats = useMemo(() => {
    const now = Date.now();
    const sixHoursAgo = now - 6 * 3600 * 1000;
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

    const total = incidents.length || 1;
    return {
      total: incidents.length,
      openCount,
      openPct: Math.round((openCount / total) * 100),
      freshCount,
      topNeighborhoods,
    };
  }, [incidents]);

  if (!open) return null;

  const maxCat = Math.max(1, ...CATEGORY_LIST.map((c) => categoryCounts[c.id] ?? 0));

  return (
    <section
      aria-label="Neighborhood Pulse Summary"
      className="glass-surface thin-scrollbar pointer-events-auto max-h-[70vh] w-[min(21rem,calc(100dvw-1.5rem))] overflow-y-auto rounded-2xl p-3.5 text-xs"
    >
      <div className="flex items-center justify-between gap-2">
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
      <div className="mt-3 grid grid-cols-3 gap-2">
        <div className="rounded-xl p-2.5" style={{ backgroundColor: "var(--surface-subtle)" }}>
          <div className="text-[10px] uppercase" style={{ color: "var(--text-secondary)" }}>
            Visible
          </div>
          <div className="font-mono-code mt-0.5 text-sm font-bold">
            {stats.total.toLocaleString()}
          </div>
        </div>
        <div className="rounded-xl p-2.5" style={{ backgroundColor: "var(--surface-subtle)" }}>
          <div className="text-[10px] uppercase" style={{ color: "var(--text-secondary)" }}>
            Open Rate
          </div>
          <div className="font-mono-code mt-0.5 text-sm font-bold">{stats.openPct}%</div>
        </div>
        <div className="rounded-xl p-2.5" style={{ backgroundColor: "var(--surface-subtle)" }}>
          <div className="text-[10px] uppercase" style={{ color: "var(--text-secondary)" }}>
            Last 6h
          </div>
          <div className="font-mono-code mt-0.5 text-sm font-bold text-orange-600 dark:text-orange-400">
            {stats.freshCount.toLocaleString()}
          </div>
        </div>
      </div>

      {/* Top Active Neighborhoods */}
      {stats.topNeighborhoods.length > 0 ? (
        <div className="mt-4">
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

      {/* Category Distribution */}
      <div className="mt-4">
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
    </section>
  );
}
