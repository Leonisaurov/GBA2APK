#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 2 ]] || { echo 'Usage: check.sh CLANG TRUSTED_MGBA' >&2;exit 2; }
here="$(cd "$(dirname "$0")"&&pwd)";root="$(cd "$here/../.."&&pwd)"
input="$root/experiments/compiler-holdout-ram-epochs"
d="$(mktemp -d)";trap 'rm -rf "$d"' EXIT
a=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-};j="${JAVA_HOME:+$JAVA_HOME/bin/}"
clang="$(realpath -e "$(command -v -- "$1")")"; core="$(realpath -e "$2")"
"$clang" --version|sed -n '1p';sha256sum "$clang" "$core"
mkdir "$d/runtime"
cp "$root/java/src/com/gba2apk/game/"*.java "$d/runtime/"
python "$here/fixture-runtime.py" "$d/runtime/Game.java"
for name in first second arm;do
 mask=42; isa=thumb
 if [[ "$name" == arm ]];then isa=arm;mask=18;elif [[ "$name" == second ]];then mask=85;fi
 timeout 20 "$clang" --target=arm-none-eabi -mcpu=arm7tdmi -m"$isa" -Os -ffreestanding -fno-builtin -fno-unwind-tables \
   -DSYMBOL="code_$name" -DSECTION=\".guest_$name\" -DMASK="$mask" -c "$input/own.c" -o "$d/$name.o"
done
for mode in 0 1;do
 p="$d/$mode"; mkdir "$p"
 "${a}as" --defsym "replace_arm=$mode" --defsym disjoint=0 "$input/startup.s" -o "$p/boot.o"
 "${a}ld" -T "$input/banks.ld" "$p/boot.o" "$d/first.o" "$d/second.o" "$d/arm.o" -o "$p/test.elf"
 "${a}objcopy" -O binary "$p/test.elf" "$p/test.gba"
 v=120; if [[ "$mode" == 1 ]];then v=63;fi
 timeout 10 python "$input/ref.py" "$core" "$p/test.gba" "$v"
 timeout 15 node "$root/tools/recompiler.js" "$p/test.gba" 512 --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt --java-dir "$p/gen"
 timeout 10 node "$here/epoch-experiment.js" "$p/test.gba" "$p/gen" "$root"
 rm "$p/test.gba"
 timeout 25 "${j}javac" --release 8 -d "$p/classes" "$p/gen/"*.java "$d/runtime/"*.java "$here/EpochWitness.java" "$here/EpochSnapshotManifest.java" "$here/EpochManifestProbe.java" "$root/java/tests/Headless.java"
 timeout 10 "${j}java" -cp "$p/classes" com.gba2apk.game.EpochWitness "$v"
done
timeout 15 "${j}javac" --release 8 -d "$d/launcher" "$here/EpochManifestLauncher.java"
timeout 45 "${j}java" -cp "$d/launcher" EpochManifestLauncher "$d/0/classes" "$d/1/classes" "$d/other-rom.env"
