#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 1 ]] || { echo 'Usage: check.sh trusted-mgba-libretro.so' >&2;exit 2; }
here="$(cd "$(dirname "$0")"&&pwd)";root="$(cd "$here/../.."&&pwd)"
d="$(mktemp -d)";trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/experiments/compiler-switch-holdout/arm-bounded-proof.js" "$d"
node "$here/mixed.js" "$d"
touch "$d/empty"
for n in inside outside control unknown;do
 p="$d/$n";mkdir "$p"; file="$d/mixed-$n.gba"
 attached=33; expected=33
 if [[ "$n" == outside ]];then attached=34;fi
 if [[ "$n" == inside || "$n" == outside ]];then expected=refuse;fi
 timeout 10 python "$here/reference-mixed.py" "$1" "$file" "$attached"
 timeout 15 node "$root/tools/recompiler.js" "$file" 512 --profile "$root/tools/profile-empty.json" --java-dir "$p/attached"
 timeout 25 "${j}javac" --release 8 -d "$p/attached-cl" "$p/attached/"*.java "$root/java/src/com/gba2apk/game/"*.java "$here/MixedProbe.java"
 timeout 10 "${j}java" -cp "$p/attached-cl" com.gba2apk.game.MixedProbe "$file" "$attached"
 timeout 15 node "$root/tools/recompiler.js" "$file" 512 --profile "$root/tools/profile-empty.json" --no-cartridge --arm-bounded-switch --java-dir "$p/gen" --audit "$p/audit.json"
 rm "$file"
 node - "$p/audit.json" "$n" <<'JS'
const a=require(process.argv[2]),n=process.argv[3],assert=require("node:assert/strict");
const blocked=n==="inside"||n==="outside",[p]=a.armBoundedSwitches.sites;
assert.equal(p.emitted,!blocked);
assert.deepEqual(p.provenThumbInteriorEntries,blocked?[{source:0x080000da,target:0x08000150}]:[]);
assert.equal(p.alternateDirectEntry,false);
if(n==="unknown")assert.ok(a.findings.unresolvedIndirect>0);
JS
 if [[ "$expected" == refuse ]] && grep -q 'NativeLocalArmDispatch.switchRow' "$p/gen"/JavaBlock*.java;then
  echo 'revoked arm table specialization still emitted' >&2;exit 1
 fi
 timeout 25 "${j}javac" --release 8 -d "$p/classes" "$p/gen/"*.java "$root/java/src/com/gba2apk/game/"*.java "$here/MixedProbe.java"
 timeout 10 "${j}java" -cp "$p/classes" com.gba2apk.game.MixedProbe "$d/empty" "$expected"
done
