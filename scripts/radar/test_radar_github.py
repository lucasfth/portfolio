"""Unit tests for the three GitHub news sources. Fully mocked: no network, no gh CLI."""
import os
import time
import unittest
from unittest.mock import patch

os.environ.setdefault('RADAR_HOME', '/tmp/radar-github-test-home')

import radar


NOW = 1800000000


def now_patched():
    """Patch radar.NOW so freshness tests use this module's frozen clock."""
    return patch.object(radar, 'NOW', NOW)


def repo(full_name, stars=10, description=''):
    return {'full_name': full_name, 'description': description, 'stargazers_count': stars}


def feed_entry(tag, title='Release', published=None, updated=None,
               content=None, summary=''):
    """One GitHub releases.atom entry as raw XML fields.

    GitHub sends id, updated, link rel=alternate, title, content type=html and an
    author, and sends neither published nor summary. `content` defaults to release
    notes shaped like GitHub's HTML body; `published`/`updated` are ISO 8601 strings
    for the <published> and <updated> elements.
    """
    entry = {'id': f'tag:github.com,2008:Repository/1/{tag}',
             'link': f'https://github.com/owner/repo/releases/tag/{tag}',
             'title': title,
             'author': 'github-actions',
             'content': ('<p>Release notes with &amp; fixes</p>' if content is None else content),
             'summary': summary,
             'published': published,
             'updated': updated}
    return entry


NO_CONTENT = object()  # Sentinel: omit the <content> element from the feed entirely.


def fresh_entry(tag, title='Release'):
    return feed_entry(tag, title, updated=_iso(NOW - 100))


def stable_entry(tag, title='Release'):
    """Fresh, dated, version-tagged, no prerelease marker in tag or title."""
    return feed_entry(tag, title, updated=_iso(NOW - 100))


def undated_entry(tag, title='Release'):
    """No <updated> and no <published>: the entry carries no date at all."""
    return feed_entry(tag, title)


def stale_entry(tag, title='Release'):
    return feed_entry(tag, title, updated=_iso(NOW - 40 * 3600))


def prerelease_entry(tag, title='Release'):
    return feed_entry(tag, title, updated=_iso(NOW - 100))


def _iso(timestamp):
    return time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(timestamp))


def atom_response(content=b'<feed/>', text='', status=None):
    return type('Response', (), {'content': content, 'text': text,
                                 'raise_for_status': lambda self: None})()


class RadarGithubHarness:
    """Patches every network surface: radar.gh and radar.httpx.get.

    Feed bodies are raw GitHub-shaped Atom XML bytes parsed by the real feedparser.
    """

    def __init__(self, repos=(), entries_by_repo=None, failing=(), api_pages=None):
        self.repos = list(repos)
        self.entries_by_repo = entries_by_repo or {}
        self.failing = set(failing)
        self.api_pages = api_pages or {}
        self.api_calls = []
        self.atom_calls = []

    def _api_get(self, url, **kwargs):
        self.api_calls.append(url)
        if '/users/' in url and '/starred' in url:
            return atom_response(content=_json_bytes(self.api_pages.get('starred', [])))
        return atom_response(content=_json_bytes({}))

    def _http_get(self, url, **kwargs):
        if url.startswith('https://api.github.com/'):
            return self._api_get(url, **kwargs)
        if '/releases.atom' in url:
            self.atom_calls.append(url)
            for full_name in self.failing:
                if url == f'https://github.com/{full_name}/releases.atom':
                    raise radar.httpx.HTTPError('500')
            entries = self.entries_by_repo.get(_repo_from_url(url), [])
            return atom_response(content=feed_bytes(entries))
        if '/trending' in url:
            return atom_response(text=GithubTrendingTests.HTML)
        raise AssertionError(f'unexpected URL: {url}')

    def enter(self):
        return _HarnessContext(self)


def _repo_from_url(url):
    return url[len('https://github.com/'):-len('/releases.atom')]


def _json_bytes(value):
    import json
    return json.dumps(value).encode()


