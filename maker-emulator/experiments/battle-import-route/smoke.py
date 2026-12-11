#!/usr/bin/env python3
"""Disposable AVD only. Exercise Maker's real picker/export/install with authored mock Player."""
import argparse
import hashlib
import importlib.util
from pathlib import Path
import re
import secrets
import subprocess
import tempfile
import time
import io
import zipfile

ROOT=Path(__file__).resolve().parents[2]
CAP="assets/private-battle.cap"
HELPER="app.gbamaker.lab.battledownloads"
INSTRUMENT=HELPER+"/"+HELPER+".StageDownloads"
AUTHORED=("BattleLabCart.gba","BattleLabDenied.bps","BattleLabSigned.bps")
INST={"com.android.packageinstaller","com.google.android.packageinstaller","com.android.permissioncontroller"}

def module(name,path):
    spec=importlib.util.spec_from_file_location(name,path)
    mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
    return mod

def mutate_player(valid,out):
    with zipfile.ZipFile(valid) as src,zipfile.ZipFile(out,"w") as dst:
        names=src.namelist()
        if len(names)!=len(set(names)) or names.count(CAP)!=1:
            raise AssertionError("missing exact fixture capability slot")
        for ent in src.infolist():
            if ent.filename.upper().startswith("META-INF/"):continue
            data=src.read(ent)
            if ent.filename==CAP:
                data=data[:-1]+bytes([data[-1]^1])
            dst.writestr(ent,data)

def check_export(path,inputs,native=None):
    with zipfile.ZipFile(path) as z:
        names=z.namelist()
        assert names.count(CAP)==names.count("assets/game.gba")==1
        assert "assets/coop-profile.v1" not in names
        libs=[n for n in names if n.startswith("lib/")]
        if native is None:
            assert not libs and "assets/lab-native-mode" not in names
        else:
            assert libs==["lib/x86_64/libmain.so"] and z.read(libs[0])==native
            assert z.read("assets/lab-native-mode")==b"\1"
        assert z.read(CAP)==(inputs/"expected.profile").read_bytes()
        assert hashlib.sha256(z.read("assets/game.gba")).hexdigest()==(inputs/"expected.sha256").read_text().strip()

def signer_verify(signer,apk):
    output=subprocess.check_output([signer,"verify","--verbose","--print-certs",str(apk)],text=True)
    assert "Verified using v2 scheme (APK Signature Scheme v2): true" in output
    ids=re.findall(r"(?m)^Signer #\d+ certificate SHA-256 digest: ([a-fA-F0-9]{64})$",output)
    assert len(ids)==1
    return ids[0].lower()

def check_staging(w):
    # Verify that only bytes from the authored fixture generator may cross adb.
    authored=module("battle_fixture_custody",Path(__file__).with_name("fixtures.py"))
    inputs=w/"inputs"
    base,target=authored.roms(7)
    assert (inputs/"BattleLabCart.gba").read_bytes()==base
    assert (inputs/"expected.sha256").read_text().strip()==authored.sha(target).hex()
    prefix,commands=authored.patch_sections(base,target)
    for suffix in ("Signed","Denied"):
        b=(inputs/("BattleLab"+suffix+".bps")).read_bytes()
        assert len(b) < len(prefix)+len(commands)+265
        start=b.index(b"GBT2",len(prefix))
        end=len(b)-len(commands)-4
        assert start<end and b==authored.bps(prefix,commands,b[start:end])
    with zipfile.ZipFile(w/"maker.apk") as maker:
        templates=[n for n in maker.namelist() if n.endswith(".apk")]
        assert templates==["assets/battle-import-lab/player.apk"]
        tpl=maker.read(templates[0]); policy=maker.read("assets/battle-import-lab/v1.policy")
        assert len(policy)==221 and policy[-32:]==hashlib.sha256(tpl).digest()
        with zipfile.ZipFile(io.BytesIO(tpl)) as player:
            names=[n for n in player.namelist() if n.startswith(("assets/","lib/"))]
            native=w/"stock-libmain.so"
            if native.is_file():
                assert sorted(names)==sorted(["assets/lab-runtime.spki","assets/lab-native-mode","lib/x86_64/libmain.so"])
                assert player.read("lib/x86_64/libmain.so")==native.read_bytes()
                assert player.read("assets/lab-native-mode")==b"\1"
            else:
                assert names==["assets/lab-runtime.spki"]
            assert b"FixturePlayer;" in player.read("classes.dex")

