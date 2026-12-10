#!/usr/bin/env bash
# Taskdesk on your own server in one step. On a fresh Ubuntu 24.04 machine (amd64 or arm64), as root:
#
#   curl -fsSL https://taskdesk.dev/install.sh | sudo bash
#
# or as the machine's cloud-init user data (deploy/cloud-init.yaml), so nobody has to be at the terminal. No account
# anywhere is needed: the server runs its own private network, the Taskdesk network (docs/mesh.md), and you open it
# with the desktop app or the phone app and a one-time join code.
#
# What it does (safe to run again; a second run updates):
#  1. git, curl and jq; clones taskdeskdev/taskdesk to /opt/taskdesk-deploy (TASKDESK_DEPLOY_DIR), on the newest
#     release vX.Y.Z (channel stable), the newest beta (TASKDESK_UPDATE_CHANNEL=beta) or the newest trunk commit (=edge).
#  2. The network: the Taskdesk network by default. Tailscale instead with TS_AUTHKEY set or TASKDESK_NETWORK=tailscale
#     (joins your tailnet first, with the key or a sign-in link when you run it in a terminal).
#  3. scripts/install-server.sh with TASKDESK_MULTIPLAYER=1 (each person's agents as their own Linux user; you are the
#     first) and WITH_HARDEN=1 (automatic updates; a firewall with nothing open but SSH and the network's ports; SSH
#     with keys only where that cannot lock you out).
#  4. The Taskdesk network: scripts/server/mesh-first.sh (Headscale on 443/tcp and 3478/udp of <ip>.sslip.io, you as
#     the first person, a join code + QR code at the end and at every SSH login until your first device joined; a new
#     code any time: sudo taskdesk-join). Tailscale: scripts/server/tailnet.sh (the web UI on
#     https://<name>.<tailnet>.ts.net/, tailnet only, and the tailnet's owner as the first person).
#
# Settings (environment): TASKDESK_NETWORK (mesh | tailscale; a server keeps the one it was set up with),
# TASKDESK_MESH_HOST (your own name for the network, an A record to this server; default <ip with dashes>.sslip.io),
# TASKDESK_OWNER_ID / TASKDESK_OWNER_NAME (the first person on the Taskdesk network, default admin / Admin),
# TS_AUTHKEY, TASKDESK_HOSTNAME (Tailscale name, default taskdesk), TASKDESK_OWNER_LOGIN (your Tailscale login, needed
# only for a tagged machine), TASKDESK_UPDATE_CHANNEL (stable | beta | edge), TASKDESK_REPO (another clone URL), TASKDESK_REF
# (a branch, tag or commit to install instead), WITH_HARDEN=0, TASKDESK_IMAGE_BUILD=1 (build a machine image: install
# everything, set up no network; the first SSH login finishes it), TASKDESK_CLAIM=tdc1_… (a setup without SSH, docs/
# deploy.md: the install reports its steps, sealed with this token, to the setup relay, and the join code appears on the
# page the token was made with, the desktop app or https://taskdesk.dev/setup; kept root-only in /etc/taskdesk/claim,
# never logged; TASKDESK_SETUP_RELAY=off turns the reports off). Everything is logged to /var/log/taskdesk-bootstrap.log.
set -euo pipefail

