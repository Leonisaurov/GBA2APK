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
for name in first second arm;do
 mask=42; isa=thumb
 if [[ "$name" == arm ]];then isa=arm;mask=18;elif [[ "$name" == second ]];then mask=85;fi
 timeout 20 "$clang" --target=arm-none-eabi -mcpu=arm7tdmi -m"$isa" -Os -ffreestanding -fno-builtin -fno-unwind-tables \
   -DSYMBOL="code_$name" -DSECTION=\".guest_$name\" -DMASK="$mask" -c "$input/own.c" -o "$d/$name.o"
done
python3 "$here/../ram-epoch-dataflow/variant.py" "$input/startup.s" "$d/reordered.s"
for layout in original reordered; do
  source="$input/startup.s"
  if [[ $layout == reordered ]]; then source="$d/reordered.s"; fi
for mode in 0 1;do
 p="$d/$layout-$mode"; mkdir "$p"
 "${a}as" --defsym "replace_arm=$mode" --defsym disjoint=0 $source -o "$p/boot.o"
 "${a}ld" -T "$input/banks.ld" "$p/boot.o" "$d/first.o" "$d/second.o" "$d/arm.o" -o "$p/test.elf"
 "${a}objcopy" -O binary "$p/test.elf" "$p/test.gba"
 v=120; if [[ "$mode" == 1 ]];then v=63;fi
 timeout 10 python "$input/ref.py" "$core" "$p/test.gba" "$v"
 timeout 15 node "$root/tools/recompiler.js" "$p/test.gba" 512 --profile "$root/tools/profile-empty.json" --no-cartridge --experimental-exact-ram-epochs --java-dir "$p/gen"
 if [[ -n "${BASELINE_ROOT:-}" ]]; then
    for side in base current; do
      here_root="$root"
      if [[ $side == base ]]; then here_root="$BASELINE_ROOT"; fi
      timeout 15 node "$here_root/tools/recompiler.js" "$p/test.gba" 512 --profile "$here_root/tools/profile-empty.json" --no-cartridge --java-dir "$p/$side" >/dev/null
    done
    diff -qr "$p/base" "$p/current"
 fi
 test -f "$p/gen/EpochBank.java"
 node - "$p/test.gba" "$p/unsafe.gba" <<'JS'
const fs=require("node:fs"),b=fs.readFileSync(process.argv[2]);
b.writeUInt32LE(0x1a000001,0xc0); // unresolved alternative ARM path from reset
fs.writeFileSync(process.argv[3],b);
JS
 if timeout 10 node "$root/tools/recompiler.js" "$p/unsafe.gba" 512 --profile "$root/tools/profile-empty.json" --no-cartridge --experimental-exact-ram-epochs --java-dir "$p/refused" >"$p/refusal" 2>&1; then
    echo 'unsafe proof unexpectedly compiled' >&2; exit 1
 fi
 grep -q 'RAM image proof refused' "$p/refusal"
 test ! -e "$p/refused/Program.java"
 rm "$p/test.gba"
 timeout 25 "${j}javac" --release 8 -d "$p/classes" "$p/gen/"*.java "$d/runtime/"*.java "$here/EpochWitness.java"
 timeout 10 "${j}java" -cp "$p/classes" com.gba2apk.game.EpochWitness "$v"
 if [[ $layout == original && $mode == 0 ]]; then
   mkdir "$p/old" "$p/wrong"
   cp "$BASELINE_ROOT/java/src/com/gba2apk/game/"*.java "$p/old/"
   cp "$d/runtime/EpochDescriptor.java" "$p/old/"
   if timeout 25 "${j}javac" --release 8 -d "$p/oldclasses" "$p/gen/"*.java "$p/old/"*.java >"$p/old.log" 2>&1; then
      echo 'unsupported runtime compiled' >&2; exit 1
   fi
   grep -q requireEpochRuntime "$p/old.log"
   cp "$d/runtime/"*.java "$p/wrong/"
   sed -i 's/EPOCH_RUNTIME_ABI=1/EPOCH_RUNTIME_ABI=2/' "$p/wrong/Game.java"
   timeout 25 "${j}javac" --release 8 -d "$p/wrongclasses" "$p/gen/"*.java "$p/wrong/"*.java "$here/AbiRefusal.java"
   timeout 10 "${j}java" -cp "$p/wrongclasses" com.gba2apk.game.AbiRefusal
 fi
done
done
