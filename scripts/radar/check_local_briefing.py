#!/usr/bin/env python3
"""Verify the briefing can read the current Gimle generation, without writing it."""
import os
from pathlib import Path
import sys

from gimle_runtime import validate_storage


def main():
    root, _, _ = validate_storage(Path.home() / 'loki-data', os.getuid())
    sys.path.insert(0, str(root.parent / 'hermes/scripts'))
    from cron_native import radar_lines
    picks = radar_lines(root / 'output')
    if not picks:
        raise RuntimeError('No fresh Gimle Radar generation available to the briefing')
    print(f'Radar briefing input verified: {len(picks)} picks available')


if __name__ == '__main__':
    main()