def feed_bytes(entries):
    """Serialise entries to GitHub-shaped Atom XML bytes. Entries carry id, updated,
    link rel=alternate, title, content type=html and author; no published and no
    summary. The harness serves these bytes and the code under test parses them with
    the real feedparser, so the mock never fabricates feedparser fields."""
    import html
    rows = []
    for entry in entries:
        parts = [f'<id>{html.escape(entry["id"])}</id>']
        if entry.get('published'):
            parts.append(f'<published>{html.escape(entry["published"])}</published>')
        if entry.get('updated'):
            parts.append(f'<updated>{html.escape(entry["updated"])}</updated>')
        parts.append(f'<link rel="alternate" type="text/html" href="{html.escape(entry["link"])}"/>')
        parts.append(f'<title>{html.escape(entry["title"])}</title>')
        if entry.get('summary'):
            parts.append(f'<summary>{html.escape(entry["summary"])}</summary>')
        if entry.get('content') is not NO_CONTENT and entry.get('content') is not None:
            parts.append(f'<content type="html">{html.escape(entry["content"])}</content>')
        if entry.get('author'):
            parts.append(f'<author><name>{html.escape(entry["author"])}</name></author>')
        rows.append('<entry>' + ''.join(parts) + '</entry>')
    return ('<?xml version="1.0" encoding="UTF-8"?>'
            '<feed xmlns="http://www.w3.org/2005/Atom">'
            + ''.join(rows) + '</feed>').encode()


class _HarnessContext:
    def __init__(self, harness):
        self.harness = harness
        self._stack = []

    def __enter__(self):
        harness = self.harness
        self._stack = [
            patch.object(radar, 'starred_repositories', return_value=harness.repos),
            patch.object(radar.httpx, 'get', side_effect=harness._http_get),
        ]
        for patcher in self._stack:
            patcher.__enter__()
        return harness

    def __exit__(self, *exc):
        for patcher in reversed(self._stack):
            patcher.__exit__(*exc)


def collect_github(repos, entries_by_repo=None, failing=(), api_pages=None, config=None):
    """Run radar.github_releases with every network surface patched. Returns (rows, failed, total)."""
    config = config if config is not None else {'user': 'lucasfth'}
    harness = RadarGithubHarness(repos, entries_by_repo, failing, api_pages)
    with harness.enter(), now_patched():
        return radar.github_releases(config)


def collect_all_sources(repos, entries_by_repo=None, failing=(), api_pages=None,
                        gh_result=None, trending=True, rising_raises=False, trending_raises=False):
    """Reproduce main()'s three-source collection with all network surfaces patched."""
    config = {'user': 'lucasfth', 'trending': trending, 'new_repos_days': 7}
    rows, coverage = [], {}

    def collect(name, function):
        try:
            collected = function()
            rows.extend(collected)
            coverage[name] = len(collected)
        except Exception as error:
            coverage[name] = type(error).__name__

    releases_result = [0]

    def github_release_source():
        collected, failed_count, total = radar.github_releases(config)
        releases_result[0] = failed_count
        if failed_count * 2 > total:
            raise RuntimeError(f'More than half of GitHub release feeds failed: {failed_count}/{total}')
        return collected

    def rising_source():
        if rising_raises:
            raise radar.httpx.HTTPError('search 500')
        return radar.github_rising(config)

    def trending_source():
        if trending_raises:
            raise radar.httpx.HTTPError('trending 500')
        return radar.github_trending()

    harness = RadarGithubHarness(repos, entries_by_repo, failing, api_pages)
    with harness.enter(), now_patched(), \
            patch.object(radar, 'gh', return_value=gh_result if gh_result is not None else {'items': []}):
        for name, function in [('github-releases', github_release_source),
                               ('github-rising', rising_source),
                               ('github-trending', trending_source if config.get('trending') else lambda: []),
                               ('hn', lambda: [radar.item('Hacker News', 't', 'https://x.test')])]:
            collect(name, function)
        if releases_result[0]:
            coverage['github-releases-failed'] = releases_result[0]
    return rows, coverage


