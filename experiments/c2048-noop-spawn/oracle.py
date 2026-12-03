#!/usr/bin/env python3
"""Read board and RNG from the pinned C release via mGBA 0.10.5."""
import ctypes as c
import struct
import sys
from pathlib import Path

if len(sys.argv) != 4:
    raise SystemExit("Usage: oracle.py trusted-mgba-libretro.so author.gba noop|neutral")
core = c.CDLL(str(Path(sys.argv[1]).resolve(strict=True)))
Env = c.CFUNCTYPE(c.c_bool, c.c_uint, c.c_void_p)
Video = c.CFUNCTYPE(None, c.c_void_p, c.c_uint, c.c_uint, c.c_size_t)
Audio = c.CFUNCTYPE(None, c.c_int16, c.c_int16)
Batch = c.CFUNCTYPE(c.c_size_t, c.c_void_p, c.c_size_t)
Poll = c.CFUNCTYPE(None)
Input = c.CFUNCTYPE(c.c_int16, c.c_uint, c.c_uint, c.c_uint, c.c_uint)
mask = 0
callbacks = {
    "environment": Env(lambda command, _: command == 10),
    "video_refresh": Video(lambda *_: None),
    "audio_sample": Audio(lambda *_: None),
    "audio_sample_batch": Batch(lambda _, count: count),
    "input_poll": Poll(lambda: None),
    "input_state": Input(lambda port,device,index,key: int(port==0 and device==1 and index==0 and (key==3 and mask==8 or key==4 and mask==64 or key==5 and mask==128 or key==6 and mask==32 or key==7 and mask==16))),
}
for name, callback in callbacks.items():
    setter = getattr(core, "retro_set_" + name)
    setter.argtypes = [type(callback)]
    setter(callback)

class Game(c.Structure):
    _fields_ = [("path", c.c_char_p), ("data", c.c_void_p), ("size", c.c_size_t), ("meta", c.c_char_p)]

rom = Path(sys.argv[2]).read_bytes()
blob = c.create_string_buffer(rom)
game = Game(b"author-c-2048.gba", c.addressof(blob), len(rom), None)
core.retro_load_game.argtypes = [c.POINTER(Game)]
core.retro_load_game.restype = c.c_bool
core.retro_serialize_size.restype = c.c_size_t
core.retro_serialize.argtypes = [c.c_void_p, c.c_size_t]
core.retro_serialize.restype = c.c_bool
def state():
    size=core.retro_serialize_size()
    assert 0x19080<=size<=32*1024*1024
    s=c.create_string_buffer(size)
    assert core.retro_serialize(s,size)
    return s.raw

def board(s):
    return struct.unpack_from('<16I',s,0x19040)

core.retro_init()
assert core.retro_load_game(c.byref(game))

try:
    for i in range(249):
        mask={40:8,80:32,110:64,145:64,197:32,223:32}.get(i,0)
        if i==171 and sys.argv[3]=='noop':
            mask=64
        core.retro_run()
        if i+1 not in [145,171,197,223,249]: continue
        st=state()
        seed=struct.unpack_from('<I',st,0x19030)[0]
        print(i+1, f'{seed:08x}', *board(st))
finally:
    core.retro_unload_game()
    core.retro_deinit()
