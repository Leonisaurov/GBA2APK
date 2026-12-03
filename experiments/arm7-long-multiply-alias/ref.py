#!/usr/bin/env python3
"""Read results from the synthetic ARM/Thumb probe in a trusted mGBA state."""
import ctypes as c
import struct
import sys
from pathlib import Path

if len(sys.argv) != 4:
    raise SystemExit("Usage: ref.py trusted-mgba-libretro.so holdout.gba EXPECTED_MARKERS")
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
callbacks = {
    "environment": Env(lambda command, _: command == 10),
    "video_refresh": Video(lambda *_: None),
    "audio_sample": Audio(lambda *_: None),
    "audio_sample_batch": Batch(lambda _, count: count),
    "input_poll": Poll(lambda: None),
    "input_state": Input(lambda *_: 0),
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
        for _ in range(2):
            core.retro_run()
        state = c.create_string_buffer(core.retro_serialize_size())
        if not core.retro_serialize(state, len(state)):
            raise SystemExit("mGBA failed to serialize the guest")
        raw = state.raw
        if struct.unpack_from("<I",raw)[0] != 0x01000007:
            raise SystemExit("mGBA state layout changed")
        pc=struct.unpack_from("<I",raw,0x5c)[0]
        if not (0x08000000<=pc<0x08040004):
            raise SystemExit(f"mGBA did not execute cartridge-mapped code: {pc:#x}")
        a,b,length=Path(sys.argv[3]).read_text().split()
        length=int(length)
        sig = struct.pack("<I",int(a,16))
        tail = struct.pack("<I",int(b,16))
        after=(length+1)*4
        hits = [i for i in range(0,len(raw)-after-4,4)
                if raw[i:i+4] == sig and raw[i+after:i+after+4] == tail]
        if len(hits)!=1:
            raise SystemExit("mGBA guest result not unique/complete")
        for n in struct.unpack_from(f"<{length}I",raw,hits[0]+4):
            print(f"{n:08x}")
    finally:
        core.retro_unload_game()
finally:
    core.retro_deinit()
