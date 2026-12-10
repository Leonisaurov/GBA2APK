#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
node "$root/tools/tests/partial-crt-code-islands.js" "$work"
node "$root/tools/tests/crt-packed-lane-scalar.js" "$work"
node "$root/tools/tests/crt-hashed-irq-entry.js" "$work"
node "$root/tools/tests/crt-resource-audit.js" --partial-data "$work"
node "$root/tools/tests/crt-xoshiro-state.js" "$work"
node "$root/tools/tests/crt-last-selection.js" "$work"
node "$root/tools/tests/crt-key-repeat.js" "$work"
