"""Independent expected guest memory on a trusted mGBA libretro core."""
import ctypes as C
from pathlib import Path
import struct
import sys

core = C.CDLL(str(Path(sys.argv[1]).resolve(strict=True)))
Env = C.CFUNCTYPE(C.c_bool, C.c_uint, C.c_void_p)
Video = C.CFUNCTYPE(None, C.c_void_p, C.c_uint, C.c_uint, C.c_size_t)
Audio = C.CFUNCTYPE(None, C.c_int16, C.c_int16)
Batch = C.CFUNCTYPE(C.c_size_t, C.c_void_p, C.c_size_t)
Poll = C.CFUNCTYPE(None)
Input = C.CFUNCTYPE(C.c_int16, C.c_uint, C.c_uint, C.c_uint, C.c_uint)
callbacks = {
    "environment": Env(lambda cmd, _: cmd == 10),
    "video_refresh": Video(lambda *_: None),
    "audio_sample": Audio(lambda *_: None),
    "audio_sample_batch": Batch(lambda _, n: n),
    "input_poll": Poll(lambda: None),
    "input_state": Input(lambda *_: 0),
}
for name, callback in callbacks.items():
    setter = getattr(core, "retro_set_" + name)
    setter.argtypes = [type(callback)]
    setter(callback)


class Game(C.Structure):
    _fields_ = [("path", C.c_char_p), ("data", C.c_void_p),
                ("size", C.c_size_t), ("meta", C.c_char_p)]


rom = Path(sys.argv[2]).read_bytes()
blob = C.create_string_buffer(rom)
game = Game(b"matrix.gba", C.addressof(blob), len(rom), None)
core.retro_load_game.argtypes = [C.POINTER(Game)]
core.retro_load_game.restype = C.c_bool
core.retro_serialize_size.restype = C.c_size_t
core.retro_serialize.argtypes = [C.c_void_p, C.c_size_t]
core.retro_serialize.restype = C.c_bool
core.retro_init()
try:
    if not core.retro_load_game(C.byref(game)):
        raise SystemExit("mGBA rejected original fixture")
    try:
        frames=int(sys.argv[3]); assert frames in (1,2)
        for _ in range(frames):core.retro_run()
        data = C.create_string_buffer(core.retro_serialize_size())
        if not core.retro_serialize(data, len(data)):
            raise SystemExit("mGBA did not serialize fixture")
        state = data.raw


        assert state[:4] == b"\x07\x00\x00\x01", "unexpected mGBA state schema"
        if len(sys.argv) > 4 and sys.argv[4] == "timer":
            mark, elapsed = struct.unpack_from("<IH", state, 0x21300)
            region, cfg = int(sys.argv[5]), int(sys.argv[6], 0)
            rom_ticks = {0: 26617, 0x14: 18427, 0x4000: 26614, 0x4014: 18424}
            assert mark == 1 and elapsed == (4094 if region else rom_ticks[cfg]), (mark, elapsed)
            print(f"Timer0={elapsed}")
        else:
            cfg = int(sys.argv[4], 0)
            mark, start, end = struct.unpack_from("<IHH", state, 0x21300)
            assert struct.unpack_from("<H", state, 0x406)[0] == 160
            assert start == 126
            if cfg == 0 and frames == 1:
                assert mark == end == 0
            else:
                assert mark == 0x921f5a67 and end == {0:164, 0x14:154, 0x4000:157, 0x4014:148}[cfg]
            print(f'F{frames} pc={struct.unpack_from("<I",state,0x5c)[0]:08x} cycles={struct.unpack_from("<I",state,12)[0]} frames={struct.unpack_from("<I",state,0x1fc)[0]} VCOUNT={struct.unpack_from("<H",state,0x406)[0]} mark+lines={state[0x21300:0x21308].hex()}')
    finally:
        core.retro_unload_game()
finally:
    core.retro_deinit()
