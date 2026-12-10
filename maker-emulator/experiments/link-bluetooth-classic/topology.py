#!/usr/bin/env python3
"""Parse only exact disposable AVD entries from one verbose netsim snapshot."""
import re
import sys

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
    print("PASS one-scene exact names, Classic capability and seven negative controls (host parser only)")


def main():
    if sys.argv[1:]==["--self-test"]:
        self_test();return
    try:result=scene(sys.stdin.read(200001))
    except ValueError as error:
        print("INCONCLUSIVE netsim topology: "+str(error),file=sys.stderr);sys.exit(2)
    print("PASS single netsim snapshot: host Classic="+result["host"]+", guest Classic="+result["guest"])


if __name__=="__main__":main()
