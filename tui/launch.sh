#!/bin/sh
# Will this bridge fail? One file that runs the simulator in your terminal and leaves nothing behind.
#
#   sh bridge.sh            start it (options: sh bridge.sh --help)
#
# It uses Node, Bun or Deno if you have one. If not, it borrows a 2 MB runtime, checks it against
# a known SHA-256, and deletes it when you quit. It never installs, never asks for sudo and never
# uses a package manager. Everything lives in one private folder, in memory where the system allows.
#
# Copyright (c) 2026 crydajam. MIT License: https://github.com/crydajam/BridgeFailureSimulator/blob/main/LICENSE
# Built by tui/build.mjs. Edit the files in tui/, not this one.

bridge() {
  set -u
  umask 077
  dir='' child='' tty_state='' status=0

  say() { printf '%s\n' "$*" >&2; }
  die() { say "bridge: $*"; exit 1; }
  has() { command -v "$1" >/dev/null 2>&1; }

  cleanup() {
    trap - EXIT HUP INT TERM
    if [ -n "$child" ] && kill -0 "$child" 2>/dev/null; then
      kill "$child" 2>/dev/null
      wait "$child" 2>/dev/null
    fi
    if [ -n "$tty_state" ]; then
      stty "$tty_state" <&3 2>/dev/null
      # Only needed if the app died before it could put the screen back.
      [ "$status" -gt 2 ] && printf '\033[?1006l\033[?1002l\033[?25h\033[?1049l\033[0m' 2>/dev/null
    fi
    case $dir in
      */bridge-sim.*) rm -rf -- "$dir" ;;
    esac
    exit "$status"
  }
  trap 'status=$?; cleanup' EXIT
  trap 'status=129; cleanup' HUP
  trap 'status=130; cleanup' INT
  trap 'status=143; cleanup' TERM

  # Folders left by a run that was killed outright: ours, made on this machine, and the process
  # is gone. A container can share the folder but not the process list, so its runs are left alone.
  here="$(uname -n) $(readlink /proc/self/ns/pid 2>/dev/null)"
  sweep() {
    for old in "$1"/bridge-sim.*.*; do
      [ -d "$old" ] && [ ! -L "$old" ] && [ -O "$old" ] || continue
      [ "$(cat "$old/machine" 2>/dev/null)" = "$here" ] || continue
      pid=${old##*/bridge-sim.}
      pid=${pid%%.*}
      case $pid in '' | *[!0-9]*) continue ;; esac
      kill -0 "$pid" 2>/dev/null || rm -rf -- "$old"
    done
  }

  # A private folder that allows programs to run. Memory first, then the usual temporary folder.
  ram=''
  for base in /dev/shm "${XDG_RUNTIME_DIR:-}" "${TMPDIR:-}" /tmp; do
    base=${base%/}
    [ -n "$base" ] && [ -d "$base" ] && [ -w "$base" ] || continue
    sweep "$base"
    dir=$(mktemp -d "$base/bridge-sim.$$.XXXXXX" 2>/dev/null) || { dir=''; continue; }
    printf '%s\n' "$here" >"$dir/machine" 2>/dev/null
    if printf '#!/bin/sh\nexit 0\n' >"$dir/try" 2>/dev/null && chmod 700 "$dir/try" && "$dir/try" 2>/dev/null; then
      rm -f -- "$dir/try"
      if [ "$base" = /dev/shm ]; then ram=1; fi
      break
    fi
    rm -rf -- "$dir"
    dir=''
  done
  [ -n "$dir" ] || die "no temporary folder here can run programs. Set TMPDIR to one that can."

  cat >"$dir/bridge.mjs" <<'BRIDGE_APP' || die "could not write to $dir"
