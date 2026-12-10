#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd);root=$(cd "$here/../.." && pwd)
babel=$(realpath -e "${1:?pinned babel.js required}");rhino=$(realpath -e "${2:?pinned rhino.jar required}")
printf '%s  %s\n' \
  7acf405141ca9e611b6d40aeef52071432d5f387cf906fc3556fb9f0b1a28601 "$babel" \
  e7ff37ec00b4c19ea16f42b5b3a601616d559dbb76e65bc9d094bd6bda2a925d "$rhino" | sha256sum -c -
node=${NODE_CMD:-node};java=${JAVA_CMD:-java};javac=${JAVAC_CMD:-javac}
arm=${ARM_BINUTILS_PREFIX:-arm-none-eabi-}
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
mkdir "$d/staged" "$d/classes" "$d/rhino"
"${arm}as" -mcpu=arm7tdmi "$here/fixture.s" -o "$d/fixture.o"
"${arm}objcopy" -O binary "$d/fixture.o" "$d/fixture.gba"
"$node" "$here/prepare.js" "$d/fixture.gba" "$d" after
bash "$root/factory/stage-compiler.sh" "$d/staged"
"$node" "$root/factory/tests/check-module-closure.js" "$d/staged"
"$node" "$root/factory/lower-bundle-syntax.js" "$d/staged" "$babel"
"$node" "$root/tools/recompiler.js" "$d/fixture.gba" 120 --java-dir "$d/node" --profile "$d/staged/profile.json" \
    --no-cartridge --typed-crt --record-cursors --mono-glyphs --local-arm-dispatch --bios-visual --irq-bootstrap
# Lift exactly the production Java reader/bridge and Rhino entry point in
# a temporary harness, without introducing Android/ECJ/D8 dependencies.
python3 - "$root/factory/src/com/gba2apk/factory/Factory.java" "$d/Factory.java" <<'PY'
from pathlib import Path
import re,sys
src=Path(sys.argv[1]).read_text()
constants='\n'.join(re.findall(r'^    private static final String (?:SNEK_V11|PCM_NAME)=.+;$',src,re.M))
assert constants.count(';')==2
core=src[src.index('    static String sha256('):src.index('    private static void files(')]
assert core.count('static void emit(')==1 and core.count('public static final class Bridge')==1
Path(sys.argv[2]).write_text('''package com.gba2apk.factory;
import java.io.*;
import java.nio.charset.*;
import java.nio.file.*;
import java.security.*;
import org.mozilla.javascript.*;
public final class Factory {
'''+constants+'''
    public interface Progress { void report(String stage); }
'''+core+'''
    public static void main(String[] args)throws Exception {
        byte[] rom=Files.readAllBytes(Paths.get(args[0]));
        Path input=Paths.get(args[1]), output=Paths.get(args[2]);
        emit(new Bridge(rom,input,output,sha256(rom),System.out::println,true,false),input,120);
    }
}
''')
PY
"$javac" --release 8 -cp "$rhino" -d "$d/classes" "$d/Factory.java" \
  "$root/factory/src/com/gba2apk/factory/CompilerFiles.java"
timeout 60s "$java" -cp "$d/classes:$rhino" com.gba2apk.factory.Factory \
   "$d/fixture.gba" "$d/staged" "$d/rhino"
diff -qr "$d/node" "$d/rhino"
test -f "$d/rhino/NativeVideo.java"
rm "$d/fixture.gba"
"$javac" --release 8 -d "$d/classes" "$d/rhino/"*.java "$root"/java/src/com/gba2apk/game/*.java "$here/GuardProbe.java"
"$java" -cp "$d/classes" com.gba2apk.game.GuardProbe
echo "PASS real pinned Rhino + production Bridge yields identical Java and detached Mode 5 guard/VRAM behavior"
