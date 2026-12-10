#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
python3 "$root/factory/ci/check-detached-payload.py" --self-test
echo 'PASS synthetic APK layout and exact canary controls; no generated Android installation tested'
