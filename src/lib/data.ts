import { categoryFromIndex, normalizeCategory } from "./categories";
import { parseSfFloatingTimestamp } from "./time";
import type { CompactSnapshot, Incident, SyncMeta } from "./types";

export const DATASF_RESOURCE_URL = "https://data.sf.gov/resource/vw6y-z8j6.json";

const SF_LAT_MIN = 37.68;
const SF_LAT_MAX = 37.84;
const SF_LNG_MIN = -122.53;
const SF_LNG_MAX = -122.34;

const LIVE_SELECT_FIELDS = [
  "service_request_id",
  "requested_datetime",
  "closed_date",
  "updated_datetime",
  "status_description",
  "status_notes",
  "agency_responsible",
  "service_name",
  "service_subtype",
  "service_details",
  "address",
  "supervisor_district",
  "neighborhoods_sffind_boundaries",
  "analysis_neighborhood",
  "lat",
  "long",
  "source",
  "media_url",
].join(",");

const LIVE_QUERY_LIMIT = 15_000;

export function hydrateSnapshot(snapshot: CompactSnapshot): Incident[] {
  const { agencies, services, subtypes, neighborhoods, sources } = snapshot.lookups;
  const rows = snapshot.rows;
  const incidents: Incident[] = new Array(rows.length);

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    incidents[i] = {
      id: r[0],
      requestedAt: r[1],
      requestedEpochMs: parseSfFloatingTimestamp(r[1]),
      closedAt: r[2],
      updatedAt: r[3],
      status: r[4] === "C" ? "Closed" : "Open",
      statusNotes: r[5],
      agency: r[6] >= 0 ? (agencies[r[6]] ?? "") : "",
      serviceName: r[7] >= 0 ? (services[r[7]] ?? "") : "",
      serviceSubtype: r[8] >= 0 ? (subtypes[r[8]] ?? "") : "",
      serviceDetails: r[9],
      address: r[10],
      district: r[11],
      neighborhood: r[12] >= 0 ? (neighborhoods[r[12]] ?? "") : "",
      lat: r[13],
      lng: r[14],
      source: r[15] >= 0 ? (sources[r[15]] ?? "") : "",
      category: categoryFromIndex(r[16]),
      mediaUrl: r[17] ?? "",
    };
  }

  return incidents;
}

export async function fetchSyncMeta(signal?: AbortSignal): Promise<SyncMeta | null> {
  try {
    const res = await fetch("/data/meta.json", { signal });
    if (!res.ok) return null;
    return (await res.json()) as SyncMeta;
  } catch {
    return null;
  }
}

export async function fetchStaticSnapshot(
  kind: "72h" | "30d",
  signal?: AbortSignal,
): Promise<{
  incidents: Incident[];
  generatedAt: string;
  cutoffIso: string;
}> {
  const path = kind === "72h" ? "/data/latest-72h.json" : "/data/rolling-30d.json";
  const res = await fetch(path, { signal });
  if (!res.ok) {
    throw new Error(`Failed to load ${path} (HTTP ${res.status})`);
  }
  const snapshot = (await res.json()) as CompactSnapshot;
  return {
    incidents: hydrateSnapshot(snapshot),
    generatedAt: snapshot.generatedAt,
    cutoffIso: snapshot.cutoffIso,
  };
}

interface RawSocrataRecord {
  service_request_id?: string;
  requested_datetime?: string;
  closed_date?: string;
  updated_datetime?: string;
  status_description?: string;
  status_notes?: string;
  agency_responsible?: string;
  service_name?: string;
  service_subtype?: string;
  service_details?: string;
  address?: string;
  supervisor_district?: string;
  neighborhoods_sffind_boundaries?: string;
  analysis_neighborhood?: string;
  lat?: string | number;
  long?: string | number;
  source?: string;
  media_url?: { url?: string } | string;
}

function compactLiveAddress(raw?: string): string {
  if (!raw) return "";
  return raw
    .trim()
    .replace(/\s+/g, " ")
    .replace(
      /,\s*SAN FRANCISCO,\s*CA(?:[,\s]+(\d{5}))?(?:,\s*US(?:A)?)?\s*$/i,
      (_, zip: string | undefined) => (zip ? `, ${zip}` : ""),
    );
}

function normalizeLiveDistrict(raw?: string): string {
  if (!raw) return "";
  const num = Math.trunc(Number(raw));
  return Number.isFinite(num) && num >= 1 && num <= 11 ? String(num) : "";
}

