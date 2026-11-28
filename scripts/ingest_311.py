#!/usr/bin/env python3
"""SF 311 DataSF Socrata ingestion pipeline.

Fetches San Francisco 311 service requests from DataSF (dataset vw6y-z8j6),
validates coordinates, normalizes issue categories across both current and
legacy DataSF schemas, and emits compact dictionary-encoded JSON snapshots
plus sync metadata for static hosting on Cloudflare Pages.

Usage:
    python3 scripts/ingest_311.py --mode 72h
    python3 scripts/ingest_311.py --mode 30d
    python3 scripts/ingest_311.py --mode all
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable, Iterable
from zoneinfo import ZoneInfo

DATASET_ID = "vw6y-z8j6"
DATASF_BASE_URL = f"https://data.sf.gov/resource/{DATASET_ID}.json"
DATASF_METADATA_URL = f"https://data.sf.gov/api/views/{DATASET_ID}.json"
SF_TZ = ZoneInfo("America/Los_Angeles")

# Tight bounding box around San Francisco (includes Treasure Island, Presidio, Ocean Beach)
SF_LAT_MIN = 37.68
SF_LAT_MAX = 37.84
SF_LNG_MIN = -122.53
SF_LNG_MAX = -122.34

PAGE_SIZE = 10_000
MAX_PAGES_72H = 6
MAX_PAGES_30D = 25
MAX_RETRIES = 4
RETRY_BASE_DELAY_SECONDS = 1.5
REQUEST_TIMEOUT_SECONDS = 30

SELECT_FIELDS = ",".join(
    [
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
    ]
)

CATEGORY_KEYS: tuple[str, ...] = (
    "abandoned_vehicles",
    "drains_hazards",
    "cleaning",
    "blocked_curbs",
    "trees_lights",
    "other",
)

CATEGORY_INDEX: dict[str, int] = {key: idx for idx, key in enumerate(CATEGORY_KEYS)}

SF_CITY_SUFFIX_RE = re.compile(
    r",\s*SAN FRANCISCO,\s*CA(?:[,\s]+(\d{5}))?(?:,\s*US(?:A)?)?\s*$",
    re.IGNORECASE,
)


def load_dotenv_local(path: Path) -> None:
    """Populate unset environment variables from a local .env.local file."""
    if not path.is_file():
        return
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


def parse_valid_coordinates(
    lat_raw: Any, lng_raw: Any
) -> tuple[float, float] | None:
    """Validate and round coordinates to 5 decimal places (~1.1m precision)."""
    if lat_raw is None or lng_raw is None:
        return None
    try:
        lat = float(lat_raw)
        lng = float(lng_raw)
    except (TypeError, ValueError):
        return None

    if lat == 0.0 or lng == 0.0:
        return None
    if not (SF_LAT_MIN <= lat <= SF_LAT_MAX and SF_LNG_MIN <= lng <= SF_LNG_MAX):
        return None

    return (round(lat, 5), round(lng, 5))


def normalize_category(
    service_name: str | None,
    service_subtype: str | None = None,
    service_details: str | None = None,
) -> str:
    """Map raw DataSF service_name / service_subtype values into 6 signal groups.

    Supports both the current Verint-based DataSF taxonomy and legacy SF311 names.
    """
    name = (service_name or "").strip().lower()
    subtype = (service_subtype or "").strip().lower()
    details = (service_details or "").strip().lower()
    combined = f"{name} {subtype} {details}"

    # 1. Abandoned Vehicles (current: Parking Enforcement :: abandoned_vehicle; legacy: Abandoned Vehicle)
    if "abandoned vehicle" in name or "abandoned_vehicle" in subtype or (
        "parking enforcement" in name and "abandoned" in subtype
    ):
        return "abandoned_vehicles"

    # 5 (check before drains_hazards so damaged traffic signals/streetlights route here)
    if (
        "tree maintenance" in name
        or "streetlight" in name
        or "traffic signal" in name
        or "mta parking traffic signs" in name
        or "sign repair" in name
        or (
            "damage" in name
            and any(
                token in subtype
                for token in ("traffic_signal", "traffic signal", "streetlight", "sign")
            )
        )
    ):
        return "trees_lights"

    # 2. Drains, Sewers & Street Hazards
    if (
        "sewer" in name
        or "catch basin" in name
        or "street defect" in name
        or "sidewalk and curb" in name
        or "damage property" in name
        or "damaged property" in name
        or "water quality" in name
        or "waste of water" in name
        or "manhole" in combined
        or "vent_cover" in combined
        or "vent cover" in combined
        or "pothole" in combined
    ):
        return "drains_hazards"

    # 3. Street & Sidewalk Cleaning
    if (
        "street and sidewalk cleaning" in name
        or "graffiti" in name
        or "illegal posting" in name
        or "litter receptacle" in name
    ):
        return "cleaning"

    # 4. Blocked Sidewalks, Bikes & Curbs
    if (
        "blocked street" in name
        or "shared spaces" in name
        or "curbside" in name
        or "parking enforcement" in name
        or "blocked_sidewalk" in subtype
        or "blocking_bicycle_lane" in subtype
    ):
        return "blocked_curbs"

    # 6. All Other 311 Issues
    return "other"


def compact_timestamp(value: str | None) -> str:
    """Strip fractional `.000` suffix from DataSF floating timestamps."""
    if not value:
        return ""
    text = str(value).strip()
    if text.endswith(".000"):
        return text[:-4]
    return text[:19]


def compact_address(value: str | None) -> str:
    """Trim redundant `, SAN FRANCISCO, CA` suffix while preserving street & ZIP."""
    if not value:
        return ""
    cleaned = " ".join(str(value).strip().split())
    match = SF_CITY_SUFFIX_RE.search(cleaned)
    if match:
        zip_code = match.group(1)
        prefix = cleaned[: match.start()].strip()
        return f"{prefix}, {zip_code}" if zip_code else prefix
    return cleaned


def compact_text(value: str | None, max_len: int = 200) -> str:
    if not value:
        return ""
    cleaned = " ".join(str(value).strip().split())
    if len(cleaned) <= max_len:
        return cleaned
    return cleaned[: max_len - 1].rstrip() + "…"


def normalize_district(value: Any) -> str:
    if value is None or value == "":
        return ""
    try:
        num = int(float(str(value).strip()))
        return str(num) if 1 <= num <= 11 else ""
    except (TypeError, ValueError):
        return ""


def extract_media_url(value: Any) -> str:
    if isinstance(value, dict):
        url = value.get("url")
        if isinstance(url, str) and url.startswith(("http://", "https://")):
            return url
    elif isinstance(value, str) and value.startswith(("http://", "https://")):
        return value
    return ""


def status_code(status_description: str | None) -> str:
    return "C" if (status_description or "").strip().lower() == "closed" else "O"


class LookupTable:
    """Intern repetitive string columns to keep static JSON snapshots compact."""

    def __init__(self) -> None:
        self._index: dict[str, int] = {}
        self.values: list[str] = []

    def intern(self, raw: str | None) -> int:
        val = (raw or "").strip()
        if not val:
            return -1
        idx = self._index.get(val)
        if idx is None:
            idx = len(self.values)
            self._index[val] = idx
            self.values.append(val)
        return idx


def build_snapshot(
    raw_records: Iterable[dict[str, Any]],
    *,
    window_name: str,
    cutoff_iso: str,
    generated_at_utc: str,
    include_media: bool = True,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Transform raw DataSF rows into compact schemaVersion=2 snapshot + summary stats."""
    agencies = LookupTable()
    services = LookupTable()
    subtypes = LookupTable()
    neighborhoods = LookupTable()
    sources = LookupTable()

    seen_ids: set[str] = set()
    rows: list[list[Any]] = []
    category_counts: dict[str, int] = {cat: 0 for cat in CATEGORY_KEYS}
    open_count = 0
    dropped_invalid_coords = 0
    latest_requested = ""

    for rec in raw_records:
        req_id = str(rec.get("service_request_id") or "").strip()
        if not req_id or req_id in seen_ids:
            continue

        coords = parse_valid_coordinates(rec.get("lat"), rec.get("long"))
        if coords is None:
            dropped_invalid_coords += 1
            continue

        seen_ids.add(req_id)
        lat, lng = coords

        req_dt = compact_timestamp(rec.get("requested_datetime"))
        if req_dt > latest_requested:
            latest_requested = req_dt

        cls_dt = compact_timestamp(rec.get("closed_date"))
        upd_dt = compact_timestamp(rec.get("updated_datetime"))
        # Omit redundant updated timestamp when it duplicates closed or requested timestamp
        if upd_dt and (upd_dt == cls_dt or upd_dt == req_dt):
            upd_dt = ""

        st = status_code(rec.get("status_description"))
        if st == "O":
            open_count += 1

        svc_name = rec.get("service_name")
        svc_sub = rec.get("service_subtype")
        svc_det = rec.get("service_details")
        category = normalize_category(svc_name, svc_sub, svc_det)
        category_counts[category] += 1

        nb = (
            rec.get("neighborhoods_sffind_boundaries")
            or rec.get("analysis_neighborhood")
            or ""
        )

        media = extract_media_url(rec.get("media_url")) if include_media else ""

        rows.append(
            [
                req_id,
                req_dt,
                cls_dt,
                upd_dt,
                st,
                compact_text(rec.get("status_notes"), max_len=140 if not include_media else 180),
                agencies.intern(rec.get("agency_responsible")),
                services.intern(svc_name),
                subtypes.intern(svc_sub),
                compact_text(svc_det, max_len=110 if not include_media else 140),
                compact_address(rec.get("address")),
                normalize_district(rec.get("supervisor_district")),
                neighborhoods.intern(nb),
                lat,
                lng,
                sources.intern(rec.get("source")),
                CATEGORY_INDEX[category],
                media,
            ]
        )

    snapshot = {
        "schemaVersion": 2,
        "window": window_name,
        "generatedAt": generated_at_utc,
        "cutoffIso": cutoff_iso,
        "count": len(rows),
        "lookups": {
            "agencies": agencies.values,
            "services": services.values,
            "subtypes": subtypes.values,
            "neighborhoods": neighborhoods.values,
            "sources": sources.values,
        },
        "fields": [
            "id",
            "req",
            "cls",
            "upd",
            "st",
            "notes",
            "ag",
            "svc",
            "sub",
            "det",
            "addr",
            "dist",
            "nb",
            "lat",
            "lng",
            "src",
            "cat",
            "img",
        ],
        "rows": rows,
    }

    stats = {
        "count": len(rows),
        "openCount": open_count,
        "closedCount": len(rows) - open_count,
        "droppedInvalidCoords": dropped_invalid_coords,
        "cutoffIso": cutoff_iso,
        "latestRequestedDatetime": latest_requested or None,
        "syncedAt": generated_at_utc,
        "categoryCounts": category_counts,
    }
    return snapshot, stats


