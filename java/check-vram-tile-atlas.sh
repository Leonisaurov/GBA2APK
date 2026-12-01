#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
for x in decimal-pair-copy vram-tile-uploads vram-tile-pointer-tables vram-tile-atlas; do node "$root/tools/tests/$x.js" "$d"; done
mkdir "$d/staged" "$d/vram"
mv "$d"/vram-atlas-*.gba "$d/vram"
bash "$root/factory/stage-compiler.sh" "$d/staged"
node "$root/factory/tests/shim-parity.js" "$d/staged" "$d/vram" "$d/parity" --discard-verified-node
for id in 0 1;do
    read -r -a bits <"$d/vram-atlas-$id.expect"
    for mode in attached detached;do
        opts=();rom="$d/vram-atlas-$id.ref"
        if [[ $mode == detached ]];then opts+=(--no-cartridge --typed-crt);rom="$d/vram/vram-atlas-$id.gba";fi
        node "$root/tools/recompiler.js" "$rom" 200 --java-dir "$d/g-$id-$mode" --profile "$root/tools/profile-empty.json" "${opts[@]}"
        "${j}javac" --release 8 -d "$d/c-$id-$mode" "$d/g-$id-$mode/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/VramTileAtlasProbe.java"
        if [[ $mode == detached && -n ${GBA2APK_ECJ_JAR:-} ]];then
            "${j}java" -jar "$GBA2APK_ECJ_JAR" -1.8 -proc:none -bootclasspath "$GBA2APK_ANDROID_JAR" -d "$d/ecj-$id" "$d/g-$id-$mode/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/VramTileAtlasProbe.java"
            "${j}java" -cp "$d/ecj-$id" com.gba2apk.game.VramTileAtlasProbe "$rom" "${bits[@]}" >"$d/$id-ecj.txt"
        fi
        "${j}java" -cp "$d/c-$id-$mode" com.gba2apk.game.VramTileAtlasProbe "$rom" "${bits[@]}" >"$d/$id-$mode.txt"
    done
    diff -u "$d/$id-attached.txt" "$d/$id-detached.txt"
    if [[ -n ${GBA2APK_ECJ_JAR:-} ]]; then diff -u "$d/$id-attached.txt" "$d/$id-ecj.txt";fi
    echo "PASS $id blank tile and large atlas match original ARM"
done