function parseRawSocrataRecord(rec: RawSocrataRecord): Incident | null {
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

  const reqAt = (rec.requested_datetime ?? "").replace(/\.000$/, "").slice(0, 19);
  const closedAt = (rec.closed_date ?? "").replace(/\.000$/, "").slice(0, 19);
  const updatedAt = (rec.updated_datetime ?? "").replace(/\.000$/, "").slice(0, 19);

  const mediaUrl =
    typeof rec.media_url === "string"
      ? rec.media_url
      : typeof rec.media_url?.url === "string"
        ? rec.media_url.url
        : "";

  const serviceName = (rec.service_name ?? "").trim();
  const serviceSubtype = (rec.service_subtype ?? "").trim();
  const serviceDetails = (rec.service_details ?? "").trim();

  return {
    id,
    requestedAt: reqAt,
    requestedEpochMs: parseSfFloatingTimestamp(reqAt),
    closedAt,
    updatedAt,
    status: (rec.status_description ?? "").trim().toLowerCase() === "closed" ? "Closed" : "Open",
    statusNotes: (rec.status_notes ?? "").trim(),
    agency: (rec.agency_responsible ?? "").trim(),
    serviceName,
    serviceSubtype,
    serviceDetails,
    address: compactLiveAddress(rec.address),
    district: normalizeLiveDistrict(rec.supervisor_district),
    neighborhood: (
      rec.neighborhoods_sffind_boundaries ||
      rec.analysis_neighborhood ||
      ""
    ).trim(),
    lat: Math.round(lat * 1e5) / 1e5,
    lng: Math.round(lng * 1e5) / 1e5,
    source: (rec.source ?? "").trim(),
    category: normalizeCategory(serviceName, serviceSubtype, serviceDetails),
    mediaUrl: mediaUrl.startsWith("http") ? mediaUrl : "",
  };
}

function socrataHeaders(): HeadersInit {
  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  const publicToken = process.env.NEXT_PUBLIC_SOCRATA_APP_TOKEN;
  if (publicToken) {
    headers["X-App-Token"] = publicToken;
  }
  return headers;
}

/**
 * Direct browser-side Socrata query for historical ranges beyond the 30-day
 * static rollup or custom calendar selections.
 */
export async function fetchLiveSocrataRange(
  startDate: string,
  endDate: string,
  signal?: AbortSignal,
): Promise<{ incidents: Incident[]; truncated: boolean }> {
  const startIso = `${startDate}T00:00:00`;
  const endIso = `${endDate}T23:59:59`;

  const where = [
    `requested_datetime >= '${startIso}'`,
    `requested_datetime <= '${endIso}'`,
    "lat IS NOT NULL",
    "long IS NOT NULL",
    "lat != 0",
    "long != 0",
  ].join(" AND ");

  const params = new URLSearchParams({
    $select: LIVE_SELECT_FIELDS,
    $where: where,
    $order: "requested_datetime DESC",
    $limit: String(LIVE_QUERY_LIMIT),
  });

  const res = await fetch(`${DATASF_RESOURCE_URL}?${params.toString()}`, {
    headers: socrataHeaders(),
    signal,
  });

  if (!res.ok) {
    throw new Error(`DataSF live query failed (HTTP ${res.status})`);
  }

  const raw = (await res.json()) as RawSocrataRecord[];
  const incidents: Incident[] = [];
  const seen = new Set<string>();

  for (const row of raw) {
    const parsed = parseRawSocrataRecord(row);
    if (parsed && !seen.has(parsed.id)) {
      seen.add(parsed.id);
      incidents.push(parsed);
    }
  }

  return {
    incidents,
    truncated: raw.length >= LIVE_QUERY_LIMIT,
  };
}

/**
 * Fetch a single case directly from DataSF (used when opening a shared `?case=`
 * URL whose case falls outside the loaded 72h snapshot).
 */
export async function fetchSingleCaseById(
  caseId: string,
  signal?: AbortSignal,
): Promise<Incident | null> {
  const sanitized = caseId.replace(/[^0-9A-Za-z-]/g, "");
  if (!sanitized) return null;

  const params = new URLSearchParams({
    $select: LIVE_SELECT_FIELDS,
    $where: `service_request_id = '${sanitized}'`,
    $limit: "1",
  });

  const res = await fetch(`${DATASF_RESOURCE_URL}?${params.toString()}`, {
    headers: socrataHeaders(),
    signal,
  });
  if (!res.ok) return null;
  const rows = (await res.json()) as RawSocrataRecord[];
  if (!rows.length) return null;
  return parseRawSocrataRecord(rows[0]);
}
