"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  Check,
  CheckCircle2,
  Clock,
  Coffee,
  Copy,
  Flame,
  Hourglass,
  Mail,
  Map as MapIcon,
  MapPin,
  Moon,
  PlusCircle,
  Smartphone,
  Sun,
} from "lucide-react";
import type { AnalyticsReport } from "@/lib/analyticsTypes";
import { CATEGORY_BY_ID } from "@/lib/categories";
import { BUY_ME_A_COFFEE_URL, FEEDBACK_EMAIL, FEEDBACK_MAILTO_URL } from "@/lib/sfgov";
import {
  applyColorSchemeMeta,
  getStoredScheme,
  storageKey,
  toggleColorScheme,
} from "@/lib/theme";
import { formatPostedAtLine } from "@/lib/time";
import {
  AgencyLeaderboard,
  CategorySlaPanel,
  DailyTrendChart,
  formatDurationHours,
  RhythmHeatmap,
} from "./AnalyticsCharts";
import { NeighborhoodScorecard } from "./NeighborhoodScorecard";
import { ReportIssueModal } from "./ReportIssueModal";

interface AnalyticsDashboardProps {
  initialData: AnalyticsReport;
}

export function AnalyticsDashboard({ initialData }: AnalyticsDashboardProps) {
  const [report, setReport] = useState<AnalyticsReport>(initialData);
  const [windowKey, setWindowKey] = useState<"30d" | "7d">("30d");
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [copiedEmail, setCopiedEmail] = useState(false);

  // Sync manual color-scheme override with <meta> + cross-tab storage events
  useEffect(() => {
    applyColorSchemeMeta(getStoredScheme());
    const onStorage = (e: StorageEvent) => {
      if (e.key === storageKey()) {
        applyColorSchemeMeta(getStoredScheme());
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // Refresh live analytics.json on mount so hourly/daily data syncs appear without rebuild
  useEffect(() => {
    const controller = new AbortController();
    fetch("/data/analytics.json", { signal: controller.signal })
      .then((res) => (res.ok ? (res.json() as Promise<AnalyticsReport>) : null))
      .then((fresh) => {
        if (fresh?.windows?.["30d"]) {
          setReport(fresh);
        }
      })
      .catch(() => {
        // Keep static build-time pre-rendered report
      });
    return () => controller.abort();
  }, []);

  const handleToggleTheme = useCallback(() => {
    toggleColorScheme();
  }, []);

  const handleCopyEmail = async () => {
    try {
      await navigator.clipboard.writeText(FEEDBACK_EMAIL);
      setCopiedEmail(true);
      window.setTimeout(() => setCopiedEmail(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const active = report.windows[windowKey];
  const kpis = active.kpis;
  const windowLabel = windowKey === "30d" ? "Last 30 Days" : "Last 7 Days";

  return (
    <div className="min-h-dvh">
      {/* Sticky Top Header with Shared Primary Route Nav */}
      <header
        className="glass-surface sticky top-0 z-30 border-x-0 border-t-0"
        style={{ borderBottom: "1px solid var(--border-subtle)" }}
      >
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-2.5 sm:px-6">
          {/* Brand */}
          <Link
            href="/"
            className="flex shrink-0 items-center gap-2.5 rounded-xl pr-1 transition hover:opacity-85"
          >
            <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-900 shadow-sm dark:bg-emerald-500/20">
              <span className="relative h-2.5 w-2.5 rounded-full bg-emerald-400" aria-hidden="true" />
            </span>
            <span className="hidden sm:block">
              <span className="font-display block text-sm font-bold leading-none tracking-tight">
                SF 311 Pulse
              </span>
              <span className="mt-0.5 block text-[11px] leading-none" style={{ color: "var(--text-secondary)" }}>
                Civic Analytics
              </span>
            </span>
          </Link>

          {/* Primary Route Navigation (Map <-> Analytics) */}
          <nav aria-label="Primary" className="inline-flex items-center">
            <ul
              className="inline-flex items-center gap-1 rounded-xl border p-1 text-xs font-medium"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "var(--surface-subtle)",
              }}
            >
              <li>
                <Link
                  href="/"
                  className="nav-route-link inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition hover:opacity-85"
                >
                  <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
                  Live Map
                </Link>
              </li>
              <li>
                <Link
                  href="/analytics"
                  aria-current="page"
                  className="nav-route-link inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition"
                >
                  <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                  Analytics
                </Link>
              </li>
            </ul>
          </nav>

          {/* Utility Actions */}
          <nav aria-label="Utility actions" className="ml-auto flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={handleToggleTheme}
              className="touch-target inline-flex h-9 w-9 items-center justify-center rounded-xl border transition hover:bg-black/5 dark:hover:bg-white/10"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <span className="theme-toggle-to-dark items-center justify-center">
                <Moon className="h-4 w-4" aria-hidden="true" />
                <span className="visually-hidden">Switch to dark theme</span>
              </span>
              <span className="theme-toggle-to-light items-center justify-center">
                <Sun className="h-4 w-4" aria-hidden="true" />
                <span className="visually-hidden">Switch to light theme</span>
              </span>
            </button>

            <a
              href={FEEDBACK_MAILTO_URL}
              title="Send feedback or report a bug via email"
              aria-label="Send Feedback"
              className="touch-target hidden items-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-medium transition hover:bg-black/5 dark:hover:bg-white/10 md:inline-flex"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <Mail className="h-3.5 w-3.5 text-orange-500" aria-hidden="true" />
              <span>Send Feedback</span>
            </a>

            <a
              href={BUY_ME_A_COFFEE_URL}
              target="_blank"
              rel="noopener noreferrer"
              title="Support SF 311 Pulse on Buy Me a Coffee"
              className="touch-target hidden items-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-medium transition hover:border-amber-400/70 hover:bg-amber-400/15 sm:inline-flex"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <Coffee className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              <span className="hidden lg:inline">Buy Me a Coffee</span>
              <span className="lg:hidden">Coffee</span>
            </a>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-7 sm:px-6 sm:py-9">
        {/* Hero Landing Header */}
        <section className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium" style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--surface-solid)" }}>
              <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
              <span>
                DataSF + Live Open311 · {report.dateRange.start} to {report.dateRange.end}
              </span>
            </div>
            <h1 className="font-display mt-3 text-3xl font-bold tracking-tight sm:text-4xl">
              San Francisco 311 Civic Analytics
            </h1>
            <p className="mt-2 text-sm leading-relaxed sm:text-base" style={{ color: "var(--text-secondary)" }}>
              Track citywide service demand, agency resolution speeds, peak call hours, recurring
              street hotspots, and neighborhood scorecards across{" "}
              <strong style={{ color: "var(--text-primary)" }}>
                {kpis.total.toLocaleString()}
              </strong>{" "}
              San Francisco 311 service requests.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* 30d vs 7d Window Switcher */}
            <div
              className="solid-surface inline-flex rounded-xl p-1 text-xs font-semibold"
              role="group"
              aria-label="Analytics timeframe"
            >
              <button
                type="button"
                aria-pressed={windowKey === "30d"}
                onClick={() => setWindowKey("30d")}
                className={`rounded-lg px-3.5 py-2 transition ${
                  windowKey === "30d"
                    ? "bg-slate-900 text-white shadow-sm dark:bg-slate-100 dark:text-slate-950"
                    : "hover:opacity-80"
                }`}
              >
                Last 30 Days
              </button>
              <button
                type="button"
                aria-pressed={windowKey === "7d"}
                onClick={() => setWindowKey("7d")}
                className={`rounded-lg px-3.5 py-2 transition ${
                  windowKey === "7d"
                    ? "bg-slate-900 text-white shadow-sm dark:bg-slate-100 dark:text-slate-950"
                    : "hover:opacity-80"
                }`}
              >
                Last 7 Days
              </button>
            </div>

            <Link
              href="/"
              className="touch-target inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-orange-500"
            >
              <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
              Open Live Map
            </Link>
          </div>
        </section>

        {/* Executive KPI Cards */}
        <section aria-label={`Key metrics for ${windowLabel}`} className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <article className="solid-surface rounded-2xl p-5">
            <div className="flex items-center justify-between text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
              <span>Total 311 Reports</span>
              <Activity className="h-4 w-4 text-orange-500" aria-hidden="true" />
            </div>
            <div className="font-mono-code mt-2 text-3xl font-bold tracking-tight">
              {kpis.total.toLocaleString()}
            </div>
            <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
              ~<strong style={{ color: "var(--text-primary)" }}>{kpis.avgPerDay.toLocaleString()}</strong>{" "}
              requests per day ({kpis.daysCovered}d)
            </p>
          </article>

          <article className="solid-surface rounded-2xl p-5">
            <div className="flex items-center justify-between text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
              <span>Resolution Rate</span>
              <CheckCircle2 className="h-4 w-4 text-emerald-500" aria-hidden="true" />
            </div>
            <div className="font-mono-code mt-2 text-3xl font-bold tracking-tight text-emerald-600 dark:text-emerald-400">
              {kpis.resolutionRatePct.toFixed(1)}%
            </div>
            <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
              <strong style={{ color: "var(--text-primary)" }}>{kpis.closed.toLocaleString()}</strong>{" "}
              closed of {kpis.total.toLocaleString()} filed
            </p>
          </article>

          <article className="solid-surface rounded-2xl p-5">
            <div className="flex items-center justify-between text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
              <span>Median Resolution Time</span>
              <Clock className="h-4 w-4 text-teal-600 dark:text-teal-400" aria-hidden="true" />
            </div>
            <div className="font-mono-code mt-2 text-3xl font-bold tracking-tight">
              {formatDurationHours(kpis.medianCloseHours)}
            </div>
            <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
              90% resolved within{" "}
              <strong style={{ color: "var(--text-primary)" }}>
                {formatDurationHours(kpis.p90CloseHours)}
              </strong>
            </p>
          </article>

          <article className="solid-surface rounded-2xl p-5">
            <div className="flex items-center justify-between text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
              <span>Active Open Backlog</span>
              <Hourglass className="h-4 w-4 text-amber-500" aria-hidden="true" />
            </div>
            <div className="font-mono-code mt-2 text-3xl font-bold tracking-tight text-amber-600 dark:text-amber-400">
              {kpis.open.toLocaleString()}
            </div>
            <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
              Median wait age:{" "}
              <strong style={{ color: "var(--text-primary)" }}>
                {formatDurationHours(kpis.medianOpenAgeHours)}
              </strong>
            </p>
          </article>
        </section>

        {/* Daily Volume Trend + 7x24 Activity Rhythm */}
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          <DailyTrendChart daily={active.daily} />
          <RhythmHeatmap matrix={active.heatmap} />
        </div>

        {/* Category SLAs + Agency Leaderboard */}
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          <CategorySlaPanel categories={active.categories} />
          <AgencyLeaderboard agencies={active.agencies} />
        </div>

        {/* Recurring Street Hotspots + Reporting Channels */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <section
            aria-labelledby="hotspots-heading"
            className="solid-surface rounded-2xl p-5 lg:col-span-2"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 id="hotspots-heading" className="font-display flex items-center gap-2 text-base font-bold">
                  <Flame className="h-4 w-4 text-orange-500" aria-hidden="true" />
                  Most Reported Streets &amp; Intersections
                </h2>
                <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
                  Top recurring SF locations in {windowLabel.toLowerCase()} — click any spot to inspect on the live map
                </p>
              </div>
            </div>

            <ul className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2" role="list">
              {active.hotspots.slice(0, 10).map((spot, idx) => {
                const cat = CATEGORY_BY_ID[spot.topCategory];
                const href = `/?lat=${spot.lat}&lng=${spot.lng}&zoom=17&neighborhood=${encodeURIComponent(spot.address)}`;
                return (
                  <li key={`${spot.address}-${idx}`}>
                    <Link
                      href={href}
                      className="group flex items-center justify-between gap-3 rounded-xl border p-3 text-xs transition hover:border-orange-500/60"
                      style={{ borderColor: "var(--border-subtle)" }}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 font-semibold group-hover:underline">
                          <MapPin className="h-3.5 w-3.5 shrink-0 text-orange-500" aria-hidden="true" />
                          <span className="truncate">{spot.address}</span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[11px]" style={{ color: "var(--text-secondary)" }}>
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: cat.color }}
                            aria-hidden="true"
                          />
                          <span className="truncate">
                            {spot.neighborhood || "San Francisco"} · {cat.shortLabel}
                          </span>
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="font-mono-code text-sm font-bold">{spot.count}</div>
                        <div className="text-[10px]" style={{ color: "var(--text-secondary)" }}>
                          {spot.open} open
                        </div>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>

          <section
            aria-labelledby="channels-heading"
            className="solid-surface flex flex-col justify-between rounded-2xl p-5"
          >
            <div>
              <h2 id="channels-heading" className="font-display flex items-center gap-2 text-base font-bold">
                <Smartphone className="h-4 w-4 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                How Residents Report
              </h2>
              <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
                Intake channel mix across {kpis.total.toLocaleString()} cases
              </p>

              <ul className="mt-4 space-y-3" role="list">
                {active.channels.map((ch) => (
                  <li key={ch.source} className="text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-medium">{ch.source}</span>
                      <span className="font-mono-code" style={{ color: "var(--text-secondary)" }}>
                        <strong style={{ color: "var(--text-primary)" }}>{ch.pct}%</strong> (
                        {ch.count.toLocaleString()})
                      </span>
                    </div>
                    <div
                      className="mt-1.5 h-2 w-full overflow-hidden rounded-full"
                      style={{ backgroundColor: "var(--surface-subtle)" }}
                    >
                      <div
                        className="h-full rounded-full bg-slate-900 dark:bg-slate-200"
                        style={{ width: `${Math.max(2, ch.pct)}%` }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <div
              className="mt-5 rounded-xl border p-3.5 text-xs"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "var(--surface-subtle)",
              }}
            >
              <p className="font-semibold">Spotted an issue on your block?</p>
              <p className="mt-0.5" style={{ color: "var(--text-secondary)" }}>
                Submit directly to official SF.gov intake channels with photos.
              </p>
              <button
                type="button"
                onClick={() => setReportModalOpen(true)}
                className="touch-target mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-orange-600 px-3 py-2 font-semibold text-white transition hover:bg-orange-500"
              >
                <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
                Report New Issue (SF.gov)
              </button>
            </div>
          </section>
        </div>

        {/* Full 118-Neighborhood Sortable Scorecard */}
        <NeighborhoodScorecard rows={active.neighborhoods} windowLabel={windowLabel} />
      </main>

      {/* Editorial Footer + Unified Nurty Labs Support & Feedback Pair */}
      <footer
        className="mt-8 border-t"
        style={{
          borderColor: "var(--border-subtle)",
          backgroundColor: "var(--surface-solid)",
        }}
      >
        <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-8 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-xl text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
            <p className="font-display text-sm font-bold" style={{ color: "var(--text-primary)" }}>
              SF 311 Pulse · Built by Nurty Labs
            </p>
            <p className="mt-1">
              Analytics generated {formatPostedAtLine(report.generatedAt)} by fusing San
              Francisco&apos;s live{" "}
              <a
                href="https://mobile311.sfgov.org/open311/v2/requests.json"
                target="_blank"
                rel="noopener noreferrer"
                className="underline decoration-dotted underline-offset-2"
              >
                Open311 v2 stream
              </a>{" "}
              with{" "}
              <a
                href="https://data.sfgov.org/City-Infrastructure/311-Cases/vw6y-z8j6"
                target="_blank"
                rel="noopener noreferrer"
                className="underline decoration-dotted underline-offset-2"
              >
                DataSF 311 Cases (vw6y-z8j6)
              </a>{" "}
              (PDDL open data). Resolution times reflect median hours between request timestamp and
              recorded closure.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={FEEDBACK_MAILTO_URL}
              className="touch-target inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition hover:opacity-85"
              style={{
                borderColor: "var(--border-strong)",
                backgroundColor: "var(--surface-subtle)",
              }}
            >
              <Mail className="h-3.5 w-3.5 text-orange-500" aria-hidden="true" />
              Send Feedback
            </a>

            <a
              href={BUY_ME_A_COFFEE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="touch-target inline-flex items-center gap-2 rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-semibold text-slate-950 shadow-sm transition hover:bg-amber-300"
            >
              <Coffee className="h-3.5 w-3.5" aria-hidden="true" />
              Buy Me a Coffee
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </a>

            <button
              type="button"
              onClick={handleCopyEmail}
              title={`Copy ${FEEDBACK_EMAIL}`}
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-medium transition hover:opacity-80"
              style={{ color: "var(--text-secondary)" }}
            >
              {copiedEmail ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
                  Copied email
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copy email
                </>
              )}
            </button>
          </div>
        </div>
      </footer>

      <ReportIssueModal open={reportModalOpen} onClose={() => setReportModalOpen(false)} />
    </div>
  );
}
