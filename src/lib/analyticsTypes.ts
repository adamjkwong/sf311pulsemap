import type { CategoryId } from "./types";

export interface AnalyticsKpis {
  total: number;
  open: number;
  closed: number;
  resolutionRatePct: number;
  medianCloseHours: number | null;
  p90CloseHours: number | null;
  medianOpenAgeHours: number | null;
  avgPerDay: number;
  daysCovered: number;
}

export interface DailyPulsePoint {
  date: string;
  total: number;
  open: number;
  closed: number;
  byCat: number[];
}

export interface CategoryAnalyticsRow {
  id: CategoryId;
  total: number;
  open: number;
  closed: number;
  resolutionRatePct: number;
  medianCloseHours: number | null;
  p90CloseHours: number | null;
}

export interface AgencyAnalyticsRow {
  code: string;
  name: string;
  total: number;
  open: number;
  closed: number;
  resolutionRatePct: number;
  medianCloseHours: number | null;
}

export interface ChannelAnalyticsRow {
  source: string;
  count: number;
  pct: number;
}

export interface NeighborhoodScorecardRow {
  name: string;
  district: string;
  lat: number;
  lng: number;
  total: number;
  open: number;
  closed: number;
  resolutionRatePct: number;
  medianCloseHours: number | null;
  topCategory: CategoryId;
}

export interface HotspotRow {
  address: string;
  neighborhood: string;
  count: number;
  open: number;
  topCategory: CategoryId;
  lat: number;
  lng: number;
}

export interface AnalyticsWindowData {
  daysTarget: number;
  kpis: AnalyticsKpis;
  daily: DailyPulsePoint[];
  heatmap: number[][];
  categories: CategoryAnalyticsRow[];
  agencies: AgencyAnalyticsRow[];
  channels: ChannelAnalyticsRow[];
  neighborhoods: NeighborhoodScorecardRow[];
  hotspots: HotspotRow[];
}

export interface AnalyticsReport {
  schemaVersion: number;
  generatedAt: string;
  dateRange: {
    start: string;
    end: string;
  };
  windows: {
    "30d": AnalyticsWindowData;
    "7d": AnalyticsWindowData;
  };
}