@dataclass
class HttpClient:
    app_token: str | None = None
    max_retries: int = MAX_RETRIES
    base_delay: float = RETRY_BASE_DELAY_SECONDS
    timeout: int = REQUEST_TIMEOUT_SECONDS
    sleep_fn: Callable[[float], None] = time.sleep
    urlopen_fn: Callable[..., Any] = urllib.request.urlopen

    def get_json(self, url: str) -> Any:
        headers = {
            "Accept": "application/json",
            "User-Agent": "sf311-pulse-ingestor/1.0 (+https://data.sf.gov)",
        }
        if self.app_token:
            headers["X-App-Token"] = self.app_token

        last_err: Exception | None = None
        for attempt in range(self.max_retries + 1):
            req = urllib.request.Request(url, headers=headers)
            try:
                with self.urlopen_fn(req, timeout=self.timeout) as resp:
                    body = resp.read().decode("utf-8")
                    return json.loads(body)
            except urllib.error.HTTPError as exc:
                last_err = exc
                retryable = exc.code in (429, 500, 502, 503, 504)
                if not retryable or attempt >= self.max_retries:
                    raise
                retry_after = exc.headers.get("Retry-After") if exc.headers else None
                delay = (
                    float(retry_after)
                    if retry_after and retry_after.isdigit()
                    else self.base_delay * (2**attempt)
                )
                print(
                    f"[ingest_311] HTTP {exc.code}; retrying in {delay:.1f}s "
                    f"(attempt {attempt + 1}/{self.max_retries})",
                    file=sys.stderr,
                )
                self.sleep_fn(delay)
            except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
                last_err = exc
                if attempt >= self.max_retries:
                    raise
                delay = self.base_delay * (2**attempt)
                print(
                    f"[ingest_311] Network/decode error ({exc}); retrying in {delay:.1f}s "
                    f"(attempt {attempt + 1}/{self.max_retries})",
                    file=sys.stderr,
                )
                self.sleep_fn(delay)

        assert last_err is not None
        raise last_err