def expected_media(inputs):
    return [(name,str((inputs/name).stat().st_size),hashlib.sha256((inputs/name).read_bytes()).hexdigest())
            for name in AUTHORED]

def media_witness(text,expected):
    rows=re.findall(r"(?m)^(?:INSTRUMENTATION_RESULT: stream=)?MAKER_AUTHORED_DOWNLOAD_OK ([a-zA-Z.]+) (\d+) ([a-f0-9]{64})\r?$",text)
    results=re.findall(r"(?m)^INSTRUMENTATION_CODE: (-?\d+)\r?$",text)
    return rows==expected and results==["-1"] and "MAKER_AUTHORED_DOWNLOAD_FAILED" not in text

def stage_media(d,w,tools,mode):
    assert mode in ("write","verify")
    helper=w/"downloads-helper.apk"; inputs=w/"inputs"
    expected=expected_media(inputs)
    if mode=="write":
        assert not d.run("shell","pm","list","packages",HELPER)
        subprocess.run([str(tools/"apksigner"),"verify",str(helper)],check=True)
        permissions=subprocess.check_output([str(tools/"aapt2"),"dump","permissions",str(helper)],text=True)
        assert "uses-permission:" not in permissions
        with zipfile.ZipFile(helper) as z:
            assert sorted(n for n in z.namelist() if n.startswith(("assets/","lib/")))==sorted("assets/"+name for name in AUTHORED)
            for name,_,sha in expected:
                assert hashlib.sha256(z.read("assets/"+name)).hexdigest()==sha
        assert "Success" in d.run("install","--no-streaming",str(helper),timeout=90)
    outcome=d.run("shell","am","instrument","-w","-r","-e","mode",mode,INSTRUMENT,timeout=55)
    assert media_witness(outcome,expected),"MediaStore did not read back all three exact authored fixtures"
    print("PASS MediaStore Downloads: three fixed fixtures, exact size/hash ("+mode+")",flush=True)

PLAYER_ACTIVITY="app.gbamaker.maker.FixturePlayer"

def component_kind(raw,expected):
    x=raw.strip().split("/")
    if len(x)!=2:return None
    return x[0]+"/"+(x[0]+x[1] if x[1].startswith(".") else x[1])==expected

def player_start_state(text,component):
    if re.search(r"(?im)^\s*(error(?: type)?[ :]|exception|securityexception)",text):
        return "am-error"
    statuses=re.findall(r"(?m)^Status: ([^\r\n]+)",text)
    acts=re.findall(r"(?m)^Activity: ([^\s]+)",text)
    if statuses!=["ok"]:return "am-unconfirmed"
    return "am-ok" if len(acts)==1 and component_kind(acts[0],component) else "am-other-activity"

def verifier_events(raw,nonce):
    values=re.findall(r"(?m)^.*?\bMakerBattleFixture:\s+LAB "+re.escape(nonce)+
                      r" (CREATE|FOCUS|VERIFY_ACCEPT|VERIFY_REJECT|NATIVE_[A-Z]+)\s*$",raw)
    decisions=[v for v in values if v.startswith("VERIFY_")]
    valid=len(decisions)==1 and values.count("CREATE")==1 and values.index("CREATE")<values.index(decisions[0])
    return set(values),decisions[0] if valid else "VERIFY_UNCONFIRMED"

def resumed_is(snapshot,component):
    def tokens(key):
        return re.findall(r"(?m)^\s*(?:"+key+r")\s*ActivityRecord\{[^\n]*?\bu0\s+(\S+)",snapshot)
    matches=tokens(r"topResumedActivity\s*=") or tokens(r"mResumedActivity\s*[:=]")
    return bool(matches) and all(component_kind(m,component) is True for m in matches)

