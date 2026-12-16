#!/usr/bin/env bash
set -euo pipefail
[[ $# == 2 ]] || { echo "uso: check.sh MGBA_SRC MGBA_STATIC_BUILD" >&2; exit 2; }
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
s=$(realpath "$1"); b=$(realpath "$2")
[[ $(git -C "$s" rev-parse HEAD) == 26b7884bc25a5933960f3cdcd98bac1ae14d42e2 ]]
git -C "$s" diff --quiet HEAD --
w=$(mktemp -d)
trap 'rm -rf "$w"' EXIT
"${CC:-cc}" -std=gnu11 -Wall -Wextra -Werror -O2 -DENABLE_VFS -DENABLE_DIRECTORIES \
  -I"$s/include" -I"$b/include" -c "$here/reference.c" -o "$w/reference.o"
"${CC:-cc}" "$w/reference.o" "$b/libmgba.a" -pthread -lm -o "$w/reference"
if [[ ${FETCH_BOUNDARY_CONTROL:-} == all ]]; then
  for layout in interior aligned crossing; do
    mkdir "$w/$layout"
    FETCH_BOUNDARY_CONTROL=$layout node "$here/run.js" "$w/reference" "$w/$layout"
  done
else
  node "$here/run.js" "$w/reference" "$w"
fi
