#!/usr/bin/env bash
# Compare ordinary detached compiler output without executing the supplied ROMs.
set -Eeuo pipefail
umask 077
if (( $# < 3 )); then
    echo "Usage: $0 BEFORE_RECOMPILER AFTER_RECOMPILER ROM [ROM ...]" >&2
    exit 2
fi
case "${GBA_BLOCK_BUDGET:-12000}" in
    ''|*[!0-9]*) echo "GBA_BLOCK_BUDGET must be a positive integer" >&2; exit 2 ;;
esac
budget="${GBA_BLOCK_BUDGET:-12000}"
if (( 10#$budget < 1 )); then echo "GBA_BLOCK_BUDGET must be positive" >&2; exit 2; fi
before="$(realpath -e -- "$1")"
after="$(realpath -e -- "$2")"
shift 2
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
n=0
for rom; do
    input="$(realpath -e -- "$rom")"
    n=$((n+1))
    for lane in before after; do
        if [[ "$lane" == before ]]; then compiler="$before"; else compiler="$after"; fi
        if ! timeout 90 node "$compiler" "$input" "$budget" --java-dir "$work/$lane" \
            --profile "$(dirname "$compiler")/profile-empty.json" --no-cartridge \
            --audit "$work/$lane.json" >"$work/$lane.log" 2>&1; then
            printf 'Case %d: %s conversion did not complete\n' "$n" "$lane" >&2
            exit 1
        fi
    done
    if ! diff -qr "$work/before" "$work/after" || ! cmp -s "$work/before.json" "$work/after.json"; then
        printf 'Case %d: emitted Java or audit changed\n' "$n" >&2
        exit 1
    fi
    printf 'Case %d: exact Java and audit match; ' "$n"
    node -e 'const x=require(process.argv[1]); console.log(JSON.stringify({translatedBlocks:x.translatedBlocks,budgetReached:x.budgetReached}));' "$work/after.json"
    rm -rf -- "$work/before" "$work/after"
    rm -f -- "$work/before.json" "$work/after.json" "$work/before.log" "$work/after.log"
done
