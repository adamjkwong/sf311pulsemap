"""Unit tests for scripts/ingest_311.py."""

from __future__ import annotations

import io
import json
import sys
import tempfile
import unittest
import urllib.error
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import ingest_311  # noqa: E402


class TestCoordinateValidation(unittest.TestCase):
    def test_valid_sf_coordinates(self) -> None:
        self.assertEqual(
            ingest_311.parse_valid_coordinates("37.7599079", "-122.4207281"),
            (37.75991, -122.42073),
        )

    def test_rejects_missing_or_zero_coordinates(self) -> None:
        self.assertIsNone(ingest_311.parse_valid_coordinates(None, "-122.42"))
        self.assertIsNone(ingest_311.parse_valid_coordinates("37.76", None))
        self.assertIsNone(ingest_311.parse_valid_coordinates("0", "-122.42"))
        self.assertIsNone(ingest_311.parse_valid_coordinates("37.76", "0"))
        self.assertIsNone(ingest_311.parse_valid_coordinates("not-a-num", "-122.42"))

    def test_rejects_outside_sf_bounds(self) -> None:
        # Los Angeles coordinates
        self.assertIsNone(ingest_311.parse_valid_coordinates("34.0522", "-118.2437"))
        # Null island
        self.assertIsNone(ingest_311.parse_valid_coordinates("0.0", "0.0"))


class TestCategoryNormalization(unittest.TestCase):
    def test_abandoned_vehicles_modern_and_legacy(self) -> None:
        self.assertEqual(
            ingest_311.normalize_category("Parking Enforcement", "abandoned_vehicle"),
            "abandoned_vehicles",
        )
        self.assertEqual(
            ingest_311.normalize_category("Abandoned Vehicle", "Abandoned Vehicle - Car4Door"),
            "abandoned_vehicles",
        )

    def test_drains_sewers_and_street_hazards(self) -> None:
        self.assertEqual(
            ingest_311.normalize_category("Sewer", "catch_basin"),
            "drains_hazards",
        )
        self.assertEqual(
            ingest_311.normalize_category("Street Defect", "missing_side_sewer_vent_cover"),
            "drains_hazards",
        )
        self.assertEqual(
            ingest_311.normalize_category("Catch Basin Maintenance", None),
            "drains_hazards",
        )
        self.assertEqual(
            ingest_311.normalize_category("Damage Property", "parking_meter"),
            "drains_hazards",
        )

    def test_street_and_sidewalk_cleaning(self) -> None:
        self.assertEqual(
            ingest_311.normalize_category("Street and Sidewalk Cleaning", "garbage_and_debris"),
            "cleaning",
        )
        self.assertEqual(
            ingest_311.normalize_category("Graffiti Public", "not_offensive"),
            "cleaning",
        )
        self.assertEqual(
            ingest_311.normalize_category("Illegal Postings", "Posting on Pole"),
            "cleaning",
        )

    def test_blocked_sidewalks_bikes_curbs(self) -> None:
        self.assertEqual(
            ingest_311.normalize_category("Blocked Street and Sidewalk", "blocked_sidewalk"),
            "blocked_curbs",
        )
        self.assertEqual(
            ingest_311.normalize_category("Parking Enforcement", "blocking_bicycle_lane"),
            "blocked_curbs",
        )
        self.assertEqual(
            ingest_311.normalize_category("Shared Spaces Request", "violation"),
            "blocked_curbs",
        )

    def test_trees_lights_and_signals(self) -> None:
        self.assertEqual(
            ingest_311.normalize_category("Tree Maintenance", "damaged_tree"),
            "trees_lights",
        )
        self.assertEqual(
            ingest_311.normalize_category("Streetlights", "light"),
            "trees_lights",
        )
        self.assertEqual(
            ingest_311.normalize_category("Damage Property", "traffic_signal"),
            "trees_lights",
        )
        self.assertEqual(
            ingest_311.normalize_category("MTA Parking Traffic Signs High Priority", "stop_sign"),
            "trees_lights",
        )

    def test_other_fallback(self) -> None:
        self.assertEqual(
            ingest_311.normalize_category("Noise", "entertainment"),
            "other",
        )
        self.assertEqual(
            ingest_311.normalize_category("Encampment", "encampment"),
            "other",
        )


