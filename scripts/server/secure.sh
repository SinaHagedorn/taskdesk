#!/usr/bin/env bash
# The server's security hardening, asked for in the app (setup item `security`, POST /api/server-security) and run as
# root by deploy/taskdesk-security.service. Also by hand:
#
#   sudo ./scripts/server/secure.sh check            # read the state and every open port, change nothing
#   sudo ./scripts/server/secure.sh apply            # harden.sh: firewall, automatic security updates, SSH keys
#                                                    # only, fail2ban while SSH is public; then the port check
#   sudo ./scripts/server/secure.sh apply-close-ssh  # the same, and SSH only over the tailnet (Tailscale only)
#   sudo ./scripts/server/secure.sh undo             # open public SSH again
#   sudo ./scripts/server/secure.sh --from-request DATA  # the word the service left in DATA/security/request
#
# Safe to run again; it reuses harden.sh (which refuses whatever would lock you out). Closing public SSH:
# - only on the tailnet, and only when a private way in works first (harden.sh --lockdown: Tailscale up and Tailscale
#   SSH on, or sshd on all addresses). The Taskdesk network (docs/mesh.md) has no SSH path of its own (its node runs in
#   userspace and forwards only the web UI), so there SSH stays public with keys only and fail2ban, and the run says so.
# - a backup of the firewall rules first (/var/lib/taskdesk-security/ufw-backup), and a timer that opens public SSH
#   again after 10 minutes (taskdesk-security-revert) unless the check after closing it passed.
# The result for the app: /var/lib/taskdesk-security/status.json (server/serversecurity.ts reads it).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source-path=SCRIPTDIR source=lib.sh
. "$HERE/lib.sh"
need_root

STATE_DIR="${TASKDESK_SECURITY_DIR:-/var/lib/taskdesk-security}"
STATUS="$STATE_DIR/status.json"
ACTIONS="check apply apply-close-ssh undo"
REVERT_UNIT=taskdesk-security-revert
NODE="$(command -v node || echo /usr/local/bin/node)"

valid() { case " $ACTIONS " in *" $1 "*) return 0 ;; esac; return 1; }

ACTION="${1:-}"
if [ "$ACTION" = --from-request ]; then
  DATA="${2:-}"
  { [ -n "$DATA" ] && [ -d "$DATA/security" ]; } || die "--from-request needs the service's data folder"
  REQ="$DATA/security/request"
  ACTION=""
  # The service (not root) writes this file: never follow a link, read one short word, delete it first.
  if [ -f "$REQ" ] && [ ! -L "$REQ" ]; then ACTION="$(head -c 32 "$REQ" | tr -dc 'a-z-')"; fi
  rm -f "$REQ"
  [ -n "$ACTION" ] || exit 0
fi
valid "$ACTION" || die "unknown action '${ACTION}' (check, apply, apply-close-ssh, undo)"

install -d -m 0755 "$STATE_DIR"
exec 9>"$STATE_DIR/lock"
flock -w 600 9 || die "another run did not end within 10 minutes"

network() {
  if [ "$(head -1 /etc/taskdesk/network 2>/dev/null)" = mesh ]; then echo mesh
  elif have tailscale && tailscale ip -4 >/dev/null 2>&1; then echo tailscale
  else echo none; fi
}
locked() { [ -f /etc/taskdesk/harden/locked-down ]; }
ssh_state() {
  if ! have ss || ! ss -Hltn 'sport = :22' 2>/dev/null | grep -q .; then
    if have tailscale && [ "$(tailscale debug prefs 2>/dev/null | jq -r '.RunSSH // false' 2>/dev/null)" = true ]; then echo private; else echo none; fi
  elif locked; then echo private
  else echo public; fi
}
hardened() { [ -f "$STATE_DIR/hardened" ] && echo 1 || echo 0; }
revert_at() { cat "$STATE_DIR/revert-at" 2>/dev/null || echo 0; }

