#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
player=../../player/src/main/java/com/gitsnup/mgbaandroid
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
# Temporary source overlay only; never enters the Maker build or released JNI.
python3 - "$player/DirectCoopOwner.java" "$out/DirectCoopOwner.java" <<'PY'
from pathlib import Path
import sys
s=Path(sys.argv[1]).read_text()
points={
 "    private final Thread owner=Thread.currentThread();":"    long labWitnessGrant; // temporary host observation, no native handle\n",
 "        boolean active=(s[3]&1)!=0;":"        labWitnessGrant=active&&remote!=null&&now-lastRemoteAt<250&&remote.map==s[4]&&commit>0&&s[1]==epoch&&s[2]==commit&&(s[3]&8)!=0 ? protocol.grant():0;\n",
 "        if(retired)return;retired=true;withdrawableTicket=0;":"        labWitnessGrant=0;\n",
}
for needle,extra in points.items():
 if s.count(needle)!=1:raise SystemExit("Owner changed; do not silently relocate the seam")
 s=s.replace(needle,needle+"\n"+extra)
# Reset per pulse so a stale/early-return field cannot leave the observation live.
p="    void pulse(long now){\n        checkOwner();"
if s.count(p)!=1:raise SystemExit("Owner pulse changed")
s=s.replace(p,p+"\n        labWitnessGrant=0;")
Path(sys.argv[2]).write_text(s)
PY
java -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -d "$out" \
  ../../shared/src/main/java/com/gba2apk/coop/CoopProfile.java \
  "$player"/{DirectCoopConsent,DirectCoopNative,DirectCoopChat,DirectCoopKeyboardLease,CoopChatFraming}.java \
  "$out/DirectCoopOwner.java" ../../tests/chat-owner/{ChatOwnerTest,KeyboardOwnerTest}.java \
  OwnerGate.java OwnerSeamTest.java
java -XX:-UsePerfData -cp "$out" com.gitsnup.mgbaandroid.ChatOwnerTest
java -XX:-UsePerfData -cp "$out" com.gitsnup.mgbaandroid.OwnerSeamTest
