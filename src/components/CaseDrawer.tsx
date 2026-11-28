"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Building2,
  Camera,
  Check,
  Clock,
  Copy,
  MapPin,
  Share2,
  X,
} from "lucide-react";
import { CATEGORY_BY_ID, formatSubtype, shortAgencyCode } from "@/lib/categories";
import { fetchSingleCaseById } from "@/lib/data";
import { SF311_TRACK_CASE_URL } from "@/lib/sfgov";
import { formatPostedAtLine, formatRelativeAge } from "@/lib/time";
import type { Incident } from "@/lib/types";

interface CaseDrawerProps {
  incident: Incident | null;
  nowMs: number;
  onClose: () => void;
  onNotify: (message: string) => void;
}

export function CaseDrawer({ incident, nowMs, onClose, onNotify }: CaseDrawerProps) {
  const [copiedId, setCopiedId] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [resolvedMediaUrl, setResolvedMediaUrl] = useState<string>("");
  const [imageFailed, setImageFailed] = useState(false);
  const touchStartYRef = useRef<number | null>(null);

  // Close on Escape key
  useEffect(() => {
    if (!incident) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [incident, onClose]);

  // Reset copy state & lazily look up mediaUrl for 30d incidents that omitted media URLs to stay lean
  useEffect(() => {
    setCopiedId(false);
    setCopiedShare(false);
    setImageFailed(false);

    if (!incident) {
      setResolvedMediaUrl("");
      return;
    }

    if (incident.mediaUrl) {
      setResolvedMediaUrl(incident.mediaUrl);
      return;
    }

    setResolvedMediaUrl("");
    const controller = new AbortController();
    fetchSingleCaseById(incident.id, controller.signal)
      .then((fresh) => {
        if (fresh?.mediaUrl) {
          setResolvedMediaUrl(fresh.mediaUrl);
        }
      })
      .catch(() => {
        // Non-critical enhancement
      });

    return () => controller.abort();
  }, [incident]);

  if (!incident) return null;

  const catMeta = CATEGORY_BY_ID[incident.category];
  const subtypeLabel = formatSubtype(incident.serviceSubtype);
  const agencyBadge = shortAgencyCode(incident.agency);
  const isDirectImage = /\.(jpe?g|png|webp|gif)(\?|#|$)/i.test(resolvedMediaUrl);

  const handleCopyId = async () => {
    try {
      await navigator.clipboard.writeText(incident.id);
      setCopiedId(true);
      onNotify(`Copied SF311 case #${incident.id}`);
      window.setTimeout(() => setCopiedId(false), 1800);
    } catch {
      onNotify(`Case ID: ${incident.id}`);
    }
  };

  const handleSharePin = async () => {
    const shareUrl = `${window.location.origin}${window.location.pathname}?case=${encodeURIComponent(incident.id)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedShare(true);
      onNotify("Copied direct pin link to clipboard");
      window.setTimeout(() => setCopiedShare(false), 1800);
    } catch {
      onNotify(shareUrl);
    }
  };

  return (
    <aside
      aria-label={`SF 311 Case ${incident.id} details`}
      onTouchStart={(e) => {
        touchStartYRef.current = e.touches[0]?.clientY ?? null;
      }}
      onTouchEnd={(e) => {
        const startY = touchStartYRef.current;
        const endY = e.changedTouches[0]?.clientY ?? null;
        if (startY !== null && endY !== null && endY - startY > 85) {
          onClose();
        }
        touchStartYRef.current = null;
      }}
      className="solid-surface pointer-events-auto fixed bottom-0 left-0 right-0 z-30 flex max-h-[74svh] flex-col overflow-hidden rounded-t-3xl md:bottom-4 md:left-auto md:right-4 md:top-[4.75rem] md:max-h-none md:w-[25rem] md:rounded-2xl"
    >
      {/* Category Color Accent Bar */}
      <div className="h-1.5 w-full shrink-0" style={{ backgroundColor: catMeta.color }} aria-hidden="true" />

      {/* Mobile Swipe Handle */}
      <div className="flex justify-center pt-2 md:hidden" aria-hidden="true">
        <div
          className="h-1 w-10 rounded-full"
          style={{ backgroundColor: "var(--border-strong)" }}
        />
      </div>

      {/* Header */}
      <div
        className="flex items-start justify-between gap-3 border-b px-5 pb-3.5 pt-3.5"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
              style={{
                backgroundColor: `color-mix(in srgb, ${catMeta.color} 15%, transparent)`,
                color: catMeta.color,
              }}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: catMeta.color }}
                aria-hidden="true"
              />
              {catMeta.shortLabel}
            </span>

            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                incident.status === "Open"
                  ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                  : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  incident.status === "Open" ? "bg-amber-500" : "bg-emerald-500"
                }`}
                aria-hidden="true"
              />
              {incident.status}
            </span>
          </div>

          <h2 className="font-display mt-2 text-base font-bold leading-snug">
            {subtypeLabel || incident.serviceName || "311 Service Request"}
          </h2>

          {subtypeLabel && incident.serviceName && subtypeLabel.toLowerCase() !== incident.serviceName.toLowerCase() ? (
            <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
              {incident.serviceName}
            </p>
          ) : null}
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close case details"
          className="touch-target inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition hover:opacity-80"
          style={{
            borderColor: "var(--border-subtle)",
            backgroundColor: "var(--surface-subtle)",
          }}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="thin-scrollbar min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 text-sm">
        {/* Posted Relative Age + Exact Time & Date */}
        <div
          className="flex items-start gap-3 rounded-xl border p-3"
          style={{
            borderColor: "var(--border-subtle)",
            backgroundColor: "var(--surface-subtle)",
          }}
        >
          <Clock className="mt-0.5 h-4 w-4 shrink-0 text-orange-500" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">
                Posted {formatRelativeAge(incident.requestedEpochMs, nowMs)}
              </span>
              {incident.isLive || incident.source === "SF311 Live" ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                  Live Feed
                </span>
              ) : null}
            </div>
            <div className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
              Posted at {formatPostedAtLine(incident.requestedEpochMs || incident.requestedAt)}
            </div>
            {incident.closedAt ? (
              <div className="mt-1 text-xs text-emerald-700 dark:text-emerald-400">
                Closed at {formatPostedAtLine(incident.closedAt)}
              </div>
            ) : incident.updatedAt && incident.updatedAt !== incident.requestedAt ? (
              <div className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
                Updated at {formatPostedAtLine(incident.updatedAt)}
              </div>
            ) : null}
          </div>
        </div>

        {/* Location */}
        <div className="flex items-start gap-3">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0 opacity-70" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-medium uppercase tracking-wide" style={{ color: "var(--text-secondary)" }}>
              Location
            </div>
            <div className="mt-0.5 font-medium">
              {incident.address || "Address not specified"}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
              {incident.neighborhood ? <span>{incident.neighborhood}</span> : null}
              {incident.neighborhood && incident.district ? <span>·</span> : null}
              {incident.district ? <span>Supervisor District {incident.district}</span> : null}
            </div>
          </div>
        </div>

        {/* Agency Responsible */}
        <div className="flex items-start gap-3">
          <Building2 className="mt-0.5 h-4 w-4 shrink-0 opacity-70" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-medium uppercase tracking-wide" style={{ color: "var(--text-secondary)" }}>
              Responsible Agency
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-slate-900 px-2 py-0.5 font-mono-code text-[11px] font-semibold text-white dark:bg-slate-100 dark:text-slate-950">
                {agencyBadge}
              </span>
              <span className="text-xs font-medium">
                {incident.agency || "San Francisco 311"}
              </span>
            </div>
          </div>
        </div>

        {/* Service Details & Status Notes */}
        {incident.serviceDetails || incident.statusNotes ? (
          <div
            className="space-y-2.5 rounded-xl border p-3.5 text-xs"
            style={{ borderColor: "var(--border-subtle)" }}
          >
            {incident.serviceDetails ? (
              <div>
                <div className="text-[11px] font-medium uppercase tracking-wide" style={{ color: "var(--text-secondary)" }}>
                  Service Details
                </div>
                <p className="mt-0.5 leading-relaxed">
                  {incident.serviceDetails.replace(/\b[a-z]+(?:_[a-z0-9]+)+\b/g, (token) =>
                    formatSubtype(token),
                  )}
                </p>
              </div>
            ) : null}

            {incident.statusNotes ? (
              <div>
                <div className="text-[11px] font-medium uppercase tracking-wide" style={{ color: "var(--text-secondary)" }}>
                  Status Notes
                </div>
                <p className="mt-0.5 leading-relaxed">{incident.statusNotes}</p>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Attached SF311 Media Photo (when present) */}
        {resolvedMediaUrl ? (
          <div className="space-y-2">
            {isDirectImage && !imageFailed ? (
              <a
                href={resolvedMediaUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="group relative block overflow-hidden rounded-xl border"
                style={{ borderColor: "var(--border-subtle)" }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={resolvedMediaUrl}
                  alt={`Submitted photo for SF 311 case ${incident.id}`}
                  loading="lazy"
                  onError={() => setImageFailed(true)}
                  className="max-h-56 w-full bg-slate-200 object-cover transition group-hover:scale-[1.02] dark:bg-slate-800"
                />
                <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-full bg-black/70 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-sm">
                  <Camera className="h-3 w-3" aria-hidden="true" />
                  Full Photo
                  <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                </span>
              </a>
            ) : (
              <a
                href={resolvedMediaUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs font-medium transition hover:opacity-80"
                style={{
                  borderColor: "var(--border-subtle)",
                  backgroundColor: "var(--surface-subtle)",
                }}
              >
                <span className="inline-flex items-center gap-2">
                  <Camera className="h-4 w-4 text-orange-500" aria-hidden="true" />
                  View Submitted Photo Attachment
                </span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            )}
          </div>
        ) : null}

        {/* Case ID & Source Row */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-xs"
          style={{
            borderColor: "var(--border-subtle)",
            color: "var(--text-secondary)",
          }}
        >
          <button
            type="button"
            onClick={handleCopyId}
            className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono-code text-xs font-medium transition hover:opacity-80"
            style={{
              borderColor: "var(--border-subtle)",
              color: "var(--text-primary)",
            }}
          >
            #{incident.id}
            {copiedId ? (
              <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5 opacity-60" aria-hidden="true" />
            )}
          </button>
          {incident.source ? <span>Via {incident.source}</span> : null}
        </div>
      </div>

      {/* Footer Actions */}
      <div
        className="flex shrink-0 items-center gap-2 border-t px-5 pb-[max(0.875rem,env(safe-area-inset-bottom))] pt-3.5"
        style={{
          borderColor: "var(--border-subtle)",
          backgroundColor: "var(--surface-solid)",
        }}
      >
        <a
          href={SF311_TRACK_CASE_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="touch-target inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white transition hover:opacity-90 dark:bg-slate-100 dark:text-slate-950"
        >
          Track Official Case on SF311
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
        </a>

        <button
          type="button"
          onClick={handleSharePin}
          aria-label="Copy shareable link to this pin"
          title="Copy shareable pin link"
          className="touch-target inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition hover:opacity-80"
          style={{
            borderColor: "var(--border-subtle)",
            backgroundColor: "var(--surface-subtle)",
          }}
        >
          {copiedShare ? (
            <Check className="h-4 w-4 text-emerald-500" aria-hidden="true" />
          ) : (
            <Share2 className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>
    </aside>
  );
}
