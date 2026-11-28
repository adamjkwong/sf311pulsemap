import type { SearchTarget } from "./types";

export interface NeighborhoodPreset {
  name: string;
  aliases?: string[];
  lng: number;
  lat: number;
  zoom: number;
}

export const SF_DEFAULT_CENTER: [number, number] = [-122.435, 37.76];
export const SF_DEFAULT_ZOOM = 12;

export const SF_NEIGHBORHOODS: readonly NeighborhoodPreset[] = [
  { name: "Mission", aliases: ["Mission District", "Valencia"], lng: -122.4194, lat: 37.7599, zoom: 14.2 },
  { name: "Tenderloin", aliases: ["TL"], lng: -122.414, lat: 37.7847, zoom: 15 },
  { name: "South of Market", aliases: ["SoMa", "SOMA"], lng: -122.4056, lat: 37.7785, zoom: 14.3 },
  { name: "Civic Center", aliases: ["City Hall"], lng: -122.4184, lat: 37.7793, zoom: 15 },
  { name: "Hayes Valley", lng: -122.4242, lat: 37.7764, zoom: 15 },
  { name: "Castro", aliases: ["Castro/Upper Market", "The Castro"], lng: -122.435, lat: 37.7609, zoom: 14.8 },
  { name: "Noe Valley", lng: -122.4316, lat: 37.7502, zoom: 14.6 },
  { name: "Bernal Heights", lng: -122.4155, lat: 37.739, zoom: 14.5 },
  { name: "Potrero Hill", lng: -122.4005, lat: 37.7576, zoom: 14.6 },
  { name: "Dogpatch", lng: -122.3885, lat: 37.7582, zoom: 15 },
  { name: "Mission Bay", lng: -122.3915, lat: 37.7707, zoom: 14.6 },
  { name: "Financial District", aliases: ["FiDi", "Downtown"], lng: -122.4009, lat: 37.7946, zoom: 14.8 },
  { name: "Chinatown", lng: -122.4066, lat: 37.7941, zoom: 15.2 },
  { name: "North Beach", lng: -122.4103, lat: 37.8061, zoom: 14.8 },
  { name: "Nob Hill", lng: -122.4161, lat: 37.793, zoom: 15 },
  { name: "Russian Hill", lng: -122.4194, lat: 37.8011, zoom: 15 },
  { name: "Marina", aliases: ["Marina District"], lng: -122.4368, lat: 37.8015, zoom: 14.6 },
  { name: "Cow Hollow", lng: -122.436, lat: 37.7972, zoom: 15 },
  { name: "Pacific Heights", aliases: ["Pac Heights"], lng: -122.435, lat: 37.7925, zoom: 14.6 },
  { name: "Lower Pacific Heights", aliases: ["Japantown", "Fillmore"], lng: -122.433, lat: 37.7852, zoom: 14.8 },
  { name: "Western Addition", aliases: ["Alamo Square", "NOPA"], lng: -122.4365, lat: 37.7785, zoom: 14.6 },
  { name: "Haight-Ashbury", aliases: ["Upper Haight", "Lower Haight", "Haight"], lng: -122.4481, lat: 37.7692, zoom: 14.8 },
  { name: "Cole Valley", lng: -122.45, lat: 37.7652, zoom: 15.2 },
  { name: "Inner Sunset", aliases: ["Sunset"], lng: -122.4658, lat: 37.7604, zoom: 14.4 },
  { name: "Outer Sunset", aliases: ["Ocean Beach"], lng: -122.4945, lat: 37.7556, zoom: 14 },
  { name: "Inner Richmond", aliases: ["Richmond"], lng: -122.467, lat: 37.78, zoom: 14.5 },
  { name: "Outer Richmond", lng: -122.494, lat: 37.7775, zoom: 14.2 },
  { name: "Presidio", aliases: ["Presidio Heights"], lng: -122.4662, lat: 37.7989, zoom: 14.2 },
  { name: "Twin Peaks", aliases: ["Midtown Terrace", "Dellbrook"], lng: -122.4477, lat: 37.7544, zoom: 14.8 },
  { name: "Glen Park", lng: -122.433, lat: 37.734, zoom: 14.8 },
  { name: "Diamond Heights", lng: -122.441, lat: 37.7438, zoom: 14.8 },
  { name: "West Portal", aliases: ["Forest Hill", "St Francis Wood"], lng: -122.466, lat: 37.7405, zoom: 14.6 },
  { name: "Parkside", lng: -122.4875, lat: 37.7385, zoom: 14.3 },
  { name: "Stonestown", aliases: ["Lakeshore", "SFSU"], lng: -122.477, lat: 37.728, zoom: 14.4 },
  { name: "Ingleside", aliases: ["Oceanview", "OMI"], lng: -122.456, lat: 37.7235, zoom: 14.3 },
  { name: "Excelsior", aliases: ["Outer Mission"], lng: -122.4315, lat: 37.7248, zoom: 14.3 },
  { name: "Portola", lng: -122.4065, lat: 37.7285, zoom: 14.5 },
  { name: "Visitacion Valley", lng: -122.404, lat: 37.7135, zoom: 14.5 },
  { name: "Bayview", aliases: ["Bayview Hunters Point", "Hunters Point"], lng: -122.388, lat: 37.7295, zoom: 14 },
  { name: "Golden Gate Park", aliases: ["GGP"], lng: -122.4862, lat: 37.7694, zoom: 14 },
  { name: "Treasure Island", lng: -122.3705, lat: 37.8235, zoom: 14.5 },
];

export function searchNeighborhoods(query: string): SearchTarget[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  const matches: SearchTarget[] = [];
  for (const nb of SF_NEIGHBORHOODS) {
    const haystack = [nb.name, ...(nb.aliases ?? [])].join(" ").toLowerCase();
    if (haystack.includes(q)) {
      matches.push({
        label: nb.name,
        subtitle: "San Francisco Neighborhood",
        lng: nb.lng,
        lat: nb.lat,
        zoom: nb.zoom,
        kind: "neighborhood",
      });
    }
  }
  return matches.slice(0, 5);
}

interface NominatimItem {
  display_name: string;
  lat: string;
  lon: string;
  type?: string;
}

/**
 * Free, zero-key OpenStreetMap Nominatim geocoder bounded tightly to San Francisco.
 */
export async function geocodeSfAddress(
  query: string,
  signal?: AbortSignal,
): Promise<SearchTarget[]> {
  const trimmed = query.trim();
  if (trimmed.length < 3) return [];

  const params = new URLSearchParams({
    q: trimmed.toLowerCase().includes("san francisco")
      ? trimmed
      : `${trimmed}, San Francisco, CA`,
    format: "jsonv2",
    limit: "4",
    viewbox: "-122.53,37.84,-122.34,37.68",
    bounded: "1",
    addressdetails: "0",
  });

  const res = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
    headers: { Accept: "application/json" },
    signal,
  });

  if (!res.ok) return [];
  const data = (await res.json()) as NominatimItem[];
  return data
    .map((item) => {
      const lat = Number(item.lat);
      const lng = Number(item.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
      const parts = item.display_name.split(",").map((p) => p.trim());
      return {
        label: parts.slice(0, 2).join(", "),
        subtitle: parts.slice(2, 4).join(", ") || "San Francisco, CA",
        lng,
        lat,
        zoom: 16.2,
        kind: "address" as const,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);
}