class TestSnapshotBuilderAndHelpers(unittest.TestCase):
    def test_compact_address_strips_city_state_and_keeps_zip(self) -> None:
        self.assertEqual(
            ingest_311.compact_address("208 LEXINGTON ST, SAN FRANCISCO, CA, 94110"),
            "208 LEXINGTON ST, 94110",
        )
        self.assertEqual(
            ingest_311.compact_address("2041 MARKET ST, SAN FRANCISCO, CA 94114, US"),
            "2041 MARKET ST, 94114",
        )
        self.assertEqual(
            ingest_311.compact_address("Intersection of 16TH ST and MISSION ST"),
            "Intersection of 16TH ST and MISSION ST",
        )

    def test_build_snapshot_deduplicates_and_filters_invalid_coords(self) -> None:
        raw = [
            {
                "service_request_id": "1001",
                "requested_datetime": "2026-11-26T10:15:00.000",
                "status_description": "Open",
                "agency_responsible": "PW - Street and Environmental Services",
                "service_name": "Street and Sidewalk Cleaning",
                "service_subtype": "garbage_and_debris",
                "address": "208 LEXINGTON ST, SAN FRANCISCO, CA, 94110",
                "supervisor_district": "9.00000",
                "neighborhoods_sffind_boundaries": "Mission",
                "lat": "37.75991",
                "long": "-122.42073",
                "source": "Mobile/Open311",
                "media_url": {"url": "https://example.com/photo.jpg"},
            },
            # Duplicate ID should be skipped
            {
                "service_request_id": "1001",
                "requested_datetime": "2026-11-26T10:15:00.000",
                "status_description": "Open",
                "service_name": "Street and Sidewalk Cleaning",
                "lat": "37.75991",
                "long": "-122.42073",
            },
            # Zero lat should be dropped
            {
                "service_request_id": "1002",
                "requested_datetime": "2026-11-26T11:00:00.000",
                "status_description": "Closed",
                "service_name": "Sewer",
                "lat": "0",
                "long": "-122.42073",
            },
        ]

        snap, stats = ingest_311.build_snapshot(
            raw,
            window_name="72h",
            cutoff_iso="2026-11-24T00:00:00",
            generated_at_utc="2026-11-27T00:00:00Z",
        )

        self.assertEqual(snap["count"], 1)
        self.assertEqual(stats["openCount"], 1)
        self.assertEqual(stats["droppedInvalidCoords"], 1)
        self.assertEqual(stats["categoryCounts"]["cleaning"], 1)
        self.assertEqual(snap["lookups"]["neighborhoods"], ["Mission"])
        row = snap["rows"][0]
        self.assertEqual(row[0], "1001")
        self.assertEqual(row[1], "2026-11-26T10:15:00")
        self.assertEqual(row[4], "O")
        self.assertEqual(row[10], "208 LEXINGTON ST, 94110")
        self.assertEqual(row[11], "9")
        self.assertEqual(row[16], ingest_311.CATEGORY_INDEX["cleaning"])
        self.assertEqual(row[17], "https://example.com/photo.jpg")

    def test_sf_cutoff_timezone_conversion(self) -> None:
        # 2026-11-28T03:00:00Z is 2026-11-27T19:00:00 PST (UTC-8)
        now = datetime(2026, 11, 28, 3, 0, 0, tzinfo=timezone.utc)
        self.assertEqual(
            ingest_311.compute_sf_cutoff(now, timedelta(hours=72)),
            "2026-11-24T19:00:00",
        )

    def test_http_client_retries_on_429_then_succeeds(self) -> None:
        calls = {"n": 0}
        sleeps: list[float] = []

        class FakeResponse(io.BytesIO):
            def __enter__(self) -> "FakeResponse":
                return self

            def __exit__(self, *args: object) -> None:
                self.close()

        def fake_urlopen(req: object, timeout: int = 30) -> FakeResponse:
            calls["n"] += 1
            if calls["n"] == 1:
                raise urllib.error.HTTPError(
                    url="https://data.sf.gov/test",
                    code=429,
                    msg="Too Many Requests",
                    hdrs={"Retry-After": "1"},  # type: ignore[arg-type]
                    fp=None,
                )
            return FakeResponse(json.dumps([{"ok": True}]).encode("utf-8"))

        client = ingest_311.HttpClient(
            max_retries=2,
            sleep_fn=sleeps.append,
            urlopen_fn=fake_urlopen,
        )
        result = client.get_json("https://data.sf.gov/test")
        self.assertEqual(result, [{"ok": True}])
        self.assertEqual(calls["n"], 2)
        self.assertEqual(sleeps, [1.0])

    def test_open311_conversion_strips_sensitive_details_and_converts_utc(self) -> None:
        raw_open311 = {
            "service_request_id": "202000361944",
            "status": "closed",
            "status_notes": "Case Resolved",
            "service_name": "Blocked driveway and illegal parking",
            "service_code": "MTA:Parking Enforcement:General Enforcement",
            "requested_datetime": "2026-11-28T03:07:07Z",
            "updated_datetime": "2026-11-28T03:35:48Z",
            "address": "1234 Jackson St",
            "lat": 37.79501,
            "long": -122.41549,
            "details": {
                "oform.cs_block_street_sidewalk.Nature_of_request": "blocking_driveway_cite_only",
                "oform.cs_block_street_sidewalk.txt_LicensePlateNumber": "SECRETPLATE",
            },
        }
        converted = ingest_311.convert_open311_record(raw_open311)
        self.assertEqual(converted["requested_datetime"], "2026-11-27T19:07:07")
        self.assertEqual(converted["closed_date"], "2026-11-27T19:35:48")
        self.assertEqual(converted["status_description"], "Closed")
        self.assertEqual(converted["service_subtype"], "blocking_driveway_cite_only")
        self.assertEqual(converted["agency_responsible"], "MTA - Parking Enforcement")
        self.assertNotIn("SECRETPLATE", json.dumps(converted))
        self.assertEqual(
            ingest_311.normalize_category(
                converted["service_name"],
                converted["service_subtype"],
                converted["service_details"],
                converted["service_code"],
            ),
            "blocked_curbs",
        )

    def test_build_analytics_from_snapshots_computes_slas_and_scorecard(self) -> None:
        raw = [
            {
                "service_request_id": "2001",
                "requested_datetime": "2026-11-26T10:00:00.000",
                "closed_date": "2026-11-26T16:00:00.000",
                "status_description": "Closed",
                "agency_responsible": "PW - Street and Environmental Services",
                "service_name": "Street and Sidewalk Cleaning",
                "address": "100 VALENCIA ST, SAN FRANCISCO, CA, 94103",
                "supervisor_district": "9",
                "neighborhoods_sffind_boundaries": "Mission",
                "lat": "37.76",
                "long": "-122.42",
                "source": "Mobile",
            },
            {
                "service_request_id": "2002",
                "requested_datetime": "2026-11-27T08:00:00.000",
                "status_description": "Open",
                "agency_responsible": "MTA - Parking Enforcement",
                "service_name": "Parking Enforcement",
                "service_subtype": "abandoned_vehicle",
                "address": "100 VALENCIA ST, SAN FRANCISCO, CA, 94103",
                "supervisor_district": "9",
                "neighborhoods_sffind_boundaries": "Mission",
                "lat": "37.76",
                "long": "-122.42",
                "source": "Web",
            },
        ]
        snap, _ = ingest_311.build_snapshot(
            raw,
            window_name="30d",
            cutoff_iso="2026-10-28T00:00:00",
            generated_at_utc="2026-11-28T18:00:00Z",
        )
        analytics = ingest_311.build_analytics_from_snapshots(
            snap,
            None,
            now_utc=datetime(2026, 11, 28, 18, 0, 0, tzinfo=timezone.utc),
        )
        w30 = analytics["windows"]["30d"]
        self.assertEqual(w30["kpis"]["total"], 2)
        self.assertEqual(w30["kpis"]["closed"], 1)
        self.assertEqual(w30["kpis"]["resolutionRatePct"], 50.0)
        self.assertEqual(w30["kpis"]["medianCloseHours"], 6.0)
        self.assertEqual(w30["neighborhoods"][0]["name"], "Mission")
        self.assertEqual(w30["hotspots"][0]["count"], 2)

    def test_atomic_write_json(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "nested" / "meta.json"
            written = ingest_311.atomic_write_json(target, {"hello": "sf311"})
            self.assertGreater(written, 0)
            self.assertEqual(json.loads(target.read_text(encoding="utf-8")), {"hello": "sf311"})


if __name__ == "__main__":
    unittest.main()
