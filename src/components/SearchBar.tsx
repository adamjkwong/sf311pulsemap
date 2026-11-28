"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Hash, Loader2, MapPin, Navigation, Search, X } from "lucide-react";
import { geocodeSfAddress, searchNeighborhoods } from "@/lib/neighborhoods";
import type { Incident, SearchTarget } from "@/lib/types";

interface SearchBarProps {
  incidents: Incident[];
  onSelectTarget: (target: SearchTarget) => void;
}

export function SearchBar({ incidents, onSelectTarget }: SearchBarProps) {
  const inputId = useId();
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const skipGeocodeRef = useRef(false);

  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [remoteResults, setRemoteResults] = useState<SearchTarget[]>([]);
  const [geocoding, setGeocoding] = useState(false);

  const localResults = useMemo<SearchTarget[]>(() => {
    const trimmed = query.trim();
    if (!trimmed) return [];

    const results: SearchTarget[] = [];
    const lower = trimmed.toLowerCase();

    // 1. Direct case ID match when user enters numeric query
    if (/^\d{4,}$/.test(trimmed)) {
      for (const item of incidents) {
        if (item.id.includes(trimmed)) {
          results.push({
            label: `Case #${item.id}`,
            subtitle: `${item.serviceName}${item.address ? ` · ${item.address}` : ""}`,
            lng: item.lng,
            lat: item.lat,
            zoom: 17,
            kind: "case",
            caseId: item.id,
          });
          if (results.length >= 3) break;
        }
      }
    }

    // 2. Curated SF neighborhood jump matches
    results.push(...searchNeighborhoods(trimmed));

    // 3. Street address matches inside the active incidents
    if (trimmed.length >= 3) {
      const seenAddresses = new Set<string>();
      let addrCount = 0;
      for (const item of incidents) {
        if (!item.address) continue;
        if (item.address.toLowerCase().includes(lower)) {
          const key = item.address.toLowerCase();
          if (!seenAddresses.has(key)) {
            seenAddresses.add(key);
            results.push({
              label: item.address,
              subtitle: `${item.neighborhood || "San Francisco"} · ${item.serviceName}`,
              lng: item.lng,
              lat: item.lat,
              zoom: 16.5,
              kind: "case",
              caseId: item.id,
            });
            addrCount++;
            if (addrCount >= 3) break;
          }
        }
      }
    }

    return results.slice(0, 7);
  }, [query, incidents]);

  // Debounced OpenStreetMap Nominatim SF-bounded lookup for arbitrary streets/intersections
  useEffect(() => {
    if (skipGeocodeRef.current) {
      skipGeocodeRef.current = false;
      setGeocoding(false);
      return;
    }

    const trimmed = query.trim();
    if (trimmed.length < 3 || /^\d{6,}$/.test(trimmed)) {
      setRemoteResults([]);
      setGeocoding(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setGeocoding(true);
      try {
        const found = await geocodeSfAddress(trimmed, controller.signal);
        if (!controller.signal.aborted) {
          setRemoteResults(found);
        }
      } catch {
        if (!controller.signal.aborted) {
          setRemoteResults([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setGeocoding(false);
        }
      }
    }, 360);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
      setGeocoding(false);
    };
  }, [query]);

  const combinedResults = useMemo(() => {
    const seen = new Set(localResults.map((r) => r.label.toLowerCase()));
    const dedupedRemote = remoteResults.filter((r) => !seen.has(r.label.toLowerCase()));
    return [...localResults, ...dedupedRemote].slice(0, 8);
  }, [localResults, remoteResults]);

  useEffect(() => {
    setActiveIndex(0);
  }, [combinedResults.length]);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  const choose = (target: SearchTarget) => {
    skipGeocodeRef.current = true;
    setGeocoding(false);
    setQuery(target.label);
    setOpen(false);
    onSelectTarget(target);
  };

  return (
    <div ref={containerRef} className="relative min-w-0 flex-1 max-w-md">
      <label htmlFor={inputId} className="visually-hidden">
        Jump to a San Francisco neighborhood, street address, intersection, or case ID
      </label>
      <div
        className="flex items-center gap-2 rounded-xl border px-3 py-1.5 transition"
        style={{
          borderColor: "var(--border-subtle)",
          backgroundColor: "var(--surface-solid)",
        }}
      >
        <Search className="h-4 w-4 shrink-0 opacity-60" aria-hidden="true" />
        <input
          id={inputId}
          type="search"
          role="combobox"
          aria-expanded={open && (combinedResults.length > 0 || geocoding)}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={
            open && combinedResults[activeIndex] ? `${listboxId}-opt-${activeIndex}` : undefined
          }
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => {
            if (query.trim()) setOpen(true);
          }}
          onKeyDown={(e) => {
            if (!open) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActiveIndex((prev) => Math.min(prev + 1, Math.max(0, combinedResults.length - 1)));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActiveIndex((prev) => Math.max(prev - 1, 0));
            } else if (e.key === "Enter" && combinedResults[activeIndex]) {
              e.preventDefault();
              choose(combinedResults[activeIndex]);
            } else if (e.key === "Escape") {
              setOpen(false);
            }
          }}
          placeholder="Search SF address, intersection, neighborhood, or #case..."
          className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:opacity-60"
        />
        {geocoding ? (
          <Loader2 className="h-4 w-4 shrink-0 animate-spin opacity-60" aria-hidden="true" />
        ) : query ? (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setRemoteResults([]);
              setOpen(false);
            }}
            aria-label="Clear search"
            className="inline-flex h-6 w-6 items-center justify-center rounded-full hover:opacity-80"
            style={{ color: "var(--text-secondary)" }}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {open && query.trim().length > 0 ? (
        <div
          className="solid-surface absolute left-0 right-0 top-[calc(100%+6px)] z-50 overflow-hidden rounded-xl"
        >
          {combinedResults.length > 0 ? (
            <ul id={listboxId} role="listbox" aria-label="San Francisco locations" className="max-h-72 overflow-y-auto py-1">
              {combinedResults.map((item, idx) => {
                const active = idx === activeIndex;
                return (
                  <li
                    key={`${item.kind}-${item.label}-${idx}`}
                    id={`${listboxId}-opt-${idx}`}
                    role="option"
                    aria-selected={active}
                  >
                    <button
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => choose(item)}
                      className="flex w-full items-start gap-2.5 px-3 py-2 text-left text-sm transition"
                      style={{
                        backgroundColor: active ? "var(--surface-subtle)" : "transparent",
                      }}
                    >
                      {item.kind === "neighborhood" ? (
                        <Navigation className="mt-0.5 h-4 w-4 shrink-0 text-orange-500" aria-hidden="true" />
                      ) : item.kind === "case" ? (
                        <Hash className="mt-0.5 h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                      ) : (
                        <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{item.label}</span>
                        <span
                          className="block truncate text-xs"
                          style={{ color: "var(--text-secondary)" }}
                        >
                          {item.subtitle}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="px-3.5 py-3 text-xs" style={{ color: "var(--text-secondary)" }}>
              {geocoding
                ? "Searching San Francisco streets..."
                : "No matching SF neighborhoods or addresses found."}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
