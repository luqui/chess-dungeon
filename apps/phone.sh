#!/bin/sh
# Install an APK on the Android phone over Wi-Fi or USB, and open it. Pairs with the phone if it must.
#   phone.sh <apk> <package>/<activity>
set -eu

[ $# -eq 2 ] || { sed -n '2,3p' "$0" >&2; exit 2; }
APK=$1
ACTIVITY=$2
PATH="${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}/platform-tools:$PATH"
export ADB_MDNS_OPENSCREEN=1

say() { printf '\033[1m==> %s\033[0m\n' "$*"; }
die() { echo "$*" >&2; exit 1; }
ask() {
  printf '%s ' "$*" >&2
  { read -r REPLY </dev/tty; } 2>/dev/null || die "
This needs an answer. Run it in a terminal."
}

# A phone can be listed twice, over mDNS and by address. Either will do. An emulator will not.
serial() { adb devices | awk 'NR > 1 && $2 == "device" && $1 !~ /^emulator-/ { print $1; exit }'; }

try() { # seconds command...: print what the command prints, as soon as it prints something
  left=$1; shift
  while :; do
    found=$("$@")
    [ -z "$found" ] || { echo "$found"; return 0; }
    [ "$left" -gt 0 ] || return 1
    left=$((left - 1)); sleep 1
  done
}

service() { adb mdns services 2>/dev/null | awk -v type="_adb-tls-$1._tcp" '$2 == type { print $3; exit }'; }

address() { # service: its ip:port, asked for if the phone does not announce it
  try 20 service "$1" || { ask "Type the IP address and port that the phone shows for this:"; echo "$REPLY"; }
}

reach() {
  adb connect "$1" >/dev/null 2>&1 || true
  try 5 serial >/dev/null
}

pair() {
  say "The phone needs pairing"
  echo "In Settings > System > Developer options > Wireless debugging,"
  echo "tap \"Pair device with pairing code\" and leave the dialog open."
  ask "Press Enter when the dialog is showing."
  at=$(address pairing)
  ask "Type the six-digit pairing code:"
  adb pair "$at" "$REPLY" | grep -q Successfully || die "Pairing failed."
}

connect() {
  adb start-server >/dev/null 2>&1
  try 3 serial >/dev/null && return
  say "Looking for the phone on Wi-Fi"
  if ! try 8 service connect >/dev/null; then
    echo "Turn on Settings > System > Developer options > Wireless debugging on the phone."
    ask "Press Enter when it is on."
  fi
  at=$(address connect)
  reach "$at" && return
  pair
  at=$(address connect)
  reach "$at" || die "Could not connect to the phone."
}

[ -f "$APK" ] || die "There is no APK at $APK."
connect
phone=$(serial)
say "Installing on $(adb -s "$phone" shell getprop ro.product.model | tr -d '\r')"
adb -s "$phone" install -r "$APK"
adb -s "$phone" shell am start -W -n "$ACTIVITY" | grep -q 'Status: ok' || die "Installed, but it did not open."
say "Installed and open on the phone"
