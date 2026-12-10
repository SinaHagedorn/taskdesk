# Shared helpers for the optional server scripts in scripts/server/ (harden.sh, limits.sh, auto-reboot.sh, backup.sh,
# browser-exit.sh) and scripts/add-person.sh. Source it, do not run it.
#
# Every script that sources this takes --dry-run (or DRY_RUN=1): it then prints what it would write or run and changes
# nothing. write_file only writes when the content differs, so every script is safe to run again.
# shellcheck shell=bash

export DEBIAN_FRONTEND=noninteractive
export NEEDRESTART_SUSPEND=1
DRY_RUN="${DRY_RUN:-0}"
CHANGED=0

ok() { printf '  \033[32m✓\033[0m %s\n' "$*"; }
info() { printf '  · %s\n' "$*"; }
warn() { printf '  \033[33m!\033[0m %s\n' "$*"; }
die() { DIE_MSG="$*"; printf '  \033[31m✗\033[0m %s\n' "$*" >&2; exit 1; }
step() { printf '\n%s\n' "$*"; }
have() { command -v "$1" >/dev/null 2>&1; }
dry() { [ "$DRY_RUN" = 1 ]; }
systemd_up() { [ "${SKIP_SYSTEMD:-0}" != 1 ] && [ -d /run/systemd/system ]; }

# Takes --dry-run out of "$@" (call: parse_dry "$@"; set -- "${ARGS[@]}").
ARGS=()
parse_dry() {
  ARGS=()
  local a
  for a in "$@"; do
    if [ "$a" = --dry-run ] || [ "$a" = -n ]; then DRY_RUN=1; else ARGS+=("$a"); fi
  done
  if dry; then info "dry run: nothing is changed"; fi
}

need_root() {
  [ "$(id -u)" = 0 ] && return 0
  dry && { warn "not root: a dry run only shows what root would do"; return 0; }
  die "Run it as root: sudo $0"
}

# keep_setting FILE NAME DEFAULT: prints the value of the variable NAME. A value given in the environment is saved to
# FILE (NAME=value lines, never sourced), so a later run without it (finishing the setup over SSH) uses the same one;
# without it the value comes from FILE, else DEFAULT. A dry run reads but writes nothing.
keep_setting() {
  local file="$1" name="$2" def="$3" val="${!2:-}" tmp
  if [ -n "$val" ]; then
    if ! dry && [ "$(sed -n "s/^$name=//p" "$file" 2>/dev/null | tail -1)" != "$val" ]; then
      mkdir -p "$(dirname "$file")"
      tmp="$(mktemp "$file.XXXXXX")"
      { grep -v "^$name=" "$file" 2>/dev/null || true; printf '%s=%s\n' "$name" "$val"; } >"$tmp"
      chmod 0644 "$tmp" && mv "$tmp" "$file"
    fi
  elif [ -r "$file" ]; then
    val="$(sed -n "s/^$name=//p" "$file" | tail -1)"
  fi
  printf '%s\n' "${val:-$def}"
}

# run CMD...: runs it, or prints it in a dry run.
run() {
  if dry; then printf '    would run: %s\n' "$*"; return 0; fi
  "$@"
}

# write_file DEST [MODE] [OWNER:GROUP] < content. Writes only when the content changed (CHANGED=1), else CHANGED=0.
# A dry run prints the difference instead.
write_file() {
  local dest="$1" mode="${2:-0644}" own="${3:-root:root}" tmp
  tmp="$(mktemp)"
  cat >"$tmp"
  if [ -f "$dest" ] && cmp -s "$tmp" "$dest"; then
    CHANGED=0
    dry || { chmod "$mode" "$dest"; chown "$own" "$dest"; }
  elif dry; then
    CHANGED=1
    if [ -f "$dest" ]; then
      printf '    would change %s:\n' "$dest"
      diff -u "$dest" "$tmp" | sed -n '3,$p' | sed 's/^/      /' || true
    else
      printf '    would write %s (%s %s):\n' "$dest" "$mode" "$own"
      sed 's/^/      /' "$tmp"
    fi
  else
    install -D -m "$mode" -o "${own%%:*}" -g "${own##*:}" "$tmp" "$dest"
    CHANGED=1
  fi
  rm -f "$tmp"
}
changed() { [ "$CHANGED" = 1 ]; }

# install_copy SRC DEST [MODE] [OWNER:GROUP]: write_file with the content of SRC.
install_copy() { local src="$1"; shift; write_file "$@" <"$src"; }

# set_env FILE KEY VALUE: one line KEY=VALUE in an env file (root 0600). Never prints the value. Returns 1 if unchanged.
set_env() {
  local file="$1" key="$2" value="$3" tmp
  grep -qxF "$key=$value" "$file" 2>/dev/null && return 1
  if dry; then printf '    would set %s in %s\n' "$key" "$file"; return 0; fi
  tmp="$(mktemp)"
  chmod 600 "$tmp"
  grep -v "^$key=" "$file" >"$tmp" 2>/dev/null || true
  printf '%s=%s\n' "$key" "$value" >>"$tmp"
  cat "$tmp" >"$file"
  rm -f "$tmp"
  chmod 600 "$file"
}

# apt-get update that survives a package mirror in the middle of a sync (apt-update.sh next to this file).
APT_UPDATE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/apt-update.sh"

apt_install() {
  if dry; then printf '    would install: %s\n' "$*"; return 0; fi
  apt-get install -y -qq --no-install-recommends "$@" >/dev/null
}

# Memory of this machine in MiB, and a share of it ("60%" → MiB, "8G" stays as it is).
mem_mib() { awk '/^MemTotal:/ {print int($2 / 1024)}' /proc/meminfo; }
mem_share() {
  case "$1" in
    *%) echo "$(($(mem_mib) * ${1%\%} / 100))M" ;;
    *) echo "$1" ;;
  esac
}

