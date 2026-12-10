#!/usr/bin/env bash
# Output is a host-only smoke APK: an ephemeral key, synthetic Player fixture,
# and (fixture mode only) deterministic HTML + PNG outside production sources.
set -euo pipefail
cd "$(dirname "$0")/.."
mode="${1:?fixture or live-gallery}"
out="${2:?APK path in a private temporary directory}"
case "$mode" in fixture|live-gallery) ;; *) exit 2 ;; esac
sdk="${ANDROID_SDK_ROOT:-${ANDROID_HOME:?}}"
bt="$sdk/build-tools/35.0.0"
jar="$sdk/platforms/android-35/android.jar"
apksig="$bt/lib/apksigner.jar"
temp="$(mktemp -d)"
trap 'rm -rf -- "$temp"' EXIT
cp -a maker/src/main/java "$temp/maker-source"
mkdir -p "$temp"/{player-res/drawable-nodpi,player-classes,player-dex,maker-classes,maker-dex,assets,no-libs,no-assets}
python3 - "$mode" "$temp" <<'PY'
import struct,sys,zlib
from pathlib import Path
mode=sys.argv[1]
tmp=Path(sys.argv[2])
def png(w,h,dots):
    def chunk(k,p):return struct.pack(">I",len(p))+k+p+struct.pack(">I",zlib.crc32(k+p))
    return b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",struct.pack(">IIBBBBB",w,h,8,2,0,0,0))+chunk(b"IDAT",zlib.compress(dots))+chunk(b"IEND",b"")
fixture=png(192,192,(b'\x00'+bytes([19,222,117])*192)*192)
(tmp/'player-res/drawable-nodpi/maker_game_icon.png').write_bytes(fixture)
source=tmp/'maker-source/app/gbamaker/maker'
browser=source/'LaunchBoxBrowser.java'
text=browser.read_text()
marker='        web.loadUrl(GBA);\n    }'
assert text.count(marker)==1,"LaunchBox entry point changed; update lab rather than testing a fallback"
photo="https://images.launchbox-app.com/cfc2454e-b2f0-484b-b537-ecf0b25affab.jpg"
if mode=="fixture":
    # Keep the production WebViewClient, hasGesture, allowlist, dialog and history code.
    # Only the initial browser document and final image byte source differ.
    html="<html lang='es'><meta name='viewport' content='width=device-width'><body><h1>LaunchBox fixture</h1><a href='"+photo+"' style='display:block;padding:27px'>Portada española de prueba</a></body></html>"
    replacement='        web.loadDataWithBaseURL(GBA,"'+html+'","text/html","UTF-8",GBA);\n    }'
    data=",".join(str(x if x<128 else x-256) for x in fixture)
    (source/'LaunchBoxArtDownload.java').write_text("""package app.gbamaker.maker;
final class LaunchBoxArtDownload {
    static byte[] preview(String image,String page) throws java.io.IOException {
        if(!LaunchBoxArtPolicy.selectedImage(image,page,true)
              || !"PHOTO".equals(image))throw new java.io.IOException("Unexpected fixture image");
        return GameArtwork.fromImage(new java.io.ByteArrayInputStream(new byte[]{DATA}));
    }
}
""".replace("PHOTO",photo).replace("DATA",data))
else:
    # Same public page and image transport as the real user. Just skip searching a
    # changing external website in CI; still press the real published card.
    replacement='        web.loadUrl("https://gamesdb.launchbox-app.com/games/images/2243-pokmon-emerald-version");\n    }'
browser.write_text(text.replace(marker,replacement))
PY
cat > "$temp/StubPlayer.java" <<'JAVA'
package com.gitsnup.mgbaandroid;
public final class StubPlayer extends android.app.Activity {}
JAVA
cat > "$temp/PlayerManifest.xml" <<'XML'
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="app.gbamaker.game.g0000000000000000">
  <uses-sdk android:minSdkVersion="26" android:targetSdkVersion="35"/>
  <application android:label="Juego GBA" android:icon="@drawable/maker_game_icon" android:extractNativeLibs="true">
    <activity android:name="com.gitsnup.mgbaandroid.StubPlayer" android:exported="false"/>
  </application>
</manifest>
XML
java -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -classpath "$jar" -d "$temp/player-classes" "$temp/StubPlayer.java"
mapfile -d '' player_classes < <(find "$temp/player-classes" -name '*.class' -print0)
"$bt/d8" --release --min-api 26 --lib "$jar" --output "$temp/player-dex" "${player_classes[@]}"
"$bt/aapt2" compile --dir "$temp/player-res" -o "$temp/player-res.zip"
"$bt/aapt2" link -I "$jar" --manifest "$temp/PlayerManifest.xml" -R "$temp/player-res.zip" -o "$temp/assets/player.apk"
python3 scripts/zip-append.py "$temp/assets/player.apk" "$temp/player-dex" "$temp/no-libs" "$temp/no-assets"
mapfile -d '' maker < <(find "$temp/maker-source" -name '*.java' -print0)
java -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -classpath "$jar:$apksig" -d "$temp/maker-classes" "${maker[@]}"
python3 - "$apksig" "$temp/apksig.jar" <<'PY'
import sys,zipfile
with zipfile.ZipFile(sys.argv[1]) as src,zipfile.ZipFile(sys.argv[2],"w",zipfile.ZIP_DEFLATED) as out:
    for f in src.namelist():
        if f.startswith("com/android/apksig/") and not f.endswith("/"):out.writestr(f,src.read(f))
PY
mapfile -d '' maker_classes < <(find "$temp/maker-classes" -name '*.class' -print0)
"$bt/d8" --release --min-api 26 --lib "$jar" --output "$temp/maker-dex" "${maker_classes[@]}" "$temp/apksig.jar"
"$bt/aapt2" link --manifest maker/src/main/AndroidManifest.xml --min-sdk-version 26 --target-sdk-version 35 -I "$jar" -o "$temp/maker-unsigned.apk"
python3 scripts/zip-append.py "$temp/maker-unsigned.apk" "$temp/maker-dex" "$temp/no-libs" "$temp/assets"
"$bt/zipalign" -f 4 "$temp/maker-unsigned.apk" "$temp/maker-aligned.apk"
# One-off throwaway lab key; never a product key, never exported from the runner.
labpw="$(od -An -N20 -tx1 /dev/urandom | tr -d ' \n')"
keytool -genkeypair -keyalg RSA -keysize 2048 -validity 1 -alias lab -keystore "$temp/lab.jks" -storepass "$labpw" -keypass "$labpw" -dname 'CN=Disposable LaunchBox QA' >/dev/null
"$bt/apksigner" sign --ks "$temp/lab.jks" --ks-pass "pass:$labpw" --ks-key-alias lab --out "$out" "$temp/maker-aligned.apk"
"$bt/apksigner" verify "$out"
