"""Reads guest KEYCNT/IF witness from a trusted libretro frontend."""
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
pad_id = 8 if int(sys.argv[3]) == 1 else 0
callbacks = {
    "environment": Env(lambda cmd, _: cmd == 10),
    "video_refresh": Video(lambda *_: None),
    "audio_sample": Audio(lambda *_: None),
    "audio_sample_batch": Batch(lambda _, n: n),
    "input_poll": Poll(lambda: None),
    "input_state": Input(lambda port, dev, index, key: int(port == 0 and dev == 1 and key == pad_id)),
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
        wait_for_vblank = sys.argv[4:] == ["wait-for-key"]
        for _ in range(3 if wait_for_vblank else 1):
            core.retro_run()
        data = C.create_string_buffer(core.retro_serialize_size())
        if not core.retro_serialize(data, len(data)):
            raise SystemExit("mGBA did not serialize fixture")
        state = data.raw


        assert state[:4] == b"\x07\x00\x00\x01", "unexpected mGBA state schema"
        mark, keys = struct.unpack_from("<HH", state, 0x21300)
        assert mark == 1, mark
        pairs = struct.unpack_from("<24H", state, 0x21304)
        extra = []
        if wait_for_vblank:
            late = struct.unpack_from("<H", state, 0x21334)[0] >> 12 & 1
            extra.append(f"late:{late}")
        print(f"{keys:04x}", *(f"{pairs[i+1]:04x}:{(pairs[i] >> 12) & 1}" for i in range(0, 24, 2)), *extra)
    finally:
        core.retro_unload_game()
finally:
    core.retro_deinit()
