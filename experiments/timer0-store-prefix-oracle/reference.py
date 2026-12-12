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
        mark, elapsed, loaded, stored = struct.unpack_from("<IH2xII", state, 0x21300)
        mode, width, iwram, alias = map(int, sys.argv[3:7])
        pc = struct.unpack_from("<I", state, 0x5c)[0]
        assert pc >> 24 == (0x03 if iwram else 0x08), hex(pc)
        readback = (0x783f if width == 2 else 0xa65d783f) if mode & 2 else 0
        written = (0x81e8ca73 if width == 2 else 0x492eca73) if mode & 1 else 0x81e817ee
        if alias:
            readback = written & (0xffff if width == 2 else 0xffffffff)
        assert (mark, loaded, stored) == (1, readback, written), (mark, hex(loaded), hex(stored))
        if len(sys.argv)>7 and sys.argv[7]=="if":
            print(elapsed, struct.unpack_from("<I",state,0x21310)[0]&8)
        else:
            print(elapsed)
    finally:
        core.retro_unload_game()
finally:
    core.retro_deinit()
