#!/usr/bin/env python3
"""Check ARM LDR pre-index/writeback in an independent trusted mGBA core."""
import ctypes as c
import struct
import sys
from pathlib import Path

if len(sys.argv) != 2:
    raise SystemExit("Usage: compare_arm_writeback_mgba.py /path/to/trusted/mgba_libretro.so")
core = c.CDLL(str(Path(sys.argv[1]).resolve(strict=True)))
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

def literal(index, reg):
    return 0xe59f0000 | (reg << 12) | (0x180 - (0xc0 + 4 * index + 8))

program = [
    0xe3a08402,              # MOV r8, #0x02000000
    literal(1, 0), 0xe5b00000, # LDR r0,[PC,#lit]; LDR r0,[r0,#0]!
    0xe5880000,             # publish R0
    literal(4, 0), 0xe5b00002, # same register, rotated lane +2
    0xe5880004,
    literal(7, 2), 0xe2422003, # literal−3
    0xe5b20003,             # LDR r0,[r2,#3]!, base writeback after read
    0xe5880008, 0xe588200c,
    literal(12, 2), 0xe5b20001, # rotated lane +1, distinct destination
    0xe5880010, 0xe5882014,
    literal(16, 0), 0xe28000ce, 0xe53000ce, # exact ADD +206/LDR -206 alias
    0xe5880018,
    literal(20, 0), 0xe2800004, 0xe5300002, # exact descending alias lane +2
    0xe588001c,
    literal(24, 2), 0xe2822001, 0xe5320001, # exact distinct descending base +1
    0xe5880020, 0xe5882024,
    0xe3a050e5, 0xe5885028, # signature at EWRAM plus 40
    0xe3a050a7, 0xe588502c,
    0xe3a0509b, 0xe5885030,
    0xe3a05000, 0xeafffffe, # no residual signature words in registers

]
rom = bytearray(2048)
struct.pack_into("<I", rom, 0, 0xea00002e)
rom[0xb2] = 0x96
struct.pack_into("<" + "I" * len(program), rom, 0xc0, *program)
struct.pack_into("<I", rom, 0x180, 0x08000200)
struct.pack_into("<I", rom, 0x200, 0xd34f8701)
blob = c.create_string_buffer(bytes(rom))
game = Game(b"writeback-test.gba", c.addressof(blob), len(rom), None)
core.retro_load_game.argtypes = [c.POINTER(Game)]
core.retro_load_game.restype = c.c_bool
core.retro_serialize_size.restype = c.c_size_t
core.retro_serialize.argtypes = [c.c_void_p, c.c_size_t]
core.retro_serialize.restype = c.c_bool
core.retro_init()
try:
    if not core.retro_load_game(c.byref(game)):
        raise SystemExit("mGBA could not load the synthetic ROM")
    try:
        for _ in range(4):
            core.retro_run()
        # This mGBA core does not export EWRAM via retro_get_memory_data.
        # Locate the guest's explicit completion signature in the state.
        state = c.create_string_buffer(core.retro_serialize_size())
        if not core.retro_serialize(state, len(state)):
            raise SystemExit("mGBA failed to serialize the probe")
        sig = struct.pack("<3I", 0xe5, 0xa7, 0x9b)
        raw = state.raw
        at = raw.find(sig)
        if at < 40 or raw.find(sig, at + 1) >= 0:
            raise SystemExit("mGBA state did not contain a unique guest completion signature")
        actual = struct.unpack_from("<10I", raw, at - 40)
    finally:
        core.retro_unload_game()
finally:
    core.retro_deinit()

print("mGBA pre-index writeback:", " ".join(f"{value:08x}" for value in actual))
expected = (0xd34f8701, 0x8701d34f, 0xd34f8701, 0x08000200, 0x01d34f87, 0x08000201,
            0xd34f8701, 0x8701d34f, 0xd34f8701, 0x08000200)
if actual != expected:
    raise SystemExit("mGBA differs from the Java attached model on this fixture")
print("PASS mGBA concurs for these exact opcodes; no ARM7 hardware claim")
