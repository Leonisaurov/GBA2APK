#!/usr/bin/env python3
"""Parse only exact disposable AVD entries from one verbose netsim snapshot."""
import re
import sys
from pathlib import Path

ROLES={"host":("classic-host","emulator-5558"),"guest":("classic-guest","emulator-5560")}
RADIO=re.compile(r"^[ \t]+classic:[ \t]*(up|down|on|off)(?=\s|\||$)",re.I)
HEADER=re.compile(r"^(\S+)[ \t]+position:[ \t]+[-\d.]+,[ \t]+[-\d.]+,[ \t]+[-\d.]+[ \t]*$")


def scene(text):
    if len(text)>200_000:
        raise ValueError("Oversize netsim listing")
    entries={}
    current=None
    for line in text.splitlines():
        match=HEADER.fullmatch(line)
        if match:
            current=match[1]
            entries.setdefault(current,[]).append([])
        elif line and not line[0].isspace():
            current=None
        elif current is not None:
            radio=RADIO.match(line)
            if radio:entries[current][-1].append(radio[1].lower())
    result={}
    for role,names in ROLES.items():
        hits=[listing for name in names for listing in entries.get(name,[])]
        if len(hits)!=1:raise ValueError(role+": expected exactly one device in this scene")
        if len(hits[0])!=1:raise ValueError(role+": Classic radio absent or ambiguous")
        result[role]=hits[0][0]
    return result


def sdk_version(metadata):
    revision=[line.split("=",1)[1] for line in metadata.splitlines() if line.startswith("Pkg.Revision=")]
    if len(revision)!=1 or not re.fullmatch(r"[0-9]{1,5}(?:\.[0-9]{1,5}){2,3}", revision[0]):
        raise ValueError("unknown emulator SDK revision")
    if tuple(map(int,revision[0].split(".")[:2]))<(36,5):
        raise ValueError("emulator SDK is older than the documented 36.5 baseline")
    return revision[0]

def self_test():
    host="classic-host      position: 0.00, 0.00, 0.00\n  ble:      up   | rx_count: 2 | tx_count: 1\n  classic:  up   | rx_count: 0 | tx_count: 0\n"
    guest="emulator-5560     position: 0.00, 0.00, 0.00\n  classic:  down | rx_count: 0 | tx_count: 0\n"
    assert scene("List of attached devices:\n"+host+guest)=={"host":"up","guest":"down"}
    for bad in (host,guest,host+host+guest,host+guest.replace("classic:","ble:"),
                host+guest.replace("emulator-5560","other-emulator-5560"),
                host+guest.replace("down","unknown"),
                host+guest.replace("classic:  down","classic: down\n  classic: up"),
                host+guest.replace("emulator-5560","classic-host")):
        try:scene(bad)
        except ValueError:pass
        else:raise AssertionError("False-positive scene")
    assert sdk_version("Pkg.Desc=Android Emulator\r\nPkg.Revision=37.4.3\r\n")=="37.4.3"
    assert sdk_version("Pkg.Revision=36.5.0.0")=="36.5.0.0"
    for invalid in ("Pkg.Revision=36.4.12","Pkg.Revision=37.4","Pkg.Revision=37.4.3-preview",
                    "Pkg.Revision=37.4.3\nPkg.Revision=37.4.4","Pkg.Desc=Android Emulator"):
        try:sdk_version(invalid)
        except ValueError:pass
        else:raise AssertionError("Invalid emulator metadata was accepted")
    print("PASS one-scene names, Classic capability, and SDK revision gate controls (host only)")


def main():
    if sys.argv[1:]==["--self-test"]:
        self_test();return
    if len(sys.argv)==3 and sys.argv[1]=="--sdk-version":
        try:
            with Path(sys.argv[2]).open(encoding="utf-8") as metadata:
                value=metadata.read(8193)
            if len(value)>8192:raise ValueError("oversize SDK package metadata")
            print(sdk_version(value));return
        except (OSError,ValueError):
            print("INCONCLUSIVE: cannot verify Android Emulator SDK 36.5+ metadata",file=sys.stderr)
            sys.exit(2)
    try:result=scene(sys.stdin.read(200001))
    except ValueError as error:
        print("INCONCLUSIVE netsim topology: "+str(error),file=sys.stderr);sys.exit(2)
    print("PASS single netsim snapshot: host Classic="+result["host"]+", guest Classic="+result["guest"])


if __name__=="__main__":main()
