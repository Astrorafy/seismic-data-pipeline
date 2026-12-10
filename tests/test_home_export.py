import unittest
from home_export import activity


class HomepageSnapshotTests(unittest.TestCase):
    def test_recent_window_excludes_outside_rows_and_uses_catalog_cutoff(self):
        cutoff = "2025-01-03T12:00:00+00:00"
        snapshot = {"coverage_start": "2025-01-01T00:00:00+00:00", "coverage_end": cutoff,
                    "minimum_magnitude": 2.5, "source": "USGS Earthquake Catalog",
                    "events": [{"id": "old", "timestamp": "2025-01-02T11:59:59+00:00"},
                               {"id": "B", "timestamp": "2025-01-03T12:00:00+00:00"},
                               {"id": "A", "timestamp": "2025-01-03T12:00:00+00:00"},
                               {"id": "edge", "timestamp": "2025-01-02T12:00:00+00:00"},
                               {"id": "future", "timestamp": "2025-01-03T12:00:01+00:00"}]}
        briefing = activity(snapshot)
        self.assertEqual(briefing["coverage_end"], cutoff)
        self.assertEqual(briefing["event_count"], 3)
        self.assertEqual([event["id"] for event in briefing["events"]], ["A", "B", "edge"])

    def test_briefing_lists_only_five_but_counts_every_eligible_event(self):
        cutoff = "2025-01-03T12:00:00+00:00"
        snapshot = {"coverage_start": cutoff, "coverage_end": cutoff, "minimum_magnitude": 2.5,
                    "source": "USGS Earthquake Catalog",
                    "events": [{"id": str(index), "timestamp": cutoff} for index in range(8)]}
        briefing = activity(snapshot)
        self.assertEqual(briefing["window_start"], cutoff)
        self.assertEqual(briefing["event_count"], 8)
        self.assertEqual(len(briefing["events"]), 5)
