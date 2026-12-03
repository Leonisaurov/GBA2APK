#!/usr/bin/env python3
"""Read the guest witness and pinned mGBA 0.10.5 DMA state."""
import ctypes as c
import hashlib
import struct
import sys
from pathlib import Path

if len(sys.argv) not in (3,4) or (len(sys.argv)==4 and sys.argv[3]!="--width"):
    raise SystemExit("Usage: deadline-ref.py trusted-mgba-libretro.so holdout.gba")
assert hashlib.sha256(Path(sys.argv[1]).read_bytes()).hexdigest()=="1ebfd9fe60ead75a5f949b617775a38febffd0cc13ac4f0eef14ab9cc1b6602f"
core = c.CDLL(str(Path(sys.argv[1]).resolve(strict=True)))
class Info(c.Structure):
    _fields_ = [("name",c.c_char_p),("version",c.c_char_p),("valid",c.c_char_p),
                ("full_path",c.c_bool),("block_extract",c.c_bool)]
info=Info()
core.retro_get_system_info.argtypes = [c.POINTER(Info)]
core.retro_get_system_info(c.byref(info))
if (info.name,info.version)!=(b"mGBA",b"0.10.5"):
    raise SystemExit("This fixture requires mGBA libretro 0.10.5 for its known state layout")
Env = c.CFUNCTYPE(c.c_bool, c.c_uint, c.c_void_p)
Video = c.CFUNCTYPE(None, c.c_void_p, c.c_uint, c.c_uint, c.c_size_t)
Audio = c.CFUNCTYPE(None, c.c_int16, c.c_int16)
Batch = c.CFUNCTYPE(c.c_size_t, c.c_void_p, c.c_size_t)
Poll = c.CFUNCTYPE(None)
Input = c.CFUNCTYPE(c.c_int16, c.c_uint, c.c_uint, c.c_uint, c.c_uint)
press_start = False
peak = 0
def capture(ptr, count):
    global peak
    samples = c.cast(ptr, c.POINTER(c.c_int16))
    peak = max(peak, max((abs(samples[i]) for i in range(2*count)), default=0))
    return count
callbacks = {
    "environment": Env(lambda command, _: command == 10),
    "video_refresh": Video(lambda *_: None),
    "audio_sample": Audio(lambda *_: None),
    "audio_sample_batch": Batch(capture),
    "input_poll": Poll(lambda: None),
    "input_state": Input(lambda port, device, index, key:
        int(press_start and port == 0 and device == 1 and index == 0 and key == 3)),
}
for name, callback in callbacks.items():
    setter = getattr(core, "retro_set_" + name)
    setter.argtypes = [type(callback)]
    setter(callback)

class Game(c.Structure):
    _fields_ = [("path", c.c_char_p), ("data", c.c_void_p), ("size", c.c_size_t), ("meta", c.c_char_p)]

rom = Path(sys.argv[2]).read_bytes()
blob = c.create_string_buffer(rom)
game = Game(b"synthetic-holdout.gba", c.addressof(blob), len(rom), None)
core.retro_load_game.argtypes = [c.POINTER(Game)]
core.retro_load_game.restype = c.c_bool
core.retro_serialize_size.restype = c.c_size_t
core.retro_serialize.argtypes = [c.c_void_p, c.c_size_t]
core.retro_serialize.restype = c.c_bool
core.retro_init()
try:
    if not core.retro_load_game(c.byref(game)):
        raise SystemExit("mGBA did not recognize independent holdout")
    try:
        for _ in range(4):
            core.retro_run()
        state = c.create_string_buffer(core.retro_serialize_size())
        if not core.retro_serialize(state, len(state)):
            raise SystemExit("mGBA failed to serialize the guest")
        sig = struct.pack("<I", 0x7c592ab1)
        raw = state.raw
        if struct.unpack_from("<I",raw)[0] != 0x01000007 or struct.unpack_from("<I",raw,0x2fc)[0] != 0x03001000:
            raise SystemExit("mGBA state layout or programmed DMA source changed")
        hits = [i-20 for i in range(20,len(raw)-3,4)
                if raw[i:i+4] == sig and struct.unpack_from("<5I",raw,i-20)[0] == 32
                and struct.unpack_from("<3I",raw,i-12) == (0,0,0)]
        if len(hits)!=1:
            raise SystemExit("mGBA lacked a unique guest record")
        base = hits[0]
        offsets = (0,4,20)
        fifoFlags=struct.unpack_from("<H",raw,0x1da)[0]
        fifoWords=(fifoFlags>>7)&7
        internalRemaining=(fifoFlags>>5)&3
        internal=struct.unpack_from("<I", raw, 0x1cc)[0]
        pending=struct.unpack_from("<8I", raw, 0x18c)[:fifoWords]
        values = [*(f"{struct.unpack_from('<I', raw, base + x)[0]:08x}" for x in offsets),
                  peak, f"{struct.unpack_from('<I',raw,0x260)[0]:08x}"]
        if len(sys.argv)==4:
            values.extend((fifoWords, internalRemaining, f"{internal:08x}",
                           ','.join(f"{n:08x}" for n in pending)))
        next2=struct.unpack_from("<I",raw,0x270)[0]
        assert next2==0 or 0x03001200<=next2<=0x03001300 and next2%16==0, hex(next2)
        print(*values, f"{next2:08x}",f"{struct.unpack_from('<I',raw,base+24)[0]:04x}")
    finally:
        core.retro_unload_game()
finally:
    core.retro_deinit()