REPO="${TASKDESK_REPO:-https://github.com/taskdeskdev/taskdesk.git}"
DIR="${TASKDESK_DEPLOY_DIR:-/opt/taskdesk-deploy}"
LOG=/var/log/taskdesk-bootstrap.log
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_SUSPEND=1

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
die() { DIE_MSG="$*"; printf '\033[31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || die "Run it as root: curl -fsSL https://taskdesk.dev/install.sh | sudo bash"
[ "$(uname)" = Linux ] || die "This is for a Linux server. On a Mac: git clone the repository and run ./scripts/install.sh"
command -v apt-get >/dev/null || die "This needs Ubuntu (24.04 recommended): apt-get is missing"

# Everything also goes into the log (cloud-init runs without a terminal; `tail -f` it over SSH).
touch "$LOG" && chmod 600 "$LOG"
exec > >(tee -a "$LOG") 2>&1
echo "=== Taskdesk bootstrap $(date -u +%FT%TZ)"

# A setup without SSH (docs/deploy.md, "Without SSH"): the setup token from the user data. Kept root-only, never
# printed, and out of the environment of everything below (the reporter reads the file). A token whose setup already
# ended here (claim-used, written by taskdesk-claim) is refused: a used claim never yields another join code.
CLAIM=/etc/taskdesk/claim
if [ -n "${TASKDESK_CLAIM:-}" ]; then
  if printf '%s' "$TASKDESK_CLAIM" | grep -Eqx 'tdc1_[A-Za-z0-9_-]{22}_[A-Za-z0-9_-]{43}'; then
    install -d -m 0700 /etc/taskdesk
    claim_id="$(printf '%s' "$TASKDESK_CLAIM" | cut -c6-27)"
    if grep -qxF "$claim_id" /etc/taskdesk/claim-used 2>/dev/null; then
      echo "  setup token: this server's setup with it ended already; not used again"
    else
      # A token seen for the first time starts its 48 hours now (taskdesk-claim reads claim-created; root-only).
      if [ "$(cat "$CLAIM" 2>/dev/null)" != "$TASKDESK_CLAIM" ] || [ ! -s /etc/taskdesk/claim-created ]; then
        (umask 077 && printf '%s\n' "$(($(date +%s) * 1000))" >/etc/taskdesk/claim-created)
      fi
      (umask 077 && printf '%s\n' "$TASKDESK_CLAIM" >"$CLAIM")
      # Another relay or none (TASKDESK_SETUP_RELAY=off|https://…) for the claim timer too (taskdesk-claim.service).
      rm -f /etc/taskdesk/claim.env
      case "${TASKDESK_SETUP_RELAY:-}" in
        '') ;;
        off | https://*) if printf '%s' "$TASKDESK_SETUP_RELAY" | grep -Eqx 'off|https://[A-Za-z0-9.:/_~%-]+'; then
            (umask 077 && printf 'TASKDESK_SETUP_RELAY=%s\n' "$TASKDESK_SETUP_RELAY" >/etc/taskdesk/claim.env)
          else echo "  TASKDESK_SETUP_RELAY is not off or a plain https address: ignored"; unset TASKDESK_SETUP_RELAY; fi ;;
        *) echo "  TASKDESK_SETUP_RELAY must be off or an https address: ignored"; unset TASKDESK_SETUP_RELAY ;;
      esac
      echo "  setup token: the install reports its steps to your setup page"
    fi
  else
    echo "  TASKDESK_CLAIM is not a setup token (tdc1_ and 66 more characters): ignored"
  fi
fi
unset TASKDESK_CLAIM
SR_STEP=""
# report ARGS...: scripts/server/setup-report.mjs (or REPORTER, a copy of the trunk's, for one last word when the
# release has none), once the code and Node are here; never fails the install.
REPORTER=""
report() {
  local r="${REPORTER:-$DIR/scripts/server/setup-report.mjs}"
  if [ ! -s "$CLAIM" ] || ! command -v node >/dev/null || [ ! -f "$r" ]; then return 0; fi
  timeout 30 node "$r" "$@" || true
}
on_exit() {
  local rc=$?
  if [ "$rc" != 0 ] && [ -n "$SR_STEP" ]; then report step "$SR_STEP" failed "${DIE_MSG:-stopped (exit $rc)}"; fi
  return "$rc"
}
trap on_exit EXIT

say "1/4 Taskdesk's code"
# apt may be busy right after boot (unattended-upgrades): wait for its lock instead of failing.
apt_get() { apt-get -o DPkg::Lock::Timeout=900 "$@"; }
for i in 1 2 3 4 5; do
  if apt_get update -qq; then break; fi
  echo "apt update failed, retry $i"; sleep 20
done
apt_get install -y -qq git curl ca-certificates jq >/dev/null
# The setup report needs Node from the start (install-server.sh would install the same Node 22 later). Only for the
# report, so it never fails or holds up the install: its own shell without -e/pipefail, every step time-boxed.
node_for_report() {
  set +e +o pipefail
  timeout 300 apt-get -o DPkg::Lock::Timeout=120 install -y -qq gnupg >/dev/null 2>&1 || return 1
  install -d -m 0755 /etc/apt/keyrings || return 1
  timeout 60 curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | timeout 30 gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg || return 1
  echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main" >/etc/apt/sources.list.d/nodesource.list || return 1
  timeout 300 apt-get -o DPkg::Lock::Timeout=120 update -qq >/dev/null 2>&1 || return 1
  timeout 600 apt-get -o DPkg::Lock::Timeout=120 install -y -qq nodejs >/dev/null 2>&1 || return 1
}
if [ -s "$CLAIM" ] && ! { command -v node >/dev/null && node -e 'process.exit(+process.versions.node.split(".")[0] >= 22 ? 0 : 1)'; } 2>/dev/null; then
  ( node_for_report ) || echo "  Node for the setup report: not installed now (install-server.sh does it; the report starts then)"
fi
g() { git -c safe.directory="$DIR" -C "$DIR" "$@"; }
if [ -d "$DIR/.git" ]; then
  g fetch --quiet --tags origin
else
  git clone --quiet "$REPO" "$DIR"
