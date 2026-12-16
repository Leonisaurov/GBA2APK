#!/usr/bin/env bash
set -Eeuo pipefail
self=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
[[ $# == 5 ]] || { echo "$0 JAVA CLASSES_AND_RESOURCES_CLASSPATH CORE PINNED_AUTHOR_ROM SCRATCH_DIRECTORY" >&2; exit 2; }
j=$1; cp=$2; core=$3; rom=$4
d=$(mktemp -d "$5/snek-directions.XXXXXX"); trap 'rm -rf "$d"' EXIT
printf '%s  %s\n' 953620b49cda0fd894922574128e930efc2c86234850d0e5ef0e714a186b6140 "$rom" | sha256sum -c -
for release in 250 268; do
 for mask in 40 c0 60 50 30; do
   GBA2APK_REQUIRE_DETACHED=1 timeout 20s "$j" -Xmx320m -XX:ActiveProcessorCount=1 -cp "$cp" \
      -m jdk.compiler/com.sun.tools.javac.launcher.Main "$self/Probe.java" "$mask" "$release" >"$d/j-$mask-$release"
   keys="120:8,130:0,201:$mask"
   if [[ $release == 250 ]]; then keys+=",250:0"; fi
   timeout 10s python3 "$self/oracle.py" "$core" "$rom" --frames 268 --keys "$keys" >"$d/m-$mask-$release"
 done
done
for mask in 60 50; do
  timeout 10s python3 "$self/oracle.py" "$core" "$rom" --frames 268 \
      --keys "120:8,130:0,201:$mask,258:0" >"$d/m-$mask-258"
done
python3 "$self/compare.py" "$d"

# Sweep a six-frame window rather than choosing one successful offset. Each route
# starts a fresh process; in particular no state is imported into detached Java.
for mask in 60 50; do
  for release in 247 248 249 250 251 252; do
    GBA2APK_REQUIRE_DETACHED=1 timeout 20s "$j" -Xmx320m -XX:ActiveProcessorCount=1 -cp "$cp" \
      -m jdk.compiler/com.sun.tools.javac.launcher.Main "$self/Probe.java" "$mask" "$release" >"$d/phase-j-$mask-$release"
    stock=$((release+8))
    timeout 10s python3 "$self/oracle.py" "$core" "$rom" --frames 268 \
      --keys "120:8,130:0,201:$mask,$stock:0" >"$d/phase-m-$mask-$stock"
  done
done
python3 "$self/compare-release-phase.py" "$d"
