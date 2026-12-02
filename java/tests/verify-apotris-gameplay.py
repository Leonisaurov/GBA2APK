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

def verify(root, variant="placement"):
    # Typical RGB expansion may differ between renderers, so compare RGB555.
    # The mGBA image phase for this segment is six completed frames later.
    timer_start=40*3
    timer_end=72*3
    start,end,key_frames=(799,900,(807,820,840,870,896)) if variant=="hold" else (718,800,(746,750,784))
    evidence={}
    for mode in ("active","neutral"):
        if f"GBA2APK_DETACHED_COMPLETE frames={end}" not in (root/f"{mode}.log").read_text():
            raise ValueError(f"Incomplete detached run: {mode}")
        for f in range(start,end+1):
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
        print(f"{mode}: {end-start+1}/{end-start+1} RGB555 frames match outside timer")
    if variant=="hold":
        verify_hold(evidence)
        return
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

def crop(p, x0,y0,x1,y1):
    return b"".join(p[(y*240+x0)*3:(y*240+x1)*3] for y in range(y0,y1))

def verify_hold(evidence):
    def hold(mode,frame):
        return crop(evidence[mode,frame],40,71,71,101)
    def preview(frame):
        return crop(evidence["active",frame],174,12,206,105)
    def red(p):
        return sum(r-g>10 and r-b>9 and g<15 for r,g,b in zip(p[::3],p[1::3],p[2::3]))
    def require(ok, reason):
        if not ok:
            raise ValueError(f"Hold: {reason}")

    empty=hold("neutral",807)
    require(evidence["active",807]==evidence["neutral",807],"F807 must share the starting board")
    require(all(hold("neutral",f)==empty for f in (820,840,870,896)),"control slot must stay empty")
    first,repeat,ready,exchange=(hold("active",f) for f in (820,840,870,896))
    require(first!=empty and red(first)==0 and preview(807)!=preview(820),
            "F820: holding into an empty slot must take the next piece")
    require(first==repeat and preview(820)==preview(840),
            "F840: repeating Hold before placement must not consume another piece")
    # A placed piece unlocks the stored Z (which is red when eligible).
    require(red(ready)>0 and preview(840)!=preview(870),
            "F870: placement must unlock Hold")
    red_new=[(3,1),(4,1),(4,2),(5,2)]
    top_red=lambda f:[(x,y) for x,y in cells(evidence["active",f],"R") if y<4]
    require(exchange!=first and exchange!=empty and red(exchange)==0
            and preview(870)==preview(896) and not top_red(870) and top_red(896)==red_new,
            "F896: swapping with stored Z must restore the Z without advancing the queue")
    print("F820/F840/F870/F896: hold, ineligible repeat, placement re-enable and exchange verified")

if __name__ == "__main__":
    if len(sys.argv) not in (2,3) or (len(sys.argv)==3 and sys.argv[2] not in ("placement","hold")):
        raise SystemExit("Usage: verify-apotris-gameplay.py DIRECTORY [placement|hold]")
    verify(Path(sys.argv[1]),sys.argv[2] if len(sys.argv)==3 else "placement")
