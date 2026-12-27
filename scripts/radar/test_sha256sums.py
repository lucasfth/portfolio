"""SHA256SUMS must cover every shipped radar file and match its content."""
import hashlib
import unittest
from pathlib import Path

HERE = Path(__file__).parent
SHA256SUMS = HERE / 'SHA256SUMS'

# Every shipped runtime file, launcher, plist, sources.toml and requirements.txt.
REQUIRED = [
    'check_local_briefing.py',
    'dk.lucashanson.radar-briefing-sync.plist',
    'dk.lucashanson.radar-publisher.plist',
    'gimle_runtime.py',
    'launch_radar.py',
    'loki-radar-launch.sh',
    'nostr_source.py',
    'publish_supabase.py',
    'radar.py',
    'radar_publication.py',
    'requirements.txt',
    'sources.toml',
    'test_launch_radar.py',
    'test_nostr_source.py',
    'test_publisher_auth.py',
    'test_publisher_settings.py',
    'test_radar_github.py',
    'test_radar_publication.py',
    'test_radar_ranking.py',
    'test_sha256sums.py',
]


class Sha256sumsTests(unittest.TestCase):
    def test_manifest_covers_every_shipped_file(self):
        listed = {line.split('  ', 1)[1].strip()
                  for line in SHA256SUMS.read_text().splitlines() if line.strip()}
        self.assertEqual(listed, set(REQUIRED),
                         f'listed={sorted(listed)} required={sorted(REQUIRED)}')

    def test_every_listed_file_exists_and_matches(self):
        for line in SHA256SUMS.read_text().splitlines():
            if not line.strip():
                continue
            digest, name = line.split('  ', 1)
            path = HERE / name.strip()
            self.assertTrue(path.exists(), f'missing from scripts/radar: {name}')
            actual = hashlib.sha256(path.read_bytes()).hexdigest()
            self.assertEqual(actual, digest.strip(), f'hash mismatch: {name}')


if __name__ == '__main__':
    unittest.main()