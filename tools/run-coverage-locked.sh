#!/usr/bin/env bash
set -Eeuo pipefail
if [[ $# != 2 && $# != 3 ]] || [[ $1 != --full && $1 != --quick ]] ||
   [[ $# == 3 && $3 != --resume ]]; then
    echo "Uso: $0 --full|--quick resultado.json [--resume]" >&2
    exit 2
fi
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
out=$(realpath -m -- "$2")
args=("$1" "$out")
if [[ $# == 3 ]];then args+=("$3");fi
# A kernel lease disappears with the executor; a stale file is harmless.
# --no-fork keeps the lease on the process that actually runs the suite.
exec flock --nonblock --no-fork "$out.lock" node "$root/tools/coverage-suite.js" "${args[@]}"