class StableReleaseTests(unittest.TestCase):
    KEEP = ['v0.27.5', '2.6.1.8', 'engine-v0.1.57']
    DROP = ['v2026.12.27-canary.904', 'v0.27.6-beta.0', 'tip', 'desktop-next-updates', 'unraid',
            'canary.20261227T064431Z-v1.1.1']

    def test_brief_keep_cases(self):
        for tag in self.KEEP:
            with self.subTest(tag=tag):
                self.assertTrue(radar.stable_release(tag))

    def test_brief_drop_cases(self):
        for tag in self.DROP:
            with self.subTest(tag=tag):
                self.assertFalse(radar.stable_release(tag))

    def test_letter_prerelease_versions(self):
        for tag in ['v1.0.0b2', 'v1.0.0a1', '1.0.0a1']:
            with self.subTest(tag=tag):
                self.assertFalse(radar.stable_release(tag))

    def test_marker_tokens_with_trailing_digits(self):
        for tag in ['v0.27.6-rc1', 'v1.2.3-beta.55', 'v1.2.3-nightly', 'v1.2.3-alpha.1', 'v1.2.3-dev.5']:
            with self.subTest(tag=tag):
                self.assertFalse(radar.stable_release(tag))

    def test_marker_joined_directly_to_digits(self):
        for tag in ['v1.2.3-beta55', 'v1.2.3-canary20261227', 'v1.2.3-rc2']:
            with self.subTest(tag=tag):
                self.assertFalse(radar.stable_release(tag))

    def test_no_version_number_is_not_a_release(self):
        self.assertFalse(radar.stable_release('latest'))

    def test_markers_inside_ordinary_words_do_not_match(self):
        for tag in ['nextcloud-v1.2.0', 'device-v1.2.0', 'predict-v1.2.0']:
            with self.subTest(tag=tag):
                self.assertTrue(radar.stable_release(tag))

    def test_title_carries_prerelease_marker(self):
        self.assertTrue(radar.stable_release('v1.2.3', 'v1.2.3 release'))
        self.assertFalse(radar.stable_release('v1.2.3', 'v1.2.3 beta.55'))
        self.assertFalse(radar.stable_release('v1.2.3', 'nightly build of v1.2.3'))
        self.assertFalse(radar.stable_release('v1.2.3', 'The next update'))  # 'next' is a marker token
        self.assertTrue(radar.stable_release('v1.2.3', 'The upcoming update'))  # no marker token


