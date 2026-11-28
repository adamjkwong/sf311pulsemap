"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  BarChart3,
  Coffee,
  Info,
  Mail,
  Map as MapIcon,
  Moon,
  PlusCircle,
  RefreshCw,
  Sun,
} from "lucide-react";
import { ALL_CATEGORY_SET, CATEGORY_KEYS } from "@/lib/categories";
import {
  fetchLiveSocrataRange,
  fetchSingleCaseById,
  fetchStaticSnapshot,
  fetchSyncMeta,
} from "@/lib/data";
import { SF_DEFAULT_CENTER, SF_DEFAULT_ZOOM } from "@/lib/neighborhoods";
import { fetchLiveOpen311Recent, mergeLiveIncidents } from "@/lib/open311";
import { BUY_ME_A_COFFEE_URL, FEEDBACK_MAILTO_URL } from "@/lib/sfgov";
import {
  applyColorSchemeMeta,
  getStoredScheme,
  getSystemTheme,
  resolveTheme,
  storageKey,
  toggleColorScheme,
  type ColorSchemePreference,
  type ResolvedTheme,
} from "@/lib/theme";
import {
  formatRelativeAge,
  parseSfFloatingTimestamp,
  toSfDateInputValue,
} from "@/lib/time";
import type {
  CategoryId,
  Incident,
  MapVisualMode,
  SearchTarget,
  StatusFilter,
  SyncMeta,
  TimeWindow,
} from "@/lib/types";
import { AboutModal } from "./AboutModal";
import { CaseDrawer } from "./CaseDrawer";
import { FilterDock } from "./FilterDock";
import { PulseInsightsCard } from "./PulseInsightsCard";
import { PulseMap, type MapCameraCommand } from "./PulseMap";
import { ReportIssueModal } from "./ReportIssueModal";
import { SearchBar } from "./SearchBar";

function defaultCustomDates(): { start: string; end: string } {
  const end = new Date();
  const start = new Date(end.getTime() - 45 * 86_400_000);
  return {
    start: toSfDateInputValue(start),
    end: toSfDateInputValue(end),
  };
}

