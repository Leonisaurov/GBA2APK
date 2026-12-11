#!/usr/bin/env python3
"""Invitation expiry in a non-debug Player on two disposable paired AVDs."""
import importlib.util
import os
from pathlib import Path
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

spec=importlib.util.spec_from_file_location("generated",Path(__file__).with_name("sdk-link-classic-generated.py"))
gen=importlib.util.module_from_spec(spec)
spec.loader.exec_module(gen)
lab,dual=gen.lab,gen.dual
RELAY="app.gbamaker.classicclipboardlab"

def relay_open(d):
    d.run("shell","am","start","-W","-n",RELAY+"/.RelayActivity","--es","disposable","true",seconds=18)
    relay_state(d,"CLIPBOARD_RELAY_READY")


def relay_state(d,label):
    lab.wait("Clipboard relay did not attest its fixed stage",
        lambda:lab.find_node(d.dump(),RELAY,label),14)
    print(label,flush=True)


def relay_button(d,label):
    gen.tap(d,RELAY,label,"Clipboard relay control missing")


def relay_close(d):
    relay_button(d,"Volver al Player")


def dialog(d,app,action):
    out=d.run("shell","am","instrument","-w","-e","player",app,"-e","command",action,
              RELAY+"/.DialogAction",seconds=125 if action=="expiry" else 18)
    if not out or b"clipboard_dialog_status=CLIPBOARD_DIALOG_CLICKED" not in out:
        raise lab.Fail("Normal Player protected dialog action unavailable: "+action)
    print("Normal Player clipboard dialog action: "+action,flush=True)


def fixture_phase(d,phase):
    def check():
        sample=d.color(lab.png.fixture)
        return sample[:2] if sample is not None and sample[2]==phase else None
    value=lab.wait("Normal Player did not render "+phase,check,35)
    print("Observed normal Player "+phase,flush=True)
    return value


def deadline_window(began,copied,observed):
    return 70 <= observed-copied and observed-began <= 125

def main():
    if os.getenv("RUNNER_ENVIRONMENT")!="github-hosted" or os.getenv("MAKER_BT_CLASSIC_DISPOSABLE")!="1":
        raise lab.Fail("Refusing outside the exact disposable AVD gate")
    adb=sys.argv[1]
    first,relay,work=map(Path,sys.argv[2:])
    devices,apps,comps=[],[],[]
    for role,serial in enumerate(("emulator-5558","emulator-5560")):
        home=work/str(role);home.mkdir()
        d=lab.Device(adb,serial,home)
        comp=(first/f"role{role}/component.txt").read_text().strip()
        if re.fullmatch(r"app\.gbamaker\.game\.g[0-9a-f]{16}/com\.gitsnup\.mgbaandroid\.DirectActivity",comp) is None:
            raise lab.Fail("Unexpected game package")
        d.run("install","-t","--no-streaming",str(relay),seconds=60)
        d.run("install","--no-streaming",str(first/f"role{role}/link-role{role}-qa.apk"),seconds=70)
        devices.append(d);apps.append(comp.split("/")[0]);comps.append(comp)
    if apps[0]==apps[1]:raise lab.Fail("Expected distinct generated roles")
    errors=[dual.capture_error_events(d,app) for d,app in zip(devices,apps)]
    with ThreadPoolExecutor(max_workers=2) as pool:
        def boot(d):
            i=devices.index(d)
            d.run("shell","am","start","-W","-n",comps[i],seconds=22)
            dual.prepare_game_focus(d,apps[i],i,errors[i])
            fixture_phase(d,"blue")
            gen.player_menu(d,apps[i]);gen.allow_nearby(d,apps[i])
        dual.wait_both(pool,devices,boot)
        h,g=devices;ha,ga=apps
        # The guest remains idle; no fake negotiation or timer override.
        import time
        began=time.monotonic()
        gen.role_menu(h,ha,True)
        dialog(h,ha,"copy")
        copied=time.monotonic()
        dialog(h,ha,"expiry")
        observed=time.monotonic()
        if not deadline_window(began,copied,observed):
            raise lab.Fail("Unexpected invitation deadline window")
        relay_open(h)
        relay_button(h,"Verificar copia retirada")
        relay_state(h,"CLIPBOARD_OWNED_INVITE_REMOVED")
        relay_close(h)
        gen.role_menu(h,ha,True)
        dialog(h,ha,"copy")
        dialog(h,ha,"cancel")
        print("PASS normal Player Bluetooth invitation expired, removed its clipboard copy and allowed a fresh invite",flush=True)



def selftest():
    assert deadline_window(0,6,90)
    assert not deadline_window(0,5,74)
    assert not deadline_window(0,6,126)
    print("PASS invitation wait bounds and timeout control")


if __name__=="__main__":
    if sys.argv[1:]==["--self-test"]:
        selftest();sys.exit(0)
    try:
        main()
    except lab.Fail as failure:
        detail=str(failure)
        trusted={"Normal Player protected dialog action unavailable: "+v for v in ("copy","cancel","expiry")}
        trusted|={"Normal Player did not render blue","Clipboard relay did not attest its fixed stage",
                  "Unexpected invitation deadline window"}
        sys.exit("INCONCLUSIVE normal Player: "+(detail if detail in trusted else "see preceding fixed stage"))
    except (subprocess.SubprocessError,OSError,ValueError):
        sys.exit("INCONCLUSIVE normal Player: ADB/host operation failed")
