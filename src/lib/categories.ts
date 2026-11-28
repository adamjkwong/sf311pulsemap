import type { CategoryId } from "./types";

export interface CategoryMeta {
  id: CategoryId;
  index: number;
  label: string;
  shortLabel: string;
  color: string;
  darkColor: string;
  description: string;
  examples: string;
}

export const CATEGORY_LIST: readonly CategoryMeta[] = [
  {
    id: "abandoned_vehicles",
    index: 0,
    label: "Abandoned Vehicles",
    shortLabel: "Abandoned Vehicles",
    color: "#d97706",
    darkColor: "#f59e0b",
    description: "Long-parked, derelict, or abandoned vehicles reported to SFMTA.",
    examples: "Abandoned Vehicle",
  },
  {
    id: "drains_hazards",
    index: 1,
    label: "Drains, Sewers & Street Hazards",
    shortLabel: "Drains & Hazards",
    color: "#e11d48",
    darkColor: "#fb7185",
    description: "Catch basins, sewer backups, potholes, missing covers, and sidewalk defects.",
    examples: "Sewer, Catch Basin, Street Defects, Sidewalk & Curb",
  },
  {
    id: "cleaning",
    index: 2,
    label: "Street & Sidewalk Cleaning",
    shortLabel: "Cleaning & Graffiti",
    color: "#0d9488",
    darkColor: "#2dd4bf",
    description: "Garbage, debris, graffiti, litter receptacles, and illegal postings.",
    examples: "Street & Sidewalk Cleaning, Graffiti, Illegal Postings",
  },
  {
    id: "blocked_curbs",
    index: 3,
    label: "Blocked Sidewalks, Bikes & Curbs",
    shortLabel: "Blocked Curbs & Bikes",
    color: "#7c3aed",
    darkColor: "#a78bfa",
    description: "Blocked sidewalks, bike lanes, driveways, parking enforcement, and Shared Spaces.",
    examples: "Blocked Sidewalk, Bike Lane, Driveway, Shared Spaces",
  },
  {
    id: "trees_lights",
    index: 4,
    label: "Trees, Lights & Signals",
    shortLabel: "Trees & Lights",
    color: "#16a34a",
    darkColor: "#4ade80",
    description: "Damaged or overgrown trees, streetlight outages, traffic signals, and street signs.",
    examples: "Tree Maintenance, Streetlights, Traffic Signals & Signs",
  },
  {
    id: "other",
    index: 5,
    label: "All Other 311 Issues",
    shortLabel: "Other 311",
    color: "#475569",
    darkColor: "#94a3b8",
    description: "Encampments, noise, Muni feedback, parks, general requests, and miscellaneous reports.",
    examples: "General Request, Noise, RPD, Muni, Encampment",
  },
] as const;

export const CATEGORY_BY_ID: Record<CategoryId, CategoryMeta> = CATEGORY_LIST.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<CategoryId, CategoryMeta>,
);

export const CATEGORY_KEYS: readonly CategoryId[] = CATEGORY_LIST.map((c) => c.id);

export const ALL_CATEGORY_SET: ReadonlySet<CategoryId> = new Set(CATEGORY_KEYS);

export function categoryFromIndex(index: number): CategoryId {
  return CATEGORY_KEYS[index] ?? "other";
}

/**
 * Mirrors scripts/ingest_311.py normalize_category() so DataSF snapshots,
 * live Open311 v2 requests, and browser Socrata queries map identically.
 */
export function normalizeCategory(
  serviceName?: string | null,
  serviceSubtype?: string | null,
  serviceDetails?: string | null,
  serviceCode?: string | null,
): CategoryId {
  const name = (serviceName ?? "").trim().toLowerCase();
  const subtype = (serviceSubtype ?? "").trim().toLowerCase();
  const details = (serviceDetails ?? "").trim().toLowerCase();
  const code = (serviceCode ?? "").trim().toLowerCase();
  const combined = `${name} ${subtype} ${details} ${code}`;

  if (
    name.includes("abandoned vehicle") ||
    code.includes("abandoned vehicle") ||
    subtype.includes("abandoned_vehicle") ||
    (combined.includes("parking enforcement") && subtype.includes("abandoned"))
  ) {
    return "abandoned_vehicles";
  }

  if (
    name.includes("tree maintenance") ||
    code.includes("tree maintenance") ||
    name.includes("streetlight") ||
    code.includes("streetlight") ||
    name.includes("traffic signal") ||
    name.includes("traffic sign") ||
    code.includes("parking traffic signs") ||
    name.includes("sign repair") ||
    (combined.includes("damage") &&
      (subtype.includes("traffic_signal") ||
        subtype.includes("traffic signal") ||
        subtype.includes("streetlight") ||
        subtype.includes("sign")))
  ) {
    return "trees_lights";
  }

  if (
    name.includes("sewer") ||
    code.includes("sewer") ||
    name.includes("flooding") ||
    name.includes("catch basin") ||
    name.includes("street defect") ||
    code.includes("street defect") ||
    name.includes("sidewalk and curb") ||
    name.includes("curb or sidewalk") ||
    code.includes("sidewalk and curb") ||
    name.includes("damage property") ||
    name.includes("damaged property") ||
    name.includes("damaged public property") ||
    code.includes("damage property") ||
    name.includes("water quality") ||
    name.includes("waste of water") ||
    combined.includes("manhole") ||
    combined.includes("vent_cover") ||
    combined.includes("vent cover") ||
    combined.includes("pothole")
  ) {
    return "drains_hazards";
  }

  if (
    name.includes("street and sidewalk cleaning") ||
    name.includes("street or sidewalk cleaning") ||
    code.includes("street and sidewalk cleaning") ||
    name.includes("graffiti") ||
    code.includes("graffiti") ||
    name.includes("illegal posting") ||
    name.includes("litter receptacle")
  ) {
    return "cleaning";
  }

  if (
    name.includes("blocked street") ||
    name.includes("blocked pedestrian") ||
    name.includes("blocked driveway") ||
    name.includes("illegal parking") ||
    name.includes("scooter and bike parking") ||
    code.includes("blocked street and sidewalk") ||
    name.includes("shared spaces") ||
    name.includes("curbside") ||
    name.includes("parking enforcement") ||
    code.includes("parking enforcement") ||
    subtype.includes("blocked_sidewalk") ||
    subtype.includes("blocking_bicycle_lane")
  ) {
    return "blocked_curbs";
  }

  return "other";
}

