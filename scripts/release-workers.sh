#!/usr/bin/env bash
set -euo pipefail
umask 077
cf=./node_modules/.bin/cf
worker=lucashanson-portfolio-trial-20261128
site=https://www.lucashanson.dk
config=.cloudflare/output/v1/workers/default/worker.config.json
test "$(jq -er .name "$config")" = "$worker"
active() {
  "$cf" workers deployments list --worker "$worker" --quiet |
    jq -er '.deployments[0].versions | select(length==1 and .[0].percentage==100) | .[0].version_id'
}
version() { "$cf" workers versions get "$1" --worker "$worker" --quiet; }
current_main() { test "$(gh api "repos/$GITHUB_REPOSITORY/branches/main" --jq .commit.sha)" = "$GITHUB_SHA"; }
promote() {
  "$cf" workers deployments create --worker "$worker" --strategy percentage \
    --versions "$(jq -cn --arg id "$1" '[{version_id:$id,percentage:100}]')" --quiet |
    jq -er '.id'
}
shape() {
  jq -ce '[.bindings[] | {name,type,value:(if .type=="plain_text" then .text elif .type=="json" then .json else null end)}] | sort_by(.name)'
}
smoke() {
  curl -fsS --max-time 12 -H 'Accept: text/html' "$site/projects" -o "$tmp/projects.html" &&
    grep -Fq 'data-renderer="blood"' "$tmp/projects.html" || return 1
  curl -fsS --max-time 12 -H 'Accept: text/markdown' "$site/projects" -D "$tmp/projects.headers" -o "$tmp/projects.md" &&
    grep -Eiq '^content-type: text/markdown([;[:space:]]|$)' "$tmp/projects.headers" &&
    test -s "$tmp/projects.md" || return 1

  # Assert native rows from the served HTML, not serialized hydration data.
  curl -fsS --max-time 12 -H 'Accept: text/html' "$site/blog" -D "$tmp/blog.headers" -o "$tmp/blog.html" &&
    node scripts/verify-blog-live.mjs "$tmp/blog.html" || return 1
  curl -fsS --max-time 12 -H 'Accept: text/markdown' "$site/blog" -D "$tmp/blog.headers" -o "$tmp/blog.md" &&
    grep -Eiq '^content-type: text/markdown([;[:space:]]|$)' "$tmp/blog.headers" &&
    test -s "$tmp/blog.md" || return 1

  # Bodies and lists must be served from Blood, not the React fallback.
  local page
  for page in about bitcoin contact privacy developers stats game projects/fafnir; do
    curl -fsS --max-time 12 -H 'Accept: text/html' "$site/$page" -o "$tmp/page.html" &&
      grep -Fq 'class="md-body" data-renderer="blood"' "$tmp/page.html" || return 1
  done
  for page in "" aperture radar; do
    curl -fsS --max-time 12 -H 'Accept: text/html' "$site/$page" -o "$tmp/page.html" &&
      grep -Fq 'data-renderer="blood"' "$tmp/page.html" || return 1
  done
  curl -fsS --max-time 12 -H 'Accept: text/html' "$site/aperture/nature" -o "$tmp/page.html" &&
    grep -Fq 'class="gallery-item" data-renderer="blood"' "$tmp/page.html" || return 1

  curl -fsS --max-time 12 "$site/" -o "$tmp/home" && test -s "$tmp/home" &&
    curl -fsS --max-time 12 "$site/api/game/leaderboard" | jq -e '.scores | type=="array"' >/dev/null || return 1
  test "$(curl -sS --max-time 12 -o /dev/null -w '%{http_code}' "$site/_vinext/static-cache/index.json")" = 404 || return 1
  local path
  for path in radar stocks weather; do
    test "$(curl -sS --max-time 12 -o /dev/null -w '%{http_code}' "$site/api/admin/$path")" = 401 || return 1
  done
  curl -fsS --max-time 15 "$site/api/og?title=Release%20${GITHUB_SHA:0:7}" -o "$tmp/og.png" &&
    python3 -c 'import sys; assert open(sys.argv[1], "rb").read(8) == b"\x89PNG\r\n\x1a\n"' "$tmp/og.png" &&
    game_smoke
}
game_smoke() {
  local status=0
  python3 scripts/verify-game-play.py "$site" || status=$?
  if [[ $status == 75 && ${baseline_game_status:-0} == 75 ]]; then
    echo "::warning::Game validator unavailable before and after cutover; investigate Gimle."
    return 0
  fi
  return "$status"
}
current_main
"$cf" workers get --worker "$worker" --quiet | jq -e '.subdomain.previews_enabled == false' >/dev/null || {
  echo 'Disable public version preview URLs on the production Worker before auto-deploy.' >&2
  exit 1
}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
previous=$(active)
version "$previous" > "$tmp/previous.json"
# Only known binding kinds can be copied or inherited by the pinned uploader.
jq -e 'all(.bindings[]; .type=="plain_text" or .type=="secret_text" or .type=="assets" or (.name=="GAME_RATE_LIMIT" and .type=="ratelimit"))' "$tmp/previous.json" >/dev/null
jq -e '(.bindings | map(select(.type=="secret_text")|.name)) as $s | ["CLOUDFLARE_TURNSTILE_SECRET_KEY","GAME_RUN_SECRET","GAME_VALIDATOR_KEY","SUPABASE_SECRET_KEY"] - $s == []' "$tmp/previous.json" >/dev/null
jq --slurpfile previous "$tmp/previous.json" '.env += ($previous[0].bindings | map(select(.type=="plain_text") | {key:.name,value:{type:"text",value:.text}}) | from_entries)' "$config" > "$tmp/config.json"
cp "$tmp/config.json" "$config"
message="GitHub Actions ${GITHUB_RUN_ID}/${GITHUB_RUN_ATTEMPT}"
"$cf" workers versions create --prebuilt --tag "$GITHUB_SHA" --message "$message" > "$tmp/upload.log" 2>&1 || {
  echo 'Cloudflare refused the candidate upload. Production traffic was not changed.' >&2
  exit 1
}
next=$("$cf" workers versions list --worker "$worker" --quiet |
  jq -er --arg m "$message" --arg sha "$GITHUB_SHA" 'map(select(.annotations["workers/message"]==$m and .annotations["workers/tag"]==$sha)) | select(length==1) | .[0].id')
