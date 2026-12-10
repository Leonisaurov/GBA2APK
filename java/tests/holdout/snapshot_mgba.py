#!/usr/bin/env python3
"""Read words published by the synthetic guest using an optional trusted mGBA core."""
import ctypes as c
import struct
import sys
from pathlib import Path

if len(sys.argv) not in (3, 4):
    raise SystemExit("Usage: snapshot_mgba.py trusted-mgba-libretro.so holdout.gba [start-frame]")
core = c.CDLL(str(Path(sys.argv[1]).resolve(strict=True)))
Env = c.CFUNCTYPE(c.c_bool, c.c_uint, c.c_void_p)
Video = c.CFUNCTYPE(None, c.c_void_p, c.c_uint, c.c_uint, c.c_size_t)
Audio = c.CFUNCTYPE(None, c.c_int16, c.c_int16)
Batch = c.CFUNCTYPE(c.c_size_t, c.c_void_p, c.c_size_t)
Poll = c.CFUNCTYPE(None)
Input = c.CFUNCTYPE(c.c_int16, c.c_uint, c.c_uint, c.c_uint, c.c_uint)
press_start = False
callbacks = {
    "environment": Env(lambda command, _: command == 10),
    "video_refresh": Video(lambda *_: None),
    "audio_sample": Audio(lambda *_: None),
    "audio_sample_batch": Batch(lambda _, count: count),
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
        start = int(sys.argv[3]) if len(sys.argv) == 4 else 0
        if start and not 1 <= start <= 120:
            raise SystemExit("start-frame must be 1..120")
        for frame in range(1, start + 5):
            press_start = frame == start
            core.retro_run()
        state = c.create_string_buffer(core.retro_serialize_size())
        if not core.retro_serialize(state, len(state)):
            raise SystemExit("mGBA failed to serialize the guest")
        sig = struct.pack("<I", 0x7c592ab1)
        raw = state.raw
        completion = raw.find(sig)
        if completion < 20 or raw.find(sig, completion + 1) >= 0:
            raise SystemExit("mGBA lacked a unique completion signature")
        base = completion - 20
        offsets = (0,4,8,12,16,20,0x3c,0x40,0x44,0x48)
        print(" ".join(f"{struct.unpack_from('<I', raw, base + x)[0]:08x}" for x in offsets))
    finally:
        core.retro_unload_game()
finally:
    core.retro_deinit()