export function agencyFromServiceCode(serviceCode?: string | null): string {
  const code = (serviceCode ?? "").trim();
  if (!code) return "San Francisco 311";
  const parts = code.split(":");
  const prefix = (parts[0] ?? "").toUpperCase();
  const unit = (parts[1] ?? "").toUpperCase();

  if (prefix === "PW") {
    if (unit === "BSES") return "PW - Street and Environmental Services";
    if (unit === "BSM") return "PW - Street-Use & Mapping";
    if (unit === "BSSR") return "PW - Street and Sewer Repair";
    if (unit === "BUF") return "PW - Urban Forestry";
    return "DPW - Public Works";
  }
  if (prefix === "MTA") {
    return unit ? `MTA - ${parts[1]}` : "SFMTA";
  }
  if (prefix === "PUC") {
    return unit ? `PUC - ${parts[1]}` : "SFPUC";
  }
  if (prefix === "RPD") {
    return "RPD - Recreation and Parks";
  }
  if (prefix === "HSOC") {
    return "HSOC - Healthy Streets Operations";
  }
  if (prefix === "CITY SERVICES") {
    return parts[2] ? `SF311 - ${parts[2]}` : "San Francisco 311";
  }
  return "San Francisco 311";
}

const SUBTYPE_OVERRIDES: Record<string, string> = {
  garbage_and_debris: "Garbage & Debris",
  blocking_driveway_cite_only: "Blocking Driveway (Cite Only)",
  blocking_driveway_cite_tow: "Blocking Driveway (Cite & Tow)",
  parking_on_sidewalk: "Parking on Sidewalk",
  blocking_bicycle_lane: "Blocking Bicycle Lane",
  other_illegal_parking: "Illegal Parking",
  abandoned_vehicle: "Abandoned Vehicle",
  blocked_sidewalk: "Blocked Sidewalk",
  not_offensive: "Non-Offensive Graffiti",
  offensive: "Offensive Graffiti",
  "sewage_back-up_discharge": "Sewage Backup / Discharge",
  catch_basin: "Catch Basin / Drain",
  missing_side_sewer_vent_cover: "Missing Sewer Vent Cover",
  curb_or_curb_ramp_defect: "Curb or Curb Ramp Defect",
  other_including_abandoned_toter: "Litter Can / Abandoned Toter",
  toters_left_out_24x7: "Toters Left Out 24/7",
  homelessness_and_supportive_housing: "Homelessness & Supportive Housing",
};

const SMALL_WORDS = new Set(["and", "or", "of", "on", "in", "to", "for", "the", "a"]);

export function formatSubtype(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const lower = trimmed.toLowerCase();
  if (SUBTYPE_OVERRIDES[lower]) {
    return SUBTYPE_OVERRIDES[lower];
  }
  if (!trimmed.includes("_") && /[A-Z]/.test(trimmed)) {
    return trimmed;
  }
  return trimmed
    .replaceAll("_", " ")
    .split(/\s+/)
    .map((word, idx) => {
      const w = word.toLowerCase();
      if (w === "mta" || w === "sfmta" || w === "dpw" || w === "sfpuc" || w === "rpd") {
        return w.toUpperCase();
      }
      if (idx > 0 && SMALL_WORDS.has(w)) {
        return w;
      }
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(" ");
}

export function shortAgencyCode(agency: string): string {
  const text = agency.trim();
  if (!text) return "311";
  const lower = text.toLowerCase();
  if (lower.startsWith("pw") || lower.includes("dpw") || lower.includes("public works")) {
    return "DPW";
  }
  if (lower.startsWith("mta") || lower.includes("sfmta")) {
    return "SFMTA";
  }
  if (lower.startsWith("puc") || lower.includes("sfpuc") || lower.includes("utilities")) {
    return "SFPUC";
  }
  if (lower.startsWith("rpd") || lower.includes("rec") || lower.includes("park")) {
    return "Rec & Park";
  }
  if (lower.startsWith("cbd")) {
    return "CBD";
  }
  if (lower.includes("dph") || lower.includes("health")) {
    return "SFDPH";
  }
  if (lower.includes("dbi") || lower.includes("building")) {
    return "DBI";
  }
  if (lower.includes("hsoc") || lower.includes("homeless")) {
    return "HSH";
  }
  if (lower.includes("police") || lower.includes("sfpd")) {
    return "SFPD";
  }
  if (lower.includes("311")) {
    return "SF311";
  }
  return text.split(/[\s-]+/)[0]?.slice(0, 10) || "City";
}
