"""publisher.env strictness in gimle_runtime.load_env.

Strict rules apply only to publisher.env: duplicate keys, unexpected keys, missing
keys, and a RADAR_PUBLISH_TOKEN outside 32-256 characters all raise. Error text
never contains a value from the file. Blank lines and comments stay allowed.
The shared ~/.hermes/.env loader keeps its lenient behaviour.
"""
import os
import stat
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import gimle_runtime

ALLOWED = ('RADAR_PUBLISH_TOKEN', 'RADAR_PUBLISH_URL')
VALID_TOKEN = 'made-up-test-token-' + 'x' * 20  # 41 characters
VALID_FILE = (
    '# made-up test file\n'
    '\n'
    f'RADAR_PUBLISH_URL=https://www.lucashanson.dk/api/radar/publish\n'
    f'RADAR_PUBLISH_TOKEN={VALID_TOKEN}\n'
)


def private_file(directory, name, content):
    path = Path(directory) / name
    path.write_text(content)
    os.chmod(path, 0o600)
    return path


class PublisherSettingsTests(unittest.TestCase):
    def load(self, directory, content, names=ALLOWED):
        return gimle_runtime.load_env(private_file(directory, 'publisher.env', content), names, strict=True)

    def test_valid_file_passes(self):
        with tempfile.TemporaryDirectory() as tmp, patch.dict('os.environ', {}, clear=True):
            values = self.load(tmp, VALID_FILE)
        self.assertEqual(values['RADAR_PUBLISH_URL'], 'https://www.lucashanson.dk/api/radar/publish')
        self.assertEqual(values['RADAR_PUBLISH_TOKEN'], VALID_TOKEN)

    def test_duplicate_key_raises_without_leaking_values(self):
        content = (
            'RADAR_PUBLISH_URL=https://www.lucashanson.dk/api/radar/publish\n'
            f'RADAR_PUBLISH_TOKEN=secret-duplicate-{VALID_TOKEN}\n'
            'RADAR_PUBLISH_TOKEN=another-secret-value\n'
        )
        with tempfile.TemporaryDirectory() as tmp, patch.dict('os.environ', {}, clear=True):
            with self.assertRaises(RuntimeError) as caught:
                self.load(tmp, content)
        self.assertNotIn('secret-duplicate', str(caught.exception))
        self.assertNotIn('another-secret-value', str(caught.exception))
        self.assertNotIn('lucashanson', str(caught.exception))

    def test_unexpected_key_raises_without_leaking_values(self):
        content = (
            'RADAR_PUBLISH_URL=https://www.lucashanson.dk/api/radar/publish\n'
            f'RADAR_PUBLISH_TOKEN={VALID_TOKEN}\n'
            'SOME_OTHER_KEY=unexpected-secret-value\n'
        )
        with tempfile.TemporaryDirectory() as tmp, patch.dict('os.environ', {}, clear=True):
            with self.assertRaises(RuntimeError) as caught:
                self.load(tmp, content)
        self.assertNotIn('unexpected-secret-value', str(caught.exception))
        self.assertNotIn('SOME_OTHER_KEY', str(caught.exception))

    def test_missing_key_raises(self):
        content = 'RADAR_PUBLISH_URL=https://www.lucashanson.dk/api/radar/publish\n'
        with tempfile.TemporaryDirectory() as tmp, patch.dict('os.environ', {}, clear=True):
            with self.assertRaises(RuntimeError):
                self.load(tmp, content)

    def test_token_too_short_raises_without_leaking_value(self):
        content = (
            'RADAR_PUBLISH_URL=https://www.lucashanson.dk/api/radar/publish\n'
            'RADAR_PUBLISH_TOKEN=short-secret-value\n'
        )
        with tempfile.TemporaryDirectory() as tmp, patch.dict('os.environ', {}, clear=True):
            with self.assertRaises(RuntimeError) as caught:
                self.load(tmp, content)
        self.assertNotIn('short-secret-value', str(caught.exception))

    def test_token_too_long_raises_without_leaking_value(self):
        content = (
            'RADAR_PUBLISH_URL=https://www.lucashanson.dk/api/radar/publish\n'
            f'RADAR_PUBLISH_TOKEN={"z" * 257}\n'
        )
        with tempfile.TemporaryDirectory() as tmp, patch.dict('os.environ', {}, clear=True):
            with self.assertRaises(RuntimeError) as caught:
                self.load(tmp, content)
        self.assertNotIn('zzz', str(caught.exception))

    def test_blank_lines_and_comments_stay_allowed(self):
        content = (
            '\n'
            '# a comment\n'
            f'RADAR_PUBLISH_URL=https://www.lucashanson.dk/api/radar/publish\n'
            '\n'
            f'RADAR_PUBLISH_TOKEN={VALID_TOKEN}\n'
            '# trailing comment\n'
            '\n'
        )
        with tempfile.TemporaryDirectory() as tmp, patch.dict('os.environ', {}, clear=True):
            values = self.load(tmp, content)
        self.assertEqual(values['RADAR_PUBLISH_TOKEN'], VALID_TOKEN)

    def test_hermes_env_keeps_lenient_loading(self):
        # ~/.hermes/.env is shared with many other keys: unknown keys, duplicates
        # and odd token lengths must stay tolerated there.
        content = (
            'MIMER_API_URL=https://example.test/v1/chat/completions\n'
            'MIMER_MODEL=made-up-model\n'
            'MIMER_QWEN_API_KEY=made-up-key\n'
            'UNRELATED_KEY=ignored\n'
        )
        names = ('MIMER_API_URL', 'MIMER_MODEL', 'MIMER_QWEN_API_KEY')
        with tempfile.TemporaryDirectory() as tmp, patch.dict('os.environ', {}, clear=True):
            values = gimle_runtime.load_env(private_file(tmp, 'hermes.env', content), names)
        self.assertEqual(values['MIMER_MODEL'], 'made-up-model')
        self.assertEqual(len(values), 3)


if __name__ == '__main__':
    unittest.main()