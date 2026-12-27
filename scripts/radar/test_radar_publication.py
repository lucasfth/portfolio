import importlib.util
import io
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError

from radar_publication import PUBLIC_TAGS, public_edition, public_item, publish_generation, run_publication, write_legacy_outputs
from publish_supabase import publish_edition, publish_selected_edition

CRON_NATIVE = Path("/Users/gimle/loki-data/live/hermes/scripts/cron_native.py")
if CRON_NATIVE.exists():
    spec = importlib.util.spec_from_file_location("cron_native", CRON_NATIVE)
    cron_native = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(cron_native)
else:
    cron_native = None

skip_without_cron_native = unittest.skipUnless(cron_native is not None, "cron_native lives on Gimle only")


class PublisherModeTests(unittest.TestCase):
    def test_github_source_raises_without_any_request(self):
        """'github' is no longer a supported source: it must fail before any network call."""
        edition = {"generated": "2026-10-28T07:11:24+00:00", "count_scanned": 0, "items": []}
        with patch.dict("os.environ", {
            "RADAR_PUBLICATION_SOURCE": "github",
            "RADAR_PUBLISH_URL": "https://example.test/api/radar/publish",
            "RADAR_PUBLISH_TOKEN": "unit-test-publisher-token-00000000",
        }, clear=True), patch("urllib.request.urlopen") as post:
            with self.assertRaisesRegex(RuntimeError, "Unsupported Radar publication source: github"):
                publish_selected_edition(edition)
            post.assert_not_called()

    def test_unknown_source_raises_without_any_request(self):
        edition = {"generated": "2026-10-28T07:11:24+00:00", "count_scanned": 0, "items": []}
        with patch.dict("os.environ", {"RADAR_PUBLICATION_SOURCE": "invalid",
                                       "RADAR_PUBLISH_URL": "https://example.test/api/radar/publish",
                                       "RADAR_PUBLISH_TOKEN": "unit-test-publisher-token-00000000"}, clear=True), \
                patch("urllib.request.urlopen") as post:
            with self.assertRaisesRegex(RuntimeError, "Unsupported Radar publication source: invalid"):
                publish_selected_edition(edition)
            post.assert_not_called()

    def test_github_source_raises_through_run_publication_before_activate(self):
        """run_publication with source 'github' fails before activating any generation."""
        edition = {"generated": "2026-10-28T07:11:24+00:00", "count_scanned": 0, "items": []}
        private = {"generated": edition["generated"], "items": []}
        with tempfile.TemporaryDirectory() as tmp, patch.dict("os.environ", {
            "RADAR_PUBLICATION_SOURCE": "github",
            "RADAR_PUBLISH_URL": "https://example.test/api/radar/publish",
            "RADAR_PUBLISH_TOKEN": "unit-test-publisher-token-00000000",
        }, clear=True), patch("urllib.request.urlopen") as post:
            with self.assertRaisesRegex(RuntimeError, "Unsupported Radar publication source: github"):
                run_publication(edition, private, Path(tmp) / "output")
            post.assert_not_called()
            self.assertFalse((Path(tmp) / "output/current").exists())

    def test_default_source_is_supabase_and_publishes(self):
        """No RADAR_PUBLICATION_SOURCE at all: Supabase is the default and posts."""
        edition = {"generated": "2026-10-28T07:11:24+00:00", "count_scanned": 0, "items": []}
        response = type("Response", (), {"status": 204, "__enter__": lambda self: self, "__exit__": lambda self, *args: None})()
        with patch.dict("os.environ", {
            "RADAR_PUBLISH_URL": "https://example.test/api/radar/publish",
            "RADAR_PUBLISH_TOKEN": "unit-test-publisher-token-00000000",
        }, clear=True), patch("urllib.request.urlopen", return_value=response) as post:
            self.assertTrue(publish_selected_edition(edition))
            self.assertEqual(post.call_count, 1)

    def test_run_publication_supabase_missing_credentials_keeps_current(self):
        edition = {"generated": "2026-10-28T08:11:24+00:00", "count_scanned": 0, "items": []}
        private = {"generated": edition["generated"], "items": []}
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "output"
            with patch.dict("os.environ", {"RADAR_PUBLICATION_SOURCE": "supabase"}, clear=True):
                with self.assertRaisesRegex(RuntimeError, "endpoint credentials are missing"):
                    run_publication(edition, private, output)
            self.assertFalse((output / "current").exists())
            self.assertEqual(list((output / "generations").iterdir()), [])

    def test_supabase_selected_with_credentials_posts_once(self):
        edition = {"generated": "2026-10-28T09:11:24+00:00", "count_scanned": 0, "items": []}
        response = type("Response", (), {"status": 204, "__enter__": lambda self: self, "__exit__": lambda self, *args: None})()
        with patch.dict("os.environ", {
            "RADAR_PUBLICATION_SOURCE": "supabase",
            "RADAR_PUBLISH_URL": "https://example.test/api/radar/publish",
            "RADAR_PUBLISH_TOKEN": "unit-test-publisher-token-00000000",
        }, clear=True), patch("urllib.request.urlopen", return_value=response) as post:
            self.assertTrue(publish_selected_edition(edition))
            self.assertEqual(post.call_count, 1)
            request = post.call_args.args[0]
            self.assertEqual(request.full_url, "https://example.test/api/radar/publish")
            self.assertEqual(request.get_header("Authorization"), "Bearer unit-test-publisher-token-00000000")
            self.assertEqual(request.get_header("User-agent"), "Loki-Radar-Publisher/1.0")
            self.assertEqual(json.loads(request.data), edition)
            self.assertEqual(list(json.loads(request.data)), list(edition))