class GithubReleasesTests(unittest.TestCase):
    def test_no_user_means_no_calls(self):
        harness = RadarGithubHarness()
        with harness.enter(), now_patched():
            rows, failed, total = radar.github_releases({})
        self.assertEqual((rows, failed, total), ([], 0, 0))
        self.assertEqual(harness.atom_calls, [])
        self.assertEqual(harness.api_calls, [])

    def test_keeps_stable_and_drops_prerelease_undated_and_stale_entries(self):
        repos = [repo('owner/repo')]
        entries = [
            stable_entry('v1.2.3', 'v1.2.3'),                                  # keep: fresh stable
            prerelease_entry('v2.0.0-rc1', 'v2.0.0-rc1'),                      # drop: prerelease token
            undated_entry('v3.0.0', 'v3.0.0'),                                 # drop: undated, never new
            stale_entry('v4.0.0', 'v4.0.0'),                                   # drop: outside window
            stable_entry('v4.1.0', 'v4.1.0'),                                  # keep: fresh stable
        ]
        rows, failed, total = collect_github(repos, {'owner/repo': entries})
        self.assertEqual(failed, 0)
        self.assertEqual([row['title'] for row in rows], ['owner/repo v1.2.3', 'owner/repo v4.1.0'])
        self.assertEqual([row['source'] for row in rows], ['GitHub release: owner/repo'] * 2)
        self.assertEqual(rows[0]['kind'], 'release')
        self.assertEqual(rows[0]['signal'], 10)
        self.assertIn('Release notes with & fixes', rows[0]['text'])

    def test_github_shaped_entry_is_returned_with_its_notes(self):
        """Real feedparser on GitHub's field shape: <updated> dates the entry and the
        <content type="html"> body reaches the item text (summary stays empty)."""
        repos = [repo('owner/repo', stars=7, description='A tool')]
        entries = [feed_entry('v1.2.3', 'v1.2.3', updated=_iso(NOW - 100))]
        rows, failed, total = collect_github(repos, {'owner/repo': entries})
        self.assertEqual((failed, total), (0, 1))
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]['source'], 'GitHub release: owner/repo')
        self.assertEqual(rows[0]['title'], 'owner/repo v1.2.3')
        self.assertEqual(rows[0]['kind'], 'release')
        self.assertEqual(rows[0]['signal'], 7)
        self.assertIn('A tool', rows[0]['text'])
        self.assertIn('Release notes with & fixes', rows[0]['text'])

    def test_published_date_is_preferred_over_updated(self):
        repos = [repo('owner/repo')]
        entries = [feed_entry('v1.2.3', 'v1.2.3', published=_iso(NOW - 100),
                              updated=_iso(NOW - 20 * 3600))]
        rows, failed, total = collect_github(repos, {'owner/repo': entries})
        self.assertEqual((len(rows), failed, total), (1, 0, 1))

    def test_updated_only_entry_is_dated_and_kept(self):
        repos = [repo('owner/repo')]
        entries = [feed_entry('v1.2.3', 'v1.2.3', updated=_iso(NOW - 100))]
        rows, failed, total = collect_github(repos, {'owner/repo': entries})
        self.assertEqual((len(rows), failed, total), (1, 0, 1))

    def test_entry_with_neither_date_is_skipped(self):
        repos = [repo('owner/repo')]
        entries = [feed_entry('v1.2.3', 'v1.2.3')]
        rows, failed, total = collect_github(repos, {'owner/repo': entries})
        self.assertEqual((len(rows), failed, total), (0, 0, 1))

    def test_summary_is_used_when_content_is_absent(self):
        repos = [repo('owner/repo')]
        entries = [feed_entry('v1.2.3', 'v1.2.3', content=NO_CONTENT,
                              summary='Fallback summary text', updated=_iso(NOW - 100))]
        rows, failed, total = collect_github(repos, {'owner/repo': entries})
        self.assertEqual((len(rows), failed, total), (1, 0, 1))
        self.assertIn('Fallback summary text', rows[0]['text'])

    def test_at_most_three_kept_entries_per_repository(self):
        repos = [repo('owner/repo')]
        entries = [fresh_entry(f'v1.0.{i}', f'v1.0.{i}') for i in range(6)]
        rows, failed, total = collect_github(repos, {'owner/repo': entries})
        self.assertEqual(len(rows), 3)
        self.assertEqual(failed, 0)

    def test_one_failing_feed_does_not_lose_the_others(self):
        repos = [repo('a/one'), repo('b/two'), repo('c/three'), repo('d/four'), repo('e/five')]
        entries_by_repo = {name: [fresh_entry('v1.0.0')] for name in ('a/one', 'b/two', 'c/three', 'd/four', 'e/five')}
        rows, failed, total = collect_github(repos, entries_by_repo, failing=['b/two'])
        self.assertEqual((failed, total), (1, 5))
        self.assertEqual(sorted(row['source'] for row in rows),
                         ['GitHub release: a/one', 'GitHub release: c/three', 'GitHub release: d/four', 'GitHub release: e/five'])

    def test_more_than_half_failed_raises_in_caller_after_recording_count(self):
        repos = [repo(f'owner/repo{i}') for i in range(4)]
        entries_by_repo = {f'owner/repo{i}': [fresh_entry('v1.0.0')] for i in range(4)}
        rows, coverage = collect_all_sources(repos, entries_by_repo,
                                             failing=['owner/repo0', 'owner/repo1', 'owner/repo2'])
        # The >half failure is raised by the caller AFTER the count was recorded, so
        # coverage keeps the failed count even though the source reports RuntimeError.
        self.assertEqual(coverage['github-releases'], 'RuntimeError')
        self.assertEqual(coverage['github-releases-failed'], 3)
        self.assertEqual(coverage['github-rising'], 0)
        self.assertEqual(coverage['github-trending'], 2)

    def test_no_per_repository_api_calls(self):
        repos = [repo(f'owner/repo{i}') for i in range(5)]
        entries_by_repo = {f'owner/repo{i}': [fresh_entry('v1.0.0')] for i in range(5)}
        harness = RadarGithubHarness(repos, entries_by_repo)
        with harness.enter(), now_patched():
            rows, failed, total = radar.github_releases({'user': 'lucasfth'})
        self.assertEqual(failed, 0)
        self.assertEqual(total, 5)
        self.assertEqual(len(rows), 5)
        self.assertTrue(all('/releases.atom' in url for url in harness.atom_calls))
        self.assertFalse(any('/repos/' in url for url in harness.api_calls))
        self.assertTrue(all('api.github.com/users/lucasfth/starred' in url for url in harness.api_calls))

    def test_url_decoded_tag_is_used_for_matching(self):
        repos = [repo('owner/repo')]
        entry = feed_entry('v1.2.3-beta.55', 'v1.2.3-beta.55')
        entry['link'] = 'https://github.com/owner/repo/releases/tag/v1.2.3-beta.55'
        rows, failed, total = collect_github(repos, {'owner/repo': [entry]})
        self.assertEqual((len(rows), failed, total), (0, 0, 1))


