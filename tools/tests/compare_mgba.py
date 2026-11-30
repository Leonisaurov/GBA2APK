#!/usr/bin/env python3
"""Compara un PPM del harness con mGBA vía libretro (sin GUI)."""
import argparse
import ctypes as c, os, sys
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("core_path", type=Path)
parser.add_argument("rom_path", type=Path)
parser.add_argument("ppm_path", type=Path)
parser.add_argument("--frames", type=int, default=12)
parser.add_argument("--stable", type=int, default=0, help="mínimo de cuadros finales idénticos")
args = parser.parse_args()
if not 1 <= args.frames <= 10000 or not 0 <= args.stable <= args.frames:
    parser.error("límites de cuadros incorrectos")
core_path, rom_path, ppm_path = args.core_path, args.rom_path, args.ppm_path
core = c.CDLL(str(core_path.resolve()))
Env = c.CFUNCTYPE(c.c_bool, c.c_uint, c.c_void_p)
Vid = c.CFUNCTYPE(None, c.c_void_p, c.c_uint, c.c_uint, c.c_size_t)
Audio = c.CFUNCTYPE(None,c.c_int16,c.c_int16)
Batch = c.CFUNCTYPE(c.c_size_t,c.c_void_p,c.c_size_t)
Poll = c.CFUNCTYPE(None)
Input = c.CFUNCTYPE(c.c_int16,c.c_uint,c.c_uint,c.c_uint,c.c_uint)
pixfmt = 0
last = None
dir_raw = str(rom_path.resolve().parent).encode()

@Env
def env(cmd, data):
    global pixfmt
    if cmd == 10:
        pixfmt = c.cast(data, c.POINTER(c.c_int))[0]
        return pixfmt in (0, 1, 2)
    if cmd in (9, 31):
        c.cast(data, c.POINTER(c.c_char_p))[0] = dir_raw
        return True
    return False

@Vid
def video(data, w, h, pitch):
    global last
    if data: last = c.string_at(data, h*pitch), w, h, pitch, pixfmt

callbacks = {
    "environment": env, "video_refresh":video, "audio_sample":Audio(lambda *_: None),
    "audio_sample_batch":Batch(lambda _, n: n), "input_poll":Poll(lambda: None),
    "input_state":Input(lambda *_: 0),
}
for name, cb in callbacks.items():
    f = getattr(core, "retro_set_" + name)
    f.argtypes = [type(cb)]
    f(cb)
class Game(c.Structure):
    _fields_ = [("path", c.c_char_p), ("data", c.c_void_p), ("size", c.c_size_t), ("meta", c.c_char_p)]
blob = c.create_string_buffer(rom_path.read_bytes())
game = Game(os.fsencode(rom_path.resolve()), c.addressof(blob), len(blob)-1, None)
core.retro_load_game.argtypes = [c.POINTER(Game)]
core.retro_load_game.restype = c.c_bool
core.retro_init()
if not core.retro_load_game(c.byref(game)):
    core.retro_deinit()
    raise SystemExit("mGBA no pudo cargar la ROM")
stable_count = 0
previous = None
try:
    for _ in range(args.frames):
        core.retro_run()
        if args.stable and last is not None:
            stable_count = stable_count + 1 if last == previous else 1
            previous = last
finally:
    core.retro_unload_game()
    core.retro_deinit()
if last is None: raise SystemExit("mGBA no entregó vídeo")
if stable_count < args.stable:
    raise SystemExit(f"mGBA no estabilizó la imagen: {stable_count}/{args.stable} cuadros")
data, w, h, pitch, fmt = last
out = bytearray()
for y in range(h):
    for x in range(w):
        n = 4 if fmt == 1 else 2
        i = y * pitch + x*n
        v = int.from_bytes(data[i:i+n], sys.byteorder)
        if fmt == 1:
            out.extend([(v>>16)&255, (v>>8)&255, v&255])
        elif fmt == 2:
            out.extend([((v>>11)&31)*255//31, ((v>>6)&31)*255//31, (v&31)*255//31])
        else:
            out.extend([((v>>10)&31)*255//31, ((v>>5)&31)*255//31, (v&31)*255//31])
header = f"P6\n{w} {h}\n255\n".encode()
ref = ppm_path.read_bytes()
if ref != header+out:
    if not ref.startswith(header) or len(ref) != len(header)+len(out): raise SystemExit("Dimensiones PPM diferentes")
    diff = sum(a != b for a,b in zip(ref[len(header):],out))
    raise SystemExit(f"Frame diferente: {diff} canales RGB no coinciden")
print(f"PASS mGBA independiente: {w*h} píxeles idénticos")
