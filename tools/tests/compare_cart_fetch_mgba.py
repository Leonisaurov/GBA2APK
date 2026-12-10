#!/usr/bin/env python3
"""Compare WAITCNT-dependent timer differences, not absolute cycles."""
import sys
from pathlib import Path
from compare_psg_mgba import native

d=Path(sys.argv[1])
core=Path(sys.argv[2]) if len(sys.argv)>2 else None
for mode in ("arm","thumb"):
    for wait in (0,20):
        b=d/f"{mode}-{wait}"
        obs=int(Path(str(b)+"-8.timer").read_text())-int(Path(str(b)+"-0.timer").read_text())
        expected=64*8*(2 if wait else 3)*(2 if mode=="arm" else 1)
        if obs!=expected:
            raise ValueError(f"{mode}/{wait}: Java {obs}, modelo {expected}")
        if core:
            values=[]
            for extra in (0,8):
                cycles,marker,region=native(core,Path(str(b)+f"-{extra}.gba"),capture_pixels=3)
                if marker!=0x51 or region!=8:
                    raise ValueError("mGBA no alcanzó la salida del reloj")
                values.append(cycles)
            ref=values[1]-values[0]
            if ref!=expected:
                raise ValueError(f"{mode}/{wait}: mGBA {ref}, modelo {expected}")
            print(f"PASS {mode} WAITCNT=0x{wait:x}: +{obs} Java, +{ref} mGBA")
        else:
            print(f"PASS {mode} WAITCNT=0x{wait:x}: +{obs} ciclos en Java")