# A setup without SSH (docs/deploy.md, "Without SSH"): the install reports its steps, sealed, to the setup relay, where
# the person's desktop app or the website's /setup page shows them (setup-report.mjs next to this file). Without a claim
# (/etc/taskdesk/claim), without node, in a dry run or when the relay is down it does nothing; it never fails the caller.
# setup_report ARGS...: one call of setup-report.mjs (join reads the code from stdin).
SETUP_REPORT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/setup-report.mjs"
setup_report() {
  if [ ! -s "${TASKDESK_CLAIM_FILE:-/etc/taskdesk/claim}" ] || [ ! -f "$SETUP_REPORT" ] || ! have node || dry; then return 0; fi
  local relay="${TASKDESK_SETUP_RELAY:-}"
  # The relay the user data named (bootstrap.sh keeps it in claim.env), also for a later run outside the bootstrap.
  # Most setups have no claim.env (the default relay): a sed on a missing file would end the caller's `set -e` script
  # here, silently, at its first setup step.
  local cenv="${TASKDESK_CLAIM_ENV:-/etc/taskdesk/claim.env}"
  [ -n "$relay" ] || [ ! -r "$cenv" ] || relay="$(sed -n 's/^TASKDESK_SETUP_RELAY=//p' "$cenv" | tail -1)"
  if [ -n "$relay" ]; then TASKDESK_SETUP_RELAY="$relay" timeout 30 node "$SETUP_REPORT" "$@" || true
  else timeout 30 node "$SETUP_REPORT" "$@" || true; fi
}

# metadata_guard DEPLOY_DIR: only root may ask the cloud's metadata service (169.254.169.254, fd00:ec2::254), where the
# user data (a setup token) and on some clouds the machine's credentials are; the agents' users may not. nftables, a
# table of its own (ufw untouched), loaded at every boot by taskdesk-metadata-guard.service. METADATA_GUARD=0: off.
metadata_guard() {
  local deploy="$1"
  if [ "${METADATA_GUARD:-1}" = 0 ]; then
    systemd_up && run systemctl disable --now taskdesk-metadata-guard.service >/dev/null 2>&1 || true
    ok "cloud metadata: open to every user (METADATA_GUARD=0)"
    return 0
  fi
  have nft || { [ -n "${_APT_UPDATED:-}" ] || run "$APT_UPDATE"; apt_install nftables; }
  install_copy "$deploy/taskdesk-metadata-guard.nft" /etc/taskdesk/metadata-guard.nft 0644
  install_copy "$deploy/taskdesk-metadata-guard.service" /etc/systemd/system/taskdesk-metadata-guard.service
  if dry; then return 0; fi
  if systemd_up; then
    systemctl daemon-reload
    systemctl enable taskdesk-metadata-guard.service >/dev/null 2>&1 || true
    systemctl restart taskdesk-metadata-guard.service || { warn "cloud metadata guard did not load (nft -f /etc/taskdesk/metadata-guard.nft)"; return 0; }
  else
    nft -f /etc/taskdesk/metadata-guard.nft || { warn "cloud metadata guard did not load"; return 0; }
  fi
  ok "cloud metadata (169.254.169.254): root only"
}
# setup_step <id> [text]: this step runs now; setup_done [text]: it is done. A step that fails in between is reported
# with the die message and the log's tail (setup_fail_trap sets the EXIT trap for that).
SR_STEP=""
setup_step() {
  SR_STEP="$1"
  shift
  setup_report step "$SR_STEP" running "$*"
}
setup_done() {
  if [ -n "$SR_STEP" ]; then setup_report step "$SR_STEP" "done" "$*"; fi
  SR_STEP=""
}
setup_on_exit() {
  local rc=$?
  if [ "$rc" != 0 ] && [ -n "$SR_STEP" ]; then setup_report step "$SR_STEP" failed "${DIE_MSG:-stopped (exit $rc)}"; fi
  return "$rc"
}
setup_fail_trap() { trap setup_on_exit EXIT; }
