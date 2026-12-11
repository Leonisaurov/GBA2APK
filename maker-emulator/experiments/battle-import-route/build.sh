#!/usr/bin/env bash
# Offline fixture build. Invoke in a new owned tmpfs or runner-local directory.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
work="$(realpath "$1")"
[[ -d "$work" && -z "$(ls -A "$work")" ]] || { echo "Use an empty owned directory" >&2; exit 2; }
sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:?Set Android SDK}}"
j="${JAVA_HOME:+$JAVA_HOME/bin/}java"
jc="${JAVA_HOME:+$JAVA_HOME/bin/}javac"
kt="${KEYTOOL:-${JAVA_HOME:+$JAVA_HOME/bin/}keytool}"
[[ "$kt" != */* || -x "$kt" ]] || kt=keytool
bt="$sdk/build-tools/35.0.0"
jar="$sdk/platforms/android-35/android.jar"
sig="$bt/lib/apksigner.jar"
root="$(realpath ../..)"
prod="$root/maker/src/main/java/app/gbamaker/maker"
mkdir "$work"/{tmp,inputs,player-c,player-d,maker-c,maker-d}
export TMPDIR="$work/tmp" JAVA_TOOL_OPTIONS="-XX:-UsePerfData -Djava.io.tmpdir=$work/tmp" PYTHONDONTWRITEBYTECODE=1
python3 fixtures.py "$work/inputs"
# Optional, local, pinned stock-release x86_64 only. The normal hosted UI
# control does not set this mode and never loads a native library.
if [[ -n "${BATTLE_NATIVE_MAKER_APK:-}" ]]; then
    python3 native-startup/payload.py "$BATTLE_NATIVE_MAKER_APK" "$work/stock-libmain.so"
fi

"$jc" -source 8 -target 8 -cp "$jar" -d "$work/player-c" FixturePlayer.java native-startup/DirectActivity.java "$prod"/{PrivateBattleImport,PrivateBattleBps}.java
find "$root"/{shared,maker}/src/main/java -name '*.java' -print > "$work/sources"
"$jc" -source 8 -target 8 -cp "$jar:$sig" -d "$work/maker-c" @"$work/sources"
python3 - "$work" "$sig" <<'PY'
from pathlib import Path
import sys
from zipfile import ZipFile,ZIP_DEFLATED
w=Path(sys.argv[1])
for part in ('player','maker'):
    src=w/(part+'-c')
    with ZipFile(w/(part+'-c.jar'),'w',ZIP_DEFLATED) as out:
        for f in sorted(src.rglob('*.class')):
            out.write(f,f.relative_to(src).as_posix())
with ZipFile(sys.argv[2]) as src, ZipFile(w/'apksig-api.jar','w',ZIP_DEFLATED) as out:
    for n in src.namelist():
        if n.startswith('com/android/apksig/') and not n.endswith('/'):
            out.writestr(n,src.read(n))
PY
"$j" -cp "$bt/lib/d8.jar" com.android.tools.r8.D8 --min-api 26 --lib "$jar" --output "$work/player-d" "$work/player-c.jar"
"$j" -cp "$bt/lib/d8.jar" com.android.tools.r8.D8 --min-api 26 --lib "$jar" --output "$work/maker-d" "$work/maker-c.jar" "$work/apksig-api.jar"
"$bt/aapt2" compile --dir "$root/player/src/main/res" -o "$work/player-res.zip"
"$bt/aapt2" link --manifest PlayerManifest.xml --min-sdk-version 26 --target-sdk-version 34 \
    -I "$jar" -R "$work/player-res.zip" -o "$work/template.apk"
"$bt/aapt2" compile --dir "$root/maker/src/main/res" -o "$work/maker-res.zip"
# Use normal package only on fresh AVD; remove all Internet access from this fixture.
sed '/android.permission.INTERNET/d' "$root/maker/src/main/AndroidManifest.xml" >"$work/MakerManifest.xml"
"$bt/aapt2" link --manifest "$work/MakerManifest.xml" --min-sdk-version 26 --target-sdk-version 35 \
    -I "$jar" -R "$work/maker-res.zip" -o "$work/maker-unsigned.apk"
python3 - "$work" "$root" <<'PY'
from pathlib import Path
import sys
from zipfile import ZipFile,ZIP_DEFLATED,ZIP_STORED
from fixtures import finish_policy
w,src=map(Path,sys.argv[1:])
i=w/'inputs'; tpl=w/'template.apk'
with ZipFile(tpl,'a',ZIP_DEFLATED) as out:
    for dex in sorted((w/'player-d').glob('classes*.dex')):out.write(dex,dex.name)
    out.write(i/'runtime.pub','assets/lab-runtime.spki')
    if (w/'stock-libmain.so').is_file():
        out.write(w/'stock-libmain.so','lib/x86_64/libmain.so',ZIP_STORED)
        out.writestr('assets/lab-native-mode',bytes([1]))

finish_policy(i,tpl)
with ZipFile(w/'maker-unsigned.apk','a',ZIP_DEFLATED) as out:
    for dex in sorted((w/'maker-d').glob('classes*.dex')):out.write(dex,dex.name)
    for p in sorted((src/'maker/src/main/assets').rglob('*')):
        if p.is_file():out.write(p,'assets/'+p.relative_to(src/'maker/src/main/assets').as_posix())
    out.write(i/'v1.policy','assets/battle-import-lab/v1.policy')
    out.write(tpl,'assets/battle-import-lab/player.apk',ZIP_STORED)
PY
mkdir "$work/host-c"
"$jc" -source 8 -target 8 -cp "$work/maker-c" -d "$work/host-c" FixtureHost.java
"$j" -cp "$work/host-c:$work/maker-c" app.gbamaker.maker.FixtureHost "$work"
"$bt/aapt2" dump badging "$work/host-check.apk" > "$work/host-fixture-badging.txt"
grep -q "^package: name='app.gbamaker.game.labfixture'" "$work/host-fixture-badging.txt"
grep -q "^launchable-activity: name='app.gbamaker.maker.FixturePlayer'" "$work/host-fixture-badging.txt"
rm -f -- "$work/host-check.apk"
echo 'PASS renamed generated manifest still resolves the exact FixturePlayer launcher'
# The bootstrap Maker signer is ephemeral. Export uses AndroidKeyStore, not this key.
# Fixed local password is only for the generated one-day synthetic fixture.
"$kt" -genkeypair -keyalg RSA -keysize 2048 -alias lab -validity 1 -dname 'CN=Disposable synthetic battle import' \
    -storetype PKCS12 -keystore "$work/test-signer.p12" -storepass synthetic-lab-only -noprompt >/dev/null 2>&1
"$bt/zipalign" -f 4 "$work/maker-unsigned.apk" "$work/maker-aligned.apk"
"$j" -jar "$sig" sign --ks "$work/test-signer.p12" --ks-key-alias lab --ks-pass pass:synthetic-lab-only \
    --v1-signing-enabled false --v2-signing-enabled true --out "$work/maker.apk" "$work/maker-aligned.apk"
"$j" -jar "$sig" verify "$work/maker.apk"
"$bt/aapt2" dump xmltree --file AndroidManifest.xml "$work/maker.apk" > "$work/maker.xml"
! grep -q 'android.permission.INTERNET' "$work/maker.xml"
echo 'PASS signed offline synthetic Maker with authored-only verifier template; no Android run'

bash build-downloads-helper.sh "$work"