fi
TRUNK="$(g symbolic-ref --quiet --short refs/remotes/origin/HEAD 2>/dev/null | sed 's#^origin/##')" || true
TRUNK="${TRUNK:-master}"
# shellcheck source=scripts/update-channel.sh disable=SC1091
. "$DIR/scripts/update-channel.sh"
EXISTING=0
[ -f /etc/taskdesk/deployed-commit ] && EXISTING=1

# Which network: the one this server was set up with, else Tailscale when asked for (or already on a tailnet), else
# the Taskdesk network. Kept in /etc/taskdesk/network (harden.sh reads it for the firewall and SSH).
NETWORK="${TASKDESK_NETWORK:-}"
if [ -z "$NETWORK" ]; then
  if [ -n "${TS_AUTHKEY:-}" ]; then NETWORK=tailscale
  elif [ -s /etc/taskdesk/network ]; then NETWORK="$(head -1 /etc/taskdesk/network)"
  elif [ -f /etc/taskdesk/tailnet.conf ]; then NETWORK=tailscale
  elif command -v tailscale >/dev/null && [ "$(tailscale status --json 2>/dev/null | jq -r '.BackendState // ""')" = Running ]; then NETWORK=tailscale
  else NETWORK=mesh
  fi
fi
case "$NETWORK" in mesh | tailscale) ;; *) die "TASKDESK_NETWORK must be mesh or tailscale, not $NETWORK" ;; esac
install -d -m 0700 /etc/taskdesk
printf '%s\n' "$NETWORK" >/etc/taskdesk/network
chmod 0644 /etc/taskdesk/network
FINISH=scripts/server/tailnet.sh
[ "$NETWORK" = mesh ] && FINISH=scripts/server/mesh-first.sh

CHANNEL="$(td_update_channel /etc/taskdesk/update-channel "$EXISTING" "$DIR")"
if [ -n "${TASKDESK_REF:-}" ]; then
  # --verify: a plain rev-parse of a missing name prints the name itself, which then broke the checkout (a commit).
  TARGET="$(g rev-parse -q --verify "origin/$TASKDESK_REF^{commit}" || g rev-parse -q --verify "$TASKDESK_REF^{commit}")" \
    || die "TASKDESK_REF $TASKDESK_REF is no branch, tag or commit of $REPO"
  WHAT="$TASKDESK_REF"
  export DEPLOY_BRANCH=1
else
  HEAD_NOW=""
  [ "$EXISTING" = 1 ] && HEAD_NOW="$(cat /etc/taskdesk/deployed-commit)"
  if OUT="$(td_update_target g "$CHANNEL" "$HEAD_NOW" "$(g rev-parse "origin/$TRUNK")")"; then
    TARGET="${OUT%% *}" WHAT="${OUT#* }"
  else
    TARGET="$(g rev-parse "origin/$TRUNK")" WHAT="$TRUNK (no release yet)"
  fi
  # A release older than this one-step setup (or than its Taskdesk network path) lacks that script: take the trunk.
  if ! g cat-file -e "$TARGET:$FINISH" 2>/dev/null; then
    TARGET="$(g rev-parse "origin/$TRUNK")" WHAT="$TRUNK (the newest release predates $FINISH)"
  fi
  # A setup without SSH on a release from before it: the channel stays as it is. The trunk's reporter (a copy, run
  # once) tells the setup page that this release cannot report and to join over SSH; then the claim goes.
  if [ -s "$CLAIM" ] && ! g cat-file -e "$TARGET:scripts/server/setup-report.mjs" 2>/dev/null; then
    REPORTER="$(mktemp --suffix=.mjs /run/taskdesk-setup-report.XXXXXX)" || REPORTER=""
    if [ -n "$REPORTER" ] && g show "origin/$TRUNK:scripts/server/setup-report.mjs" >"$REPORTER" 2>/dev/null; then
      report init
      report noreport "This release ($WHAT) cannot report its setup. The install goes on: in 10 to 15 minutes open the server over SSH (ssh root@<its IP>) and make a join code with: sudo taskdesk-join"
    fi
    [ -z "$REPORTER" ] || rm -f "$REPORTER"
    rm -f "$CLAIM" /etc/taskdesk/claim-created /etc/taskdesk/claim.env
    REPORTER=""
    echo "  setup token: this release cannot report its setup; join over SSH after the install"
  fi
  export TASKDESK_DEPLOY_TRUNK=1
fi
g checkout --quiet --detach "$TARGET"
echo "  $(g rev-parse --short HEAD) ($WHAT, channel $CHANNEL) in $DIR"
# From here on the checkout's own copy of this script and its helpers run.

