#!/usr/bin/env python3
"""Independent libretro mGBA RGB555 oracle; requires a trusted locally installed core."""
import ctypes as c
import hashlib
from pathlib import Path
import struct
import sys

core, work = map(Path, sys.argv[1:])
if hashlib.sha256(core.read_bytes()).hexdigest() != "1ebfd9fe60ead75a5f949b617775a38febffd0cc13ac4f0eef14ab9cc1b6602f":
    raise SystemExit("expected independently pinned mGBA libretro core 0.10.5")
lib = c.CDLL(str(core.resolve()))
class Info(c.Structure):
    _fields_ = [('path', c.c_char_p), ('data', c.c_void_p), ('size', c.c_size_t), ('meta', c.c_char_p)]
lib.retro_load_game.argtypes = [c.POINTER(Info)]
lib.retro_load_game.restype = c.c_bool

def reference(path):
    fmt, view = 0, None
    def env(key, data):
        nonlocal fmt
        if key != 10:
            return False
        fmt = c.cast(data, c.POINTER(c.c_int))[0]
        return fmt in (0,1,2)
    def video(data,w,h,pitch):
        nonlocal view
        if data and (w,h)==(240,160):
            size = 4 if fmt==1 else 2
            rows = [c.string_at(data+y*pitch, w*size) for y in range(h)]
            vals = [v for row in rows for (v,) in struct.iter_unpack("=I" if size==4 else "=H", row)]
            def rgb555(v):
                if fmt==1:
                    return ((v>>19)&31)|((v>>6)&0x3e0)|((v<<7)&0x7c00)
                if fmt==2:
                    return ((v>>11)&31)|((v>>1)&0x3e0)|((v<<10)&0x7c00)
                return ((v>>10)&31)|(v&0x3e0)|((v<<10)&0x7c00)
            view=tuple(map(rgb555,vals))
    callbacks = {
        "environment": c.CFUNCTYPE(c.c_bool,c.c_uint,c.c_void_p)(env),
        "video_refresh": c.CFUNCTYPE(None,c.c_void_p,c.c_uint,c.c_uint,c.c_size_t)(video),
        "audio_sample": c.CFUNCTYPE(None,c.c_int16,c.c_int16)(lambda *_:None),
        "audio_sample_batch": c.CFUNCTYPE(c.c_size_t,c.c_void_p,c.c_size_t)(lambda _,n:n),
        "input_poll": c.CFUNCTYPE(None)(lambda:None),
        "input_state": c.CFUNCTYPE(c.c_int16,c.c_uint,c.c_uint,c.c_uint,c.c_uint)(lambda *_:0),
    }
    for n,f in callbacks.items():
        fun=getattr(lib,"retro_set_"+n);fun.argtypes=[type(f)];fun(f)
    binary=path.read_bytes(); blob=c.create_string_buffer(binary)
    info=Info(b"test.gba",c.addressof(blob),len(binary),None)
    lib.retro_init()
    try:
        if not lib.retro_load_game(c.byref(info)):
            raise ValueError("mGBA could not load the synthetic guest")
        try:
            for _ in range(4):lib.retro_run()
        finally:
            lib.retro_unload_game()
    finally:
        lib.retro_deinit()
    if view is None:raise ValueError("no mGBA output")
    return view

def java(path):
    magic,size,maxv,data=path.read_bytes().split(b"\n",3)
    if (magic,size,maxv,len(data))!=(b"P6",b"240 160",b"255",240*160*3):
        raise ValueError("invalid JVM PPM")
    return tuple((r>>3)|((g>>3)<<5)|((b>>3)<<10) for r,g,b in zip(data[::3],data[1::3],data[2::3]))

# Compare the model of screen-space phase to the independent full reference
# before asking for parity from translated execution.
cases=(("aligned",24,8,34),("unaligned",25,8,34),("wrap",-3,8,34),
       ("double",25,16,38),("normal",25,8,34),("stencil",25,8,37))
red=[]
for label, top, height, x in cases:
    def load(mode):
        f=work/(label+"-"+mode)
        a,b=reference(f.with_suffix(".gba")),java(f.with_suffix(".ppm"))
        assert a[0]==b[0]==8, "expected PC upper byte 0x08 in both engines"
        return a,b
    base,j0=load("off")
    assert base==j0, f"{label} off must match whole frame"
    on,j1=load("on")
    y0=max(0,top); y1=top+height
    col=lambda img: [img[240*y+x] for y in range(y0,y1)]
    if label=="stencil":
        assert col(base)==[16912,8]*4, "off must alternate revealed BG0 and backdrop"
        assert col(on)==[16912]*3+[8]*5, "mosaic must sample stencil transparency"
        for img in (base,j0,on,j1):
            assert all(img[y*240+x]==8 for y in range(24,34) for x in (31,34,35,40)), "clip/window precedence changed"
    else:
        assert len(set(col(base))-{8})>=5, "fixture must expose distinct texels"
    model=[]
    for y in range(160):
        sample=max(top,y-y%4) if y0<=y<y1 else y
        model.extend(base[240*sample:240*(sample+1)])
    assert on==tuple(model), f"{label}: mGBA disagreed with screen-phase model"
    mismatches=[(i%240,i//240) for i,(a,b) in enumerate(zip(on,j1)) if a!=b]
    print(f"{label} off: exact 38400; on: {len(mismatches)} differences")
    print(f"  x={x}, y={y0}..{y1-1}: reference {col(on)}; detached {col(j1)}")
    if mismatches:
        red.append((label,len(mismatches),mismatches[0],mismatches[-1]))
if red:
    raise SystemExit(f"RED OBJ vertical mosaic mismatch vs mGBA: {red}")
print("PASS static OBJ vertical mosaic phase, wrap, double-size, and ordinary control")
