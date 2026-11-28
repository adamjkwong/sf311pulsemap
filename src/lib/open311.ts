import { agencyFromServiceCode, normalizeCategory } from "./categories";
import { parseSfFloatingTimestamp } from "./time";
import type { Incident } from "./types";

export const SF_OPEN311_REQUESTS_URL = "https://mobile311.sfgov.org/open311/v2/requests.json";

const SF_LAT_MIN = 37.68;
const SF_LAT_MAX = 37.84;
const SF_LNG_MIN = -122.53;
const SF_LNG_MAX = -122.34;

interface Open311RawRecord {
  service_request_id?: string;
  status?: string;
  status_notes?: string;
  service_name?: string;
  service_code?: string;
  requested_datetime?: string;
  updated_datetime?: string;
  address?: string;
  lat?: number | string;
  long?: number | string;
  media_url?: string;
  details?: Record<string, string>;
  attributes?: Array<{ label?: string; value?: string; name?: string; code?: string }>;
}

/**
 * Extract only safe civic issue subtype from Open311 `details` / `attributes`,
 * deliberately omitting sensitive fields such as license plate numbers.
 */
function extractSafeSubtype(rec: Open311RawRecord): string {
  if (rec.details) {
    for (const [key, val] of Object.entries(rec.details)) {
      const lower = key.toLowerCase();
      if (
        (lower.includes("nature_of_request") ||
          lower.includes("nature") ||
          lower.includes("type_of_issue") ||
          lower.includes("issue_type")) &&
        val
      ) {
        return String(val).trim();
      }
    }
  }
  if (Array.isArray(rec.attributes)) {
    for (const attr of rec.attributes) {
      const label = (attr.label ?? "").toLowerCase();
      const name = (attr.name ?? "").toLowerCase();
      if (
        (label.includes("nature") || label.includes("type of issue") || name.includes("nature")) &&
        attr.value
      ) {
        return String(attr.value).trim();
      }
    }
  }
  return "";
}

function parseOpen311Record(rec: Open311RawRecord): Incident | null {
  const id = String(rec.service_request_id ?? "").trim();
  if (!id) return null;

  const lat = Number(rec.lat);
  const lng = Number(rec.long);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat === 0 ||
    lng === 0 ||
    lat < SF_LAT_MIN ||
    lat > SF_LAT_MAX ||
    lng < SF_LNG_MIN ||
    lng > SF_LNG_MAX
  ) {
    return null;
  }

  const reqAt = (rec.requested_datetime ?? "").trim();
  const reqMs = parseSfFloatingTimestamp(reqAt);
  if (!reqMs) return null;

  const updAt = (rec.updated_datetime ?? "").trim();
  const isClosed = (rec.status ?? "").trim().toLowerCase() === "closed";

  const serviceName = (rec.service_name ?? "").trim();
  const serviceCode = (rec.service_code ?? "").trim();
  const serviceSubtype = extractSafeSubtype(rec);
  const mediaUrl =
    typeof rec.media_url === "string" && rec.media_url.startsWith("http")
      ? rec.media_url.trim()
      : "";

  return {
    id,
    requestedAt: reqAt,
    requestedEpochMs: reqMs,
    closedAt: isClosed ? updAt : "",
    updatedAt: updAt,
    status: isClosed ? "Closed" : "Open",
    statusNotes: (rec.status_notes ?? "").trim(),
    agency: agencyFromServiceCode(serviceCode),
    serviceName,
    serviceSubtype,
    serviceDetails: "",
    address: (rec.address ?? "").trim(),
    district: "",
    neighborhood: "",
    lat: Math.round(lat * 1e5) / 1e5,
    lng: Math.round(lng * 1e5) / 1e5,
    source: "SF311 Live",
    category: normalizeCategory(serviceName, serviceSubtype, "", serviceCode),
    mediaUrl,
    isLive: true,
  };
}

/**
 * Fetches real-time SF 311 requests directly from SF's public Open311 v2 API
 * (updates to the second, supports CORS `*`). Paginates cleanly until it reaches
 * `sinceEpochMs` or `maxPages`.
 */
export async function fetchLiveOpen311Recent(options: {
  sinceEpochMs?: number;
  maxPages?: number;
  pageSize?: number;
  signal?: AbortSignal;
}): Promise<{ incidents: Incident[]; fetchedAt: number }> {
  const { sinceEpochMs = 0, maxPages = 5, pageSize = 200, signal } = options;
  const collected: Incident[] = [];
  const seen = new Set<string>();

  const startDateUtc =
    sinceEpochMs > 0 ? new Date(sinceEpochMs).toISOString().replace(/\.\d{3}Z$/, "Z") : "";

  for (let page = 1; page <= maxPages; page++) {
    const params = new URLSearchParams({
      extensions: "true",
      page_size: String(pageSize),
      page: String(page),
    });
    if (startDateUtc) {
      params.set("start_date", startDateUtc);
    }

    const res = await fetch(`${SF_OPEN311_REQUESTS_URL}?${params.toString()}`, {
      headers: { Accept: "application/json" },
      signal,
    });

    if (!res.ok) {
      throw new Error(`SF Open311 live feed failed (HTTP ${res.status})`);
    }

    const raw = (await res.json()) as Open311RawRecord[];
    if (!Array.isArray(raw) || raw.length === 0) {
      break;
    }

    for (const row of raw) {
      const parsed = parseOpen311Record(row);
      if (!parsed) continue;
      if (!seen.has(parsed.id)) {
        seen.add(parsed.id);
        collected.push(parsed);
      }
    }

    if (raw.length < pageSize) break;
  }

  return {
    incidents: collected,
    fetchedAt: Date.now(),
  };
}

/**
 * Merges real-time Open311 reports on top of a base snapshot, preserving
 * DataSF neighborhood/district metadata where a case exists in both feeds
 * while adopting live status, updated timestamps, and newly filed cases.
 */
export function mergeLiveIncidents(base: Incident[], live: Incident[]): {
  merged: Incident[];
  addedCount: number;
  updatedCount: number;
} {
  if (live.length === 0) {
    return { merged: base, addedCount: 0, updatedCount: 0 };
  }

  const byId = new Map<string, Incident>();
  for (const item of base) {
    byId.set(item.id, item);
  }

  let addedCount = 0;
  let updatedCount = 0;

  for (const fresh of live) {
    const existing = byId.get(fresh.id);
    if (!existing) {
      byId.set(fresh.id, fresh);
      addedCount++;
    } else {
      // Adopt live status/notes/updated timestamp/photo while retaining DataSF neighborhood & district
      byId.set(fresh.id, {
        ...existing,
        status: fresh.status,
        statusNotes: fresh.statusNotes || existing.statusNotes,
        updatedAt: fresh.updatedAt || existing.updatedAt,
        closedAt: fresh.closedAt || existing.closedAt,
        mediaUrl: fresh.mediaUrl || existing.mediaUrl,
        isLive: true,
      });
      updatedCount++;
    }
  }

  const merged = Array.from(byId.values()).sort((a, b) => b.requestedEpochMs - a.requestedEpochMs);
  return { merged, addedCount, updatedCount };
}
