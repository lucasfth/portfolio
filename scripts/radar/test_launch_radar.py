import datetime as dt
import json
from pathlib import Path
import tempfile
import unittest
from zoneinfo import ZoneInfo

from launch_radar import should_run


class LaunchTests(unittest.TestCase):
    def test_schedule_and_catchup(self):
        zone = ZoneInfo('Europe/Copenhagen')
        before = dt.datetime(2026, 12, 1, 5, 6, tzinfo=zone)
        due = before.replace(minute=7)
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / 'public.json'
            self.assertFalse(should_run('publish', path, before))
            self.assertTrue(should_run('briefing', path, before))
            self.assertTrue(should_run('publish', path, due))
            with self.assertRaises(RuntimeError):
                should_run('briefing', path, due)
            path.write_text('{')
            self.assertTrue(should_run('publish', path, due))
            path.write_text(json.dumps({'generated': '2026-11-30T12:00:00Z', 'items': [{}]}))
            self.assertTrue(should_run('publish', path, due))
            self.assertTrue(should_run('briefing', path, before))
            with self.assertRaises(RuntimeError):
                should_run('briefing', path, due)
            path.write_text(json.dumps({'generated': '2026-12-01T04:07:00Z', 'items': [{}]}))
            self.assertFalse(should_run('publish', path, due))
            self.assertTrue(should_run('briefing', path, due))
            path.write_text(json.dumps({'generated': '2026-12-01T04:07:00Z', 'items': []}))
            self.assertTrue(should_run('publish', path, due))

    def test_naive_generated_timestamp_is_treated_as_schedule_local(self):
        """A naive timestamp is normalised to schedule-local time, not silently stale.

        public_edition always writes an aware timestamp; this covers a hand-placed file.
        """
        zone = ZoneInfo('Europe/Copenhagen')
        now = dt.datetime(2026, 12, 1, 6, 0, tzinfo=zone)
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / 'public.json'
            # Naive timestamp just past due, inside [due, now]: current, so publish
            # skips and briefing runs.
            path.write_text(json.dumps({'generated': '2026-12-01T05:10:00', 'items': [{}]}))
            self.assertFalse(should_run('publish', path, now))
            self.assertTrue(should_run('briefing', path, now))
            # Naive timestamp before due: not current, publish runs.
            path.write_text(json.dumps({'generated': '2026-12-01T04:30:00', 'items': [{}]}))
            self.assertTrue(should_run('publish', path, now))
