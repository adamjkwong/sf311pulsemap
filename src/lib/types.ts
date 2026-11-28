export type CategoryId =
  | "abandoned_vehicles"
  | "drains_hazards"
  | "cleaning"
  | "blocked_curbs"
  | "trees_lights"
  | "other";

export type TimeWindow = "24h" | "72h" | "7d" | "30d" | "custom";

export type StatusFilter = "open" | "all";

export type MapVisualMode = "pins" | "heatmap";

export interface Incident {
  id: string;
  requestedAt: string;
  requestedEpochMs: number;
  closedAt: string;
  updatedAt: string;
  status: "Open" | "Closed";
  statusNotes: string;
  agency: string;
  serviceName: string;
  serviceSubtype: string;
  serviceDetails: string;
  address: string;
  district: string;
  neighborhood: string;
  lat: number;
  lng: number;
  source: string;
  category: CategoryId;
  mediaUrl: string;
  isLive?: boolean;
}

export type SnapshotRow = [
  string, // 0: id
  string, // 1: requested_datetime (SF local floating ISO)
  string, // 2: closed_date
  string, // 3: updated_datetime
  "O" | "C", // 4: status code
  string, // 5: status_notes
  number, // 6: agency index
  number, // 7: service_name index
  number, // 8: service_subtype index
  string, // 9: service_details
  string, // 10: address
  string, // 11: supervisor_district
  number, // 12: neighborhood index
  number, // 13: lat
  number, // 14: lng
  number, // 15: source index
  number, // 16: category index
  string, // 17: media_url
];

export interface CompactSnapshot {
  schemaVersion: number;
  window: string;
  generatedAt: string;
  cutoffIso: string;
  count: number;
  lookups: {
    agencies: string[];
    services: string[];
    subtypes: string[];
    neighborhoods: string[];
    sources: string[];
  };
  fields: string[];
  rows: SnapshotRow[];
}

export interface WindowMeta {
  count: number;
  openCount: number;
  closedCount: number;
  droppedInvalidCoords: number;
  cutoffIso: string;
  latestRequestedDatetime: string | null;
  syncedAt: string;
  fileBytes?: number;
  liveMergedCount?: number;
  categoryCounts: Record<CategoryId, number>;
}

export interface SyncMeta {
  schemaVersion: number;
  lastSyncedAt: string;
  lastSyncMode: string;
  datasf: {
    datasetId: string;
    datasetName: string;
    rowsUpdatedAt: string | null;
    sourceUrl: string;
    status: string;
  };
  windows: Partial<Record<"72h" | "30d", WindowMeta>>;
}

export interface SearchTarget {
  label: string;
  subtitle: string;
  lng: number;
  lat: number;
  zoom: number;
  kind: "neighborhood" | "case" | "address";
  caseId?: string;
}