def returned_to_maker(d,maker):
    expected=maker+"/"+maker+".MakerActivity"
    end=time.monotonic()+40
    while time.monotonic()<end:
        try:
            if resumed_is(d.run("shell","dumpsys","activity","activities",timeout=8),expected):return
        except (subprocess.CalledProcessError,subprocess.TimeoutExpired):
            pass
        time.sleep(.25)
    raise AssertionError("PackageManager installed fixture, but Maker did not resume after installer")

def native_events_ok(events,accepted,wants_native):
    native={e for e in events if e.startswith("NATIVE_")}
    if not wants_native:return not native
    if not accepted:return native=={"NATIVE_BLOCKED"}
    return native=={"NATIVE_LOAD","NATIVE_OPEN","NATIVE_FRAME","NATIVE_CLOSED"}

def launch_verifier(d,player,accepted,wants_native=False):
    component=player+"/"+PLAYER_ACTIVITY
    resolved=d.run("shell","cmd","package","resolve-activity","--brief","-n",component,timeout=12)
    if sum(component_kind(line,component) is True for line in resolved.splitlines())!=1:
        raise AssertionError("fixture activity absent in installed package")
    nonce=secrets.token_hex(12)
    # Wait until the app's fresh launch; avoid accepting an existing activity
    # or the installer left on top following the PackageManager handoff.
    start=d.run("shell","am","start","-W","-S","-n",component,"--es","fixture_run_id",nonce,timeout=50)
    state=player_start_state(start,component)
    if state!="am-ok":raise AssertionError("fixture launch: "+state)
    print("PASS Android start resolved exact fixture activity",flush=True)
    want="VERIFY_ACCEPT" if accepted else "VERIFY_REJECT"
    target="Perfil sintético admitido" if accepted else "Perfil sintético rechazado"
    events=set(); verdict="VERIFY_UNCONFIRMED"; visible=False
    import xml.etree.ElementTree as ET
    end=time.monotonic()+45
    while time.monotonic()<end:
        try:
            logs=d.run("shell","logcat","-d","-s","MakerBattleFixture:I","*:S",timeout=5)
            events,verdict=verifier_events(logs,nonce)
            if verdict not in ("VERIFY_UNCONFIRMED",want):
                break
            if verdict==want and "FOCUS" in events:
                visible=any(d.exact(target,player)(n) and n.get("bounds","[0,0][0,0]")!="[0,0][0,0]"
                            for n in d.dump())
                if visible:break
        except (subprocess.CalledProcessError,subprocess.TimeoutExpired,ET.ParseError):
            pass
        time.sleep(.3)
    stage="CREATE" in events; focus="FOCUS" in events
    native=",".join(sorted(x for x in events if x.startswith("NATIVE_"))) or "none"
    print("Fixture Android nonce witness: create=%s focus=%s result=%s ui-visible=%s native=%s" %
          (stage,focus,verdict,visible,native),flush=True)
    if verdict!=want or not focus or not visible or not native_events_ok(events,accepted,wants_native):
        raise AssertionError("fixture evidence incomplete; signature, startup, and UI are separate")
    if wants_native:
        print("PASS stock x86_64 JNI startup: two authored frames and close" if accepted else
              "PASS corrupted capability blocked before stock JNI load",flush=True)

