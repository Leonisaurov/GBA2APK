#!/usr/bin/env bash
set -euo pipefail
here=$(cd -- "$(dirname -- "$0")" && pwd)
classes=$(realpath "${1:?existing detached classes directory}")
j=${JAVA:-java}
(cd "$classes/com/gba2apk/game" && sha256sum -c <<'SHA'
73f9ca74ac03f9e06508a8205dfc1ba7da0b161c370d3f6a730540dd192bb42d  Game.class
dee61d362853fcc42979c9853f3e5a92145a4c4735718fe466132c363d7f1982  Program.class
SHA
)
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
"$j" -Xmx96m -XX:ActiveProcessorCount=1 -m jdk.compiler/com.sun.tools.javac.Main \
  -cp "$classes" -d "$tmp" "$here/Probe.java"
"$j" -Xmx96m -XX:ActiveProcessorCount=1 -cp "$classes:$tmp" com.gba2apk.game.Probe
