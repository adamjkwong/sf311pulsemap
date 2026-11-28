"use client";

import { useState } from "react";
import {
  Calendar,
  Camera,
  Check,
  Flame,
  Loader2,
  MapPin,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { ALL_CATEGORY_SET, CATEGORY_LIST } from "@/lib/categories";
import { toSfDateInputValue } from "@/lib/time";
import type { CategoryId, MapVisualMode, StatusFilter, TimeWindow } from "@/lib/types";

interface FilterDockProps {
  timeWindow: TimeWindow;
  onTimeWindowChange: (next: TimeWindow) => void;
  statusFilter: StatusFilter;
  onStatusFilterChange: (next: StatusFilter) => void;
  visualMode: MapVisualMode;
  onVisualModeChange: (next: MapVisualMode) => void;
  photosOnly: boolean;
  onPhotosOnlyChange: (next: boolean) => void;
  photoAvailableCount: number;
  activeCategories: Set<CategoryId>;
  onToggleCategory: (id: CategoryId) => void;
  onSoloCategory: (id: CategoryId) => void;
  onSelectAllCategories: () => void;
  onClearCategories: () => void;
  categoryCounts: Record<CategoryId, number>;
  totalVisibleCount: number;
  loadingData: boolean;
  customStart: string;
  customEnd: string;
  onApplyCustomRange: (start: string, end: string) => void;
  liveTruncated: boolean;
}

const TIME_OPTIONS: { id: TimeWindow; label: string }[] = [
  { id: "24h", label: "24h" },
  { id: "72h", label: "72h" },
  { id: "7d", label: "7d" },
  { id: "30d", label: "30d" },
  { id: "custom", label: "Custom" },
];

export function FilterDock({
  timeWindow,
  onTimeWindowChange,
  statusFilter,
  onStatusFilterChange,
  visualMode,
  onVisualModeChange,
  photosOnly,
  onPhotosOnlyChange,
  photoAvailableCount,
  activeCategories,
  onToggleCategory,
  onSoloCategory,
  onSelectAllCategories,
  onClearCategories,
  categoryCounts,
  totalVisibleCount,
  loadingData,
  customStart,
  customEnd,
  onApplyCustomRange,
  liveTruncated,
}: FilterDockProps) {
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);
  const [draftStart, setDraftStart] = useState(customStart);
  const [draftEnd, setDraftEnd] = useState(customEnd);

  const allSelected = activeCategories.size === ALL_CATEGORY_SET.size;
  const noneSelected = activeCategories.size === 0;
  const todaySf = toSfDateInputValue(new Date());

  const applyPresetDays = (days: number) => {
    const end = new Date();
    const start = new Date(end.getTime() - days * 86_400_000);
    const s = toSfDateInputValue(start);
    const e = toSfDateInputValue(end);
    setDraftStart(s);
    setDraftEnd(e);
    onApplyCustomRange(s, e);
  };

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftStart || !draftEnd) return;
    const orderedStart = draftStart <= draftEnd ? draftStart : draftEnd;
    const orderedEnd = draftStart <= draftEnd ? draftEnd : draftStart;
    setDraftStart(orderedStart);
    setDraftEnd(orderedEnd);
    onApplyCustomRange(orderedStart, orderedEnd);
  };

  const renderCustomRangeForm = (idPrefix: string) => (
    <form
      onSubmit={handleCustomSubmit}
      className="glass-surface mt-2 flex flex-wrap items-end gap-2 rounded-2xl p-3 text-xs"
    >
      <div className="flex flex-col gap-1">
        <label
          htmlFor={`${idPrefix}-custom-start`}
          className="text-[11px] font-medium"
          style={{ color: "var(--text-secondary)" }}
        >
          From (SF date)
        </label>
        <input
          id={`${idPrefix}-custom-start`}
          type="date"
          max={todaySf}
          value={draftStart}
          onChange={(e) => setDraftStart(e.target.value)}
          className="rounded-lg border px-2.5 py-1.5 text-xs"
          style={{
            borderColor: "var(--border-subtle)",
            backgroundColor: "var(--surface-solid)",
          }}
        />
      </div>
      <div className="flex flex-col gap-1">
        <label
          htmlFor={`${idPrefix}-custom-end`}
          className="text-[11px] font-medium"
          style={{ color: "var(--text-secondary)" }}
        >
          To (SF date)
        </label>
        <input
          id={`${idPrefix}-custom-end`}
          type="date"
          max={todaySf}
          value={draftEnd}
          onChange={(e) => setDraftEnd(e.target.value)}
          className="rounded-lg border px-2.5 py-1.5 text-xs"
          style={{
            borderColor: "var(--border-subtle)",
            backgroundColor: "var(--surface-solid)",
          }}
        />
      </div>
      <button
        type="submit"
        disabled={loadingData}
        className="touch-target inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3 py-1.5 font-semibold text-white transition hover:bg-orange-500 disabled:opacity-60"
      >
        {loadingData ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        ) : (
          <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        Query DataSF
      </button>

      <div className="flex items-center gap-1.5 pl-1">
        <span className="text-[11px]" style={{ color: "var(--text-secondary)" }}>
          Quick:
        </span>
        <button
          type="button"
          onClick={() => applyPresetDays(60)}
          className="rounded-md border px-2 py-1 text-[11px] font-medium transition hover:opacity-80"
          style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--surface-solid)" }}
        >
          60d
        </button>
        <button
          type="button"
          onClick={() => applyPresetDays(90)}
          className="rounded-md border px-2 py-1 text-[11px] font-medium transition hover:opacity-80"
          style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--surface-solid)" }}
        >
          90d
        </button>
      </div>

      {liveTruncated ? (
        <p className="w-full text-[11px] text-amber-600 dark:text-amber-400">
          Showing the newest 15,000 cases in this range for smooth map rendering. Narrow dates to see
          every single report.
        </p>
      ) : null}
    </form>
  );

  return (
    <div className="pointer-events-none flex flex-col gap-2">
      {/* Desktop Controls Row: Time Window + Status + Photos Only + Map Mode + Count */}
      <div className="pointer-events-auto hidden flex-wrap items-center gap-2 md:flex">
        {/* Time Window Segmented Control */}
        <div
          className="glass-surface inline-flex items-center rounded-xl p-1 text-xs font-medium"
          role="group"
          aria-label="Time window"
        >
          {TIME_OPTIONS.map((opt) => {
            const active = timeWindow === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => onTimeWindowChange(opt.id)}
                className={`rounded-lg px-2.5 py-1.5 transition ${
                  active
                    ? "bg-slate-900 text-white shadow-sm dark:bg-slate-100 dark:text-slate-950"
                    : "hover:bg-black/5 dark:hover:bg-white/10"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Status Toggle */}
        <div
          className="glass-surface inline-flex items-center rounded-xl p-1 text-xs font-medium"
          role="group"
          aria-label="Case status filter"
        >
          <button
            type="button"
            aria-pressed={statusFilter === "open"}
            onClick={() => onStatusFilterChange("open")}
            className={`rounded-lg px-2.5 py-1.5 transition ${
              statusFilter === "open"
                ? "bg-slate-900 text-white shadow-sm dark:bg-slate-100 dark:text-slate-950"
                : "hover:bg-black/5 dark:hover:bg-white/10"
            }`}
          >
            Open Only
          </button>
          <button
            type="button"
            aria-pressed={statusFilter === "all"}
            onClick={() => onStatusFilterChange("all")}
            className={`rounded-lg px-2.5 py-1.5 transition ${
              statusFilter === "all"
                ? "bg-slate-900 text-white shadow-sm dark:bg-slate-100 dark:text-slate-950"
                : "hover:bg-black/5 dark:hover:bg-white/10"
            }`}
          >
            All (Open + Closed)
          </button>
        </div>

        {/* Visual Mode: Pins vs Heatmap */}
        <div
          className="glass-surface inline-flex items-center rounded-xl p-1 text-xs font-medium"
          role="group"
          aria-label="Map visualization mode"
        >
          <button
            type="button"
            aria-pressed={visualMode === "pins"}
            onClick={() => onVisualModeChange("pins")}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 transition ${
              visualMode === "pins"
                ? "bg-slate-900 text-white shadow-sm dark:bg-slate-100 dark:text-slate-950"
                : "hover:bg-black/5 dark:hover:bg-white/10"
            }`}
          >
            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
            Pins
          </button>
          <button
            type="button"
            aria-pressed={visualMode === "heatmap"}
            onClick={() => onVisualModeChange("heatmap")}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 transition ${
              visualMode === "heatmap"
                ? "bg-slate-900 text-white shadow-sm dark:bg-slate-100 dark:text-slate-950"
                : "hover:bg-black/5 dark:hover:bg-white/10"
            }`}
          >
            <Flame className="h-3.5 w-3.5" aria-hidden="true" />
            Heatmap
          </button>
        </div>

        {/* Photos Only Filter Checkbox Pill */}
        <button
          type="button"
          role="checkbox"
          aria-checked={photosOnly}
          onClick={() => onPhotosOnlyChange(!photosOnly)}
          title="Only show cases with live submitted street photos"
          className={`glass-surface inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium transition ${
            photosOnly
              ? "ring-2 ring-orange-500/80"
              : "hover:bg-black/5 dark:hover:bg-white/10"
          }`}
        >
          <span
            className={`inline-flex h-4 w-4 items-center justify-center rounded border transition ${
              photosOnly
                ? "border-orange-500 bg-orange-500 text-white"
                : "border-slate-400/70 bg-transparent"
            }`}
            aria-hidden="true"
          >
            {photosOnly ? <Check className="h-3 w-3 stroke-[3]" /> : null}
          </span>
          <Camera className="h-3.5 w-3.5 text-orange-500" aria-hidden="true" />
          <span>Photos</span>
          <span
            className="font-mono-code rounded-full px-1.5 py-0.5 text-[10px]"
            style={{
              backgroundColor: "var(--surface-subtle)",
              color: "var(--text-secondary)",
            }}
          >
            {photoAvailableCount.toLocaleString()}
          </span>
        </button>

        {/* Live Visible Count Pill */}
        <div className="glass-surface inline-flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-medium">
          {loadingData ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin text-orange-500" aria-hidden="true" />
              <span>Loading cases...</span>
            </>
          ) : (
            <>
              <Sparkles className="h-3.5 w-3.5 text-orange-500" aria-hidden="true" />
              <span className="font-mono-code font-semibold">
                {totalVisibleCount.toLocaleString()}
              </span>
              <span style={{ color: "var(--text-secondary)" }}>
                {totalVisibleCount === 1 ? "case" : "cases"}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Mobile Compact Filter Summary Bar */}
      <div className="pointer-events-auto flex items-center gap-2 md:hidden">
        <button
          type="button"
          aria-expanded={mobilePanelOpen}
          onClick={() => setMobilePanelOpen((v) => !v)}
          className="glass-surface touch-target inline-flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-semibold"
        >
          <SlidersHorizontal className="h-3.5 w-3.5 text-orange-500" aria-hidden="true" />
          <span>
            {timeWindow === "custom" ? "Custom" : timeWindow} ·{" "}
            {statusFilter === "open" ? "Open" : "All"}
          </span>
        </button>

        <button
          type="button"
          role="checkbox"
          aria-checked={photosOnly}
          onClick={() => onPhotosOnlyChange(!photosOnly)}
          className={`glass-surface touch-target inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium ${
            photosOnly ? "ring-2 ring-orange-500/80" : ""
          }`}
        >
          <Camera className="h-3.5 w-3.5 text-orange-500" aria-hidden="true" />
          <span>Photos</span>
        </button>

        <button
          type="button"
          onClick={() => onVisualModeChange(visualMode === "pins" ? "heatmap" : "pins")}
          aria-pressed={visualMode === "heatmap"}
          className="glass-surface touch-target inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium"
        >
          {visualMode === "pins" ? (
            <>
              <Flame className="h-3.5 w-3.5 text-orange-500" aria-hidden="true" />
              Heat
            </>
          ) : (
            <>
              <MapPin className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
              Pins
            </>
          )}
        </button>

        <div className="glass-surface ml-auto inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium">
          {loadingData ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-orange-500" aria-hidden="true" />
          ) : (
            <span className="font-mono-code font-semibold">
              {totalVisibleCount.toLocaleString()}
            </span>
          )}
        </div>
      </div>

      {/* Mobile Expandable Time & Status Sheet */}
      {mobilePanelOpen ? (
        <div className="glass-surface pointer-events-auto space-y-3 rounded-2xl p-3.5 text-xs md:hidden">
          <div className="flex items-center justify-between">
            <span
              className="font-display text-xs font-semibold uppercase tracking-wide"
              style={{ color: "var(--text-secondary)" }}
            >
              Time Window &amp; Status
            </span>
            <button
              type="button"
              onClick={() => setMobilePanelOpen(false)}
              aria-label="Close filters"
              className="inline-flex h-7 w-7 items-center justify-center rounded-full"
              style={{ backgroundColor: "var(--surface-subtle)" }}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-5 gap-1" role="group" aria-label="Mobile time window">
            {TIME_OPTIONS.map((opt) => {
              const active = timeWindow === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onTimeWindowChange(opt.id)}
                  className={`touch-target rounded-lg py-1.5 font-medium transition ${
                    active
                      ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950"
                      : "border"
                  }`}
                  style={!active ? { borderColor: "var(--border-subtle)" } : undefined}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Mobile status filter">
            <button
              type="button"
              aria-pressed={statusFilter === "open"}
              onClick={() => onStatusFilterChange("open")}
              className={`touch-target rounded-lg py-1.5 font-medium transition ${
                statusFilter === "open"
                  ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950"
                  : "border"
              }`}
              style={statusFilter !== "open" ? { borderColor: "var(--border-subtle)" } : undefined}
            >
              Open Only
            </button>
            <button
              type="button"
              aria-pressed={statusFilter === "all"}
              onClick={() => onStatusFilterChange("all")}
              className={`touch-target rounded-lg py-1.5 font-medium transition ${
                statusFilter === "all"
                  ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950"
                  : "border"
              }`}
              style={statusFilter !== "all" ? { borderColor: "var(--border-subtle)" } : undefined}
            >
              All (Open + Closed)
            </button>
          </div>

          {timeWindow === "custom" ? renderCustomRangeForm("mobile") : null}
        </div>
      ) : null}

      {/* Desktop Custom Range Picker */}
      {timeWindow === "custom" ? (
        <div className="pointer-events-auto hidden md:block">{renderCustomRangeForm("desktop")}</div>
      ) : null}

      {/* Intuitive Checkmark Category Filter Rail */}
      <div
        className="no-scrollbar pointer-events-auto flex items-center gap-1.5 overflow-x-auto pb-0.5 md:flex-wrap"
        role="group"
        aria-label="Check or uncheck 311 issue categories"
      >
        {/* Quick Select All / Clear Control */}
        <div className="glass-surface inline-flex shrink-0 items-center rounded-full p-0.5 text-xs font-semibold">
          <button
            type="button"
            onClick={onSelectAllCategories}
            aria-pressed={allSelected}
            className={`rounded-full px-2.5 py-1 transition ${
              allSelected
                ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950"
                : "hover:bg-black/5 dark:hover:bg-white/10"
            }`}
          >
            All ({activeCategories.size}/{ALL_CATEGORY_SET.size})
          </button>
          {!noneSelected ? (
            <button
              type="button"
              onClick={onClearCategories}
              title="Uncheck all categories so you can pick just one or two"
              className="rounded-full px-2 py-1 text-[11px] font-medium opacity-75 transition hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/10"
            >
              Clear
            </button>
          ) : null}
        </div>

        {/* Category Checkbox Pills + Desktop Hover "Only" */}
        {CATEGORY_LIST.map((cat) => {
          const checked = activeCategories.has(cat.id);
          const count = categoryCounts[cat.id] ?? 0;
          const isSolo = checked && activeCategories.size === 1;

          return (
            <div
              key={cat.id}
              className={`group glass-surface inline-flex shrink-0 items-center rounded-full transition ${
                checked ? "opacity-100" : "opacity-60 hover:opacity-90"
              }`}
              style={
                checked
                  ? {
                      borderColor: `color-mix(in srgb, ${cat.color} 60%, var(--border-subtle))`,
                      backgroundColor: `color-mix(in srgb, ${cat.color} 11%, var(--surface-elevated))`,
                    }
                  : undefined
              }
            >
              <button
                type="button"
                role="checkbox"
                aria-checked={checked}
                onClick={() => onToggleCategory(cat.id)}
                title={`${checked ? "Hide" : "Show"} ${cat.label} (${cat.examples})`}
                className="inline-flex items-center gap-1.5 rounded-full py-1.5 pl-2.5 pr-2 text-xs font-medium"
              >
                <span
                  className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border transition"
                  style={
                    checked
                      ? {
                          backgroundColor: cat.color,
                          borderColor: cat.color,
                          color: "#ffffff",
                        }
                      : {
                          backgroundColor: "transparent",
                          borderColor: "var(--border-strong)",
                        }
                  }
                  aria-hidden="true"
                >
                  {checked ? <Check className="h-3 w-3 stroke-[3]" /> : null}
                </span>
                <span className={checked ? "font-semibold" : "line-through decoration-1 opacity-80"}>
                  {cat.shortLabel}
                </span>
                <span
                  className="font-mono-code rounded-full px-1.5 py-0.5 text-[10px]"
                  style={{
                    backgroundColor: "var(--surface-subtle)",
                    color: "var(--text-secondary)",
                  }}
                >
                  {count.toLocaleString()}
                </span>
              </button>

              {!isSolo ? (
                <button
                  type="button"
                  onClick={() => onSoloCategory(cat.id)}
                  aria-label={`Show only ${cat.label}`}
                  title={`Show only ${cat.label}`}
                  className="mr-1.5 hidden rounded-full px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide opacity-0 transition hover:bg-black/10 group-focus-within:inline-flex group-focus-within:opacity-90 group-hover:inline-flex group-hover:opacity-80 dark:hover:bg-white/15 md:inline-flex"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Only
                </button>
              ) : null}
            </div>
          );
        })}
      </div>

      {/* Clear Empty-Category Hint if user clicked Clear */}
      {noneSelected ? (
        <div className="glass-surface pointer-events-auto inline-flex w-fit items-center gap-2 rounded-xl px-3 py-1.5 text-xs">
          <span style={{ color: "var(--text-secondary)" }}>
            All categories unchecked — check any category above to show pins.
          </span>
          <button
            type="button"
            onClick={onSelectAllCategories}
            className="font-semibold text-orange-600 underline underline-offset-2 hover:opacity-80 dark:text-orange-400"
          >
            Check All
          </button>
        </div>
      ) : null}
    </div>
  );
}