# A setup without SSH works on the Taskdesk network (the join code is its own); not for a machine image (one token,
# many machines) or Tailscale (you open the server on your tailnet).
if [ -s "$CLAIM" ]; then
  if [ "${TASKDESK_IMAGE_BUILD:-0}" = 1 ] || [ "$NETWORK" != mesh ]; then
    report init
    report step code failed "A setup token works only on a new server with the Taskdesk network (not with TASKDESK_NETWORK=tailscale or a machine image). Open the server over SSH instead."
    rm -f "$CLAIM" /etc/taskdesk/claim-created /etc/taskdesk/claim.env
    echo "  setup token: not used (Taskdesk network only, no machine image)"
  else
    report init
    report step code "done" "$(g rev-parse --short HEAD) ($WHAT)"
  fi
fi

TS_UP=0
if [ "$NETWORK" = mesh ]; then
  say "2/4 The Taskdesk network (no Tailscale account needed)"
  echo "  set up after the install: Headscale on 443/tcp and 3478/udp of this server; your devices join with a code"
else
  say "2/4 Tailscale"
  if ! command -v tailscale >/dev/null; then
    curl -fsSL https://tailscale.com/install.sh | sh >/dev/null
  fi
  echo "  $(tailscale version | head -1)"
  if [ "${TASKDESK_IMAGE_BUILD:-0}" = 1 ]; then
    echo "  machine image build: no tailnet now (the first SSH login joins it)"
  elif [ "$(tailscale status --json 2>/dev/null | jq -r '.BackendState // ""')" = Running ]; then
    TS_UP=1
    echo "  already on a tailnet"
  elif [ -n "${TS_AUTHKEY:-}" ]; then
    "$DIR/scripts/server/tailnet.sh" --join-only || die "could not join the tailnet (see above)"
    TS_UP=1
  elif (exec </dev/tty) 2>/dev/null; then
    # Run from an SSH session: Tailscale prints a sign-in link and waits for it.
    "$DIR/scripts/server/tailnet.sh" --join-only </dev/tty || die "could not join the tailnet (see above)"
    TS_UP=1
  else
    echo "  no TS_AUTHKEY and no terminal: joining later (the SSH login message says how)"
  fi
fi

say "3/4 Install (10 to 15 minutes on a new machine)"
HARDEN="${WITH_HARDEN:-1}"
# Tailscale: key-only SSH without root login needs another way in first, Tailscale SSH; tailnet.sh hardens once it is
# up. The Taskdesk network: harden.sh keeps root's key login there (and leaves SSH alone without a key), safe now.
[ "$NETWORK" = mesh ] || [ "$TS_UP" = 1 ] || HARDEN=0
[ "${TASKDESK_IMAGE_BUILD:-0}" = 1 ] && HARDEN=0
SR_STEP=install
report step install running "Node, Claude Code, Chrome, Docker and the Taskdesk service (10 to 15 minutes)"
WITH_HARDEN="$HARDEN" TASKDESK_MULTIPLAYER=1 "$DIR/scripts/install-server.sh" \
  | sed '/^Left for you/,$d'
[ "${PIPESTATUS[0]}" = 0 ] || die "install-server.sh failed (see above and $LOG)"
report step install "done"
SR_STEP=""

# An SSH login shows /etc/taskdesk/motd (the address, or the step that is left) and, on the Taskdesk network, a fresh
# join code until the first device joined (taskdesk-join --motd).
install -d -m 0755 /etc/update-motd.d
cat >/etc/update-motd.d/90-taskdesk <<'MOTD'
#!/bin/sh
# Written by Taskdesk's bootstrap.sh.
[ -r /etc/taskdesk/motd ] && { echo; cat /etc/taskdesk/motd; echo; }
[ -x /usr/local/sbin/taskdesk-join ] && /usr/local/sbin/taskdesk-join --motd
exit 0
MOTD
chmod 0755 /etc/update-motd.d/90-taskdesk

if [ "${TASKDESK_IMAGE_BUILD:-0}" = 1 ]; then
  echo "Machine image build: done. The first root SSH login runs $DIR/$FINISH."
  exit 0
fi

# Hardened above already when it was safe then; else the script below does it.
LATER_HARDEN="$([ "$HARDEN" = 1 ] && echo 0 || echo "${WITH_HARDEN:-1}")"
if [ "$NETWORK" = mesh ]; then
  say "4/4 The Taskdesk network"
  # mesh-first.sh reports its own steps (network, person, harden, join) to the setup page.
  TASKDESK_SETUP_HARDENED="$HARDEN" WITH_HARDEN="$LATER_HARDEN" "$DIR/scripts/server/mesh-first.sh"
else
  say "4/4 On your tailnet"
  WITH_HARDEN="$LATER_HARDEN" "$DIR/scripts/server/tailnet.sh"
fi
