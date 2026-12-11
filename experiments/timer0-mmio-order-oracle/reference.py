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
        core.retro_run()
        data = C.create_string_buffer(core.retro_serialize_size())
        if not core.retro_serialize(data, len(data)):
            raise SystemExit("mGBA did not serialize fixture")
        state = data.raw


        assert state[:4] == b"\x07\x00\x00\x01", "unexpected mGBA state schema"
        mark, active, stopped, later, if_active, if_stopped, if_later = struct.unpack_from("<IHHHHHH", state, 0x21300)
        assert mark == 1, mark
        result = active, stopped, later, if_active & 8, if_stopped & 8, if_later & 8
        key = tuple(map(int, sys.argv[3:6]))
        expected = {
            (0, 0, 0): (157, 345, 345, 0, 0, 0),
            (0, 0, 1): (65533, 65529, 65529, 8, 8, 0),
            (0, 1, 0): (171, 359, 359, 0, 0, 0),
            (0, 1, 1): (65531, 65527, 65527, 8, 8, 0),
            (1, 0, 0): (79, 183, 183, 0, 0, 0),
            (1, 0, 1): (65519, 65527, 65527, 8, 8, 0),
            (1, 1, 0): (87, 191, 191, 0, 0, 0),
            (1, 1, 1): (65527, 65535, 65535, 8, 8, 0),
        }
        if result != expected[key]:
            raise SystemExit(f"unexpected mGBA Timer0/IF for {key}: {result}, expected {expected[key]}")
        print(*result)
    finally:
        core.retro_unload_game()
finally:
    core.retro_deinit()
