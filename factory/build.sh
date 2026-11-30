#!/usr/bin/env bash
set -Eeuo pipefail
die(){ echo "$*" >&2;exit 2; }
[[ $# == 1 ]]||die "Uso: bash factory/build.sh salida.apk"
: "${JAVA_HOME:?Falta JAVA_HOME}" "${ANDROID_HOME:?Falta ANDROID_HOME}"
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd); out=$(realpath -m -- "$1")
[[ "$out" == *.apk ]] || die "La salida debe ser .apk."
tmp=$(mktemp -d);trap 'rm -rf "$tmp"' EXIT
sdk="${BUILD_TOOLS_DIR:-$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -1)}"
jar="${ANDROID_JAR:-$(find "$ANDROID_HOME/platforms" -name android.jar -type f | sort -V | tail -1)}"
[[ -r "$jar" && -r "$sdk/lib/apksigner.jar" ]]||die "Necesitas Platform y Build Tools de Android."
deps="${GBA2APK_FACTORY_DEPS:-$tmp/deps}";mkdir -p "$deps"
fetch(){
  local file="$deps/$1" checksum="$2" url="$3"
  if [[ ! -f "$file" ]];then
    curl -fLsS --retry 2 --max-time 120 "$url" -o "$file.download"
    printf '%s  %s\n' "$checksum" "$file.download" | sha256sum -c -
    mv -- "$file.download" "$file"
  else printf '%s  %s\n' "$checksum" "$file" | sha256sum -c -;fi
}
fetch ecj.jar 9cddda75f4a1b4469e73f44e7b61a3e897d0f657df4797f9106ffe88c4eeade0 \
    https://repo.maven.apache.org/maven2/org/eclipse/jdt/core/compiler/ecj/4.6.1/ecj-4.6.1.jar
fetch rhino.jar e7ff37ec00b4c19ea16f42b5b3a601616d559dbb76e65bc9d094bd6bda2a925d \
    https://repo.maven.apache.org/maven2/org/mozilla/rhino/1.8.0/rhino-1.8.0.jar
fetch r8.jar 1876b292b39befb839aa5c25b3679677296ebcf2d6ca9db0a3e8d1fea7af08c9 \
    https://dl.google.com/dl/android/maven2/com/android/tools/r8/2.1.75/r8-2.1.75.jar
mkdir -p "$tmp"/{bundle,assets,dex,classes}
bundle="$tmp/bundle"
cp "$root/factory/node-shim.js" "$root"/tools/{arm.js,recompiler.js,java_backend.js,exec_seeds.json,iwram_relocs.json,halfword-candidates.js,find-pcm-loaders.js,pcm-lowering.js,video-lowering.js,irq-table-lowering.js,crt-resource-audit.js,copied-interworking-proof.js,record-cursor-lowering.js,mono-glyph-lowering.js,local-arm-dispatch.js,local-thumb-dispatch.js,bios-visual-lowering.js} "$bundle/"
cp "$root"/factory/snek-{pcm,video}.txt "$bundle/"
cp "$root/tools/profile-empty.json" "$bundle/profile.json"
cp "$root/tools/profile-firered.json" "$bundle/profile-firered.json"
exactFireRed="${GBA2APK_FIRE_RED_PROFILE:-$root/tools/profile-firered-exact.json}"
if [[ -f "$exactFireRed" ]];then
  cp "$exactFireRed" "$bundle/profile-729041b940afe031302d630fdbe57c0c145f3f7b6d9b8eca5e98678d0ca4d059.json"
fi
cp "$root"/java/src/com/gba2apk/game/*.java "$root"/java/android/com/gba2apk/game/*.java "$bundle/"
"$sdk/aapt2" link --manifest "$root/factory/ChildManifest.xml" -I "$jar" -o "$tmp/child-template.apk"
unzip -p "$tmp/child-template.apk" AndroidManifest.xml > "$bundle/ChildManifest.xml"
# ECJ needs the API class declarations, not the Android SDK image resources.
python3 - "$jar" "$bundle/android.jar" <<'PY'
import sys,zipfile
with zipfile.ZipFile(sys.argv[1]) as src, zipfile.ZipFile(sys.argv[2],"w",zipfile.ZIP_DEFLATED) as dst:
    for name in src.namelist():
        if name.endswith(".class"):
            dst.writestr(name,src.read(name))
PY
node "$root/java/tests/fixture.js" "$tmp/demo.gba"
digest=$(sha256sum "$tmp/demo.gba" | cut -d' ' -f1)
cp "$root/tools/tests/host_profile.json" "$bundle/profile-$digest.json"
cp "$root/java/tests/profiles/snek.json" "$bundle/profile-953620b49cda0fd894922574128e930efc2c86234850d0e5ef0e714a186b6140.json"
(cd "$bundle";zip -q "$tmp/assets/compiler.zip" *)
cp "$tmp/demo.gba" "$tmp/assets/demo.gba"
if [[ -n ${GBA2APK_FACTORY_TEST_BUNDLE:-} ]];then cp "$tmp/assets/compiler.zip" "$GBA2APK_FACTORY_TEST_BUNDLE";fi
classpath="$deps/ecj.jar:$deps/rhino.jar:$deps/r8.jar:$sdk/lib/apksigner.jar"
"$JAVA_HOME/bin/javac" -source 8 -target 8 -bootclasspath "$jar" -cp "$classpath" -d "$tmp/classes" \
 "$root"/factory/src/com/gba2apk/factory/*.java "$root"/factory/app/com/gba2apk/factory/*.java
"$JAVA_HOME/bin/jar" cf "$tmp/classes.jar" -C "$tmp/classes" .
"$sdk/d8" --min-api 26 --lib "$jar" --output "$tmp/dex" "$tmp/classes.jar" \
 "$deps/ecj.jar" "$deps/rhino.jar" "$deps/r8.jar" "$sdk/lib/apksigner.jar"
"$sdk/aapt2" link -I "$jar" --manifest "$root/factory/AndroidManifest.xml" -A "$tmp/assets" -o "$tmp/raw.apk"
(cd "$tmp/dex";zip -q "$tmp/raw.apk" classes*.dex)
python3 "$root/factory/apk-java-resources.py" "$tmp/raw.apk" \
 "$deps/ecj.jar" "$deps/rhino.jar" "$deps/r8.jar" "$sdk/lib/apksigner.jar"

"$sdk/zipalign" -f 4 "$tmp/raw.apk" "$tmp/aligned.apk"
key="${GBA2APK_DEBUG_KEYSTORE:-$HOME/.android/debug.keystore}"
if [[ ! -f "$key" ]];then
  mkdir -p "$(dirname -- "$key")"
  "$JAVA_HOME/bin/keytool" -genkeypair -keystore "$key" -alias androiddebugkey -keyalg RSA -keysize 2048 \
    -validity 10000 -storepass android -keypass android -dname 'CN=Android Debug,O=Android,C=US'
fi
"$sdk/apksigner" sign --ks "$key" --ks-key-alias androiddebugkey --ks-pass pass:android \
 --key-pass pass:android --out "$tmp/signed.apk" "$tmp/aligned.apk"
"$sdk/apksigner" verify --verbose "$tmp/signed.apk"
mkdir -p "$(dirname -- "$out")";cp "$tmp/signed.apk" "$out";echo "$out"
