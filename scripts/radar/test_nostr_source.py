import asyncio
import hashlib
import json
import unittest
from coincurve import PrivateKey
from nostr_source import validated_items

NOW = 1800000000
KEY = PrivateKey(b'\x01' * 32)

def event(content='New local LLM release https://example.org/release', created_at=NOW-10, kind=1, tags=None):
    value = dict(pubkey=KEY.public_key_xonly.format().hex(), created_at=created_at,
                 kind=kind, tags=tags if tags is not None else [['t', 'llm']], content=content)
    digest = hashlib.sha256(json.dumps([0,value['pubkey'],created_at,kind,value['tags'],content],ensure_ascii=False,separators=(',',':')).encode()).digest()
    return dict(value, id=digest.hex(), sig=KEY.sign_schnorr(digest).hex())

class NostrBehavior(unittest.TestCase):
    def collect(self, values, **kwargs):
        return validated_items(values, now=NOW, hours=36, tags=['llm','agents'], authors=[], limit=20, **kwargs)

    def test_verified_note_preserves_attribution_and_external_link(self):
        row = self.collect([event()])[0]
        self.assertEqual(row['url'], 'https://example.org/release')
        self.assertEqual(row['kind'], 'nostr')
        self.assertEqual(row['group'], 'public')
        self.assertIn('https://njump.me/', row['text'])

    def test_tampered_content_and_signature_are_rejected(self):
        original = event()
        self.assertEqual(self.collect([{**original,'content':'tampered'}, {**original,'sig':'00'*64}]), [])

    def test_stale_future_private_kind_and_unmatched_topics_rejected(self):
        values = [event(created_at=NOW-36*3600-1),event(created_at=NOW+301),event(kind=4),event(tags=[['t','bitcoin']])]
        self.assertEqual(self.collect(values), [])

    def test_cross_relay_events_and_article_urls_deduplicate(self):
        first=event()
        second=event(content='Another discussion https://example.org/release',created_at=NOW-5)
        self.assertEqual(len(self.collect([first,first,second])),1)

    def test_malformed_events_are_isolated(self):
        self.assertEqual(len(self.collect([None,{}, {'id':[]},event()])),1)

    def test_topic_discovery_excludes_reply_spam(self):
        self.assertEqual(self.collect([event(tags=[['t','llm'],['e','ab'*32,'','reply']])]),[])

    def test_exact_author_allowlist_accepts_untagged_public_note(self):
        rows=validated_items([event(tags=[])],now=NOW,hours=36,tags=[],authors=[KEY.public_key_xonly.format().hex()],limit=20)
        self.assertEqual(len(rows),1)

class NostrRelaySubscriptionTests(unittest.TestCase):
    """collect_nostr must match the subscription id before stopping, and honour the cap."""

    def setUp(self):
        self.config = {'enabled': True, 'relays': ['wss://relay.example'], 'tags': ['llm'],
                       'per_relay_limit': 60, 'limit': 20}

    def _run(self, messages, **overrides):
        config = dict(self.config, **overrides)
        import asyncio
        import nostr_source
        ws = FakeWS(messages)

        class FakeConnect:
            def __call__(self, url, **kwargs):
                class Ctx:
                    async def __aenter__(self):
                        return ws

                    async def __aexit__(self, *args):
                        return False
                return Ctx()

        original = nostr_source.websockets.connect
        nostr_source.websockets.connect = FakeConnect()
        try:
            return asyncio.run(nostr_source.collect_nostr(config, now=NOW, hours=36,
                                                          log=lambda *args: None))
        finally:
            nostr_source.websockets.connect = original

    def test_unrelated_eose_does_not_end_collection(self):
        rows = self._run([json.dumps(['EOSE', 'other-sub']),
                          json.dumps(['EVENT', 'radar-news', event()]),
                          json.dumps(['EOSE', 'radar-news'])])
        self.assertEqual(len(rows), 1)

    def test_our_eose_ends_collection(self):
        rows = self._run([json.dumps(['EVENT', 'radar-news', event()]),
                          json.dumps(['EOSE', 'radar-news']),
                          json.dumps(['EVENT', 'radar-news', event(content='Second https://example.org/second')])])
        self.assertEqual(len(rows), 1)

    def test_closed_ends_collection(self):
        rows = self._run([json.dumps(['CLOSED', 'other-sub'])])
        self.assertEqual(len(rows), 0)

    def test_per_relay_event_cap_stops_collection(self):
        rows = self._run([json.dumps(['EVENT', 'radar-news', event(content='A https://example.org/a')]),
                          json.dumps(['EVENT', 'radar-news', event(content='B https://example.org/b')]),
                          json.dumps(['EVENT', 'radar-news', event(content='C https://example.org/c')]),
                          json.dumps(['EOSE', 'radar-news'])], per_relay_limit=1)
        self.assertEqual(len(rows), 1)


class FakeWS:
    def __init__(self, messages):
        self.messages = list(messages)
        self.sent = []

    async def send(self, data):
        self.sent.append(json.loads(data))

    async def recv(self):
        if self.messages:
            return self.messages.pop(0)
        raise asyncio.TimeoutError('drained')


if __name__ == '__main__':
    unittest.main()
