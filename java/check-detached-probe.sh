#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
if command -v "${j}javac" >/dev/null; then
    compiler=("${j}javac" --release 8)
else
    compiler=("${j}java" com.sun.tools.javac.Main -source 8 -target 8)
fi
unset GBA2APK_REQUIRE_DETACHED GBA2APK_RESUME GBA2APK_EXPECT_ROM_SHA256
node - "$d/input.gba" <<'NODE'
const b=Buffer.alloc(0x300);
b.writeUInt32LE(0xea00007e,0);
b[0xb2]=0x96;
// Neutral loops; holding A takes a deliberate untranslated EWRAM destination.
const code=[0xe59f0018,0xe1d010b0,0xe3110001,0x0a000001,0xeafffffa,
            0xe1a00000,0xe3a00402,0xe12fff10,0x04000130];
code.forEach((op,i)=>b.writeUInt32LE(op,0x200+4*i));
require("node:fs").writeFileSync(process.argv[2],b);
NODE
RECOMP_BLOCKS=100 bash "$root/java/probe-detached.sh" "$d/input.gba" "$d/probe" 2
ready='GBA2APK_DETACHED_READY'
marker='GBA2APK_DETACHED_COMPLETE frames=2'
ready_before_frame(){
    # The JVM can print launch diagnostics on stderr before guest startup.
    awk -v ready="$ready" '$0 == ready { seen=1 } /^FRAME 1 / { exit !seen }
        END { if (!seen) exit 1 }' "$1"
}
ready_before_frame "$d/probe/run.log"
[[ "$(grep -Fxc "$ready" "$d/probe/run.log")" == 1 ]]
grep -Fxq "$marker" "$d/probe/run.log"
grep -Fq 'Completó los cuadros solicitados' "$d/probe/status.txt"
test ! -s "$d/probe/runtime-empty" && test -s "$d/probe/last.ppm"
node "$root/tools/recompiler.js" "$d/input.gba" 100 --java-dir "$d/normal" \
    --profile "$root/tools/profile-empty.json" >/dev/null
