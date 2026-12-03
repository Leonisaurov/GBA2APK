#!/usr/bin/env bash
set -Eeuo pipefail
self=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(realpath "$self/../..")
d=$(mktemp -d "$2/vblank-clock.XXXXXX"); trap 'rm -rf "$d"' EXIT
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}; j="${JAVA_HOME:+$JAVA_HOME/bin/}"
"${arm}as" "$self/guest.s" -o "$d/in.o"
"${arm}ld" -Ttext 0x08000000 "$d/in.o" -o "$d/in.elf"
"${arm}objcopy" -O binary "$d/in.elf" "$d/in.gba"
python3 - "$root/experiments/snek-simultaneous-directions/oracle.py" "$d/ref.py" <<'PY'
import pathlib,sys
s=pathlib.Path(sys.argv[1]).read_text()
start=s.index('previous=-1')
s=s[:start]+'''prev=slow=0
try:
    for f in range(1,11):
        core.retro_run()
        b=c.string_at(mapram+0x2000,84)
        n=int.from_bytes(b[:4],"little")
        if n==prev: continue
        assert n==prev+1 and n<=8
        p=4*n
        print(n,f,int.from_bytes(b[p:p+2],"little"),int.from_bytes(b[p+2:p+4],"little"))
        prev=n
        slow_n=int.from_bytes(b[64:68],"little")
        if slow_n==slow: continue
        assert slow_n==slow+1
        p=64+4*slow_n
        print("slow",slow_n,f,int.from_bytes(b[p:p+2],"little"),int.from_bytes(b[p+2:p+4],"little"))
        slow=slow_n
finally:
    core.retro_unload_game()
    core.retro_deinit()
'''
pathlib.Path(sys.argv[2]).write_text(s)
PY
timeout 15s python3 "$d/ref.py" "$1" "$d/in.gba" >"$d/m"
timeout 25s node "$root/tools/recompiler.js" "$d/in.gba" 80 --java-dir "$d/gen" --profile "$root/tools/profile-empty.json" --no-cartridge
rm "$d/in.gba"
timeout 40s "${j}javac" --release 8 -d "$d/cls" "$d/gen/"*.java "$root/java/src/com/gba2apk/game/"*.java "$self/Probe.java"
GBA2APK_REQUIRE_DETACHED=1 timeout 15s "${j}java" -cp "$d/cls" com.gba2apk.game.Probe >"$d/j"
python3 "$self/verify.py" "$d"
