#!/usr/bin/env bash
# apt-get update that survives a package mirror in the middle of a sync.
#
# Ubuntu's archive is served by several mirror servers behind one name. While they sync, some serve a new index
# and others the old file ("File has unexpected size … Mirror sync in progress?", "Hash Sum mismatch"), and
# `apt-get update` exits 100. That stopped every server update for an hour once. This retries such errors (and
# a held apt lock or a network hiccup), and when a mirror still fails after the last try it goes on with the
# package lists from before, if there are any: the next update fetches the new ones. Any other error stops.
#
# Usage: scripts/server/apt-update.sh [apt-get options]   (runs `apt-get <options> update -qq`)
# Env: APT_UPDATE_TRIES (default 4), APT_UPDATE_WAIT seconds between tries (default 30); for tests APT_GET (the
# command) and APT_LISTS_DIR (default /var/lib/apt/lists).
set -uo pipefail

APT_GET="${APT_GET:-apt-get}"
TRIES="${APT_UPDATE_TRIES:-4}"
WAIT="${APT_UPDATE_WAIT:-30}"
LISTS="${APT_LISTS_DIR:-/var/lib/apt/lists}"
# A mirror out of sync or out of reach: worth a retry, and old lists are fine if it stays.
MIRROR='Mirror sync in progress|unexpected size|Hash Sum mismatch|Failed to fetch|Some index files failed to download|Temporary failure resolving|Could not connect|Connection timed out|Connection failed'
# apt's own lock held by unattended-upgrades: worth a retry only.
LOCK='Could not get lock|Unable to acquire|unable to lock'

err="$(mktemp)"
trap 'rm -f "$err"' EXIT
rc=0
for ((i = 1; i <= TRIES; i++)); do
  rc=0
  "$APT_GET" "$@" update -qq 2>"$err" || rc=$?
  # apt-get prints fetch errors as "E:" lines but some versions exit 0 anyway; those lines count as a failure too.
  if [ "$rc" = 0 ] && ! grep -q '^E:' "$err"; then
    cat "$err" >&2
    exit 0
  fi
  [ "$rc" = 0 ] && rc=100
  if ! grep -qE "$MIRROR|$LOCK" "$err"; then
    cat "$err" >&2
    exit "$rc"
  fi
  if [ "$i" -lt "$TRIES" ]; then
    printf '  ! apt-get update: a package mirror is out of sync or out of reach (or apt is busy), try %s of %s again in %ss\n' "$((i + 1))" "$TRIES" "$WAIT" >&2
    sleep "$WAIT"
  fi
done

cat "$err" >&2
if grep -qE "$MIRROR" "$err" && compgen -G "$LISTS/*_Packages*" >/dev/null; then
  printf '  ! apt-get update still fails at a mirror: going on with the package lists from before (the next update fetches new ones)\n' >&2
  exit 0
fi
exit "$rc"