# status STATE MESSAGE: the file for the app, with the port audit.
status() {
  "$NODE" "$HERE/secure.mjs" status --out "$STATUS" --state "$1" --action "$ACTION" --message "$2" \
    --network "$(network)" --ssh "$(ssh_state)" --revert-at "$(revert_at)" --hardened "$(hardened)"
}
fail() {
  status failed "$1" || true
  die "$1"
}

status running "Started $ACTION" >/dev/null || true

backup_firewall() {
  [ -d /etc/ufw ] || return 0
  rm -rf "$STATE_DIR/ufw-backup.new"
  cp -a /etc/ufw "$STATE_DIR/ufw-backup.new"
  [ -f /etc/taskdesk/harden/locked-down ] && touch "$STATE_DIR/ufw-backup.new/.was-locked-down"
  rm -rf "$STATE_DIR/ufw-backup"
  mv "$STATE_DIR/ufw-backup.new" "$STATE_DIR/ufw-backup"
  chmod 0700 "$STATE_DIR/ufw-backup"
}

# A timer that opens public SSH again unless the check below passes (and disarms it).
arm_revert() {
  systemd_up || return 0
  systemctl stop "$REVERT_UNIT.timer" "$REVERT_UNIT.service" >/dev/null 2>&1 || true
  systemd-run --quiet --unit="$REVERT_UNIT" --on-active=10min --timer-property=AccuracySec=10s \
    "$HERE/secure.sh" undo >/dev/null
  echo $((($(date +%s) + 600) * 1000)) >"$STATE_DIR/revert-at"
}
disarm_revert() {
  if systemd_up; then systemctl stop "$REVERT_UNIT.timer" >/dev/null 2>&1 || true; fi
  rm -f "$STATE_DIR/revert-at"
}
# The way in still works: Tailscale up, and Tailscale SSH or sshd listening on all addresses (so the tailnet address).
private_way_in() {
  have tailscale && tailscale ip -4 >/dev/null 2>&1 || return 1
  [ "$(tailscale debug prefs 2>/dev/null | jq -r '.RunSSH // false' 2>/dev/null)" = true ] && return 0
  ss -Hltn 'sport = :22' 2>/dev/null | awk '{print $4}' | grep -Eq '^(0\.0\.0\.0|\*|\[::\]):22$'
}

case "$ACTION" in
  check)
    out="$(status "done" "Checked")"
    ok "$out"
    ;;
  undo)
    disarm_revert
    "$HERE/harden.sh" --undo-lockdown || fail "harden.sh --undo-lockdown failed: public SSH may still be closed (journalctl -u taskdesk-security)"
    out="$(status "done" "Public SSH is open again (keys only, fail2ban)")"
    ok "$out"
    ;;
  apply | apply-close-ssh)
    backup_firewall
    "$HERE/harden.sh" || fail "harden.sh failed; nothing was closed (journalctl -u taskdesk-security)"
    touch "$STATE_DIR/hardened"
    msg="Firewall on, automatic security updates on, SSH keys only"
    if [ "$ACTION" = apply-close-ssh ]; then
      case "$(network)" in
        tailscale)
          if locked; then
            msg="$msg; SSH already only over the tailnet"
          else
            private_way_in || fail "$msg; public SSH stays open: no SSH over the tailnet yet (tailscale up --ssh)"
            arm_revert
            if ! "$HERE/harden.sh" --lockdown; then
              "$HERE/harden.sh" --undo-lockdown >/dev/null 2>&1 || true
              disarm_revert
              fail "$msg; closing public SSH failed, it stays open"
            fi
            if private_way_in; then
              disarm_revert
              msg="$msg; SSH only over the tailnet now"
            else
              msg="$msg; SSH closed, but the check after it failed: public SSH opens again by itself in 10 minutes"
            fi
          fi
          ;;
        mesh) msg="$msg; SSH stays public with keys only and fail2ban: the Taskdesk network has no SSH path of its own" ;;
        *) msg="$msg; SSH stays public with keys only and fail2ban: no tailnet on this server" ;;
      esac
    elif locked; then
      msg="$msg; SSH only over the tailnet"
    else
      msg="$msg; SSH public with keys only and fail2ban"
    fi
    out="$(status "done" "$msg")"
    ok "$msg"
    ok "$out"
    ;;
esac
