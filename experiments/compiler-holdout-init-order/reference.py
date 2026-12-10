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
class MemoryDescriptor(C.Structure):
    _fields_ = [("flags", C.c_uint64), ("ptr", C.c_void_p), ("offset", C.c_size_t),
                ("start", C.c_size_t), ("select", C.c_size_t), ("disconnect", C.c_size_t),
                ("length", C.c_size_t), ("addrspace", C.c_char_p)]

class MemoryMap(C.Structure):
    _fields_ = [("descriptors", C.POINTER(MemoryDescriptor)), ("count", C.c_uint)]

maps = []
def environment(cmd, ptr):
    if cmd == (36 | 0x10000) and ptr:
        m = C.cast(ptr, C.POINTER(MemoryMap)).contents
        if not m.descriptors or not 0 < m.count <= 64:
            maps.clear()
            return False
        maps[:] = [(x.ptr, x.offset, x.start, x.length, x.disconnect)
                   for x in m.descriptors[:m.count]]
        return True
    return cmd == 10

callbacks = {
    "environment": Env(environment),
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
core.retro_init()
try:
    if not core.retro_load_game(C.byref(game)):
        raise SystemExit("mGBA rejected original fixture")
    try:
        frames=int(sys.argv[3]); assert frames in (1,2)
        for _ in range(frames):core.retro_run()
        ewrams = [addr + offset for addr, offset, start, length, disconnect in maps
                  if addr and start == 0x02000000 and length == 0x40000 and not disconnect]
        assert len(ewrams) == 1, "missing unique GBA EWRAM map"
        got = struct.unpack("<4I", C.string_at(ewrams[0] + 0x100, 16))
        assert got == (0x12739, 0x127, 0x12739, 0x61), got
        print("PASS mGBA preinit order, init order and both walker returns")
    finally:
        core.retro_unload_game()
finally:
    core.retro_deinit()