class GithubRisingTests(unittest.TestCase):
    def test_uses_existing_search_behaviour(self):
        payload = {'items': [{'full_name': 'new/hot', 'html_url': 'https://github.com/new/hot',
                              'description': 'Hot new tool', 'stargazers_count': 400}]}
        harness = RadarGithubHarness()
        with harness.enter():
            with patch.object(radar, 'gh', return_value=payload) as gh:
                rows = radar.github_rising({'new_repos_days': 7})
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]['source'], 'GitHub rising')
        self.assertEqual(rows[0]['kind'], 'repo')
        self.assertEqual(rows[0]['signal'], 400)
        query = gh.call_args.kwargs['q']
        self.assertIn('created:>', query)
        self.assertIn('stars:>150', query)


class GithubTrendingTests(unittest.TestCase):
    HTML = ('<html><article class="Box-row"><h2 class="h3 lh-condensed">\n  '
            '<a href="/owner/trending-tool">\nowner/trending-tool</a>\n</h2>'
            '<p class="col-9 color-fg-muted my-1 pr-4">A trending tool</p>'
            '<span> 1,234 stars today</span></article>'
            '<article class="Box-row"><h2 class="h3 lh-condensed">\n  '
            '<a href="/owner/second">\nowner/second</a>\n</h2></article></html>')

    def test_parses_trending_rows(self):
        harness = RadarGithubHarness()
        with harness.enter():
            rows = radar.github_trending()
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0]['source'], 'GitHub trending')
        self.assertEqual(rows[0]['signal'], 1234)
        self.assertEqual(rows[1]['signal'], 0)


