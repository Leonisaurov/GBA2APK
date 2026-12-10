#!/usr/bin/env bash
set -Eeuo pipefail
self=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(realpath "$self/../..")
old="$self/../retained-scheduler-aot"
d=$(mktemp -d "$1/retained-receipt.XXXXXX"); trap 'rm -rf "$d"' EXIT
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}; j="${JAVA_HOME:+$JAVA_HOME/bin/}"
if command -v "${j}javac" >/dev/null; then compiler=("${j}javac" --release 8)
else compiler=("${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8); fi
python3 - "$old/guest.s" "$d" <<'PY'
import pathlib,sys
s=pathlib.Path(sys.argv[1]).read_text()
d=pathlib.Path(sys.argv[2])
p=s.index(' ldr r2,[r4]\n',s.index('separator:'))
(d/'clean.s').write_text(s[:p]+' b schedule\n'+s[s.index('schedule:\n',p):])
(d/'original.s').write_text(s)
PY
for v in clean original; do
 "${arm}as" "$d/$v.s" -o "$d/$v.o"
 "${arm}ld" -Ttext 0x08000000 "$d/$v.o" -o "$d/$v.elf"
 "${arm}objcopy" -O binary "$d/$v.elf" "$d/$v.gba"
done
node "$self/sites.js" "$d/clean.gba" >"$d/receipt"
if node "$self/sites.js" "$d/original.gba" >"$d/rejected" 2>"$d/reject.log"; then
 echo 'original guest with ambiguous writers unexpectedly admitted' >&2; exit 1
fi
grep -q 'no closed static receipt' "$d/reject.log"
test ! -s "$d/rejected"
timeout 25s node "$root/tools/recompiler.js" "$d/clean.gba" 80 --java-dir "$d/gen" --profile "$root/tools/profile-empty.json" --no-cartridge
rm "$d/"*.gba
awk '$3 != "owner" && $3 != "row"' "$d/receipt" >"$d/code-sites"
node "$old/weave.js" "$d/gen" "$d/code-sites" --isolate --capability
# The legacy weaver tags every input as Thumb; pass only code sites to it,
# then add the untagged RAM roles as separate fields.
owner=$(awk '$3 == "owner" {print $1}' "$d/receipt")
row=$(awk '$3 == "row" {print $1}' "$d/receipt")
sed -i "/^final class SyntheticSites {/a\\ static final int OWNER = 0x$owner, ROW = 0x$row;" "$d/gen/SyntheticSites.java"
sed 's/OWNER=0x02003100, ROW=0x02003200/OWNER=SyntheticSites.OWNER, ROW=SyntheticSites.ROW/' "$old/RetainedSchedulerGuard.java" >"$d/RetainedSchedulerGuard.java"
rt="$root/java/src/com/gba2apk/game"
node "$old/overlay-guard.js" "$rt/Game.java" "$d/Game.java"
sources=(); for f in "$rt/"*.java; do [[ ${f##*/} == Game.java ]] || sources+=("$f"); done
timeout 40s "${compiler[@]}" -d "$d/classes" "$d/gen/"*.java "${sources[@]}" "$d/Game.java" "$d/RetainedSchedulerGuard.java" "$old/GuardProbe.java"
GBA2APK_REQUIRE_DETACHED=1 timeout 15s "${j}java" -cp "$d/classes" com.gba2apk.game.GuardProbe 0
echo 'PASS synthetic program admitted by decoded receipt; ambiguous program refused before JVM build'
