#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 2 ]] || { echo 'Usage: check.sh CLANG TRUSTED_MGBA' >&2;exit 2; }
here="$(cd "$(dirname "$0")"&&pwd)";root="$(cd "$here/../.."&&pwd)"
d="$(mktemp -d)";trap 'rm -rf "$d"' EXIT
a=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-};j="${JAVA_HOME:+$JAVA_HOME/bin/}"
clang="$(realpath -e "$(command -v -- "$1")")"; core="$(realpath -e "$2")"
"$clang" --version|sed -n '1p';sha256sum "$clang" "$core"
for name in first second arm;do
 mask=42; isa=thumb
 if [[ "$name" == arm ]];then isa=arm;mask=18;elif [[ "$name" == second ]];then mask=85;fi
 timeout 20 "$clang" --target=arm-none-eabi -mcpu=arm7tdmi -m"$isa" -Os -ffreestanding -fno-builtin -fno-unwind-tables \
   -DSYMBOL="code_$name" -DSECTION=\".guest_$name\" -DMASK="$mask" -c "$here/own.c" -o "$d/$name.o"
done
for dis in 0 1;do for mode in 0 1;do
 p="$d/$dis-$mode"; mkdir "$p"
 "${a}as" --defsym "replace_arm=$mode" --defsym "disjoint=$dis" "$here/startup.s" -o "$p/boot.o"
 "${a}ld" -T "$here/banks.ld" "$p/boot.o" "$d/first.o" "$d/second.o" "$d/arm.o" -o "$p/test.elf"
 "${a}objcopy" -O binary "$p/test.elf" "$p/test.gba"
 v=120; if [[ "$mode" == 1 ]];then v=63;fi
 timeout 10 python "$here/ref.py" "$core" "$p/test.gba" "$v"
 node - "$root" "$p/test.gba" "$dis" "$mode" <<'JS'
const [root,rom,dis,mode]=process.argv.slice(2),fs=require("node:fs"),assert=require("node:assert/strict");
const c=require(root+"/tools/crt-resource-audit.js"),bytes=fs.readFileSync(rom),banks=c.discoverArmStartupBanks(bytes);
assert.equal(banks.length,2);
assert.deepEqual(banks.map(b=>b.dest),[0x03002000,dis==="0"?0x03002000:0x03002100]);
if(dis==="0"&&mode==="1")for(const bank of banks)assert.deepEqual(bank.entryPoints,[0x03002000,0x03002001]);
assert.equal(c.proveArmStartupBanks(bytes).length,dis==="0"?0:2);
JS
 for option in default typed;do
  flags=(); if [[ "$option" == typed ]];then flags=(--typed-crt);fi
  dest="$p/$option";mkdir "$dest"
  timeout 15 node "$root/tools/recompiler.js" "$p/test.gba" 512 --profile "$root/tools/profile-empty.json" --no-cartridge "${flags[@]}" --java-dir "$dest/gen" --audit "$dest/audit.json"
  node - "$dest/audit.json" "$option" "$dis" <<'JS'
const assert=require('node:assert/strict'),a=require(process.argv[2]);
assert.equal(a.staticRamCode.transfers.length,process.argv[3]==='typed'&&process.argv[4]==='1'?2:0);
JS
 done
 rm "$p/test.gba"
 for option in default typed;do
  dest="$p/$option"; expected="$v"
  timeout 25 "${j}javac" --release 8 -d "$dest/classes" "$dest/gen/"*.java "$root/java/src/com/gba2apk/game/"*.java "$here/EpochProbe.java"
  if [[ "$dis" == 0 || "$option" == default ]];then expected=refuse;fi
  timeout 10 "${j}java" -cp "$dest/classes" com.gba2apk.game.EpochProbe "$expected"
 done
done;done
