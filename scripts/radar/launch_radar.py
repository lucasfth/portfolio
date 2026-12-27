#!/usr/bin/env python3
"""Catch up a missed Copenhagen edition without republishing a current one."""
import datetime as dt
import json
import os
from pathlib import Path
import sys
from zoneinfo import ZoneInfo

from gimle_runtime import validate_storage


def should_run(job, public_path, now):
    due = now.replace(hour=5, minute=7, second=0, microsecond=0)
    if now < due:
        return job == 'briefing'
    current = False
    try:
        edition = json.loads(public_path.read_text())
        generated = dt.datetime.fromisoformat(edition['generated'])
        if generated.tzinfo is None:
            # A naive timestamp is treated as schedule-local time rather than crashing
            # the comparison; public_edition always writes an aware timestamp, so this
            # is a defensive path for hand-placed files.
            generated = generated.replace(tzinfo=now.tzinfo)
        current = bool(edition['items']) and due <= generated <= now
    except (OSError, KeyError, TypeError, ValueError):
        pass
    if job == 'publish':
        return not current
    if not current:
        raise RuntimeError('Waiting for the current Radar edition')
    return True


def main():
    job, = sys.argv[1:]
    if job not in ('publish', 'briefing'):
        raise ValueError('Unknown Radar job')
    root, _, _ = validate_storage(Path.home() / 'loki-data', os.getuid())
    now = dt.datetime.now(ZoneInfo('Europe/Copenhagen'))
    if not should_run(job, root / 'output/current/public.json', now):
        print('Radar publisher: not due or already published')
    elif job == 'publish':
        from gimle_runtime import main as publish
        publish()
    else:
        from check_local_briefing import main as briefing
        briefing()


if __name__ == '__main__':
    main()