%APP%
BRIDGE_APP

  # Runtimes keep caches in your home folder unless told not to.
  unset NODE_OPTIONS NODE_COMPILE_CACHE BUN_OPTIONS
  export NODE_DISABLE_COMPILE_CACHE=1 BUN_RUNTIME_TRANSPILER_CACHE_PATH=0 DO_NOT_TRACK=1
  export DENO_DIR="$dir/deno" DENO_NO_UPDATE_CHECK=1

  # Always called in a subshell, which the runtime then replaces.
  start() {
    case $kind in
      bun) exec "$runtime" run "$dir/bridge.mjs" "$@" ;;
      deno) exec "$runtime" run --quiet --no-config --no-lock --no-prompt --allow-env --allow-read="$dir" --allow-write=. "$dir/bridge.mjs" "$@" ;;
      *) exec "$runtime" "$dir/bridge.mjs" "$@" ;;
    esac
  }
  # A runtime counts only if it gets known answers right. This skips broken shims and old versions.
  works() { [ "$(start --check 2>/dev/null </dev/null)" = ok ]; }

  want=${BRIDGE_RUNTIME:-auto}
  case $want in auto | node | bun | deno | quickjs) ;; *) die "BRIDGE_RUNTIME must be node, bun, deno or quickjs" ;; esac
  runtime='' kind='' fetched=''
  for kind in node bun deno; do
    [ "$want" = auto ] || [ "$want" = "$kind" ] || continue
    runtime=$(command -v "$kind" 2>/dev/null) && works && break
    runtime=''
  done

  if [ -z "$runtime" ]; then
    case $want in auto | quickjs) ;; *) die "$want is not installed, or could not run the app" ;; esac
    kind=quickjs
    case $(uname -s)-$(uname -m) in
%SH_RUNTIMES%
      *) die "no runtime is available for $(uname -s) on $(uname -m). Install Node.js and try again." ;;
    esac
    runtime=$dir/qjs url=%BASE%/$file
    say "Borrowing a small runtime until you quit..."
    if has curl; then curl -fsSL --proto '=https' --retry 2 -o "$runtime" "$url"
    elif has wget; then wget -q -O "$runtime" "$url"
    else die "need curl or wget to fetch the runtime"
    fi || die "could not download $url"
    if has sha256sum; then sum=$(sha256sum "$runtime")
    elif has shasum; then sum=$(shasum -a 256 "$runtime")
    elif has openssl; then sum=$(openssl dgst -sha256 -r "$runtime")
    else die "need sha256sum, shasum or openssl to check the download"
    fi
    [ "${sum%% *}" = "$sha" ] || die "the download does not match its known checksum, so it was not run"
    chmod 700 "$runtime"
    works || die "the borrowed runtime does not work on this system"
    fetched=$(($(wc -c <"$runtime")))
  fi

  system=$(uname -s)
  if [ "$system" = Darwin ]; then system="macOS $(sw_vers -productVersion 2>/dev/null)"
  elif [ -r /etc/os-release ]; then system=$(. /etc/os-release && printf %s "${PRETTY_NAME:-Linux}")
  fi
  export BRIDGE_SYSTEM="$system, $(uname -m)" BRIDGE_DIR="$dir" BRIDGE_RAM="$ram" BRIDGE_FETCHED="$fetched" BRIDGE_OS=unix
  export BRIDGE_RUNTIME_PATH="$runtime"
  # A terminal that isn't UTF-8 can't show the dots.
  case ${LC_ALL:-${LC_CTYPE:-${LANG:-}}} in
    *[Uu][Tt][Ff]*) ;;
    *) [ "$(uname -s)" = Darwin ] || export BRIDGE_ASCII="${BRIDGE_ASCII:-1}" ;;
  esac

  # Piped into sh, standard input is this script, so read keys from the terminal itself.
  if [ -t 1 ] && { [ -t 0 ] || (: </dev/tty) 2>/dev/null; }; then
    if [ -t 0 ]; then exec 3<&0; else exec 3</dev/tty; fi
    tty_state=$(stty -g <&3 2>/dev/null) || tty_state=''
  else
    exec 3</dev/null
  fi
  # In the background, so a signal to this script is handled at once.
  start "$@" <&3 &
  child=$!
  wait "$child"
  status=$?
  child=''
  exit "$status"
}

# Last line, so a download that stops half way runs nothing.
bridge "$@"
