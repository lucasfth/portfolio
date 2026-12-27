#!/usr/bin/env python3
"""Fail-closed Gimle entry point. Never copies profiles or invokes remote shells."""
import os
from pathlib import Path
import socket
import stat
from urllib.parse import urlsplit


def _real_directory(path):
    for component in (*reversed(path.parents), path):
        metadata = component.lstat()
        if not stat.S_ISDIR(metadata.st_mode):
            raise RuntimeError('Loki Data path must use real directories')
    return metadata


def _directory_identity(path):
    metadata = path.stat()
    return metadata.st_dev, metadata.st_ino


def validate_storage(volume, uid):
    if volume != Path('/Users/gimle/loki-data') or uid != 501:
        raise RuntimeError('Fixed Gimle storage path and owner required')
    data = Path('/System/Volumes/Data')
    backing = data / volume.relative_to('/')
    try:
        _real_directory(data)
        for path in (volume, backing):
            metadata = _real_directory(path)
            if metadata.st_uid != uid or stat.S_IMODE(metadata.st_mode) != 0o700:
                raise RuntimeError('Loki Data directory must be owned by Gimle with mode 0700')
        identity = _directory_identity(volume)
        if identity != _directory_identity(backing) or identity[0] != _directory_identity(data)[0]:
            raise RuntimeError('Loki directory does not match its Data volume path')
    except OSError as exc:
        raise RuntimeError('Loki Data directory unavailable; no fallback created') from exc
    root = volume / 'live/loki-radar'
    profile = volume / 'loki-memory/life/news-interests.md'
    sources = root / 'sources.toml'
    for path in (root, profile, sources):
        if not path.resolve(strict=True).is_relative_to(volume.resolve(strict=True)):
            raise RuntimeError('Radar inputs must remain on encrypted storage')
    if not profile.is_file() or not sources.is_file():
        raise RuntimeError('Gimle-local profile and source configuration required')
    for path in (root, profile, sources):
        metadata = path.stat()
        if metadata.st_uid != uid or stat.S_IMODE(metadata.st_mode) & 0o077:
            raise RuntimeError('Radar runtime/configuration must be private and owned by Gimle')
    return root, profile, sources


def validate_endpoint(value):
    endpoint = urlsplit(value)
    if (endpoint.scheme not in ('http', 'https') or not endpoint.hostname or endpoint.username or
            endpoint.password or endpoint.query or endpoint.fragment or endpoint.path != '/v1/chat/completions'):
        raise RuntimeError('Explicit credential-free Mimer completion endpoint required')


def configure(home=None, hostname=None, uid=None):
    home = Path.home() if home is None else Path(home)
    hostname = socket.gethostname() if hostname is None else hostname
    uid = os.getuid() if uid is None else uid
    if hostname != 'gimle' or uid != 501 or home != Path('/Users/gimle'):
        raise RuntimeError('Gimle uid/home/hostname required')
    root, profile, sources = validate_storage(home / 'loki-data', uid)
    validate_endpoint(os.environ.get('MIMER_URL', ''))
    if os.environ.get('RADAR_X', '0') not in ('0', ''):
        raise RuntimeError('Authenticated browser collection is not supported')
    # Ignore ambient overrides: the production entry point owns every local path.
    settings = {'RADAR_HOME': str(root), 'RADAR_OUT': str(root / 'output'),
                'RADAR_PROFILE': str(profile), 'RADAR_SOURCES': str(sources)}
    os.environ.update(settings)
    return settings


def load_env(path, names, strict=False):
    """Load KEY=value lines. With strict=True (publisher.env only), reject duplicate
    keys, unexpected keys, missing keys and an out-of-range RADAR_PUBLISH_TOKEN.
    Error text never includes a value from the file."""
    metadata = path.stat()
    if not path.is_file() or metadata.st_uid != os.getuid() or metadata.st_mode & 0o077:
        raise RuntimeError('Radar credentials must be private and locally owned')
    values = {}
    for line in path.read_text().splitlines():
        if not line.strip() or line.lstrip().startswith('#'):
            continue
        name, sep, value = line.partition('=')
        if not sep:
            if strict:
                raise RuntimeError('Invalid Radar publisher settings line')
            continue
        if strict and name not in names:
            raise RuntimeError('Unexpected Radar publisher settings key')
        if strict and name in values:
            raise RuntimeError('Duplicate Radar publisher settings key')
        if name in names:
            values[name] = value.strip().strip('\"\x27')
    if any(not values.get(name) for name in names):
        raise RuntimeError('Missing Radar environment setting')
    if strict:
        token = values.get('RADAR_PUBLISH_TOKEN', '')
        if not 32 <= len(token) <= 256 or any(not character.isprintable() for character in token):
            raise RuntimeError('Invalid Radar publisher token length')
    return values


def main():
    os.umask(0o077)
    model = load_env(Path.home() / '.hermes/.env', {'MIMER_API_URL', 'MIMER_MODEL', 'MIMER_QWEN_API_KEY'})
    os.environ.update(model, MIMER_URL=model['MIMER_API_URL'])
    settings = configure()
    publisher = load_env(Path(settings['RADAR_HOME']) / 'publisher.env',
                         {'RADAR_PUBLISH_TOKEN', 'RADAR_PUBLISH_URL'}, strict=True)
    if publisher['RADAR_PUBLISH_URL'] != 'https://www.lucashanson.dk/api/radar/publish':
        raise RuntimeError('Unexpected Radar endpoint')
    os.environ.update(publisher, RADAR_PUBLICATION_SOURCE='supabase')
    import radar
    radar.main()


if __name__ == '__main__':
    main()