def run(args):
    if not args.disposable_avd or not re.fullmatch(r"emulator-\d+",args.serial):
        raise ValueError("explicit disposable local AVD required")
    retail=module("battle_retail_helpers",ROOT/"scripts/smoke-maker-retail-cover-kvm.py")
    sdk=args.sdk; w=args.staging
    tools=sdk/"build-tools/35.0.0"; signer=str(tools/"apksigner")
    maker=w/"maker.apk"; inputs=w/"inputs"
    check_staging(w)
    native=None
    if args.native_stock_maker:
        payload=module("battle_native_payload",Path(__file__).with_name("native-startup")/"payload.py")
        native=payload.extract(args.native_stock_maker)
        assert native==(w/"stock-libmain.so").read_bytes()
    else:
        assert not (w/"stock-libmain.so").exists()
    subject=signer_verify(signer,maker)
    d=retail.Device(str(sdk/"platform-tools/adb"),args.serial)
    assert d.run("shell","getprop","ro.kernel.qemu")=="1"
    assert d.run("shell","getprop","ro.build.version.sdk")=="35"
    assert d.run("shell","getprop","sys.boot_completed")=="1"
    assert not d.run("shell","pm","list","packages",retail.MAKER)
    expected=(inputs/"expected.sha256").read_text().strip()
    assert re.fullmatch("[0-9a-f]{64}",expected)
    player="app.gbamaker.game.g"+expected[:16]
    assert not d.run("shell","pm","list","packages",player)
    d.run("shell","svc","wifi","disable");d.run("shell","svc","data","disable")
    d.run("shell","wm","size","400x720");d.run("shell","wm","density","160")
    rom,denied,valid=AUTHORED
    stage_media(d,w,tools,"write")
    d.run("install","--no-streaming",str(maker),timeout=90)
    def select(patch):
        d.open_maker()
        d.tap("Elegir ROM + parche BPS/UPS")
        d.click(d.downloads(fixture_name=rom))
        d.click(d.downloads(fixture_name=patch))
    select(denied)
    d.finds(lambda n:n.get("package")==retail.MAKER and
            "no coincide con esta ROM o no tiene una firma válida" in n.get("text",""),
            scroll=True,label="tagged BPS rejection")
    assert not d.run("shell","pm","list","packages",player)
    print("PASS actual SAF picker: damaged outer signature denied",flush=True)
    d.run("shell","am","force-stop",retail.MAKER)
    select(valid)
    d.see("Personalizar juego")
    d.tap("Crear APK")
    with tempfile.TemporaryDirectory(prefix="battle-ui.",dir=w) as temp:
        path=Path(temp); exported=path/"android-keystore.apk"
        d.exported(exported)
        check_export(exported,inputs,native)
        # Production build() uses AndroidKeyStore; prove the device export,
        # generated on this path, has v2 signing and differs from the bootstrap signature.
        assert signer_verify(signer,exported)!=subject
        print("PASS AndroidKeyStore export: exact synthetic cart/cap, verified v2, independent signer",flush=True)
        # Permit the app-op only on this fresh disposable AVD; still tap the
        # public Maker Install button and real Android installer confirmation.
        d.run("shell","appops","set",retail.MAKER,"REQUEST_INSTALL_PACKAGES","allow")
        d.tap("Instalar",scroll=True,seconds=40)
        d.click(d.finds(lambda n:n.get("package") in INST and n.get("enabled")=="true" and
                        n.get("text","").casefold() in ("install","instalar"),
                        seconds=40,label="Android-owned install confirmation"))
        until=time.monotonic()+45
        while time.monotonic()<until:
            try:
                if d.run("shell","pm","path",player,timeout=8).startswith("package:"):break
            except (subprocess.CalledProcessError,subprocess.TimeoutExpired):
                pass
            time.sleep(.5)
        else:raise AssertionError("installer never installed generated Player")
        # PackageManager visibility precedes completion of ACTION_INSTALL_PACKAGE.
        returned_to_maker(d,retail.MAKER)
        launch_verifier(d,player,True,native is not None)
        print("PASS Maker provider installation and Android synthetic Player admission",flush=True)
        # Independently exercise runtime bad-cap rejection; it cannot be made
        # by the real Maker, which correctly refuses malformed capabilities.
        patched=path/"corrupted.zip";aligned=path/"corrupted-aligned.apk";neg=path/"corrupted.apk"
        mutate_player(exported,patched)
        subprocess.run([str(tools/"zipalign"),"-f","-P","16","4",str(patched),str(aligned)],check=True)
        subprocess.run([signer,"sign","--ks",str(w/"test-signer.p12"),"--ks-key-alias","lab",
                        "--ks-pass","pass:synthetic-lab-only","--v1-signing-enabled","false",
                        "--out",str(neg),str(aligned)],check=True)
        assert signer_verify(signer,neg)==subject
        d.run("uninstall",player)
        d.run("install","--no-streaming",str(neg),timeout=90)
        launch_verifier(d,player,False,native is not None)
        print("PASS synthetic Player rejects corrupted capability even with valid APK signature; no ROM execution/Link",flush=True)
        stage_media(d,w,tools,"verify")

