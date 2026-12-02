#!/usr/bin/env python3
"""Opt-in Apotris gameplay comparator. No captures, ROM data, or hashes required."""
from pathlib import Path
import sys

HEADER = b"P6\n240 160\n255\n"

def rgb(path):
    p = path.read_bytes()
    if not p.startswith(HEADER) or len(p) != len(HEADER) + 240*160*3:
        raise ValueError(f"Invalid PPM: {path}")
    return p[len(HEADER):].translate(bytes(i >> 3 for i in range(256)))

def cells(pixels, color):
    hits=[]
    for y in range(20):
        for x in range(10):
            at=((4+8*y)*240+84+8*x)*3
            r,g,b=pixels[at:at+3]
            flags={"G":g-r>8 and g-b>8, "B":b-g>8 and g-r>5,
                   "R":r-g>10 and r-b>9 and g<15}
            if flags[color]:
                hits.append((x,y))
    return hits

def verify(root):
    # Typical RGB expansion may differ between renderers, so compare RGB555.
    # The mGBA image phase for this segment is six completed frames later.
    timer_start=40*3
    timer_end=72*3
    key_frames=(746,750,784)
    evidence={}
    for mode in ("active","neutral"):
        if "GBA2APK_DETACHED_COMPLETE frames=800" not in (root/f"{mode}.log").read_text():
            raise ValueError(f"Incomplete detached run: {mode}")
        for f in range(718,801):
            actual=rgb(root/mode/f"frame-{f:04}.ppm")
            expect=rgb(root/f"ref-{mode}"/f"frame-{f+6:04}.ppm")
            for y in range(160):
                a,z=y*720,(y+1)*720
                if 8<=y<16:
                    same=(actual[a:a+timer_start]==expect[a:a+timer_start]
                          and actual[a+timer_end:z]==expect[a+timer_end:z])
                else:
                    same=actual[a:z]==expect[a:z]
                if not same:
                    raise ValueError(f"Difference outside timer: {mode}, F{f}, row {y}")
            if f in key_frames:
                evidence[mode,f]=actual
        print(f"{mode}: 83/83 RGB555 frames match outside timer")
    green=[(4,15),(5,15),(3,16),(4,16)]
    targets=[
        (746,green,[(3,0),(3,1),(4,1),(5,1)],[]),
        (750,green,[(4,0),(5,0),(4,1),(4,2)],[]),
        (784,green,[(4,12),(5,12),(4,13),(4,14)],[(3,0),(4,0),(4,1),(5,1)]),
    ]
    for frame,*expected in targets:
        actual=[cells(evidence['active',frame],color) for color in 'GBR']
        neutral=[cells(evidence['neutral',frame],color) for color in 'GBR']
        if actual!=expected or not neutral[0] or any(y>=4 for _,y in neutral[0]) or any(neutral[1:]):
            raise ValueError(f"Unexpected placement, rotation, or control board at F{frame}: {actual} / {neutral}")
        print(f"F{frame}: board placement/rotation/spawn verified")

if __name__ == "__main__":
    verify(Path(sys.argv[1]))