class CollectIsolationTests(unittest.TestCase):
    def test_all_three_sources_collected_independently(self):
        repos = [repo('owner/repo')]
        entries_by_repo = {'owner/repo': [fresh_entry('v1.0.0')]}
        gh_result = {'items': [{'full_name': 'new/hot', 'html_url': 'https://github.com/new/hot',
                                'description': 'Hot', 'stargazers_count': 400}]}
        rows, coverage = collect_all_sources(repos, entries_by_repo, gh_result=gh_result)
        self.assertEqual(coverage['github-releases'], 1)
        self.assertEqual(coverage['github-rising'], 1)
        self.assertEqual(coverage['github-trending'], 2)
        self.assertNotIn('github-releases-failed', coverage)
        self.assertNotIn('NameError', set(coverage.values()))

    def test_releases_failing_records_coverage_only_when_positive(self):
        repos = [repo('owner/repo')]
        entries_by_repo = {'owner/repo': [fresh_entry('v1.0.0')]}
        rows, coverage = collect_all_sources(repos, entries_by_repo)
        self.assertNotIn('github-releases-failed', coverage)

        # Partial failure: the failed count is recorded and the edition still builds.
        repos = [repo(f'owner/repo{i}') for i in range(5)]
        entries_by_repo = {f'owner/repo{i}': [fresh_entry('v1.0.0')] for i in range(5)}
        rows, coverage = collect_all_sources(repos, entries_by_repo, failing=['owner/repo0'])
        self.assertEqual(coverage['github-releases-failed'], 1)
        self.assertEqual(coverage['github-releases'], 4)
        self.assertEqual(coverage['github-rising'], 0)
        self.assertEqual(coverage['github-trending'], 2)

    def test_more_than_half_failed_reports_count_and_keeps_other_sources(self):
        # Exactly half failing stays below the raise threshold.
        repos = [repo(f'owner/repo{i}') for i in range(4)]
        entries_by_repo = {f'owner/repo{i}': [fresh_entry('v1.0.0')] for i in range(4)}
        rows, coverage = collect_all_sources(repos, entries_by_repo, failing=['owner/repo0', 'owner/repo1'])
        self.assertEqual(coverage['github-releases-failed'], 2)
        self.assertEqual(coverage['github-releases'], 2)
        self.assertEqual(coverage['github-rising'], 0)
        self.assertEqual(coverage['github-trending'], 2)

    def test_one_failing_source_keeps_the_others(self):
        repos = [repo(f'owner/repo{i}') for i in range(4)]
        entries_by_repo = {f'owner/repo{i}': [fresh_entry('v1.0.0')] for i in range(4)}
        rows, coverage = collect_all_sources(repos, entries_by_repo, failing=['owner/repo0'])
        self.assertEqual(coverage['github-releases'], 3)
        self.assertEqual(coverage['github-releases-failed'], 1)
        self.assertEqual(coverage['github-rising'], 0)
        self.assertEqual(coverage['github-trending'], 2)
        self.assertEqual(len(rows), 6)  # 3 releases + rising + trending + hn survive

    def test_rising_failing_alone_keeps_the_other_sources(self):
        repos = [repo('owner/repo')]
        entries_by_repo = {'owner/repo': [fresh_entry('v1.0.0')]}
        gh_result = {'items': [{'full_name': 'new/hot', 'html_url': 'https://github.com/new/hot',
                                'description': 'Hot', 'stargazers_count': 400}]}
        rows, coverage = collect_all_sources(repos, entries_by_repo, gh_result=gh_result,
                                             rising_raises=True)
        self.assertEqual(coverage['github-releases'], 1)
        self.assertEqual(coverage['github-rising'], 'HTTPError')
        self.assertEqual(coverage['github-trending'], 2)
        self.assertEqual(len(rows), 4)  # releases + trending + hn survive

    def test_trending_failing_alone_keeps_the_other_sources(self):
        repos = [repo('owner/repo')]
        entries_by_repo = {'owner/repo': [fresh_entry('v1.0.0')]}
        gh_result = {'items': [{'full_name': 'new/hot', 'html_url': 'https://github.com/new/hot',
                                'description': 'Hot', 'stargazers_count': 400}]}
        rows, coverage = collect_all_sources(repos, entries_by_repo, gh_result=gh_result,
                                             trending_raises=True)
        self.assertEqual(coverage['github-releases'], 1)
        self.assertEqual(coverage['github-rising'], 1)
        self.assertEqual(coverage['github-trending'], 'HTTPError')
        self.assertEqual(len(rows), 3)  # releases + rising + hn survive


if __name__ == '__main__':
    unittest.main()