class RadarPublicationTests(unittest.TestCase):
    def test_unknown_rank_tag_is_normalized_and_public_json_is_valid(self):
        generated = "2026-10-28T04:11:24+00:00"
        ranked = [{
            "title": "T" * 240, "url": "https://example.com/item", "source": "S" * 240,
            "summary": "M" * 700, "tag": "hallucinated-tag", "score": 7,
            "kind": "K" * 50, "ts": 1793160684, "group": "public", "internal": "must not escape",
        }]
        public = public_edition(generated, 1, ranked)
        self.assertEqual(public["items"][0]["tag"], "other")
        self.assertEqual(set(public["items"][0]), {"title", "url", "source", "summary", "tag", "score", "kind", "ts"})
        self.assertEqual(len(public["items"][0]["title"]), 200)
        self.assertEqual(len(public["items"][0]["source"]), 200)
        self.assertEqual(len(public["items"][0]["summary"]), 600)
        self.assertEqual(len(public["items"][0]["kind"]), 40)
        self.assertIn(public["items"][0]["tag"], PUBLIC_TAGS)
        self.assertIsNone(public_item({**ranked[0], "url": "javascript:alert(1)"}))

    @skip_without_cron_native
    def test_generation_is_readable_by_morning_briefing_reader(self):
        generated = "2026-10-28T04:11:24+00:00"
        public = public_edition(generated, 1, [{
            "title": "Public example", "url": "https://example.com/public", "source": "Example",
            "summary": "A useful public item.", "tag": "agents", "score": 7, "kind": "article", "ts": 1,
        }])
        private = {"generated": generated, "items": [{
            "title": "Private example", "url": "https://example.com/private", "summary": "A private briefing item.",
        }]}
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "output"
            generation = publish_generation(output, public, private)
            lines = cron_native.radar_lines(output, now=__import__("datetime").datetime.fromisoformat(generated))
            self.assertTrue(lines)
            self.assertEqual(len(lines), 2)
            self.assertIn("Public example", lines[0])
            self.assertIn("Private example", lines[1])
            self.assertEqual(json.loads((generation / "public.json").read_text()), public)
            self.assertEqual(json.loads((generation / "private.json").read_text()), private)
            self.assertEqual((generation / "public.json").stat().st_mode & 0o777, 0o600)
            self.assertEqual((generation / "private.json").stat().st_mode & 0o777, 0o600)

    def test_legacy_out_files_are_json_and_private(self):
        generated = "2026-10-28T04:11:24+00:00"
        public = public_edition(generated, 1, [{
            "title": "Public example", "url": "https://example.com/public", "source": "Example",
            "summary": "A public summary.", "tag": "agents", "score": 7, "kind": "article", "ts": 1,
        }])
        private = {"generated": generated, "items": [{
            "title": "Private example", "url": "https://example.com/private", "summary": "Private only.",
        }]}
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "out"
            write_legacy_outputs(output, public, private)
            self.assertEqual(json.loads((output / "public.json").read_text()), public)
            self.assertEqual(json.loads((output / "private.json").read_text()), private)
            self.assertEqual((output / "public.json").stat().st_mode & 0o777, 0o600)
            self.assertEqual((output / "private.json").stat().st_mode & 0o777, 0o600)
            self.assertEqual(output.stat().st_mode & 0o777, 0o700)
            self.assertEqual(list(output.glob(".*.tmp")), [])
            self.assertEqual(list(output.glob(".*.json.*")), [])

    def test_failed_generation_keeps_current_pointer(self):
        generated = "2026-10-28T04:11:24+00:00"
        public = public_edition(generated, 1, [{
            "title": "Last good", "url": "https://example.com/ok", "source": "Example",
            "summary": "Known good.", "tag": "agents", "score": 7, "kind": "article", "ts": 1,
        }])
        private = {"generated": generated, "items": []}
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "output"
            publish_generation(output, public, private)
            current_before = (output / "current").resolve()
            with self.assertRaises(ValueError):
                publish_generation(output, public, {"generated": "not-matching", "items": []})
            self.assertEqual((output / "current").resolve(), current_before)

    def test_supabase_http_503_keeps_current_and_cleans_candidate(self):
        generated = "2026-10-28T05:11:24+00:00"
        public = public_edition(generated, 1, [{
            "title": "Last good", "url": "https://example.com/ok", "source": "Example",
            "summary": "Known good.", "tag": "agents", "score": 7, "kind": "article", "ts": 1,
        }])
        private = {"generated": generated, "items": []}
        candidate = public_edition("2026-10-28T06:11:24+00:00", 1, [{
            "title": "Candidate", "url": "https://example.com/candidate", "source": "Example",
            "summary": "A candidate edition.", "tag": "invented", "score": 8, "kind": "article", "ts": 2,
        }])
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "output"
            publish_generation(output, public, private)
            previous = (output / "current").resolve()
            with patch.dict("os.environ", {
                "RADAR_PUBLICATION_SOURCE": "supabase",
                "RADAR_PUBLISH_URL": "https://example.test/api/radar/publish",
                "RADAR_PUBLISH_TOKEN": "unit-test-publisher-token-00000000",
            }, clear=True), patch("urllib.request.urlopen", side_effect=lambda request, timeout: (_ for _ in ()).throw(HTTPError(request.full_url, 503, "unavailable", {}, io.BytesIO()))) as post:
                with self.assertRaisesRegex(RuntimeError, "HTTP 503"):
                    publish_generation(
                        output, candidate, {"generated": candidate["generated"], "items": []},
                        before_activate=publish_selected_edition,
                    )
            self.assertEqual(post.call_count, 1)
            self.assertEqual((output / "current").resolve(), previous)
            self.assertFalse(any(path.name.startswith("2026-10-28T06_11_24") for path in (output / "generations").iterdir()))


if __name__ == "__main__":
    unittest.main()