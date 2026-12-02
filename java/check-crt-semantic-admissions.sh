#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
node "$root/tools/tests/partial-crt-code-islands.js" "$work"
node "$root/tools/tests/crt-packed-lane-scalar.js" "$work"
node "$root/tools/tests/crt-hashed-irq-entry.js" "$work"
