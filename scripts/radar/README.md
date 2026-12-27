# Radar producer

Single source of truth for the daily Radar: collector, publication, scheduling and tests.
The live publisher is Gimle-local at `/Users/gimle/loki-data/live/loki-radar`; this
directory is the tracked source for it. The daily schedule is **05:07 Copenhagen time**,
driven by `dk.lucashanson.radar-publisher.plist` → `loki-radar-launch.sh publish` →
`launch_radar.py` → `gimle_runtime.py`.

## Production layout

- The configured Reddit groups in `sources.toml` are not collected; they appear in coverage
  as `reddit: unsupported/config-required` until collection is implemented.
- Editions are published to Supabase (the `get_radar_edition` RPC) and shown at
  `/radar` on the site; the reader defaults to `supabase` and rejects `github`.
- Files listed in `SHA256SUMS` are what gets installed to
  `/Users/gimle/loki-data/live/loki-radar`. Install procedure: save a timestamped
  rollback copy of the current live files (`cp -a` into a `.rollback-<timestamp>`
  directory), copy the reviewed files listed in `SHA256SUMS` into the live folder,
  then run `shasum -a 256 -c SHA256SUMS` there. Verify every installed hash after
  any publication.
- The live folder `/Users/gimle/loki-data/live/loki-radar` is an installed copy: edit
  the tracked source here, then re-install and re-verify hashes. Do not edit the live
  folder directly.
- GitHub is a news source only, never a publication destination. Editions publish to
  Supabase; the retired GitHub reader and writer are gone.
- Preserve `news-interests.md`, private output and rollback outside Git. Never copy them
  into this repository.
- `gimle_runtime.py` is the fail-closed runtime entry: it validates the storage root
  (`/Users/gimle/loki-data`, uid 501, mode `0700`), loads credentials from
  `~/.hermes/.env`, sets `RADAR_PUBLICATION_SOURCE=supabase`, requires the endpoint to be
  exactly `https://www.lucashanson.dk/api/radar/publish`, then calls `radar.main()`.
- Public edition publication must succeed before `output/current` changes. Private JSON
  never reaches the publisher. Output directories are `0700`, JSON files `0600`.
- `loki-radar-launch.sh` is the launchd entry point: it validates symlink-free paths,
  requires the managed venv, redirects output to a log, and execs the selected job with
  `-u`.

## Publication source

Supabase is the only supported publication path. `publish_supabase.py`
defaults `RADAR_PUBLICATION_SOURCE` to `supabase`; `source=github` and any unknown
source raise before any network request, and the site reader
(`lib/radar/publication.ts`) rejects them the same way without a fetch. The retired
GitHub publishing path (`run.sh`, `sync_briefing.py`, `write_legacy_outputs` wiring,
the raw.githubusercontent reader) is gone. `run_publication` publishes through
`publish_selected_edition` as the `before_activate` hook and activates the generation
afterwards.

## Schedule

- `dk.lucashanson.radar-publisher.plist` — daily at 05:07 Copenhagen, runs
  `loki-radar-launch.sh publish`.
- `dk.lucashanson.radar-briefing-sync.plist` — daily at 05:45 Copenhagen, runs
  `loki-radar-launch.sh briefing`, which runs `check_local_briefing.py` (validates
  storage and reads fresh picks via the Hermes cron-native briefing reader).
- Both plists ship here as installed copies; the running LaunchAgents live in
  `~/Library/LaunchAgents` and are not managed by this repository.
- `launch_radar.py` `should_run` catches up missed editions: a job runs when its due
  time has passed and no fresh edition exists yet for the current window.

## Tests

```sh
cd scripts/radar
python3.12 -m venv /tmp/radar-venv
/tmp/radar-venv/bin/pip install -r requirements.txt
/tmp/radar-venv/bin/python -m unittest discover -p 'test_*.py' -v
```

CI does not run these Python tests yet, so run them locally before installing a change.
`test_radar_github.py` is fully mocked: no
network, no `gh` CLI. `test_nostr_source.py` requires `coincurve` and `websockets` from
`requirements.txt`. The morning-briefing integration test in
`test_radar_publication.py` loads `cron_native.py` from
`/Users/gimle/loki-data/live/hermes/scripts/` and is skipped where that checkout is
absent; the producer itself has no dependency on that path.

## GitHub news sources

`radar.py` collects three independent GitHub sources; each failing alone leaves the
others intact:

- `github-releases` — starred repositories' `releases.atom` feeds (no per-repo API
  calls, 4 concurrent workers). Only fresh, dated, version-numbered tags with no
  prerelease token in tag or title are kept (`stable_release`); at most 3 per
  repository. A partial feed failure is recorded as `coverage['github-releases-failed']`
  only when the count is positive; more than half failing raises `RuntimeError` after
  the count was recorded.
- `github-rising` — new repositories (`created:>… stars:>150`), per `sources.toml`
  `new_repos_days`.
- `github-trending` — `github.com/trending` scraping, enabled by `sources.toml`
  `trending = true`.