def fetch_window_records(
    client: HttpClient,
    *,
    cutoff_iso: str,
    max_pages: int,
    page_size: int = PAGE_SIZE,
) -> list[dict[str, Any]]:
    """Paginate through DataSF 311 rows since `cutoff_iso` (SF local timestamp)."""
    where_clause = (
        f"requested_datetime >= '{cutoff_iso}' "
        "AND lat IS NOT NULL AND long IS NOT NULL AND lat != 0 AND long != 0"
    )
    records: list[dict[str, Any]] = []

    for page in range(max_pages):
        offset = page * page_size
        params = urllib.parse.urlencode(
            {
                "$select": SELECT_FIELDS,
                "$where": where_clause,
                "$order": "requested_datetime DESC, service_request_id DESC",
                "$limit": str(page_size),
                "$offset": str(offset),
            }
        )
        url = f"{DATASF_BASE_URL}?{params}"
        batch = client.get_json(url)
        if not isinstance(batch, list):
            raise ValueError(f"Expected list response from DataSF, got {type(batch).__name__}")
        records.extend(batch)
        print(
            f"[ingest_311] Page {page + 1}: fetched {len(batch)} rows (total {len(records)})",
            file=sys.stderr,
        )
        if len(batch) < page_size:
            break

    return records


def fetch_dataset_metadata(client: HttpClient) -> dict[str, Any]:
    """Fetch DataSF view metadata to report exact upstream refresh timestamp."""
    try:
        view = client.get_json(DATASF_METADATA_URL)
        rows_updated_ts = view.get("rowsUpdatedAt")
        rows_updated_iso = (
            datetime.fromtimestamp(int(rows_updated_ts), tz=timezone.utc)
            .isoformat()
            .replace("+00:00", "Z")
            if rows_updated_ts
            else None
        )
        return {
            "datasetId": DATASET_ID,
            "datasetName": view.get("name") or "311 Cases",
            "rowsUpdatedAt": rows_updated_iso,
            "sourceUrl": "https://data.sfgov.org/City-Infrastructure/311-Cases/vw6y-z8j6",
            "status": "ok",
        }
    except Exception as exc:
        print(f"[ingest_311] Warning: failed to fetch DataSF metadata: {exc}", file=sys.stderr)
        return {
            "datasetId": DATASET_ID,
            "datasetName": "311 Cases",
            "rowsUpdatedAt": None,
            "sourceUrl": "https://data.sfgov.org/City-Infrastructure/311-Cases/vw6y-z8j6",
            "status": "metadata_unavailable",
        }


