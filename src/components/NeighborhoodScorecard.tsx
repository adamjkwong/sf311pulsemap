"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, ChevronDown, Search, X } from "lucide-react";
import { CATEGORY_BY_ID } from "@/lib/categories";
import type { NeighborhoodScorecardRow } from "@/lib/analyticsTypes";
import { formatDurationHours } from "./AnalyticsCharts";

interface NeighborhoodScorecardProps {
  rows: NeighborhoodScorecardRow[];
  windowLabel: string;
}

const textCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/**
 * Accessible Sortable Neighborhood Scorecard Table following modern-web-guidance `sortable-table`:
 * - Semantic <table> with <caption>, <thead>, <tbody>, <th scope="col"> containing <button command="--sort">.
 * - aria-sort placed ONLY on the active <th>; decorative chevron driven purely by CSS th[aria-sort].
 * - Reorders existing <tr> DOM nodes with moveBefore() (fallback appendChild) without rebuilding <tbody>.
 * - Feature-detects HTMLButtonElement.prototype.commandForElement for click fallback without double-sorting.
 * - Announces sorts through a single visually-hidden role="status" element.
 */
export function NeighborhoodScorecard({ rows, windowLabel }: NeighborhoodScorecardProps) {
  const tableId = useId();
  const captionId = useId();
  const searchId = useId();

  const tableRef = useRef<HTMLTableElement>(null);
  const tbodyRef = useRef<HTMLTableSectionElement>(null);
  const statusRef = useRef<HTMLDivElement>(null);

  const [query, setQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(rows.length);

  // Wire Invoker Command `--sort` listener on <table> + fallback click listener when unsupported
  useEffect(() => {
    const table = tableRef.current;
    const tbody = tbodyRef.current;
    if (!table || !tbody) return;

    const sortByButton = (button: HTMLButtonElement) => {
      const th = button.closest("th");
      if (!th || !table.tHead?.rows[0]) return;

      const currentSort = th.getAttribute("aria-sort");
      const direction: "ascending" | "descending" =
        currentSort === "ascending" ? "descending" : "ascending";

      for (const cell of Array.from(table.tHead.rows[0].cells)) {
        cell.removeAttribute("aria-sort");
      }
      th.setAttribute("aria-sort", direction);

      const colIndex = th.cellIndex;
      const colType = th.dataset.type ?? "text";
      const factor = direction === "ascending" ? 1 : -1;

      const trList = Array.from(tbody.rows);
      const keyed = trList.map((tr) => {
        const cell = tr.cells[colIndex];
        const raw = cell?.dataset.value ?? cell?.textContent?.trim() ?? "";
        return {
          tr,
          num: colType === "number" ? Number(raw) : 0,
          str: raw,
        };
      });

      keyed.sort((a, b) => {
        if (colType === "number") {
          const aMissing = Number.isNaN(a.num) || a.num < 0;
          const bMissing = Number.isNaN(b.num) || b.num < 0;
          if (aMissing && bMissing) return 0;
          if (aMissing) return 1;
          if (bMissing) return -1;
          return factor * (a.num - b.num);
        }
        return factor * textCollator.compare(a.str, b.str);
      });

      const reorderDom = () => {
        const canMoveBefore = typeof (tbody as unknown as { moveBefore?: unknown }).moveBefore === "function";
        for (const entry of keyed) {
          if (canMoveBefore) {
            (tbody as unknown as { moveBefore: (node: Node, child: Node | null) => void }).moveBefore(
              entry.tr,
              null,
            );
          } else {
            tbody.appendChild(entry.tr);
          }
        }
      };

      reorderDom();

      if (statusRef.current) {
        const shown = keyed.filter((k) => !k.tr.hidden).length;
        statusRef.current.textContent = `Sorted by ${button.textContent?.trim() ?? "column"}, ${direction}, ${shown} neighborhoods`;
      }
    };

    const handleCommand = (event: Event) => {
      const cmdEvent = event as Event & { command?: string; source?: Element | null };
      if (cmdEvent.command === "--sort" && cmdEvent.source instanceof HTMLButtonElement) {
        sortByButton(cmdEvent.source);
      }
    };

    table.addEventListener("command", handleCommand);

    // Fallback ONLY when native Invoker Commands are unsupported (prevents double-sorting)
    const fallbackHandlers: Array<{ btn: HTMLButtonElement; fn: () => void }> = [];
    if (typeof HTMLButtonElement !== "undefined" && !("commandForElement" in HTMLButtonElement.prototype)) {
      const buttons = table.tHead?.querySelectorAll<HTMLButtonElement>('button[command="--sort"]') ?? [];
      for (const btn of Array.from(buttons)) {
        const fn = () => sortByButton(btn);
        btn.addEventListener("click", fn);
        fallbackHandlers.push({ btn, fn });
      }
    }

    return () => {
      table.removeEventListener("command", handleCommand);
      for (const { btn, fn } of fallbackHandlers) {
        btn.removeEventListener("click", fn);
      }
    };
  }, [rows]);

  // Filter rows via `hidden` attribute so existing <tr> elements keep identity across sorts
  useEffect(() => {
    const tbody = tbodyRef.current;
    if (!tbody) return;
    const q = query.trim().toLowerCase();
    let count = 0;
    for (const tr of Array.from(tbody.rows)) {
      const haystack = tr.dataset.search ?? "";
      const match = !q || haystack.includes(q);
      tr.hidden = !match;
      if (match) count++;
    }
    setVisibleCount(count);
  }, [query, rows]);

  const sortIcon = (
    <span className="sort-chevron" aria-hidden="true">
      <ChevronDown className="h-3.5 w-3.5" />
    </span>
  );

  return (
    <section aria-labelledby={captionId} className="solid-surface rounded-2xl p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-base font-bold">
            San Francisco Neighborhood Scorecard ({rows.length} Neighborhoods)
          </h2>
          <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
            Click any column header to sort by volume, backlog, resolution rate, or median turnaround.
          </p>
        </div>

        <div className="relative w-full sm:w-64">
          <label htmlFor={searchId} className="visually-hidden">
            Filter neighborhoods or supervisor district
          </label>
          <div
            className="flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs"
            style={{
              borderColor: "var(--border-subtle)",
              backgroundColor: "var(--surface-subtle)",
            }}
          >
            <Search className="h-3.5 w-3.5 shrink-0 opacity-60" aria-hidden="true" />
            <input
              id={searchId}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter neighborhood or District 9..."
              className="min-w-0 flex-1 bg-transparent outline-none placeholder:opacity-65"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear neighborhood filter"
                className="inline-flex h-5 w-5 items-center justify-center rounded-full hover:opacity-80"
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {/* Visually-hidden single status announcer for sorts */}
      <div ref={statusRef} role="status" className="visually-hidden" />

      {/* Horizontally scrollable accessible region */}
      <div
        role="region"
        aria-labelledby={captionId}
        tabIndex={0}
        className="thin-scrollbar mt-4 overflow-x-auto rounded-xl border"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <table
          ref={tableRef}
          id={tableId}
          className="scorecard-table w-full min-w-[46rem] border-collapse text-left text-xs"
        >
          <caption id={captionId} className="visually-hidden">
            San Francisco 311 Neighborhood Performance Scorecard ({windowLabel})
          </caption>
          <thead>
            <tr
              className="border-b text-[11px] font-semibold uppercase tracking-wide"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "var(--surface-subtle)",
                color: "var(--text-secondary)",
              }}
            >
              <th scope="col" data-type="text">
                <button
                  type="button"
                  {...({ commandfor: tableId, command: "--sort" } as Record<string, string>)}
                >
                  Neighborhood {sortIcon}
                </button>
              </th>
              <th scope="col" data-type="number" data-align="right" className="text-right">
                <button
                  type="button"
                  {...({ commandfor: tableId, command: "--sort" } as Record<string, string>)}
                >
                  District {sortIcon}
                </button>
              </th>
              <th
                scope="col"
                data-type="number"
                data-align="right"
                aria-sort="descending"
                className="text-right"
              >
                <button
                  type="button"
                  {...({ commandfor: tableId, command: "--sort" } as Record<string, string>)}
                >
                  Reports {sortIcon}
                </button>
              </th>
              <th scope="col" data-type="number" data-align="right" className="text-right">
                <button
                  type="button"
                  {...({ commandfor: tableId, command: "--sort" } as Record<string, string>)}
                >
                  Open {sortIcon}
                </button>
              </th>
              <th scope="col" data-type="number" data-align="right" className="text-right">
                <button
                  type="button"
                  {...({ commandfor: tableId, command: "--sort" } as Record<string, string>)}
                >
                  Closed % {sortIcon}
                </button>
              </th>
              <th scope="col" data-type="number" data-align="right" className="text-right">
                <button
                  type="button"
                  {...({ commandfor: tableId, command: "--sort" } as Record<string, string>)}
                >
                  Median Fix {sortIcon}
                </button>
              </th>
              <th scope="col" data-type="text">
                <button
                  type="button"
                  {...({ commandfor: tableId, command: "--sort" } as Record<string, string>)}
                >
                  Top Issue {sortIcon}
                </button>
              </th>
              <th scope="col" className="px-3 py-2.5 text-right">
                Map
              </th>
            </tr>
          </thead>

          <tbody ref={tbodyRef} className="divide-y" style={{ borderColor: "var(--border-subtle)" }}>
            {rows.map((nb) => {
              const topCat = CATEGORY_BY_ID[nb.topCategory];
              const mapHref = `/?lat=${nb.lat}&lng=${nb.lng}&zoom=14.8&neighborhood=${encodeURIComponent(nb.name)}`;
              const searchKey = `${nb.name.toLowerCase()} district ${nb.district} d${nb.district} ${topCat.label.toLowerCase()}`;
              return (
                <tr
                  key={nb.name}
                  data-search={searchKey}
                  className="transition hover:bg-black/[0.025] dark:hover:bg-white/[0.04]"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  <th scope="row" data-value={nb.name} className="px-3 py-2.5 font-semibold">
                    {nb.name}
                  </th>
                  <td
                    data-value={nb.district ? Number(nb.district) : -1}
                    className="font-mono-code px-3 py-2.5 text-right"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    {nb.district ? `D${nb.district}` : "—"}
                  </td>
                  <td data-value={nb.total} className="font-mono-code px-3 py-2.5 text-right font-semibold">
                    {nb.total.toLocaleString()}
                  </td>
                  <td
                    data-value={nb.open}
                    className="font-mono-code px-3 py-2.5 text-right text-amber-600 dark:text-amber-400"
                  >
                    {nb.open.toLocaleString()}
                  </td>
                  <td data-value={nb.resolutionRatePct} className="font-mono-code px-3 py-2.5 text-right">
                    <span
                      className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        nb.resolutionRatePct >= 85
                          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                          : nb.resolutionRatePct >= 70
                            ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                            : "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                      }`}
                    >
                      {nb.resolutionRatePct.toFixed(1)}%
                    </span>
                  </td>
                  <td
                    data-value={nb.medianCloseHours ?? -1}
                    className="font-mono-code px-3 py-2.5 text-right"
                  >
                    {formatDurationHours(nb.medianCloseHours)}
                  </td>
                  <td data-value={topCat.shortLabel} className="px-3 py-2.5">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: topCat.color }}
                        aria-hidden="true"
                      />
                      <span className="truncate">{topCat.shortLabel}</span>
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <Link
                      href={mapHref}
                      className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition hover:border-orange-500/60 hover:text-orange-600 dark:hover:text-orange-400"
                      style={{ borderColor: "var(--border-subtle)" }}
                    >
                      Explore
                      <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {visibleCount === 0 ? (
        <p className="mt-3 text-center text-xs" style={{ color: "var(--text-secondary)" }}>
          No San Francisco neighborhoods match &ldquo;{query}&rdquo;.
        </p>
      ) : (
        <p className="mt-2.5 text-[11px]" style={{ color: "var(--text-secondary)" }}>
          Showing {visibleCount.toLocaleString()} of {rows.length.toLocaleString()} neighborhoods.
        </p>
      )}
    </section>
  );
}
