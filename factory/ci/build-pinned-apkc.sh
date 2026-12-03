#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 1 ]] || { echo 'usage: build-pinned-apkc.sh ABSOLUTE_OUTPUT_BINARY' >&2;exit 2; }
out=$(realpath -m -- "$1")
[[ ! -e "$out" ]] || { echo 'refuse replacing an existing binary' >&2;exit 2; }
go_bin=$(realpath -e -- "$(command -v "${GO_BIN:-go}")")
pin=e7bfd01bdd76f829fe6a714dabb0749298efb629
src=$(mktemp -d);trap 'rm -rf "$src"' EXIT
git init -q "$src"
git -C "$src" remote add origin https://github.com/Leonisaurov/apkc.git
git -C "$src" -c core.hooksPath=/dev/null fetch --quiet --depth=1 origin "$pin"
git -C "$src" -c core.hooksPath=/dev/null checkout -q --detach FETCH_HEAD
test "$(git -C "$src" rev-parse HEAD)" = "$pin"
mkdir -p "$(dirname -- "$out")"
(
    cd "$src"
    export GOENV=off GOWORK=off GOTOOLCHAIN=local
    "$go_bin" build -buildvcs=true -mod=readonly -trimpath -o "$out" .
)
stamp=$("$go_bin" version -m "$out")
grep -F "vcs.revision=$pin" <<<"$stamp"
grep -F 'vcs.modified=false' <<<"$stamp"