def atomic_write_json(path: Path, payload: Any) -> int:
    """Write compact UTF-8 JSON atomically and return bytes written."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.with_suffix(path.suffix + ".tmp")
    encoded = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    tmp_path.write_bytes(encoded)
    os.replace(tmp_path, path)
    return len(encoded)


def compute_sf_cutoff(now_utc: datetime, delta: timedelta) -> str:
    """Compute a floating timestamp string in San Francisco local time."""
    sf_now = now_utc.astimezone(SF_TZ)
    cutoff = sf_now - delta
    return cutoff.strftime("%Y-%m-%dT%H:%M:%S")


def load_existing_meta(meta_path: Path) -> dict[str, Any]:
    if not meta_path.is_file():
        return {}
    try:
        data = json.loads(meta_path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def run_sync(mode: str, output_dir: Path, now_utc: datetime | None = None) -> dict[str, Any]:
    repo_root = Path(__file__).resolve().parent.parent
    load_dotenv_local(repo_root / ".env.local")

    now = now_utc or datetime.now(timezone.utc)
    generated_at_utc = now.replace(microsecond=0).isoformat().replace("+00:00", "Z")
    app_token = os.environ.get("SOCRATA_APP_TOKEN") or None

    client = HttpClient(app_token=app_token)
    meta_path = output_dir / "meta.json"
    meta = load_existing_meta(meta_path)
    windows_meta: dict[str, Any] = dict(meta.get("windows") or {})

    dataset_meta = fetch_dataset_metadata(client)

    if mode in ("72h", "all"):
        cutoff_72h = compute_sf_cutoff(now, timedelta(hours=72))
        print(f"[ingest_311] Syncing 72h window (cutoff {cutoff_72h} America/Los_Angeles)...", file=sys.stderr)
        raw_72h = fetch_window_records(client, cutoff_iso=cutoff_72h, max_pages=MAX_PAGES_72H)
        snap_72h, stats_72h = build_snapshot(
            raw_72h,
            window_name="72h",
            cutoff_iso=cutoff_72h,
            generated_at_utc=generated_at_utc,
            include_media=True,
        )
        size_72h = atomic_write_json(output_dir / "latest-72h.json", snap_72h)
        stats_72h["fileBytes"] = size_72h
        windows_meta["72h"] = stats_72h
        print(
            f"[ingest_311] Wrote latest-72h.json: {stats_72h['count']} cases "
            f"({size_72h / 1024:.1f} KiB, dropped {stats_72h['droppedInvalidCoords']} invalid coords)",
            file=sys.stderr,
        )

    if mode in ("30d", "all"):
        cutoff_30d = compute_sf_cutoff(now, timedelta(days=30))
        print(f"[ingest_311] Syncing 30d window (cutoff {cutoff_30d} America/Los_Angeles)...", file=sys.stderr)
        raw_30d = fetch_window_records(client, cutoff_iso=cutoff_30d, max_pages=MAX_PAGES_30D)
        snap_30d, stats_30d = build_snapshot(
            raw_30d,
            window_name="30d",
            cutoff_iso=cutoff_30d,
            generated_at_utc=generated_at_utc,
            include_media=False,
        )
        size_30d = atomic_write_json(output_dir / "rolling-30d.json", snap_30d)
        stats_30d["fileBytes"] = size_30d
        windows_meta["30d"] = stats_30d
        print(
            f"[ingest_311] Wrote rolling-30d.json: {stats_30d['count']} cases "
            f"({size_30d / (1024 * 1024):.2f} MiB, dropped {stats_30d['droppedInvalidCoords']} invalid coords)",
            file=sys.stderr,
        )

    updated_meta = {
        "schemaVersion": 2,
        "lastSyncedAt": generated_at_utc,
        "lastSyncMode": mode,
        "datasf": dataset_meta,
        "windows": windows_meta,
    }
    atomic_write_json(meta_path, updated_meta)
    print(f"[ingest_311] Updated {meta_path}", file=sys.stderr)
    return updated_meta


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Ingest SF 311 cases from DataSF Socrata API.")
    parser.add_argument(
        "--mode",
        choices=("72h", "30d", "all"),
        default="72h",
        help="Which snapshot(s) to sync (default: 72h).",
    )
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=Path(__file__).resolve().parent.parent / "public" / "data",
        help="Directory where JSON snapshots and meta.json are written.",
    )
    args = parser.parse_args(argv)
    run_sync(mode=args.mode, output_dir=args.output_dir)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
