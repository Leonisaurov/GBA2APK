#!/usr/bin/env bash
set -Eeuo pipefail
die(){ echo "$*" >&2;exit 2; }
backend=${GBA2APK_BUILD_BACKEND:-auto}
if [[ ${1:-} == --backend && $# -ge 2 ]]; then backend=$2;shift 2;fi
[[ $# == 1 ]]||die "Uso: bash factory/build.sh [--backend auto|apkc|sdk] salida.apk"
case "$backend" in auto|apkc|sdk) ;; *) die "Backend Android desconocido: $backend";; esac
apkc_bin=${GBA2APK_APKC_BIN:-apkc}
if [[ "$backend" == auto ]]; then
  if [[ -n ${GBA2APK_APKC_BIN:-} ]] || command -v "$apkc_bin" >/dev/null; then backend=apkc;else backend=sdk;fi
fi
if [[ "$backend" == apkc ]]; then
  apkc_bin=$(command -v "$apkc_bin") || die "No se encontró apkc; configura GBA2APK_APKC_BIN o usa --backend sdk."
  apkc_bin=$(realpath -e "$apkc_bin")
fi
printf '[GBA2APK] Backend Android: %s\n' "$backend"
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
fetch babel.js 7acf405141ca9e611b6d40aeef52071432d5f387cf906fc3556fb9f0b1a28601 \
    https://unpkg.com/@babel/standalone@7.26.10/babel.min.js
mkdir -p "$tmp"/{bundle,assets,dex,classes}
bundle="$tmp/bundle"
bash "$root/factory/stage-compiler.sh" "$bundle"
node "$root/factory/lower-bundle-syntax.js" "$bundle" "$deps/babel.js"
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
(cd "$bundle";zip -q "$tmp/assets/compiler.zip" *)
cp "$tmp/demo.gba" "$tmp/assets/demo.gba"
if [[ -n ${GBA2APK_FACTORY_TEST_BUNDLE:-} ]];then cp "$tmp/assets/compiler.zip" "$GBA2APK_FACTORY_TEST_BUNDLE";fi
key="${GBA2APK_DEBUG_KEYSTORE:-$HOME/.android/debug.keystore}"
if [[ ! -f "$key" ]];then
  mkdir -p "$(dirname -- "$key")"
  "$JAVA_HOME/bin/keytool" -genkeypair -keystore "$key" -alias androiddebugkey -keyalg RSA -keysize 2048 \
    -validity 10000 -storepass android -keypass android -dname 'CN=Android Debug,O=Android,C=US'
fi
key=$(realpath -e "$key")
jars=("$deps/ecj.jar" "$deps/rhino.jar" "$deps/r8.jar" "$sdk/lib/apksigner.jar")
if [[ "$backend" == apkc ]];then
  # apkc derives the platform from the highest numeric build-tools directory.
  # Present exactly the selected pair, using a real directory for discovery.
  revision=$(sed -n 's/^Pkg.Revision=//p' "$sdk/source.properties")
  platform=$(basename "$(dirname "$jar")")
  [[ "$revision" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && "$platform" == "android-${revision%%.*}" ]] ||
    die "apkc requiere Platform y Build Tools con el mismo API. Ajusta ANDROID_JAR y BUILD_TOOLS_DIR."
  project="$tmp/apkc-project"
  apkc_sdk="$tmp/apkc-sdk"
  sdk_tools="$apkc_sdk/build-tools/$revision"
  mkdir -p "$project"/{src,res/values,assets,jar} "$sdk_tools" "$apkc_sdk/platforms/$platform"
  for entry in "$(realpath -e "$sdk")"/*;do ln -s "$entry" "$sdk_tools/";done
  ln -s "$(realpath -e "$jar")" "$apkc_sdk/platforms/$platform/android.jar"
  cp "$root/factory/AndroidManifest.xml" "$project/"
  cp "$root"/factory/{src,app}/com/gba2apk/factory/*.java "$project/src/"
  cp "$tmp"/assets/* "$project/assets/"
  cp "${jars[@]}" "$project/jar/"
  # apkc links its manifest only when at least one resource compiles.
  printf '%s\n' '<resources><string name="apkc_build_marker">GBA2APK</string></resources>' >"$project/res/values/apkc.xml"
  (
    cd "$project"
    export ANDROID_HOME="$apkc_sdk" APKC_JOBS="${APKC_JOBS:-1}"
    export JDK_JAVAC_OPTIONS="-source 8 -target 8 -bootclasspath \"$ANDROID_HOME/platforms/$platform/android.jar\""
    "$apkc_bin" build --keystore "$key" --storepass android --keyalias androiddebugkey
  )
  test -s "$project/build/app.apk" || die "apkc no produjo build/app.apk."
  # Rebuild the package without its intermediate signature. The compiler's
  # Java resources go at the archive root, not under assets/.
  python3 - "$project/build/app.apk" "$tmp/raw.apk" <<'PYZIP'
import re, sys
from zipfile import ZipFile
with ZipFile(sys.argv[1]) as source, ZipFile(sys.argv[2], "w") as target:
    names = source.namelist()
    if len(names) != len(set(names)):
        raise ValueError("El APK de apkc contiene entradas duplicadas")
    if not {"AndroidManifest.xml", "classes.dex", "assets/compiler.zip", "assets/demo.gba"} <= set(names):
        raise ValueError("El APK de apkc no contiene el manifiesto, DEX y assets esperados")
    for item in source.infolist():
        if not re.fullmatch(r"META-INF/(?:MANIFEST\.MF|[^/]+\.(?:SF|RSA|DSA|EC))", item.filename, re.I):
            target.writestr(item, source.read(item))
PYZIP
else
  classpath=$(IFS=:; echo "${jars[*]}")
  "$JAVA_HOME/bin/javac" -source 8 -target 8 -bootclasspath "$jar" -cp "$classpath" -d "$tmp/classes" \
    "$root"/factory/src/com/gba2apk/factory/*.java "$root"/factory/app/com/gba2apk/factory/*.java
  "$JAVA_HOME/bin/jar" cf "$tmp/classes.jar" -C "$tmp/classes" .
  "$sdk/d8" --min-api 26 --lib "$jar" --output "$tmp/dex" "$tmp/classes.jar" "${jars[@]}"
  "$sdk/aapt2" link -I "$jar" --manifest "$root/factory/AndroidManifest.xml" -A "$tmp/assets" -o "$tmp/raw.apk"
  (cd "$tmp/dex";zip -q "$tmp/raw.apk" classes*.dex)
fi
python3 "$root/factory/apk-java-resources.py" "$tmp/raw.apk" "${jars[@]}"
"$sdk/zipalign" -f 4 "$tmp/raw.apk" "$tmp/aligned.apk"
"$sdk/apksigner" sign --ks "$key" --ks-key-alias androiddebugkey --ks-pass pass:android \
 --key-pass pass:android --out "$tmp/signed.apk" "$tmp/aligned.apk"
"$sdk/apksigner" verify --verbose "$tmp/signed.apk"
mkdir -p "$(dirname -- "$out")";cp "$tmp/signed.apk" "$out";echo "$out"
