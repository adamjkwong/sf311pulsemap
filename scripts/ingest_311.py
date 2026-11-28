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
OPEN311_REQUESTS_URL = "https://mobile311.sfgov.org/open311/v2/requests.json"
SF_TZ = ZoneInfo("America/Los_Angeles")

# Tight bounding box around San Francisco (includes Treasure Island, Presidio, Ocean Beach)
SF_LAT_MIN = 37.68
SF_LAT_MAX = 37.84
SF_LNG_MIN = -122.53
SF_LNG_MAX = -122.34

PAGE_SIZE = 10_000
MAX_PAGES_72H = 6
MAX_PAGES_30D = 25
OPEN311_PAGE_SIZE = 200
OPEN311_MAX_PAGES = 10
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
    service_code: str | None = None,
) -> str:
    """Map raw DataSF / Open311 service fields into 6 signal groups.

    Supports live Open311 v2, current Verint DataSF, and legacy SF311 names.
    """
    name = (service_name or "").strip().lower()
    subtype = (service_subtype or "").strip().lower()
    details = (service_details or "").strip().lower()
    code = (service_code or "").strip().lower()
    combined = f"{name} {subtype} {details} {code}"

    # 1. Abandoned Vehicles
    if (
        "abandoned vehicle" in name
        or "abandoned vehicle" in code
        or "abandoned_vehicle" in subtype
        or ("parking enforcement" in combined and "abandoned" in subtype)
    ):
        return "abandoned_vehicles"

    # 5 (check before drains_hazards so damaged traffic signals/streetlights route here)
    if (
        "tree maintenance" in name
        or "tree maintenance" in code
        or "streetlight" in name
        or "streetlight" in code
        or "traffic signal" in name
        or "traffic sign" in name
        or "parking traffic signs" in code
        or "sign repair" in name
        or (
            "damage" in combined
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
        or "sewer" in code
        or "flooding" in name
        or "catch basin" in name
        or "street defect" in name
        or "street defect" in code
        or "sidewalk and curb" in name
        or "curb or sidewalk" in name
        or "sidewalk and curb" in code
        or "damage property" in name
        or "damaged property" in name
        or "damaged public property" in name
        or "damage property" in code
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
        or "street or sidewalk cleaning" in name
        or "street and sidewalk cleaning" in code
        or "graffiti" in name
        or "graffiti" in code
        or "illegal posting" in name
        or "litter receptacle" in name
    ):
        return "cleaning"

    # 4. Blocked Sidewalks, Bikes & Curbs
    if (
        "blocked street" in name
        or "blocked pedestrian" in name
        or "blocked driveway" in name
        or "illegal parking" in name
        or "scooter and bike parking" in name
        or "blocked street and sidewalk" in code
        or "shared spaces" in name
        or "curbside" in name
        or "parking enforcement" in name
        or "parking enforcement" in code
        or "blocked_sidewalk" in subtype
        or "blocking_bicycle_lane" in subtype
    ):
        return "blocked_curbs"

    # 6. All Other 311 Issues
    return "other"


def agency_from_service_code(service_code: str | None) -> str:
    code = (service_code or "").strip()
    if not code:
        return "San Francisco 311"
    parts = code.split(":")
    prefix = parts[0].upper()
    unit = parts[1].upper() if len(parts) > 1 else ""
    if prefix == "PW":
        mapping = {
            "BSES": "PW - Street and Environmental Services",
            "BSM": "PW - Street-Use & Mapping",
            "BSSR": "PW - Street and Sewer Repair",
            "BUF": "PW - Urban Forestry",
        }
        return mapping.get(unit, "DPW - Public Works")
    if prefix == "MTA":
        return f"MTA - {parts[1]}" if len(parts) > 1 and parts[1] else "SFMTA"
    if prefix == "PUC":
        return f"PUC - {parts[1]}" if len(parts) > 1 and parts[1] else "SFPUC"
    if prefix == "RPD":
        return "RPD - Recreation and Parks"
    if prefix == "HSOC":
        return "HSOC - Healthy Streets Operations"
    if prefix == "CITY SERVICES":
        return f"SF311 - {parts[2]}" if len(parts) > 2 and parts[2] else "San Francisco 311"
    return "San Francisco 311"


def utc_iso_to_sf_floating(value: str | None) -> str:
    """Convert an Open311 UTC ISO timestamp (...Z) into SF local floating ISO."""
    if not value:
        return ""
    text = str(value).strip()
    if not text:
        return ""
    try:
        dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            return compact_timestamp(text)
        return dt.astimezone(SF_TZ).strftime("%Y-%m-%dT%H:%M:%S")
    except ValueError:
        return compact_timestamp(text)


def convert_open311_record(rec: dict[str, Any]) -> dict[str, Any]:
    """Convert a live Open311 v2 request into DataSF-compatible row shape (privacy-safe)."""
    subtype = ""
    details = rec.get("details")
    if isinstance(details, dict):
        for key, val in details.items():
            low = str(key).lower()
            if val and ("nature_of_request" in low or "nature" in low or "type_of_issue" in low):
                subtype = str(val).strip()
                break
    if not subtype and isinstance(rec.get("attributes"), list):
        for attr in rec["attributes"]:
            if not isinstance(attr, dict):
                continue
            label = str(attr.get("label") or "").lower()
            name = str(attr.get("name") or "").lower()
            val = attr.get("value")
            if val and ("nature" in label or "type of issue" in label or "nature" in name):
                subtype = str(val).strip()
                break

    status_raw = str(rec.get("status") or "").strip().lower()
    is_closed = status_raw == "closed"
    upd_sf = utc_iso_to_sf_floating(rec.get("updated_datetime"))
    service_code = str(rec.get("service_code") or "").strip()

    return {
        "service_request_id": rec.get("service_request_id"),
        "requested_datetime": utc_iso_to_sf_floating(rec.get("requested_datetime")),
        "closed_date": upd_sf if is_closed else "",
        "updated_datetime": upd_sf,
        "status_description": "Closed" if is_closed else "Open",
        "status_notes": rec.get("status_notes") or "",
        "agency_responsible": agency_from_service_code(service_code),
        "service_name": rec.get("service_name") or "",
        "service_subtype": subtype,
        "service_details": "",
        "service_code": service_code,
        "address": rec.get("address") or "",
        "supervisor_district": "",
        "neighborhoods_sffind_boundaries": "",
        "lat": rec.get("lat"),
        "long": rec.get("long"),
        "source": "SF311 Live",
        "media_url": rec.get("media_url") or "",
    }


def sf_floating_to_utc_iso(value: str) -> str:
    """Convert an SF local floating ISO timestamp into UTC ISO (...Z) for Open311 start_date."""
    dt = datetime.fromisoformat(value).replace(tzinfo=SF_TZ)
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def fetch_live_open311_gap(
    client: HttpClient,
    *,
    since_sf_iso: str,
    cutoff_sf_iso: str,
    max_pages: int = OPEN311_MAX_PAGES,
    page_size: int = OPEN311_PAGE_SIZE,
) -> list[dict[str, Any]]:
    """Fetch real-time SF Open311 requests filed since DataSF's latest batch timestamp."""
    records: list[dict[str, Any]] = []
    start_date_utc = sf_floating_to_utc_iso(since_sf_iso) if since_sf_iso else ""

    for page in range(1, max_pages + 1):
        query_params: dict[str, str] = {
            "extensions": "true",
            "page_size": str(page_size),
            "page": str(page),
        }
        if start_date_utc:
            query_params["start_date"] = start_date_utc

        url = f"{OPEN311_REQUESTS_URL}?{urllib.parse.urlencode(query_params)}"
        batch = client.get_json(url)
        if not isinstance(batch, list) or not batch:
            break

        kept = 0
        newest_req = ""
        oldest_req = ""
        for raw in batch:
            if not isinstance(raw, dict):
                continue
            converted = convert_open311_record(raw)
            req_sf = str(converted.get("requested_datetime") or "")
            if not req_sf or (cutoff_sf_iso and req_sf < cutoff_sf_iso):
                continue
            if not newest_req or req_sf > newest_req:
                newest_req = req_sf
            if not oldest_req or req_sf < oldest_req:
                oldest_req = req_sf
            records.append(converted)
            kept += 1

        print(
            f"[ingest_311] Open311 page {page}: fetched {len(batch)} live rows "
            f"(kept {kept}, range {oldest_req}..{newest_req})",
            file=sys.stderr,
        )
        if len(batch) < page_size:
            break

    return records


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
        svc_code = rec.get("service_code")
        category = normalize_category(svc_name, svc_sub, svc_det, svc_code)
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


def normalize_agency_group(agency_raw: str | None) -> tuple[str, str]:
    """Group granular SF agency queue strings into top-level civic agencies."""
    text = (agency_raw or "").strip()
    if not text:
        return ("SF311", "San Francisco 311")
    low = text.lower()
    if low.startswith("pw") or "dpw" in low or "public works" in low:
        return ("DPW", "Public Works (DPW)")
    if low.startswith("mta") or "sfmta" in low or "municipal transportation" in low:
        return ("SFMTA", "Transit & Parking (SFMTA)")
    if low.startswith("puc") or "sfpuc" in low or "utilities" in low:
        return ("SFPUC", "Water, Sewer & Lights (SFPUC)")
    if low.startswith("rpd") or "rec" in low or "park" in low:
        return ("Rec & Park", "Recreation & Parks")
    if low.startswith("cbd"):
        return ("CBD", "Community Benefit Districts")
    if "hsoc" in low or "homeless" in low:
        return ("HSH", "Homelessness & Supportive Housing")
    if "dph" in low or "health" in low:
        return ("SFDPH", "Public Health (SFDPH)")
    if "dbi" in low or "building" in low:
        return ("DBI", "Building Inspection (DBI)")
    if "police" in low or "sfpd" in low:
        return ("SFPD", "Police (SFPD)")
    if "311" in low:
        return ("SF311", "San Francisco 311")
    return ("Other", "Other City Agencies")


def _percentile(sorted_vals: list[float], pct: float) -> float | None:
    if not sorted_vals:
        return None
    if len(sorted_vals) == 1:
        return round(sorted_vals[0], 1)
    idx = (len(sorted_vals) - 1) * pct
    lo = int(idx)
    hi = min(lo + 1, len(sorted_vals) - 1)
    frac = idx - lo
    return round(sorted_vals[lo] + (sorted_vals[hi] - sorted_vals[lo]) * frac, 1)


def _parse_sf_local_dt(ts: str) -> datetime | None:
    if not ts or len(ts) < 19:
        return None
    try:
        return datetime.fromisoformat(ts[:19]).replace(tzinfo=SF_TZ)
    except ValueError:
        return None


def _compute_window_analytics(
    records: list[dict[str, Any]],
    *,
    now_sf: datetime,
    days_target: int,
) -> dict[str, Any]:
    """Compute civic KPIs, daily trend, 7x24 heatmap, agency SLAs, neighborhoods, and hotspots."""
    total = len(records)
    open_count = 0
    closed_count = 0
    close_hours_all: list[float] = []
    open_age_hours_all: list[float] = []

    daily_map: dict[str, dict[str, Any]] = {}
    # 7 rows (Mon=0..Sun=6) x 24 hours
    heatmap: list[list[int]] = [[0] * 24 for _ in range(7)]

    cat_stats: dict[str, dict[str, Any]] = {
        cat: {"total": 0, "open": 0, "closed": 0, "close_hours": []} for cat in CATEGORY_KEYS
    }
    agency_stats: dict[str, dict[str, Any]] = {}
    channel_counts: dict[str, int] = {}
    nb_stats: dict[str, dict[str, Any]] = {}
    hotspot_stats: dict[str, dict[str, Any]] = {}

    for rec in records:
        req_dt = rec["req_dt"]
        cls_dt = rec["cls_dt"]
        is_closed = rec["is_closed"]
        cat = rec["cat"]
        cat_idx = CATEGORY_INDEX[cat]

        if is_closed:
            closed_count += 1
        else:
            open_count += 1

        # Resolution time & open backlog age
        close_hr: float | None = None
        if is_closed and cls_dt is not None:
            diff_hr = (cls_dt - req_dt).total_seconds() / 3600.0
            if 0.0 <= diff_hr <= 24 * 120:
                close_hr = diff_hr
                close_hours_all.append(diff_hr)
        elif not is_closed:
            age_hr = (now_sf - req_dt).total_seconds() / 3600.0
            if 0.0 <= age_hr <= 24 * 120:
                open_age_hours_all.append(age_hr)

        # Daily bucket
        day_key = req_dt.strftime("%Y-%m-%d")
        day_entry = daily_map.get(day_key)
        if day_entry is None:
            day_entry = {
                "date": day_key,
                "total": 0,
                "open": 0,
                "closed": 0,
                "byCat": [0] * len(CATEGORY_KEYS),
            }
            daily_map[day_key] = day_entry
        day_entry["total"] += 1
        if is_closed:
            day_entry["closed"] += 1
        else:
            day_entry["open"] += 1
        day_entry["byCat"][cat_idx] += 1

        # 7x24 heatmap (Mon=0..Sun=6)
        heatmap[req_dt.weekday()][req_dt.hour] += 1

        # Category stats
        cs = cat_stats[cat]
        cs["total"] += 1
        if is_closed:
            cs["closed"] += 1
            if close_hr is not None:
                cs["close_hours"].append(close_hr)
        else:
            cs["open"] += 1

        # Agency stats
        ag_code, ag_name = normalize_agency_group(rec["agency"])
        ags = agency_stats.get(ag_code)
        if ags is None:
            ags = {
                "code": ag_code,
                "name": ag_name,
                "total": 0,
                "open": 0,
                "closed": 0,
                "close_hours": [],
            }
            agency_stats[ag_code] = ags
        ags["total"] += 1
        if is_closed:
            ags["closed"] += 1
            if close_hr is not None:
                ags["close_hours"].append(close_hr)
        else:
            ags["open"] += 1

        # Source channel
        src_label = rec["source"] or "Other"
        if src_label == "SF311 Live":
            src_label = "Mobile / Open311"
        elif src_label == "Mobile":
            src_label = "Mobile / Open311"
        channel_counts[src_label] = channel_counts.get(src_label, 0) + 1

        # Neighborhood scorecard
        nb = rec["neighborhood"]
        if nb:
            nbs = nb_stats.get(nb)
            if nbs is None:
                nbs = {
                    "name": nb,
                    "districts": {},
                    "lat_sum": 0.0,
                    "lng_sum": 0.0,
                    "total": 0,
                    "open": 0,
                    "closed": 0,
                    "close_hours": [],
                    "by_cat": [0] * len(CATEGORY_KEYS),
                }
                nb_stats[nb] = nbs
            nbs["total"] += 1
            nbs["lat_sum"] += rec["lat"]
            nbs["lng_sum"] += rec["lng"]
            nbs["by_cat"][cat_idx] += 1
            if rec["district"]:
                nbs["districts"][rec["district"]] = nbs["districts"].get(rec["district"], 0) + 1
            if is_closed:
                nbs["closed"] += 1
                if close_hr is not None:
                    nbs["close_hours"].append(close_hr)
            else:
                nbs["open"] += 1

        # Recurring street hotspots
        addr = rec["address"]
        if addr and len(addr) >= 5 and "not associated" not in addr.lower():
            key = addr.upper()
            hs = hotspot_stats.get(key)
            if hs is None:
                hs = {
                    "address": addr,
                    "neighborhood": nb,
                    "lat": rec["lat"],
                    "lng": rec["lng"],
                    "count": 0,
                    "open": 0,
                    "by_cat": [0] * len(CATEGORY_KEYS),
                }
                hotspot_stats[key] = hs
            hs["count"] += 1
            if not is_closed:
                hs["open"] += 1
            hs["by_cat"][cat_idx] += 1
            if nb and not hs["neighborhood"]:
                hs["neighborhood"] = nb

    close_hours_all.sort()
    open_age_hours_all.sort()
    daily_list = [daily_map[k] for k in sorted(daily_map.keys())]
    days_covered = max(1, len(daily_list))

    categories_out = []
    for cat in CATEGORY_KEYS:
        cs = cat_stats[cat]
        ch = sorted(cs["close_hours"])
        categories_out.append(
            {
                "id": cat,
                "total": cs["total"],
                "open": cs["open"],
                "closed": cs["closed"],
                "resolutionRatePct": round((cs["closed"] / cs["total"]) * 100, 1) if cs["total"] else 0.0,
                "medianCloseHours": _percentile(ch, 0.5),
                "p90CloseHours": _percentile(ch, 0.9),
            }
        )

    agencies_out = []
    for ags in sorted(agency_stats.values(), key=lambda x: x["total"], reverse=True)[:10]:
        ch = sorted(ags["close_hours"])
        agencies_out.append(
            {
                "code": ags["code"],
                "name": ags["name"],
                "total": ags["total"],
                "open": ags["open"],
                "closed": ags["closed"],
                "resolutionRatePct": round((ags["closed"] / ags["total"]) * 100, 1) if ags["total"] else 0.0,
                "medianCloseHours": _percentile(ch, 0.5),
            }
        )

    channels_out = [
        {
            "source": src,
            "count": cnt,
            "pct": round((cnt / total) * 100, 1) if total else 0.0,
        }
        for src, cnt in sorted(channel_counts.items(), key=lambda kv: kv[1], reverse=True)[:6]
    ]

    neighborhoods_out = []
    for nbs in sorted(nb_stats.values(), key=lambda x: x["total"], reverse=True):
        ch = sorted(nbs["close_hours"])
        top_cat_idx = max(range(len(CATEGORY_KEYS)), key=lambda i: nbs["by_cat"][i])
        top_dist = (
            max(nbs["districts"].items(), key=lambda kv: kv[1])[0]
            if nbs["districts"]
            else ""
        )
        neighborhoods_out.append(
            {
                "name": nbs["name"],
                "district": top_dist,
                "lat": round(nbs["lat_sum"] / nbs["total"], 5),
                "lng": round(nbs["lng_sum"] / nbs["total"], 5),
                "total": nbs["total"],
                "open": nbs["open"],
                "closed": nbs["closed"],
                "resolutionRatePct": round((nbs["closed"] / nbs["total"]) * 100, 1) if nbs["total"] else 0.0,
                "medianCloseHours": _percentile(ch, 0.5),
                "topCategory": CATEGORY_KEYS[top_cat_idx],
            }
        )

    hotspots_out = []
    for hs in sorted(hotspot_stats.values(), key=lambda x: x["count"], reverse=True)[:12]:
        top_cat_idx = max(range(len(CATEGORY_KEYS)), key=lambda i: hs["by_cat"][i])
        hotspots_out.append(
            {
                "address": hs["address"],
                "neighborhood": hs["neighborhood"],
                "count": hs["count"],
                "open": hs["open"],
                "topCategory": CATEGORY_KEYS[top_cat_idx],
                "lat": hs["lat"],
                "lng": hs["lng"],
            }
        )

    return {
        "daysTarget": days_target,
        "kpis": {
            "total": total,
            "open": open_count,
            "closed": closed_count,
            "resolutionRatePct": round((closed_count / total) * 100, 1) if total else 0.0,
            "medianCloseHours": _percentile(close_hours_all, 0.5),
            "p90CloseHours": _percentile(close_hours_all, 0.9),
            "medianOpenAgeHours": _percentile(open_age_hours_all, 0.5),
            "avgPerDay": round(total / days_covered),
            "daysCovered": days_covered,
        },
        "daily": daily_list,
        "heatmap": heatmap,
        "categories": categories_out,
        "agencies": agencies_out,
        "channels": channels_out,
        "neighborhoods": neighborhoods_out,
        "hotspots": hotspots_out,
    }


def _hydrate_snapshot_for_analytics(snap: dict[str, Any]) -> list[dict[str, Any]]:
    lookups = snap.get("lookups") or {}
    agencies = lookups.get("agencies") or []
    neighborhoods = lookups.get("neighborhoods") or []
    sources = lookups.get("sources") or []
    out: list[dict[str, Any]] = []
    for row in snap.get("rows") or []:
        req_dt = _parse_sf_local_dt(row[1])
        if req_dt is None:
            continue
        cls_dt = _parse_sf_local_dt(row[2]) if row[2] else None
        ag_idx = row[6]
        nb_idx = row[12]
        src_idx = row[15]
        cat_idx = row[16]
        out.append(
            {
                "id": row[0],
                "req_dt": req_dt,
                "cls_dt": cls_dt,
                "is_closed": row[4] == "C",
                "agency": agencies[ag_idx] if 0 <= ag_idx < len(agencies) else "",
                "address": row[10] or "",
                "district": row[11] or "",
                "neighborhood": neighborhoods[nb_idx] if 0 <= nb_idx < len(neighborhoods) else "",
                "lat": float(row[13]),
                "lng": float(row[14]),
                "source": sources[src_idx] if 0 <= src_idx < len(sources) else "",
                "cat": CATEGORY_KEYS[cat_idx] if 0 <= cat_idx < len(CATEGORY_KEYS) else "other",
            }
        )
    return out


def build_analytics_from_snapshots(
    snap_30d: dict[str, Any],
    snap_72h: dict[str, Any] | None,
    *,
    now_utc: datetime,
) -> dict[str, Any]:
    """Fuse 30d rollup + latest 72h live snapshot into compact pre-aggregated analytics.json."""
    by_id: dict[str, dict[str, Any]] = {}
    for rec in _hydrate_snapshot_for_analytics(snap_30d):
        by_id[rec["id"]] = rec
    if snap_72h:
        for rec in _hydrate_snapshot_for_analytics(snap_72h):
            existing = by_id.get(rec["id"])
            if existing:
                # Preserve DataSF neighborhood/district while adopting fresher status/close time
                merged = dict(existing)
                merged["is_closed"] = rec["is_closed"]
                if rec["cls_dt"]:
                    merged["cls_dt"] = rec["cls_dt"]
                by_id[rec["id"]] = merged
            else:
                by_id[rec["id"]] = rec

    all_records = list(by_id.values())
    now_sf = now_utc.astimezone(SF_TZ)
    cutoff_7d = now_sf - timedelta(days=7)
    records_7d = [r for r in all_records if r["req_dt"] >= cutoff_7d]

    dates = [r["req_dt"].strftime("%Y-%m-%d") for r in all_records]
    generated_at_utc = now_utc.replace(microsecond=0).isoformat().replace("+00:00", "Z")

    return {
        "schemaVersion": 1,
        "generatedAt": generated_at_utc,
        "dateRange": {
            "start": min(dates) if dates else "",
            "end": max(dates) if dates else "",
        },
        "windows": {
            "30d": _compute_window_analytics(all_records, now_sf=now_sf, days_target=30),
            "7d": _compute_window_analytics(records_7d, now_sf=now_sf, days_target=7),
        },
    }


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
        latest_datasf_ts = max(
            (compact_timestamp(r.get("requested_datetime")) for r in raw_72h),
            default="",
        )
        live_merged_count = 0
        try:
            live_rows = fetch_live_open311_gap(
                client,
                since_sf_iso=latest_datasf_ts,
                cutoff_sf_iso=cutoff_72h,
            )
            if live_rows:
                # Place live rows first so build_snapshot deduplication keeps fresher live state,
                # while inheriting DataSF neighborhood & district when a case exists in both.
                datasf_by_id = {
                    str(r.get("service_request_id") or "").strip(): r for r in raw_72h
                }
                enriched_live: list[dict[str, Any]] = []
                for lr in live_rows:
                    rid = str(lr.get("service_request_id") or "").strip()
                    existing = datasf_by_id.get(rid)
                    if existing:
                        merged_rec = dict(existing)
                        merged_rec["status_description"] = lr["status_description"]
                        merged_rec["updated_datetime"] = lr["updated_datetime"] or existing.get("updated_datetime")
                        if lr["closed_date"]:
                            merged_rec["closed_date"] = lr["closed_date"]
                        if lr["status_notes"]:
                            merged_rec["status_notes"] = lr["status_notes"]
                        if lr["media_url"] and not existing.get("media_url"):
                            merged_rec["media_url"] = lr["media_url"]
                        enriched_live.append(merged_rec)
                    else:
                        enriched_live.append(lr)
                        live_merged_count += 1
                raw_72h = enriched_live + raw_72h
        except Exception as exc:
            print(f"[ingest_311] Warning: Open311 live merge skipped ({exc})", file=sys.stderr)

        snap_72h, stats_72h = build_snapshot(
            raw_72h,
            window_name="72h",
            cutoff_iso=cutoff_72h,
            generated_at_utc=generated_at_utc,
            include_media=True,
        )
        # Keep rows sorted newest-first after merging live + DataSF feeds
        snap_72h["rows"].sort(key=lambda row: row[1], reverse=True)
        size_72h = atomic_write_json(output_dir / "latest-72h.json", snap_72h)
        stats_72h["fileBytes"] = size_72h
        stats_72h["liveMergedCount"] = live_merged_count
        windows_meta["72h"] = stats_72h
        print(
            f"[ingest_311] Wrote latest-72h.json: {stats_72h['count']} cases "
            f"(+{live_merged_count} live Open311, {size_72h / 1024:.1f} KiB, "
            f"dropped {stats_72h['droppedInvalidCoords']} invalid coords)",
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

    # Rebuild compact analytics.json whenever 30d rollup exists on disk
    path_30d = output_dir / "rolling-30d.json"
    path_72h = output_dir / "latest-72h.json"
    if path_30d.is_file():
        snap_30d_obj = json.loads(path_30d.read_text(encoding="utf-8"))
        snap_72h_obj = (
            json.loads(path_72h.read_text(encoding="utf-8")) if path_72h.is_file() else None
        )
        analytics_payload = build_analytics_from_snapshots(
            snap_30d_obj,
            snap_72h_obj,
            now_utc=now,
        )
        size_analytics = atomic_write_json(output_dir / "analytics.json", analytics_payload)
        print(
            f"[ingest_311] Wrote analytics.json ({size_analytics / 1024:.1f} KiB, "
            f"{len(analytics_payload['windows']['30d']['neighborhoods'])} neighborhoods)",
            file=sys.stderr,
        )

    return updated_meta


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Ingest SF 311 cases from DataSF Socrata API.")
    parser.add_argument(
        "--mode",
        choices=("72h", "30d", "all", "analytics"),
        default="72h",
        help="Which snapshot(s) to sync (default: 72h; 'analytics' rebuilds analytics.json from local snapshots).",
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
