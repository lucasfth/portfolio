#!/bin/sh
# This launcher stays outside the Loki data directory.
set -eu
umask 077
volume=/Users/gimle/loki-data
data=/System/Volumes/Data
backing=$data/Users/gimle/loki-data

# Check every component of a fixed absolute directory path for symlinks.
real_dir() {
    while [ -n "$1" ]; do
        [ -d "$1" ] && [ ! -L "$1" ] || return 1
        set -- "${1%/*}"
    done
}
volume_unavailable() {
    printf '%s\n' 'Loki directory does not match its Data volume path' >&2
    exit 75
}
real_dir "$volume" && real_dir "$backing" || volume_unavailable
volume_id=$(/usr/bin/stat -f '%d:%i' "$volume") || volume_unavailable
backing_id=$(/usr/bin/stat -f '%d:%i' "$backing") || volume_unavailable
data_dev=$(/usr/bin/stat -f '%d' "$data") || volume_unavailable
[ "$volume_id" = "$backing_id" ] && [ "${volume_id%%:*}" = "$data_dev" ] || volume_unavailable

root=$volume/live/loki-radar
case "$1" in
    publish) log=publisher.log ;;
    briefing) log=briefing-sync.log ;;
    *) exit 64 ;;
esac
script=$root/launch_radar.py
python=$root/venv-managed-py312/bin/python
runtime_unavailable() {
    printf '%s\n' 'Loki Radar runtime is unavailable or outside its root' >&2
    exit 75
}
real_dir "$root/venv-managed-py312/bin" || runtime_unavailable
[ -f "$script" ] && [ -r "$script" ] && [ ! -L "$script" ] || runtime_unavailable
[ -f "$python" ] && [ -x "$python" ] || runtime_unavailable
python_target=$(/usr/bin/readlink -f "$python") || runtime_unavailable
# A resolved path can use either spelling of the verified Data directory.
case "$python_target" in
    "$root"/*|"$backing/live/loki-radar"/*) ;;
    *) runtime_unavailable ;;
esac
exec >>"$root/$log" 2>&1
export PYTHONDONTWRITEBYTECODE=1
exec "$python" -u "$script" "$1"