export function PulseApp() {
  // Core dataset caches
  const [meta, setMeta] = useState<SyncMeta | null>(null);
  const [snap72h, setSnap72h] = useState<Incident[] | null>(null);
  const [snap30d, setSnap30d] = useState<Incident[] | null>(null);
  const [liveIncidents, setLiveIncidents] = useState<Incident[]>([]);
  const [liveConnected, setLiveConnected] = useState(false);
  const [refreshingLive, setRefreshingLive] = useState(false);
  const [liveCustomIncidents, setLiveCustomIncidents] = useState<Incident[] | null>(null);
  const [liveTruncated, setLiveTruncated] = useState(false);

  // Live ticking clock so "Posted X minutes ago" stays fresh automatically
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Filter & map controls
  const [timeWindow, setTimeWindow] = useState<TimeWindow>("72h");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("open");
  const [visualMode, setVisualMode] = useState<MapVisualMode>("pins");
  const [photosOnly, setPhotosOnly] = useState(false);
  const [activeCategories, setActiveCategories] = useState<Set<CategoryId>>(
    () => new Set(ALL_CATEGORY_SET),
  );

  const initialDates = useMemo(() => defaultCustomDates(), []);
  const [customStart, setCustomStart] = useState(initialDates.start);
  const [customEnd, setCustomEnd] = useState(initialDates.end);
  const [customSourceMode, setCustomSourceMode] = useState<"static30d" | "live">("live");

  // UI & interaction state
  const [loadingData, setLoadingData] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedIncident, setSelectedIncident] = useState<Incident | null>(null);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [aboutModalOpen, setAboutModalOpen] = useState(false);
  const [insightsOpen, setInsightsOpen] = useState(false);
  const [cameraCommand, setCameraCommand] = useState<MapCameraCommand | null>(null);
  const [userLocation, setUserLocation] = useState<{ lng: number; lat: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Theme state synced with <meta name="color-scheme"> + OS preference + storage events
  const [schemePref, setSchemePref] = useState<ColorSchemePreference>("system");
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>("light");
  const resolvedTheme = resolveTheme(schemePref, systemTheme);

  const toastTimerRef = useRef<number | null>(null);
  const liveAbortRef = useRef<AbortController | null>(null);
  const deepLinkHandledRef = useRef(false);

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  const flyTo = useCallback((lng: number, lat: number, zoom: number) => {
    setCameraCommand({ lng, lat, zoom, nonce: Date.now() + Math.random() });
  }, []);

  // Initialize theme + listen to OS matchMedia change & cross-tab storage changes
  useEffect(() => {
    const pref = getStoredScheme();
    const sys = getSystemTheme();
    setSchemePref(pref);
    setSystemTheme(sys);
    applyColorSchemeMeta(pref);

    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const onMediaChange = (e: MediaQueryListEvent) => {
      setSystemTheme(e.matches ? "dark" : "light");
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === storageKey()) {
        const updated = getStoredScheme();
        setSchemePref(updated);
        applyColorSchemeMeta(updated);
      }
    };

    mediaQuery.addEventListener("change", onMediaChange);
    window.addEventListener("storage", onStorage);
    return () => {
      mediaQuery.removeEventListener("change", onMediaChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  // Tick `nowMs` every 30s so relative ages ("Posted 3 minutes ago") stay accurate in real time
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  // Step 1: Load freshest 72h snapshot + sync metadata immediately on page open
  useEffect(() => {
    const controller = new AbortController();
    setLoadingData(true);
    setLoadError(null);

    Promise.all([
      fetchStaticSnapshot("72h", controller.signal),
      fetchSyncMeta(controller.signal),
    ])
      .then(([snapshot72, syncMeta]) => {
        setSnap72h(snapshot72.incidents);
        if (syncMeta) setMeta(syncMeta);
        setLoadingData(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setLoadError(err instanceof Error ? err.message : "Could not load 72-hour SF 311 data.");
        setLoadingData(false);
      });

    return () => controller.abort();
  }, []);

  // Step 2: Top up immediately with SF's real-time Open311 v2 stream & poll every 90s while visible
  const pullLiveStream = useCallback(
    async (opts?: { manual?: boolean; pages?: number }) => {
      const manual = opts?.manual ?? false;
      const pages = opts?.pages ?? 4;
      setRefreshingLive(true);
      try {
        const snapshotLatestMs = snap72h?.[0]?.requestedEpochMs ?? 0;
        const { incidents: fresh } = await fetchLiveOpen311Recent({
          sinceEpochMs: snapshotLatestMs,
          maxPages: pages,
          pageSize: 200,
        });
        setLiveIncidents((prev) => {
          const { merged } = mergeLiveIncidents(prev, fresh);
          return merged;
        });
        setLiveConnected(true);
        setNowMs(Date.now());
        if (manual) {
          notify(`Live feed updated (${fresh.length.toLocaleString()} newest SF 311 reports checked)`);
        }
      } catch {
        if (manual) {
          notify("Could not reach live SF Open311 stream — showing latest synced snapshot.");
        }
      } finally {
        setRefreshingLive(false);
      }
    },
    [snap72h, notify],
  );

  useEffect(() => {
    if (!snap72h) return;
    let active = true;
    const controller = new AbortController();

    const snapshotLatestMs = snap72h[0]?.requestedEpochMs ?? 0;
    fetchLiveOpen311Recent({
      sinceEpochMs: snapshotLatestMs,
      maxPages: 5,
      pageSize: 200,
      signal: controller.signal,
    })
      .then(({ incidents: fresh }) => {
        if (!active) return;
        setLiveIncidents(fresh);
        setLiveConnected(true);
        setNowMs(Date.now());
      })
      .catch(() => {
        // Gracefully keep pre-synced snapshot if Open311 is temporarily unavailable
      });

    const intervalId = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      fetchLiveOpen311Recent({ maxPages: 1, pageSize: 200 })
        .then(({ incidents: fresh }) => {
          if (!active) return;
          setLiveIncidents((prev) => mergeLiveIncidents(prev, fresh).merged);
          setLiveConnected(true);
          setNowMs(Date.now());
        })
        .catch(() => {
          // Silent background poll retry on next tick
        });
    }, 90_000);

    return () => {
      active = false;
      controller.abort();
      window.clearInterval(intervalId);
    };
  }, [snap72h]);

  // Fuse real-time Open311 reports cleanly on top of 72h & 30d snapshots
  const merged72hResult = useMemo(
    () => mergeLiveIncidents(snap72h ?? [], liveIncidents),
    [snap72h, liveIncidents],
  );
  const merged30dResult = useMemo(
    () => (snap30d ? mergeLiveIncidents(snap30d, liveIncidents) : null),
    [snap30d, liveIncidents],
  );
  const newestCaseEpochMs = merged72hResult.merged[0]?.requestedEpochMs ?? 0;

  // Handle `?case=<id>` or `?lat=...&lng=...&zoom=...&neighborhood=...` deep links from /analytics or shares
  useEffect(() => {
    if (deepLinkHandledRef.current || !snap72h) return;
    deepLinkHandledRef.current = true;

    const params = new URLSearchParams(window.location.search);
    const latParam = Number(params.get("lat"));
    const lngParam = Number(params.get("lng"));
    const zoomParam = Number(params.get("zoom"));
    const nbParam = params.get("neighborhood")?.trim();
    if (
      Number.isFinite(latParam) &&
      Number.isFinite(lngParam) &&
      latParam >= 37.68 &&
      latParam <= 37.84 &&
      lngParam >= -122.53 &&
      lngParam <= -122.34
    ) {
      flyTo(lngParam, latParam, Number.isFinite(zoomParam) && zoomParam > 10 ? zoomParam : 15);
      if (nbParam) {
        notify(`Focused on ${nbParam}`);
      }
    }

    const caseId = params.get("case")?.trim();
    if (!caseId) return;

    const localMatch = snap72h.find((item) => item.id === caseId);
    if (localMatch) {
      setSelectedIncident(localMatch);
      flyTo(localMatch.lng, localMatch.lat, 17);
      return;
    }

    fetchSingleCaseById(caseId)
      .then((found) => {
        if (found) {
          setSelectedIncident(found);
          flyTo(found.lng, found.lat, 17);
          notify(`Loaded shared SF311 case #${found.id} from DataSF`);
        }
      })
      .catch(() => {
        // Ignore invalid shared IDs
      });
  }, [snap72h, flyTo, notify]);

  // Helper to lazily load the 30d static rollup on demand and cache it in memory
  const ensure30dLoaded = useCallback(async (): Promise<Incident[] | null> => {
    if (snap30d) return snap30d;
    setLoadingData(true);
    setLoadError(null);
    try {
      const result = await fetchStaticSnapshot("30d");
      setSnap30d(result.incidents);
      setLoadingData(false);
      return result.incidents;
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : "Failed to load 30-day rollup snapshot.");
      setLoadingData(false);
      return null;
    }
  }, [snap30d]);

  const runCustomRange = useCallback(
    async (startDate: string, endDate: string) => {
      setCustomStart(startDate);
      setCustomEnd(endDate);
      setLoadError(null);

      // Check if the selected range fits cleanly inside our static 30d rollup
      const cutoff30d = meta?.windows?.["30d"]?.cutoffIso?.slice(0, 10);
      if (cutoff30d && startDate >= cutoff30d) {
        setCustomSourceMode("static30d");
        setLiveTruncated(false);
        await ensure30dLoaded();
        return;
      }

      // Beyond 30 days -> query DataSF Socrata API directly from the browser
      setCustomSourceMode("live");
      liveAbortRef.current?.abort();
      const controller = new AbortController();
      liveAbortRef.current = controller;

      setLoadingData(true);
      try {
        const result = await fetchLiveSocrataRange(startDate, endDate, controller.signal);
        setLiveCustomIncidents(result.incidents);
        setLiveTruncated(result.truncated);
        setLoadingData(false);
        notify(
          `Loaded ${result.incidents.length.toLocaleString()} historical cases directly from DataSF`,
        );
      } catch (err: unknown) {
        if (controller.signal.aborted) return;
        setLoadError(
          err instanceof Error
            ? err.message
            : "DataSF live query failed. Please retry or narrow the date range.",
        );
        setLoadingData(false);
      }
    },
    [meta, ensure30dLoaded, notify],
  );

  const handleTimeWindowChange = useCallback(
    async (next: TimeWindow) => {
      setTimeWindow(next);
      setLoadError(null);

      if (next === "7d" || next === "30d") {
        await ensure30dLoaded();
      } else if (next === "custom") {
        if (!liveCustomIncidents) {
          await runCustomRange(customStart, customEnd);
        }
      }
    },
    [ensure30dLoaded, liveCustomIncidents, runCustomRange, customStart, customEnd],
  );

  // Determine the active time-scoped incident pool BEFORE category filtering (so category pill counts are accurate!)
  const timeAndStatusFiltered = useMemo(() => {
    let source: Incident[] = [];
    if (timeWindow === "24h" || timeWindow === "72h") {
      source = merged72hResult.merged;
    } else if (timeWindow === "7d" || timeWindow === "30d") {
      source = merged30dResult?.merged ?? merged72hResult.merged;
    } else {
      source =
        customSourceMode === "static30d"
          ? (merged30dResult?.merged ?? [])
          : (liveCustomIncidents ?? []);
    }

    if (source.length === 0) return [];

    // Anchor relative windows to current wall clock (or newest report if offline/stale)
    let anchorMs = nowMs;
    const latestInSource = source[0]?.requestedEpochMs ?? 0;
    if (latestInSource > 0 && anchorMs - latestInSource > 12 * 3600 * 1000) {
      anchorMs = latestInSource;
    }

    let minEpochMs = 0;
    let maxEpochMs = Number.POSITIVE_INFINITY;

    if (timeWindow === "24h") {
      minEpochMs = anchorMs - 24 * 3600 * 1000;
    } else if (timeWindow === "72h") {
      minEpochMs = anchorMs - 72 * 3600 * 1000;
    } else if (timeWindow === "7d") {
      minEpochMs = anchorMs - 7 * 86_400 * 1000;
    } else if (timeWindow === "custom" && customSourceMode === "static30d") {
      minEpochMs = parseSfFloatingTimestamp(`${customStart}T00:00:00`);
      maxEpochMs = parseSfFloatingTimestamp(`${customEnd}T23:59:59`);
    }

    const out: Incident[] = [];
    for (let i = 0; i < source.length; i++) {
      const item = source[i];
      if (statusFilter === "open" && item.status !== "Open") continue;
      if (minEpochMs > 0 && item.requestedEpochMs < minEpochMs) continue;
      if (maxEpochMs < Number.POSITIVE_INFINITY && item.requestedEpochMs > maxEpochMs) continue;
      out.push(item);
    }
    return out;
  }, [
    timeWindow,
    merged72hResult.merged,
    merged30dResult,
    liveCustomIncidents,
    customSourceMode,
    customStart,
    customEnd,
    statusFilter,
    nowMs,
  ]);

  // Count how many cases in the active time + status window include submitted photos
  const photoAvailableCount = useMemo(() => {
    let count = 0;
    for (let i = 0; i < timeAndStatusFiltered.length; i++) {
      if (timeAndStatusFiltered[i].mediaUrl) count++;
    }
    return count;
  }, [timeAndStatusFiltered]);

  // Apply optional Photos Only filter before counting categories
  const photoScopedIncidents = useMemo(() => {
    if (!photosOnly) return timeAndStatusFiltered;
    return timeAndStatusFiltered.filter((item) => Boolean(item.mediaUrl));
  }, [timeAndStatusFiltered, photosOnly]);

  // Compute live counts per category for the current time + status + photo filter
  const categoryCounts = useMemo(() => {
    const counts: Record<CategoryId, number> = {
      abandoned_vehicles: 0,
      drains_hazards: 0,
      cleaning: 0,
      blocked_curbs: 0,
      trees_lights: 0,
      other: 0,
    };
    for (let i = 0; i < photoScopedIncidents.length; i++) {
      counts[photoScopedIncidents[i].category]++;
    }
    return counts;
  }, [photoScopedIncidents]);

  // Apply category checkbox filter
  const visibleIncidents = useMemo(() => {
    if (activeCategories.size === 0) return [];
    if (activeCategories.size === CATEGORY_KEYS.length) {
      return photoScopedIncidents;
    }
    return photoScopedIncidents.filter((item) => activeCategories.has(item.category));
  }, [photoScopedIncidents, activeCategories]);

  // Intuitive standard checkbox toggle: clicking a checked category unchecks it, clicking unchecked checks it
  const handleToggleCategory = useCallback((id: CategoryId) => {
    setActiveCategories((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const handleSoloCategory = useCallback((id: CategoryId) => {
    setActiveCategories(new Set([id]));
  }, []);

  const handleSelectAllCategories = useCallback(() => {
    setActiveCategories(new Set(ALL_CATEGORY_SET));
  }, []);

  const handleClearCategories = useCallback(() => {
    setActiveCategories(new Set());
  }, []);

  const handleToggleTheme = useCallback(() => {
    const nextPref = toggleColorScheme();
    setSchemePref(nextPref);
  }, []);

  const handleSearchTarget = useCallback(
    (target: SearchTarget) => {
      flyTo(target.lng, target.lat, target.zoom);
      if (target.caseId) {
        const found =
          visibleIncidents.find((i) => i.id === target.caseId) ??
          timeAndStatusFiltered.find((i) => i.id === target.caseId) ??
          snap72h?.find((i) => i.id === target.caseId);
        if (found) {
          setSelectedIncident(found);
        }
      }
    },
    [flyTo, visibleIncidents, timeAndStatusFiltered, snap72h],
  );

  const handleLocateMe = useCallback(() => {
    if (!("geolocation" in navigator)) {
      notify("Geolocation is not supported by your browser.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const { latitude, longitude } = pos.coords;
        const inSf =
          latitude >= 37.68 && latitude <= 37.84 && longitude >= -122.53 && longitude <= -122.34;
        if (!inSf) {
          notify("Your location appears outside San Francisco — staying centered on SF.");
          return;
        }
        setUserLocation({ lng: longitude, lat: latitude });
        flyTo(longitude, latitude, 16);
        notify("Centered on your current San Francisco block.");
      },
      () => {
        setLocating(false);
        notify("Could not access location. Check browser location permissions.");
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }, [flyTo, notify]);

  const handleResetView = useCallback(() => {
    flyTo(SF_DEFAULT_CENTER[0], SF_DEFAULT_CENTER[1], SF_DEFAULT_ZOOM);
  }, [flyTo]);

  const handleSelectIncident = useCallback((incident: Incident | null) => {
    setSelectedIncident(incident);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (incident) {
        url.searchParams.set("case", incident.id);
      } else {
        url.searchParams.delete("case");
      }
      window.history.replaceState({}, "", url.toString());
    }
  }, []);

  const activeSourceLabel =
    timeWindow === "24h" || timeWindow === "72h"
      ? liveConnected
        ? "Live SF Open311 + 72h Snapshot"
        : "Static 72h Snapshot (latest-72h.json)"
      : timeWindow === "7d" || timeWindow === "30d" || customSourceMode === "static30d"
        ? liveConnected
          ? "Live SF Open311 + 30d Rollup"
          : "Static 30d Rollup (rolling-30d.json)"
        : `Live DataSF Socrata Query (${customStart} → ${customEnd})`;

  return (
    <div className="relative h-dvh w-dvw overflow-hidden">
      {/* Full-Viewport Interactive Map */}
      <main id="sf-pulse-map" className="h-full w-full">
        <h1 className="visually-hidden">
          SF 311 Pulse — Live San Francisco 311 Interactive Neighborhood Map
        </h1>
        <PulseMap
          incidents={visibleIncidents}
          nowMs={nowMs}
          selectedIncident={selectedIncident}
          onSelectIncident={handleSelectIncident}
          visualMode={visualMode}
          resolvedTheme={resolvedTheme}
          cameraCommand={cameraCommand}
          userLocation={userLocation}
          locating={locating}
          onLocateMe={handleLocateMe}
          onResetView={handleResetView}
        />
      </main>

      {/* Top Floating HUD: Header Navigation + Filters */}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-20 flex flex-col gap-2 px-3 pt-3 sm:px-4 sm:pt-3.5">
        <header className="glass-surface pointer-events-auto flex items-center gap-2 rounded-2xl px-3 py-2 sm:gap-3 sm:px-3.5">
          {/* Brand + Live Freshness Indicator */}
          <button
            type="button"
            onClick={() => setAboutModalOpen(true)}
            className="flex shrink-0 items-center gap-2.5 rounded-xl pr-1 text-left transition hover:opacity-85"
            aria-label="SF 311 Pulse — open live data freshness and about dialog"
          >
            <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-900 shadow-sm dark:bg-emerald-500/20">
              <span
                className={`animate-pulse-beacon absolute inline-flex h-4 w-4 rounded-full ${
                  liveConnected ? "bg-emerald-500/50" : "bg-orange-500/45"
                }`}
                aria-hidden="true"
              />
              <span
                className={`relative h-2.5 w-2.5 rounded-full ${
                  liveConnected ? "bg-emerald-400" : "bg-orange-500"
                }`}
                aria-hidden="true"
              />
            </span>
            <span className="hidden sm:block">
              <span className="font-display block text-sm font-bold leading-none tracking-tight">
                SF 311 Pulse
              </span>
              <span
                className="mt-0.5 block text-[11px] leading-none"
                style={{ color: "var(--text-secondary)" }}
              >
                {newestCaseEpochMs
                  ? `${liveConnected ? "Live · " : ""}Latest ${formatRelativeAge(newestCaseEpochMs, nowMs)}`
                  : "San Francisco Live"}
              </span>
            </span>
          </button>

          {/* Primary Route Navigation (Live Map <-> Analytics Landing Page) */}
          <nav aria-label="Primary" className="hidden shrink-0 items-center md:inline-flex">
            <ul
              className="inline-flex items-center gap-0.5 rounded-xl border p-0.5 text-xs font-medium"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "var(--surface-subtle)",
              }}
            >
              <li>
                <Link
                  href="/"
                  aria-current="page"
                  className="nav-route-link inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 transition"
                >
                  <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
                  Map
                </Link>
              </li>
              <li>
                <Link
                  href="/analytics"
                  className="nav-route-link inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 transition hover:opacity-85"
                >
                  <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                  Analytics
                </Link>
              </li>
            </ul>
          </nav>

          {/* Search Bar */}
          <SearchBar incidents={visibleIncidents} onSelectTarget={handleSearchTarget} />

          {/* Action Buttons */}
          <nav aria-label="Utility actions" className="ml-auto flex shrink-0 items-center gap-1.5">
            <Link
              href="/analytics"
              aria-label="Open SF 311 Analytics page"
              title="30-day SF 311 Analytics & Neighborhood Scorecard"
              className="touch-target inline-flex h-9 w-9 items-center justify-center rounded-xl border transition hover:bg-black/5 dark:hover:bg-white/10 md:hidden"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <BarChart3 className="h-4 w-4 text-orange-500" aria-hidden="true" />
            </Link>
            <button
              type="button"
              onClick={() => pullLiveStream({ manual: true, pages: 2 })}
              disabled={refreshingLive}
              aria-label="Refresh live SF 311 feed"
              title="Pull latest real-time SF 311 reports"
              className="touch-target inline-flex h-9 w-9 items-center justify-center rounded-xl border transition hover:bg-black/5 disabled:opacity-60 dark:hover:bg-white/10"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <RefreshCw
                className={`h-4 w-4 ${refreshingLive ? "animate-spin text-emerald-500" : ""}`}
                aria-hidden="true"
              />
            </button>
            <button
              type="button"
              onClick={() => setInsightsOpen((v) => !v)}
              aria-pressed={insightsOpen}
              aria-label="Toggle neighborhood pulse breakdown"
              title="Neighborhood Pulse breakdown"
              className={`touch-target inline-flex h-9 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition ${
                insightsOpen
                  ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950"
                  : "hover:bg-black/5 dark:hover:bg-white/10"
              }`}
              style={!insightsOpen ? { borderColor: "var(--border-subtle)" } : undefined}
            >
              <BarChart3 className="h-4 w-4" aria-hidden="true" />
              <span className="hidden lg:inline">Pulse</span>
            </button>

            {/* Two-state Theme Toggle (modern-web-guidance compliant) */}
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

            <button
              type="button"
              onClick={() => setAboutModalOpen(true)}
              aria-label="About and data freshness"
              title="About SF 311 Pulse & Data Freshness"
              className="touch-target inline-flex h-9 w-9 items-center justify-center rounded-xl border transition hover:bg-black/5 dark:hover:bg-white/10"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <Info className="h-4 w-4" aria-hidden="true" />
            </button>

            {/* One-Click Send Feedback (Nurty Labs Standard CTA) */}
            <a
              href={FEEDBACK_MAILTO_URL}
              title="Send feedback or report a bug via email"
              aria-label="Send Feedback"
              className="touch-target hidden items-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-medium transition hover:bg-black/5 dark:hover:bg-white/10 lg:inline-flex"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <Mail className="h-3.5 w-3.5 text-orange-500" aria-hidden="true" />
              <span className="hidden xl:inline">Send Feedback</span>
              <span className="xl:hidden">Feedback</span>
            </a>

            {/* One-Click Buy Me a Coffee Support Link (Nurty Labs Standard CTA) */}
            <a
              href={BUY_ME_A_COFFEE_URL}
              target="_blank"
              rel="noopener noreferrer"
              title="Support SF 311 Pulse on Buy Me a Coffee"
              className="touch-target hidden items-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-medium transition hover:border-amber-400/70 hover:bg-amber-400/15 sm:inline-flex"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <Coffee className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              <span className="hidden xl:inline">Buy Me a Coffee</span>
              <span className="xl:hidden">Coffee</span>
            </a>
          </nav>
        </header>

        {/* Filter Dock */}
        <div className={selectedIncident ? "md:pr-[26rem] transition-all duration-200" : "transition-all duration-200"}>
          <FilterDock
            timeWindow={timeWindow}
            onTimeWindowChange={handleTimeWindowChange}
            statusFilter={statusFilter}
            onStatusFilterChange={setStatusFilter}
            visualMode={visualMode}
            onVisualModeChange={setVisualMode}
            photosOnly={photosOnly}
            onPhotosOnlyChange={setPhotosOnly}
            photoAvailableCount={photoAvailableCount}
            activeCategories={activeCategories}
            onToggleCategory={handleToggleCategory}
            onSoloCategory={handleSoloCategory}
            onSelectAllCategories={handleSelectAllCategories}
            onClearCategories={handleClearCategories}
            categoryCounts={categoryCounts}
            totalVisibleCount={visibleIncidents.length}
            loadingData={loadingData}
            customStart={customStart}
            customEnd={customEnd}
            onApplyCustomRange={runCustomRange}
            liveTruncated={liveTruncated}
          />
        </div>

        {/* Error Alert Banner */}
        {loadError ? (
          <div
            role="alert"
            className="glass-surface pointer-events-auto flex max-w-lg items-center gap-2.5 rounded-xl border-rose-500/40 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300"
          >
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="flex-1">{loadError}</span>
            <button
              type="button"
              onClick={() => handleTimeWindowChange(timeWindow)}
              className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-semibold hover:opacity-80"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              Retry
            </button>
          </div>
        ) : null}

        {/* Optional Neighborhood Pulse Breakdown Card */}
        <PulseInsightsCard
          open={insightsOpen}
          onClose={() => setInsightsOpen(false)}
          incidents={visibleIncidents}
          nowMs={nowMs}
          categoryCounts={categoryCounts}
          onJumpNeighborhood={(name, lng, lat) => {
            flyTo(lng, lat, 14.8);
            notify(`Focused on ${name}`);
          }}
          onSelectIncident={(incident) => {
            handleSelectIncident(incident);
            flyTo(incident.lng, incident.lat, 16.8);
          }}
        />
      </div>

      {/* Prominent Floating CTA: Report New Issue (SF.gov) */}
      <div className="pointer-events-none fixed bottom-8 left-3 right-16 z-20 flex items-center justify-start sm:bottom-6 sm:left-4 sm:right-auto">
        <button
          type="button"
          onClick={() => setReportModalOpen(true)}
          className="pointer-events-auto touch-target inline-flex items-center gap-2 rounded-full bg-orange-600 px-4 py-3 text-sm font-semibold text-white shadow-xl shadow-orange-600/25 transition hover:-translate-y-0.5 hover:bg-orange-500 active:translate-y-0"
        >
          <PlusCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Report New Issue</span>
          <span className="hidden rounded-full bg-white/20 px-2 py-0.5 text-[11px] font-medium sm:inline">
            SF.gov
          </span>
        </button>
      </div>

      {/* Polite Live Region Toast */}
      <div
        aria-live="polite"
        aria-atomic="true"
        className="pointer-events-none fixed bottom-20 left-1/2 z-40 -translate-x-1/2"
      >
        {toast ? (
          <div className="solid-surface rounded-full px-4 py-2 text-xs font-medium">
            {toast}
          </div>
        ) : null}
      </div>

      {/* Pin Inspection Drawer (Desktop right panel / Mobile bottom sheet) */}
      <CaseDrawer
        incident={selectedIncident}
        nowMs={nowMs}
        onClose={() => handleSelectIncident(null)}
        onNotify={notify}
      />

      {/* Native <dialog> Modals */}
      <ReportIssueModal open={reportModalOpen} onClose={() => setReportModalOpen(false)} />
      <AboutModal
        open={aboutModalOpen}
        onClose={() => setAboutModalOpen(false)}
        meta={meta}
        activeSourceLabel={activeSourceLabel}
        newestCaseEpochMs={newestCaseEpochMs}
        liveAddedCount={merged72hResult.addedCount}
        liveConnected={liveConnected}
        nowMs={nowMs}
      />
    </div>
  );
}
