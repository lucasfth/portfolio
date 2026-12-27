import json
import os
import unittest
from unittest import mock

import httpx

import radar


def row(index, **overrides):
    value = {'i': index, 'score': 0, 'tag': 'other', 'summary': ''}
    value.update(overrides)
    return value


def item(index):
    return radar.item('src', f'title {index}', f'https://example.com/{index}', 'text', group='public')


def reply(rows):
    return {'id': 'x', 'choices': [{'message': {'role': 'assistant',
                                               'content': json.dumps({'items': rows})}}]}


def response(payload):
    response = mock.Mock(raise_for_status=mock.Mock(return_value=None))
    response.json.side_effect = lambda: payload
    return response


class RankingTests(unittest.TestCase):
    def setUp(self):
        self.environ = mock.patch.dict(os.environ, {'MIMER_URL': 'http://model/v1/chat/completions',
                                                    'MIMER_QWEN_API_KEY': 'test-key'})
        self.environ.start()
        self.addCleanup(self.environ.stop)
        patcher = mock.patch.object(radar.httpx, 'post')
        self.post = patcher.start()
        self.addCleanup(patcher.stop)

    def test_request_schema_shape_and_size(self):
        for size in (25, 3):
            with self.subTest(size=size):
                self.post.side_effect = [response(reply([row(i) for i in range(size)]))]
                radar.rank([item(i) for i in range(size)], 'profile')
                payload = self.post.call_args.kwargs['json']
                schema = payload['response_format']['json_schema']
                self.assertEqual(schema['name'], 'ranking')
                self.assertTrue(schema['strict'])
                self.assertEqual(payload['response_format']['type'], 'json_schema')
                self.assertEqual(schema['schema']['type'], 'object')
                self.assertFalse(schema['schema']['additionalProperties'])
                self.assertEqual(schema['schema']['required'], ['items'])
                items = schema['schema']['properties']['items']
                self.assertEqual(items['type'], 'array')
                self.assertEqual(items['minItems'], size)
                self.assertEqual(items['maxItems'], size)
                entry = items['items']
                self.assertEqual(entry['type'], 'object')
                self.assertFalse(entry['additionalProperties'])
                self.assertEqual(entry['required'], ['i', 'score', 'tag', 'summary'])
                self.assertEqual(entry['properties']['i'], {'type': 'integer'})
                self.assertEqual(entry['properties']['score'], {'type': 'number'})
                self.assertEqual(entry['properties']['tag'],
                                 {'type': 'string', 'enum': sorted(radar.TAGS)})
                self.assertEqual(entry['properties']['summary'], {'type': 'string'})

    def test_valid_reply(self):
        self.post.side_effect = [response(reply([row(0, score=7, tag='web'), row(1, score=2, tag='other')]))]
        ranked = radar.rank([item(0), item(1)], 'profile')
        self.assertEqual(self.post.call_count, 1)
        self.assertEqual([result['score'] for result in ranked], [7, 2])
        self.assertEqual([result['tag'] for result in ranked], ['web', 'other'])

    def test_malformed_json_then_valid_succeeds_with_two_calls(self):
        broken = mock.Mock(json=mock.Mock(side_effect=json.JSONDecodeError('x', 'y', 0)),
                           raise_for_status=mock.Mock(return_value=None))
        self.post.side_effect = [broken, response(reply([row(0, score=6, tag='web', summary='ok')]))]
        ranked = radar.rank([item(0)], 'profile')
        self.assertEqual(self.post.call_count, 2)
        self.assertEqual(ranked[0]['score'], 6)
    def test_malformed_content_text_then_valid_succeeds_with_two_calls(self):
        contents = ['', 'Sure, here are my picks: a llama is great.', '{"items":[{"i":0,']
        for content in contents:
            with self.subTest(content=content):
                self.post.reset_mock()
                self.post.side_effect = [response({'choices': [{'message': {'role': 'assistant', 'content': content}}]}),
                                          response(reply([row(0, score=9, tag='web', summary='ok')]))]
                ranked = radar.rank([item(0)], 'profile')
                self.assertEqual(self.post.call_count, 2)
                self.assertEqual(ranked[0]['score'], 9)


    def test_wrong_row_count_then_valid(self):
        self.post.side_effect = [response(reply([row(0)])), response(reply([row(0), row(1)]))]
        ranked = radar.rank([item(0), item(1)], 'profile')
        self.assertEqual(self.post.call_count, 2)
        self.assertEqual(len(ranked), 2)

    def test_duplicate_index_then_valid(self):
        self.post.side_effect = [response(reply([row(0), row(0)])),
                                 response(reply([row(0, score=5), row(1)]))]
        ranked = radar.rank([item(0), item(1)], 'profile')
        self.assertEqual(self.post.call_count, 2)
        self.assertEqual(ranked[0]['score'], 5)

    def test_null_content_raises_after_three_calls(self):
        self.post.side_effect = [response({'choices': [{'message': {'content': None}}]})] * 3
        with self.assertRaises(ValueError):
            radar.rank([item(0)], 'profile')
        self.assertEqual(self.post.call_count, 3)

    def test_non_object_reply_raises_after_three_calls(self):
        self.post.side_effect = [response({'choices': [{'message': {'content': '[]'}}]})] * 3
        with self.assertRaises(ValueError):
            radar.rank([item(0)], 'profile')
        self.assertEqual(self.post.call_count, 3)

    def test_non_object_row_raises_after_three_calls(self):
        self.post.side_effect = [response(reply(['junk']))] * 3
        with self.assertRaises(ValueError):
            radar.rank([item(0)], 'profile')
        self.assertEqual(self.post.call_count, 3)

    def test_unhashable_tag_raises_value_error_after_three_calls(self):
        self.post.side_effect = [response(reply([row(0, tag=['web'])]))] * 3
        with self.assertRaises(ValueError):
            radar.rank([item(0)], 'profile')
        self.assertEqual(self.post.call_count, 3)

    def test_http_error_propagates_after_one_call(self):
        error = httpx.HTTPStatusError('boom', request=mock.Mock(), response=mock.Mock())
        self.post.side_effect = [error]
        with self.assertRaises(httpx.HTTPStatusError):
            radar.rank([item(0)], 'profile')
        self.assertEqual(self.post.call_count, 1)

    def test_later_batch_retry_does_not_repeat_earlier_batch(self):
        items = [item(i) for i in range(26)]
        good = response(reply([row(i, score=6, tag='web', summary='ok') for i in range(25)]))
        bad = response(reply([row(0, score=11, tag='web', summary='ok')]))
        retry = response(reply([row(0, score=8, tag='web', summary='ok')]))
        self.post.side_effect = [good, bad, retry]
        ranked = radar.rank(items, 'profile')
        self.assertEqual(self.post.call_count, 3)
        self.assertEqual(ranked[0]['score'], 6)
        self.assertEqual(ranked[25]['score'], 8)
        prompts = [call.kwargs['json']['messages'][0]['content'] for call in self.post.call_args_list]
        self.assertIn('[0] (src) title 0', prompts[0])
        self.assertIn('[0] (src) title 25', prompts[1])
        self.assertIn('[0] (src) title 25', prompts[2])
        self.assertNotIn('[0] (src) title 0', prompts[2])

    def test_missing_content_key_raises_after_three_calls(self):
        self.post.side_effect = [response({'choices': [{'message': {'role': 'assistant'}}]})] * 3
        with self.assertRaises(ValueError):
            radar.rank([item(0)], 'profile')
        self.assertEqual(self.post.call_count, 3)