version "$next" > "$tmp/candidate.json"
secret_names() { jq -ce '[.bindings[] | select(.type=="secret_text") | .name] | sort'; }
if [[ $(secret_names < "$tmp/candidate.json") != "$(secret_names < "$tmp/previous.json")" ]]; then
  echo 'Candidate did not inherit the active version’s secret names. Production traffic was not changed.' >&2
  exit 1
fi
without_limiter() { jq -ce '.bindings |= map(select(.name != "GAME_RATE_LIMIT"))' | shape; }
jq -e 'any(.bindings[]; .name=="GAME_RATE_LIMIT" and .type=="ratelimit")' "$tmp/candidate.json" >/dev/null
test "$(without_limiter < "$tmp/candidate.json")" = "$(without_limiter < "$tmp/previous.json")"
test "$(active)" = "$previous"
baseline_game_status=0
python3 scripts/verify-game-play.py "$site" || baseline_game_status=$?
if [[ $baseline_game_status != 0 && $baseline_game_status != 75 ]]; then
  echo "Unexpected baseline game failure; production traffic was not changed." >&2
  exit 1
fi
test "$(active)" = "$previous"
node scripts/verify-game-database.mjs
test "$(active)" = "$previous"
current_main
promote "$next"
for attempt in 1 2 3; do
  if [[ $(active) == "$next" ]] && smoke; then
    test "$(active)" = "$next"
    printf 'Live: %s\nPrevious: %s\n' "$next" "$previous"
    exit 0
  fi
  sleep 4
done
# Do not overwrite an intervening deployment by another operator.
if ! observed=$(active); then
  echo 'Live checks failed and the active Worker could not be identified as a single 100% version. No rollback attempted; inspect Cloudflare deployment history.' >&2
  exit 1
fi
if [[ $observed != "$next" ]]; then
  printf 'Live checks failed and active Worker changed to %s. No rollback attempted.\n' "$observed" >&2
  exit 1
fi
if ! promote "$previous" || ! observed=$(active) || [[ $observed != "$previous" ]]; then
  echo 'Live checks failed and rollback could not be verified. Inspect Cloudflare deployment history immediately.' >&2
  exit 1
fi
printf 'Live checks failed. Rolled back to %s\n' "$previous" >&2
exit 1