"${compiler[@]}" -d "$d/normal-classes" "$d"/normal/*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/Headless.java" 2>"$d/compile.log"
headless(){ "${j}java" -cp "$1" com.gba2apk.game.Headless "${@:2}"; }
expect_failure(){
    local log=$1;shift
    if "$@" > "$log" 2>&1; then echo "Falló el control negativo: $log" >&2;return 1;fi
    ! grep -Fq 'GBA2APK_DETACHED_COMPLETE' "$log"
}
# Test a late capture window without skipping execution or changing pixel content.
env GBA2APK_REQUIRE_DETACHED=1 GBA2APK_CAPTURE_DIR="$d/capture-full" GBA2APK_CAPTURE_INTERVAL=1 \
    "$j"java -cp "$d/probe/classes" com.gba2apk.game.Headless "$d/probe/runtime-empty" --raw 4 >"$d/full.log"
env GBA2APK_REQUIRE_DETACHED=1 GBA2APK_CAPTURE_DIR="$d/capture-late" GBA2APK_CAPTURE_INTERVAL=4 GBA2APK_CAPTURE_FROM=3 \
    "$j"java -cp "$d/probe/classes" com.gba2apk.game.Headless "$d/probe/runtime-empty" --raw 4 >"$d/late.log"
cmp "$d/full.log" "$d/late.log"
[[ "$(find "$d/capture-late" -maxdepth 1 -name '*.ppm' -printf '%f\n' | LC_ALL=C sort)" == $'frame-0003.ppm\nframe-0004.ppm' ]]
for f in 0003 0004; do cmp "$d/capture-full/frame-$f.ppm" "$d/capture-late/frame-$f.ppm"; done
if env GBA2APK_CAPTURE_DIR="$d/capture-invalid" GBA2APK_CAPTURE_FROM=5 \
    "$j"java -cp "$d/probe/classes" com.gba2apk.game.Headless "$d/probe/runtime-empty" --raw 4 \
    >"$d/capture-invalid.log" 2>&1; then
    echo 'Accepted out-of-range capture start' >&2; exit 1
fi
grep -Fq 'Inicio de captura fuera de rango' "$d/capture-invalid.log"
[[ ! -e "$d/capture-invalid" ]]
headless "$d/normal-classes" "$d/input.gba" --raw 2 >"$d/normal.log"
grep -q '^FRAME 2 ' "$d/normal.log"
! grep -Fq 'GBA2APK_DETACHED_' "$d/normal.log"
expect_failure "$d/normal-strict.log" env GBA2APK_REQUIRE_DETACHED=1 "${j}java" \
    -cp "$d/normal-classes" com.gba2apk.game.Headless "$d/probe/runtime-empty" --raw 2
grep -Fq 'clases sin cartucho y entrada de cero bytes' "$d/normal-strict.log"
! grep -Fxq "$ready" "$d/normal-strict.log"
expect_failure "$d/nonempty.log" env GBA2APK_REQUIRE_DETACHED=1 "${j}java" \
    -cp "$d/probe/classes" com.gba2apk.game.Headless "$d/input.gba" --raw 2
grep -Fq 'clases sin cartucho y entrada de cero bytes' "$d/nonempty.log"
! grep -Fxq "$ready" "$d/nonempty.log"
expect_failure "$d/bad-keys.log" env GBA2APK_REQUIRE_DETACHED=1 GBA2APK_KEYS=2:1 "${j}java" \
    -cp "$d/probe/classes" com.gba2apk.game.Headless "$d/probe/runtime-empty" --raw 2
grep -Fq 'Entrada fuera de rango' "$d/bad-keys.log"
! grep -Fxq "$ready" "$d/bad-keys.log"
expect_failure "$d/after-frames.log" env GBA2APK_REQUIRE_DETACHED=1 "${j}java" \
    -cp "$d/probe/classes" com.gba2apk.game.Headless "$d/probe/runtime-empty" --raw 2 "$d"
ready_before_frame "$d/after-frames.log"
grep -q '^FRAME 2 ' "$d/after-frames.log"
expect_failure "$d/guest-stop.log" env GBA2APK_REQUIRE_DETACHED=1 GBA2APK_KEYS=1:1 "${j}java" \
    -cp "$d/probe/classes" com.gba2apk.game.Headless "$d/probe/runtime-empty" --raw 2
ready_before_frame "$d/guest-stop.log"
grep -q '^FRAME 1 ' "$d/guest-stop.log"
! grep -q '^FRAME 2 ' "$d/guest-stop.log"
grep -Fq 'bloque sin traducir PC=2000000' "$d/guest-stop.log"
# A launcher that exits zero but loses the completion line must not
# leave a success status in the cold probe.
mkdir -p "$d/launcher/bin"
export REAL_JAVA=$(command -v "${j}java")
cat > "$d/launcher/bin/java" <<'SH'
#!/usr/bin/env bash
set -o pipefail
if [[ "$*" == *com.gba2apk.game.Headless* ]]; then
    "$REAL_JAVA" "$@" | grep -Fv GBA2APK_DETACHED_COMPLETE
else
    exec "$REAL_JAVA" "$@"
fi
SH
chmod +x "$d/launcher/bin/java"
if command -v "${j}javac" >/dev/null; then
    ln -s "$(realpath "$(command -v "${j}javac")")" "$d/launcher/bin/javac"
fi
expect_failure "$d/no-marker.log" env JAVA_HOME="$d/launcher" RECOMP_BLOCKS=100 \
    bash "$root/java/probe-detached.sh" "$d/input.gba" "$d/no-marker" 2
grep -Fq 'No se confirmó la ejecución desligada' "$d/no-marker/status.txt"
echo 'PASS arranque verificado antes de FRAME 1, configuraciones inválidas sin READY, salida fallida sin COMPLETE y modo normal intacto'
