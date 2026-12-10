#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
scratch="$(mktemp -d)"
left= right=
cleanup(){
    if [[ -n "$left" ]]; then kill "$left" 2>/dev/null || true; wait "$left" 2>/dev/null || true; fi
    if [[ -n "$right" ]]; then kill "$right" 2>/dev/null || true; wait "$right" 2>/dev/null || true; fi
    rm -rf -- "$scratch"
}
trap cleanup EXIT
home="$scratch/work"
bash android-a-counterpart.sh prepare "$home"
bash android-a-counterpart.sh listen-local "$home" >"$scratch/host.log" 2>&1 & left=$!
wait_for(){
    for ((i=0;i<450;++i)); do if "$@"; then return; fi; sleep 0.02; done
    printf 'Wait failed: %s\n' "$*" >&2
    tail -50 "$scratch/host.log" "$scratch/guest.log" 2>/dev/null || true
    return 1
}
wait_for test -s "$home/host/invite.txt"
[[ "$(stat -c %a "$home/host/invite.txt")" == 600 ]]
touch "$home/host/hold-a" "$home/host/approve"
bash android-a-counterpart.sh join-local "$home" "$home/host/invite.txt" >"$scratch/guest.log" 2>&1 & right=$!
wait_for grep -q '^WAIT_A_1$' "$scratch/host.log"
wait_for grep -q '^WAIT_A_1$' "$scratch/guest.log"
sleep 0.35
if grep -q '^PLAYING_ROUND_' "$scratch/"*.log; then echo 'Entered SIO without a fresh A edge' >&2; exit 1; fi
# Stagger user actions deliberately. Host's pre-held A is still stale.
touch "$home/guest/press-a-1"
wait_for grep -q '^PLAYING_ROUND_1$' "$scratch/guest.log"
sleep 0.15
if grep -q '^PLAYING_ROUND_1$' "$scratch/host.log"; then echo 'Held host A erroneously was accepted' >&2; exit 1; fi
rm "$home/host/hold-a"
sleep 0.12
touch "$home/host/press-a-1"
wait_for grep -q '^WAIT_A_2$' "$scratch/host.log"
wait_for grep -q '^WAIT_A_2$' "$scratch/guest.log"
sleep 0.2
if grep -q '^PLAYING_ROUND_2$' "$scratch/"*.log; then echo 'Unexpected automatic re-entry' >&2; exit 1; fi
touch "$home/host/press-a-2"
wait_for grep -q '^PLAYING_ROUND_2$' "$scratch/host.log"
sleep 0.15
if grep -q '^PLAYING_ROUND_2$' "$scratch/guest.log"; then echo 'Guest accepted stale A' >&2; exit 1; fi
touch "$home/guest/press-a-2"
wait_for test -f "$home/host/verified"
wait_for test -f "$home/guest/verified"
touch "$home/host/cancel" "$home/guest/cancel"
wait "$left"; left=
wait "$right"; right=
grep '^PASS FIXTURE' "$scratch/host.log" "$scratch/guest.log"
echo 'PASS TLS counterpart: pre-held A ignored, independent A presses after pairing and after exit, no reset'
