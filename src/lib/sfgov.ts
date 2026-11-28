export interface SfGovIntakeLink {
  id: string;
  title: string;
  subtitle: string;
  url: string;
  accent: string;
  badge: string;
}

export const SF311_TRACK_CASE_URL = "https://sf311.org/track-case";

export const BUY_ME_A_COFFEE_URL =
  process.env.NEXT_PUBLIC_BUYMEACOFFEE_URL?.trim() || "https://buymeacoffee.com/coffeebytefin";

export const FEEDBACK_EMAIL =
  process.env.NEXT_PUBLIC_FEEDBACK_EMAIL?.trim() ||
  "nurtylabs+311project+support+feedback@gmail.com";

export const FEEDBACK_MAILTO_URL = `mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent(
  "SF 311 Pulse Map — Feedback & Support",
)}&body=${encodeURIComponent(
  "Hi Nurty Labs,\n\nHere's my feedback / bug report / feature idea for SF 311 Pulse Map:\n\n",
)}`;

export const SF_GOV_INTAKE_LINKS: readonly SfGovIntakeLink[] = [
  {
    id: "abandoned-vehicle",
    title: "Abandoned Vehicle",
    subtitle: "Report a vehicle parked over 72 hours, stripped, or derelict on a public street.",
    url: "https://www.sf.gov/report-abandoned-vehicle",
    accent: "#d97706",
    badge: "SFMTA",
  },
  {
    id: "pothole-street",
    title: "Pothole, Missing Cover & Street Defect",
    subtitle: "Report potholes, missing manhole or sewer vent covers, and damaged pavement.",
    url: "https://www.sf.gov/report-pothole-and-street-issues",
    accent: "#e11d48",
    badge: "DPW / SFPUC",
  },
  {
    id: "street-cleaning",
    title: "Street or Sidewalk Cleaning",
    subtitle: "Request cleanup for loose garbage, illegal dumping, overflowing bins, or graffiti.",
    url: "https://www.sf.gov/get-street-or-sidewalk-cleaned",
    accent: "#0d9488",
    badge: "DPW",
  },
  {
    id: "damaged-tree",
    title: "Damaged or Fallen Tree",
    subtitle: "Report fallen branches, damaged street trees, or hazardous limbs blocking ways.",
    url: "https://www.sf.gov/report-damaged-or-fallen-tree",
    accent: "#16a34a",
    badge: "Urban Forestry",
  },
  {
    id: "all-other",
    title: "All Other SF311 Online Services",
    subtitle: "Blocked driveways, bike lanes, streetlights, signals, noise, and 50+ city services.",
    url: "https://www.sf.gov/topics--311-online-services",
    accent: "#7c3aed",
    badge: "SF.gov",
  },
  {
    id: "mobile-app",
    title: "SF311 Mobile App (Photo Uploads)",
    subtitle: "Snap geotagged photos directly from iOS or Android for fastest crew dispatch.",
    url: "https://www.sf.gov/sf311-mobile-app",
    accent: "#2563eb",
    badge: "iOS / Android",
  },
] as const;
