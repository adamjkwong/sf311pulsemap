"use client";

import { ArrowUpRight, Coffee, Database, Layers, RefreshCw } from "lucide-react";
import { CATEGORY_LIST } from "@/lib/categories";
import { BUY_ME_A_COFFEE_URL } from "@/lib/sfgov";
import { formatRelativeSync, formatSfDateTime } from "@/lib/time";
import type { SyncMeta } from "@/lib/types";
import { ModalDialog } from "./ModalDialog";

interface AboutModalProps {
  open: boolean;
  onClose: () => void;
  meta: SyncMeta | null;
  activeSourceLabel: string;
}

export function AboutModal({ open, onClose, meta, activeSourceLabel }: AboutModalProps) {
  const win72 = meta?.windows?.["72h"];
  const win30 = meta?.windows?.["30d"];

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      titleId="about-modal-title"
      title="About SF 311 Pulse"
      subtitle="Open-source civic map powered by DataSF & MapLibre GL"
    >
      <div className="space-y-5 text-sm">
        {/* Data Pipeline Freshness */}
        <section aria-labelledby="pipeline-status-heading">
          <h2
            id="pipeline-status-heading"
            className="mb-2.5 flex items-center gap-2 font-display text-xs font-semibold tracking-wider uppercase"
            style={{ color: "var(--text-secondary)" }}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Hybrid Freshness Pipeline
          </h2>

          <div
            className="grid grid-cols-1 gap-2.5 rounded-xl border p-3.5 sm:grid-cols-2"
            style={{
              borderColor: "var(--border-subtle)",
              backgroundColor: "var(--surface-subtle)",
            }}
          >
            <div>
              <div className="text-[11px] font-medium uppercase" style={{ color: "var(--text-secondary)" }}>
                Active View Source
              </div>
              <div className="mt-0.5 font-medium">{activeSourceLabel}</div>
            </div>
            <div>
              <div className="text-[11px] font-medium uppercase" style={{ color: "var(--text-secondary)" }}>
                Snapshot Last Synced
              </div>
              <div className="mt-0.5 font-medium">
                {meta?.lastSyncedAt ? formatRelativeSync(meta.lastSyncedAt) : "Live"}
              </div>
              {meta?.lastSyncedAt ? (
                <div className="text-[11px]" style={{ color: "var(--text-secondary)" }}>
                  {formatSfDateTime(meta.lastSyncedAt)}
                </div>
              ) : null}
            </div>
            <div>
              <div className="text-[11px] font-medium uppercase" style={{ color: "var(--text-secondary)" }}>
                DataSF Upstream Refresh
              </div>
              <div className="mt-0.5 font-medium">
                {meta?.datasf?.rowsUpdatedAt
                  ? formatSfDateTime(meta.datasf.rowsUpdatedAt)
                  : "Available on DataSF"}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium uppercase" style={{ color: "var(--text-secondary)" }}>
                Pre-Synced Snapshots
              </div>
              <div className="mt-0.5 font-mono-code text-xs">
                72h: {win72 ? win72.count.toLocaleString() : "—"} · 30d:{" "}
                {win30 ? win30.count.toLocaleString() : "—"}
              </div>
            </div>
          </div>

          <p className="mt-2.5 text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
            Static 72-hour snapshots refresh hourly and 30-day rollups refresh daily right after
            DataSF&apos;s morning batch publish. Selecting a custom calendar window older than 30
            days queries the{" "}
            <a
              href="https://data.sfgov.org/City-Infrastructure/311-Cases/vw6y-z8j6"
              target="_blank"
              rel="noopener noreferrer"
              className="underline decoration-dotted underline-offset-2 hover:opacity-80"
            >
              DataSF 311 Cases Socrata API
            </a>{" "}
            directly from your browser.
          </p>
        </section>

        {/* Category Legend */}
        <section aria-labelledby="category-guide-heading">
          <h2
            id="category-guide-heading"
            className="mb-2.5 flex items-center gap-2 font-display text-xs font-semibold tracking-wider uppercase"
            style={{ color: "var(--text-secondary)" }}
          >
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            Category Mapping
          </h2>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="list">
            {CATEGORY_LIST.map((cat) => (
              <li
                key={cat.id}
                className="flex items-start gap-2 rounded-lg border px-2.5 py-2 text-xs"
                style={{ borderColor: "var(--border-subtle)" }}
              >
                <span
                  className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: cat.color }}
                  aria-hidden="true"
                />
                <span>
                  <strong className="block font-semibold">{cat.label}</strong>
                  <span style={{ color: "var(--text-secondary)" }}>{cat.examples}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>

        {/* Open Data & Support */}
        <section
          aria-labelledby="support-heading"
          className="rounded-xl border p-4"
          style={{
            borderColor: "var(--border-subtle)",
            backgroundColor: "var(--surface-subtle)",
          }}
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 id="support-heading" className="font-display text-sm font-semibold">
                Independent &amp; Open-Source
              </h2>
              <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
                Free civic tooling built with Next.js, MapLibre GL, and DataSF public data.
              </p>
            </div>
            <a
              href={BUY_ME_A_COFFEE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="touch-target inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-semibold text-slate-950 shadow-sm transition hover:bg-amber-300"
            >
              <Coffee className="h-3.5 w-3.5" aria-hidden="true" />
              Buy Me a Coffee
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>
          <div
            className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t pt-2.5 text-[11px]"
            style={{
              borderColor: "var(--border-subtle)",
              color: "var(--text-secondary)",
            }}
          >
            <span className="inline-flex items-center gap-1">
              <Database className="h-3 w-3" aria-hidden="true" />
              Dataset: DataSF vw6y-z8j6 (PDDL)
            </span>
            <span>Basemap: CARTO Positron &amp; Dark Matter / OSM</span>
          </div>
        </section>
      </div>
    </ModalDialog>
  );
}
