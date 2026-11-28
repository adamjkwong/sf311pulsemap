"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import maplibregl, { type GeoJSONSource, type Map as MapLibreMap } from "maplibre-gl";
import { Compass, LocateFixed, Minus, Plus } from "lucide-react";
import { CATEGORY_BY_ID, CATEGORY_LIST, formatSubtype } from "@/lib/categories";
import { SF_DEFAULT_CENTER, SF_DEFAULT_ZOOM } from "@/lib/neighborhoods";
import { formatCompactTimeDate, formatRelativeAge } from "@/lib/time";
import type { ResolvedTheme } from "@/lib/theme";
import type { Incident, MapVisualMode } from "@/lib/types";

const BASEMAP_STYLES: Record<ResolvedTheme, string> = {
  light: "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json",
  dark: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
};

const SOURCE_CLUSTERED = "incidents-clustered";
const SOURCE_HEAT = "incidents-heat";
const SOURCE_SELECTED = "incident-selected";
const SOURCE_USER = "user-location";

const FRESH_WINDOW_MS = 6 * 3600 * 1000;

export interface MapCameraCommand {
  lng: number;
  lat: number;
  zoom: number;
  nonce: number;
}

interface PulseMapProps {
  incidents: Incident[];
  nowMs: number;
  selectedIncident: Incident | null;
  onSelectIncident: (incident: Incident | null) => void;
  visualMode: MapVisualMode;
  resolvedTheme: ResolvedTheme;
  cameraCommand: MapCameraCommand | null;
  userLocation: { lng: number; lat: number } | null;
  locating: boolean;
  onLocateMe: () => void;
  onResetView: () => void;
}

interface HoverTooltip {
  x: number;
  y: number;
  incident: Incident;
}

function buildFeatureCollection(
  incidents: Incident[],
  nowMs: number,
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  const features: GeoJSON.Feature<GeoJSON.Point>[] = new Array(incidents.length);
  for (let i = 0; i < incidents.length; i++) {
    const item = incidents[i];
    const isFreshOpen =
      item.status === "Open" &&
      item.requestedEpochMs > 0 &&
      nowMs - item.requestedEpochMs <= FRESH_WINDOW_MS;

    features[i] = {
      type: "Feature",
      geometry: {
        type: "Point",
        coordinates: [item.lng, item.lat],
      },
      properties: {
        id: item.id,
        category: item.category,
        status: item.status,
        fresh: isFreshOpen ? 1 : 0,
      },
    };
  }
  return {
    type: "FeatureCollection",
    features,
  };
}

function buildSingleFeature(
  incident: Incident | null,
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  if (!incident) {
    return { type: "FeatureCollection", features: [] };
  }
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: {
          type: "Point",
          coordinates: [incident.lng, incident.lat],
        },
        properties: {
          id: incident.id,
          category: incident.category,
        },
      },
    ],
  };
}

function buildUserLocationCollection(
  loc: { lng: number; lat: number } | null,
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  if (!loc) {
    return { type: "FeatureCollection", features: [] };
  }
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: { type: "Point", coordinates: [loc.lng, loc.lat] },
        properties: {},
      },
    ],
  };
}

function buildCategoryColorExpression(theme: ResolvedTheme): maplibregl.ExpressionSpecification {
  const expr: unknown[] = ["match", ["get", "category"]];
  for (const cat of CATEGORY_LIST) {
    expr.push(cat.id, theme === "dark" ? cat.darkColor : cat.color);
  }
  expr.push(theme === "dark" ? "#94a3b8" : "#475569");
  return expr as maplibregl.ExpressionSpecification;
}