def self_test():
    fixture="app.gbamaker.game.g0/"+PLAYER_ACTIVITY
    good="Starting: Intent {}\nStatus: ok\nActivity: "+fixture
    assert player_start_state(good,fixture)=="am-ok"
    assert player_start_state("Error type 3\nError: Activity class missing",fixture)=="am-error"
    assert player_start_state(good.replace("FixturePlayer","Other"),fixture)=="am-other-activity"
    assert player_start_state("Starting: Intent {}",fixture)=="am-unconfirmed"
    maker="app.gbamaker.maker/app.gbamaker.maker.MakerActivity"
    assert native_events_ok({"NATIVE_LOAD","NATIVE_OPEN","NATIVE_FRAME","NATIVE_CLOSED"},True,True)
    assert not native_events_ok({"NATIVE_LOAD","NATIVE_FRAME"},True,True)
    assert native_events_ok({"NATIVE_BLOCKED"},False,True)
    assert not native_events_ok({"NATIVE_BLOCKED","NATIVE_LOAD"},False,True)
    assert not native_events_ok({"NATIVE_FRAME"},True,False)
    assert resumed_is("topResumedActivity=ActivityRecord{a u0 app.gbamaker.maker/.MakerActivity t3}",maker)
    assert not resumed_is("topResumedActivity=ActivityRecord{a u0 com.android.packageinstaller/.Install t3}",maker)
    assert not resumed_is("mResumedActivity: null",maker)
    nonce="a"*24
    line=lambda phase: "MakerBattleFixture: LAB "+nonce+" "+phase+"\n"
    assert verifier_events(line("CREATE")+line("FOCUS")+line("VERIFY_ACCEPT"),nonce)==({"CREATE","FOCUS","VERIFY_ACCEPT"},"VERIFY_ACCEPT")
    assert verifier_events(line("VERIFY_ACCEPT")+line("CREATE"),nonce)[1]=="VERIFY_UNCONFIRMED"
    assert verifier_events(line("CREATE")+line("VERIFY_ACCEPT")+line("VERIFY_REJECT"),nonce)[1]=="VERIFY_UNCONFIRMED"
    assert verifier_events(line("CREATE")+line("VERIFY_ACCEPT"),"b"*24)[1]=="VERIFY_UNCONFIRMED"

    test_rows=[(name,str(i+16),"a"*64) for i,name in enumerate(AUTHORED)]
    raw="INSTRUMENTATION_RESULT: stream="+''.join("MAKER_AUTHORED_DOWNLOAD_OK "+" ".join(row)+"\n" for row in test_rows)
    marker="INSTRUMENTATION_CODE: -1"
    assert media_witness(raw+marker,test_rows)
    assert not media_witness(raw+marker.replace("-1","0"),test_rows)
    assert not media_witness(raw.replace(" 16 "," 15 ")+marker,test_rows)
    assert not media_witness(raw.replace("a"*64,"b"*64,1)+marker,test_rows)
    assert not media_witness(raw+raw+marker,test_rows)
    assert not media_witness(raw+marker+"\nMAKER_AUTHORED_DOWNLOAD_FAILED IOException",test_rows)
    with tempfile.TemporaryDirectory() as raw:
        p=Path(raw);valid=p/"valid.zip";bad=p/"bad.zip"
        with zipfile.ZipFile(valid,"w") as z:
            z.writestr(CAP,b"fixture")
            z.writestr("assets/game.gba",b"invented")
            z.writestr("META-INF/LAB.SF",b"old")
        mutate_player(valid,bad)
        with zipfile.ZipFile(bad) as z:
            assert z.read(CAP)==b"fixturd" and z.read("assets/game.gba")==b"invented"
            assert "META-INF/LAB.SF" not in z.namelist()
    print("PASS synthetic bad-cap mutation confines change to the intended asset; no adb")

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--self-test",action="store_true")
    p.add_argument("--disposable-avd",action="store_true")
    p.add_argument("--serial",default="")
    p.add_argument("--staging",type=Path)
    p.add_argument("--sdk",type=Path)
    p.add_argument("--native-stock-maker",type=Path)
    args=p.parse_args()
    if args.self_test:self_test()
    elif not args.staging or not args.sdk:p.error("--staging and --sdk are required")
    else:run(args)