export function PulseMap({
  incidents,
  nowMs,
  selectedIncident,
  onSelectIncident,
  visualMode,
  resolvedTheme,
  cameraCommand,
  userLocation,
  locating,
  onLocateMe,
  onResetView,
}: PulseMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const styleReadyRef = useRef(false);
  const currentStyleThemeRef = useRef<ResolvedTheme>(resolvedTheme);

  const [hoverTooltip, setHoverTooltip] = useState<HoverTooltip | null>(null);
  const [mapReady, setMapReady] = useState(false);

  const incidentById = useMemo(() => {
    const map = new Map<string, Incident>();
    for (const item of incidents) {
      map.set(item.id, item);
    }
    return map;
  }, [incidents]);

  const incidentByIdRef = useRef(incidentById);
  incidentByIdRef.current = incidentById;

  const onSelectIncidentRef = useRef(onSelectIncident);
  onSelectIncidentRef.current = onSelectIncident;

  const geojsonData = useMemo(
    () => buildFeatureCollection(incidents, nowMs),
    [incidents, nowMs],
  );
  const geojsonRef = useRef(geojsonData);
  geojsonRef.current = geojsonData;

  const selectedRef = useRef(selectedIncident);
  selectedRef.current = selectedIncident;

  const userLocRef = useRef(userLocation);
  userLocRef.current = userLocation;

  const visualModeRef = useRef(visualMode);
  visualModeRef.current = visualMode;

  const themeRef = useRef(resolvedTheme);
  themeRef.current = resolvedTheme;

  const installDataLayers = (map: MapLibreMap, theme: ResolvedTheme, mode: MapVisualMode) => {
    const pinsVis = mode === "pins" ? "visible" : "none";
    const heatVis = mode === "heatmap" ? "visible" : "none";
    const colorExpr = buildCategoryColorExpression(theme);
    const strokeColor = theme === "dark" ? "#0b1120" : "#ffffff";

    if (!map.getSource(SOURCE_CLUSTERED)) {
      map.addSource(SOURCE_CLUSTERED, {
        type: "geojson",
        data: geojsonRef.current,
        cluster: true,
        clusterMaxZoom: 15,
        clusterRadius: 48,
      });
    }

    if (!map.getSource(SOURCE_HEAT)) {
      map.addSource(SOURCE_HEAT, {
        type: "geojson",
        data: geojsonRef.current,
      });
    }

    if (!map.getSource(SOURCE_SELECTED)) {
      map.addSource(SOURCE_SELECTED, {
        type: "geojson",
        data: buildSingleFeature(selectedRef.current),
      });
    }

    if (!map.getSource(SOURCE_USER)) {
      map.addSource(SOURCE_USER, {
        type: "geojson",
        data: buildUserLocationCollection(userLocRef.current),
      });
    }

    // Heatmap density layer
    if (!map.getLayer("incidents-heatmap")) {
      map.addLayer({
        id: "incidents-heatmap",
        type: "heatmap",
        source: SOURCE_HEAT,
        layout: { visibility: heatVis },
        paint: {
          "heatmap-weight": ["case", ["==", ["get", "status"], "Open"], 1, 0.45],
          "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 10, 0.7, 15, 2.2],
          "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 10, 14, 13, 24, 16, 36],
          "heatmap-opacity": 0.78,
          "heatmap-color": [
            "interpolate",
            ["linear"],
            ["heatmap-density"],
            0,
            "rgba(13, 148, 136, 0)",
            0.18,
            "rgba(13, 148, 136, 0.55)",
            0.42,
            "rgba(245, 158, 11, 0.78)",
            0.7,
            "rgba(234, 88, 12, 0.88)",
            1,
            "rgba(225, 29, 72, 0.95)",
          ],
        },
      });
    }

    // Cluster outer halo
    if (!map.getLayer("incidents-cluster-halo")) {
      map.addLayer({
        id: "incidents-cluster-halo",
        type: "circle",
        source: SOURCE_CLUSTERED,
        filter: ["has", "point_count"],
        layout: { visibility: pinsVis },
        paint: {
          "circle-color": [
            "step",
            ["get", "point_count"],
            theme === "dark" ? "#2dd4bf" : "#0d9488",
            25,
            theme === "dark" ? "#fbbf24" : "#d97706",
            120,
            theme === "dark" ? "#fb7185" : "#e11d48",
          ],
          "circle-radius": [
            "step",
            ["get", "point_count"],
            22,
            25,
            28,
            120,
            34,
            400,
            40,
          ],
          "circle-opacity": theme === "dark" ? 0.24 : 0.18,
        },
      });
    }

    // Cluster solid circle
    if (!map.getLayer("incidents-clusters")) {
      map.addLayer({
        id: "incidents-clusters",
        type: "circle",
        source: SOURCE_CLUSTERED,
        filter: ["has", "point_count"],
        layout: { visibility: pinsVis },
        paint: {
          "circle-color": [
            "step",
            ["get", "point_count"],
            theme === "dark" ? "#0f766e" : "#0f766e",
            25,
            theme === "dark" ? "#b45309" : "#d97706",
            120,
            theme === "dark" ? "#be123c" : "#e11d48",
          ],
          "circle-radius": [
            "step",
            ["get", "point_count"],
            16,
            25,
            21,
            120,
            26,
            400,
            31,
          ],
          "circle-stroke-width": 2,
          "circle-stroke-color": strokeColor,
        },
      });
    }

    // Cluster count text
    if (!map.getLayer("incidents-cluster-count")) {
      map.addLayer({
        id: "incidents-cluster-count",
        type: "symbol",
        source: SOURCE_CLUSTERED,
        filter: ["has", "point_count"],
        layout: {
          visibility: pinsVis,
          "text-field": ["get", "point_count_abbreviated"],
          "text-font": ["Open Sans Bold", "Arial Unicode MS Bold"],
          "text-size": 12,
          "text-allow-overlap": true,
        },
        paint: {
          "text-color": "#ffffff",
        },
      });
    }

    // Fresh (<6h open) subtle pulse halo on unclustered points
    if (!map.getLayer("incidents-fresh-halo")) {
      map.addLayer({
        id: "incidents-fresh-halo",
        type: "circle",
        source: SOURCE_CLUSTERED,
        filter: ["all", ["!", ["has", "point_count"]], ["==", ["get", "fresh"], 1]],
        layout: { visibility: pinsVis },
        paint: {
          "circle-color": colorExpr,
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 10, 15, 14, 18, 18],
          "circle-opacity": theme === "dark" ? 0.32 : 0.24,
        },
      });
    }

    // Unclustered individual pins
    if (!map.getLayer("incidents-points")) {
      map.addLayer({
        id: "incidents-points",
        type: "circle",
        source: SOURCE_CLUSTERED,
        filter: ["!", ["has", "point_count"]],
        layout: { visibility: pinsVis },
        paint: {
          "circle-color": colorExpr,
          "circle-radius": [
            "interpolate",
            ["linear"],
            ["zoom"],
            11,
            ["case", ["==", ["get", "status"], "Open"], 5.2, 4.2],
            14,
            ["case", ["==", ["get", "status"], "Open"], 6.8, 5.4],
            17,
            ["case", ["==", ["get", "status"], "Open"], 9.2, 7.2],
          ],
          "circle-opacity": ["case", ["==", ["get", "status"], "Open"], 0.96, 0.58],
          "circle-stroke-width": ["case", ["==", ["get", "status"], "Open"], 1.8, 1.2],
          "circle-stroke-color": strokeColor,
        },
      });
    }

    // Selected pin highlight halo + dot
    if (!map.getLayer("incidents-selected-halo")) {
      map.addLayer({
        id: "incidents-selected-halo",
        type: "circle",
        source: SOURCE_SELECTED,
        paint: {
          "circle-color": colorExpr,
          "circle-radius": 18,
          "circle-opacity": 0.28,
        },
      });
    }

    if (!map.getLayer("incidents-selected-dot")) {
      map.addLayer({
        id: "incidents-selected-dot",
        type: "circle",
        source: SOURCE_SELECTED,
        paint: {
          "circle-color": colorExpr,
          "circle-radius": 9.5,
          "circle-stroke-width": 3,
          "circle-stroke-color": "#ffffff",
        },
      });
    }

    // User GPS location marker
    if (!map.getLayer("user-location-halo")) {
      map.addLayer({
        id: "user-location-halo",
        type: "circle",
        source: SOURCE_USER,
        paint: {
          "circle-color": "#2563eb",
          "circle-radius": 18,
          "circle-opacity": 0.22,
        },
      });
    }

    if (!map.getLayer("user-location-dot")) {
      map.addLayer({
        id: "user-location-dot",
        type: "circle",
        source: SOURCE_USER,
        paint: {
          "circle-color": "#2563eb",
          "circle-radius": 7,
          "circle-stroke-width": 2.5,
          "circle-stroke-color": "#ffffff",
        },
      });
    }
  };

  // Mount MapLibre instance once
  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    const map = new maplibregl.Map({
      container,
      style: BASEMAP_STYLES[themeRef.current],
      center: SF_DEFAULT_CENTER,
      zoom: SF_DEFAULT_ZOOM,
      minZoom: 10.5,
      maxZoom: 19,
      maxBounds: [
        [-122.62, 37.62],
        [-122.25, 37.90],
      ],
      attributionControl: false,
    });

    map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");

    const onStyleLoad = () => {
      styleReadyRef.current = true;
      installDataLayers(map, themeRef.current, visualModeRef.current);
      setMapReady(true);
    };

    map.on("style.load", onStyleLoad);

    // Cluster click -> expand cluster cleanly
    map.on("click", "incidents-clusters", async (e) => {
      const feature = e.features?.[0];
      if (!feature || feature.geometry.type !== "Point") return;
      const clusterId = feature.properties?.cluster_id as number | undefined;
      if (clusterId === undefined) return;
      const source = map.getSource(SOURCE_CLUSTERED) as GeoJSONSource | undefined;
      if (!source) return;
      try {
        const zoom = await source.getClusterExpansionZoom(clusterId);
        map.easeTo({
          center: feature.geometry.coordinates as [number, number],
          zoom: Math.min(zoom + 0.6, 17.5),
          duration: 420,
        });
      } catch {
        map.easeTo({
          center: feature.geometry.coordinates as [number, number],
          zoom: Math.min(map.getZoom() + 2, 16.5),
          duration: 420,
        });
      }
    });

    // Pin click -> open detail drawer
    map.on("click", "incidents-points", (e) => {
      const feature = e.features?.[0];
      const id = feature?.properties?.id as string | undefined;
      if (!id) return;
      const found = incidentByIdRef.current.get(id);
      if (found) {
        onSelectIncidentRef.current(found);
        setHoverTooltip(null);
      }
    });

    // Click empty canvas -> deselect open drawer
    map.on("click", (e) => {
      const hitLayers = ["incidents-points", "incidents-clusters"].filter((id) =>
        Boolean(map.getLayer(id)),
      );
      if (hitLayers.length === 0) return;
      const features = map.queryRenderedFeatures(e.point, { layers: hitLayers });
      if (features.length === 0 && selectedRef.current) {
        onSelectIncidentRef.current(null);
      }
    });

    // Cursor & hover tooltip on pins
    map.on("mouseenter", "incidents-clusters", () => {
      map.getCanvas().style.cursor = "pointer";
    });
    map.on("mouseleave", "incidents-clusters", () => {
      map.getCanvas().style.cursor = "";
    });

    map.on("mousemove", "incidents-points", (e) => {
      map.getCanvas().style.cursor = "pointer";
      const feature = e.features?.[0];
      const id = feature?.properties?.id as string | undefined;
      if (!id) return;
      const found = incidentByIdRef.current.get(id);
      if (found) {
        setHoverTooltip({ x: e.point.x, y: e.point.y, incident: found });
      }
    });

    map.on("mouseleave", "incidents-points", () => {
      map.getCanvas().style.cursor = "";
      setHoverTooltip(null);
    });

    map.on("movestart", () => {
      setHoverTooltip(null);
    });

    mapRef.current = map;
    currentStyleThemeRef.current = themeRef.current;

    return () => {
      styleReadyRef.current = false;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Switch basemap style cleanly when theme changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || currentStyleThemeRef.current === resolvedTheme) return;
    currentStyleThemeRef.current = resolvedTheme;
    styleReadyRef.current = false;
    map.setStyle(BASEMAP_STYLES[resolvedTheme]);
  }, [resolvedTheme]);

  // Push updated GeoJSON data to MapLibre Web Worker source
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    const clustered = map.getSource(SOURCE_CLUSTERED) as GeoJSONSource | undefined;
    clustered?.setData(geojsonData);
    const heat = map.getSource(SOURCE_HEAT) as GeoJSONSource | undefined;
    heat?.setData(geojsonData);
  }, [geojsonData, mapReady]);

  // Update selected pin highlight
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    const source = map.getSource(SOURCE_SELECTED) as GeoJSONSource | undefined;
    source?.setData(buildSingleFeature(selectedIncident));
  }, [selectedIncident, mapReady]);

  // Update user GPS marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    const source = map.getSource(SOURCE_USER) as GeoJSONSource | undefined;
    source?.setData(buildUserLocationCollection(userLocation));
  }, [userLocation, mapReady]);

  // Toggle Pins vs Heatmap visibility without rebuilding map
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    const pinsVis = visualMode === "pins" ? "visible" : "none";
    const heatVis = visualMode === "heatmap" ? "visible" : "none";

    for (const id of [
      "incidents-cluster-halo",
      "incidents-clusters",
      "incidents-cluster-count",
      "incidents-fresh-halo",
      "incidents-points",
    ]) {
      if (map.getLayer(id)) {
        map.setLayoutProperty(id, "visibility", pinsVis);
      }
    }
    if (map.getLayer("incidents-heatmap")) {
      map.setLayoutProperty("incidents-heatmap", "visibility", heatVis);
    }
  }, [visualMode, mapReady]);

  // Execute camera flyTo commands (search result, locate me, deep link, reset)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !cameraCommand) return;
    map.flyTo({
      center: [cameraCommand.lng, cameraCommand.lat],
      zoom: cameraCommand.zoom,
      duration: 750,
      essential: true,
    });
  }, [cameraCommand]);

  const handleZoomIn = () => mapRef.current?.zoomIn({ duration: 220 });
  const handleZoomOut = () => mapRef.current?.zoomOut({ duration: 220 });

  return (
    <div className="relative h-full w-full">
      <div
        ref={containerRef}
        className="h-full w-full"
        role="region"
        aria-label="Interactive San Francisco 311 service request map"
      />

      {/* Desktop Hover Preview Tooltip */}
      {hoverTooltip ? (
        <div
          className="glass-surface pointer-events-none fixed z-30 hidden max-w-[19rem] rounded-xl p-2.5 text-xs md:flex md:items-start md:gap-2.5"
          style={{
            left: Math.min(hoverTooltip.x + 14, window.innerWidth - 310),
            top: Math.max(hoverTooltip.y - 84, 86),
          }}
        >
          {/\.(jpe?g|png|webp|gif)(\?|#|$)/i.test(hoverTooltip.incident.mediaUrl) ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={hoverTooltip.incident.mediaUrl}
              alt=""
              className="h-12 w-12 shrink-0 rounded-lg object-cover"
            />
          ) : null}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 font-semibold">
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: CATEGORY_BY_ID[hoverTooltip.incident.category].color }}
              />
              <span className="truncate">
                {formatSubtype(hoverTooltip.incident.serviceSubtype) ||
                  hoverTooltip.incident.serviceName}
              </span>
            </div>
            <div className="mt-0.5 truncate" style={{ color: "var(--text-secondary)" }}>
              {hoverTooltip.incident.address || hoverTooltip.incident.neighborhood || "San Francisco"}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]" style={{ color: "var(--text-secondary)" }}>
              <span
                className={
                  hoverTooltip.incident.status === "Open"
                    ? "font-semibold text-amber-600 dark:text-amber-400"
                    : "font-medium text-emerald-600 dark:text-emerald-400"
                }
              >
                {hoverTooltip.incident.status}
              </span>
              <span>·</span>
              <span>Posted {formatRelativeAge(hoverTooltip.incident.requestedEpochMs, nowMs)}</span>
            </div>
            <div className="mt-0.5 text-[10px]" style={{ color: "var(--text-secondary)" }}>
              {formatCompactTimeDate(hoverTooltip.incident.requestedEpochMs)} PT
            </div>
          </div>
        </div>
      ) : null}

      {/* Floating Map Controls (Locate Me + Zoom + Reset) */}
      <div
        className={`pointer-events-auto absolute bottom-24 right-3 z-20 flex flex-col gap-2 transition-all duration-200 sm:bottom-9 sm:right-4 ${
          selectedIncident ? "md:right-[26.25rem]" : ""
        }`}
        role="group"
        aria-label="Map navigation controls"
      >
        <button
          type="button"
          onClick={onLocateMe}
          disabled={locating}
          aria-label="Locate me on the map"
          title="Center map on my current block"
          className="glass-surface touch-target flex h-10 w-10 items-center justify-center rounded-xl transition hover:scale-[1.03] active:scale-95 disabled:opacity-60"
        >
          <LocateFixed
            className={`h-4 w-4 ${locating ? "animate-pulse text-blue-500" : ""}`}
            aria-hidden="true"
          />
        </button>

        <div className="glass-surface flex flex-col overflow-hidden rounded-xl">
          <button
            type="button"
            onClick={handleZoomIn}
            aria-label="Zoom in"
            className="touch-target flex h-9 w-10 items-center justify-center border-b transition hover:bg-black/5 dark:hover:bg-white/10"
            style={{ borderColor: "var(--border-subtle)" }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={handleZoomOut}
            aria-label="Zoom out"
            className="touch-target flex h-9 w-10 items-center justify-center border-b transition hover:bg-black/5 dark:hover:bg-white/10"
            style={{ borderColor: "var(--border-subtle)" }}
          >
            <Minus className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onResetView}
            aria-label="Reset San Francisco view"
            title="Reset map to San Francisco overview"
            className="touch-target flex h-9 w-10 items-center justify-center transition hover:bg-black/5 dark:hover:bg-white/10"
          >
            <Compass className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
