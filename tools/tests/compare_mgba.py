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
parser.add_argument("--rgb5", action="store_true", help="comparar los cinco bits altos de cada canal GBA")
parser.add_argument("--keys", default="", help="replay índice de cuadro cero-based:máscara GBA hex")
parser.add_argument("--capture-frames", default="", help="capturar estos cuadros completados (1-based) en una carpeta nueva en vez de comparar el PPM final")
parser.add_argument("--save-file", type=Path,
                    help="cargar un prefijo SRAM local en memoria de respaldo libretro (sin escribir el archivo)")
args = parser.parse_args()
save_seed = None
if args.save_file is not None:
    if not args.save_file.is_file():
        parser.error("se necesita un archivo SRAM local legible")
    with args.save_file.open("rb") as src:
        save_seed = src.read(131073)
    if not 1 <= len(save_seed) <= 131072:
        parser.error("tamaño de SRAM inválido (1..131072 bytes)")
capture = set()
if args.capture_frames:
    try:
        for item in args.capture_frames.split(","):
            n = int(item)
            if n in capture or not 1 <= n <= args.frames:
                raise ValueError()
            capture.add(n)
    except ValueError:
        parser.error("capturas inválidas: se esperan cuadros únicos de 1 a --frames")
    if args.stable or args.rgb5 or args.ppm_path.exists():
        parser.error("captura incompatible con --stable, --rgb5 o una salida existente")
    args.ppm_path.mkdir(mode=0o700)
if not 1 <= args.frames <= 10000 or not 0 <= args.stable <= args.frames:
    parser.error("límites de cuadros incorrectos")
keys, keymask = {}, 0
if args.keys:
    try:
        for item in args.keys.split(","):
            index, mask = item.split(":")
            index, mask = int(index), int(mask, 16)
            if index in keys or not 0 <= index < args.frames or not 0 <= mask <= 0x3ff:
                raise ValueError()
            keys[index] = mask
    except ValueError:
        parser.error("entrada inválida: índice único de cuadro y máscara hex GBA de 10 bits")

# libretro joypad IDs are not the GBA KEYINPUT bit order.
engine_keys = {8:1, 0:2, 2:4, 3:8, 7:16, 6:32, 4:64, 5:128, 11:256, 10:512}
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
video_error = None
dir_raw = os.fsencode(ppm_path.resolve() if capture else rom_path.resolve().parent)

@Env
def env(cmd, data):
    global pixfmt
    if cmd == 10:
        proposed = c.cast(data, c.POINTER(c.c_int))[0]
        if proposed not in (0, 1, 2):
            return False
        pixfmt = proposed
        return True
    if cmd in (9, 31):
        c.cast(data, c.POINTER(c.c_char_p))[0] = dir_raw
        return True
    return False

@Vid
def video(data, w, h, pitch):
    global last, video_error
    row = w * (4 if pixfmt == 1 else 2)
    if not data or (w, h) != (240, 160) or pitch < row:
        video_error = f"callback inválido: {w}x{h}, pitch={pitch}, datos={bool(data)}"
        return
    # Ignore stride padding: the core need not initialize bytes outside the image.
    last = (b"".join(c.string_at(data + y*pitch, row) for y in range(h)), w, h, row, pixfmt)

callbacks = {
    "environment": env, "video_refresh":video, "audio_sample":Audio(lambda *_: None),
    "audio_sample_batch":Batch(lambda _, n: n), "input_poll":Poll(lambda: None),
    "input_state":Input(lambda port, device, index, button: int(port == 0 and device == 1 and index == 0 and bool(keymask & engine_keys.get(button, 0)))),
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
def ppm(frame):
    data, w, h, pitch, fmt = frame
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
    return header, out

stable_count = 0
previous = None
try:
    if save_seed is not None:
        save_ram = 0  # RETRO_MEMORY_SAVE_RAM
        core.retro_get_memory_size.argtypes = [c.c_uint]
        core.retro_get_memory_size.restype = c.c_size_t
        core.retro_get_memory_data.argtypes = [c.c_uint]
        core.retro_get_memory_data.restype = c.c_void_p
        size = core.retro_get_memory_size(save_ram)
        dest = core.retro_get_memory_data(save_ram)
        if not dest or size < len(save_seed):
            raise SystemExit("El núcleo no expone memoria de respaldo suficiente")
        c.memmove(dest, save_seed, len(save_seed))
    for frame in range(args.frames):
        keymask = keys.get(frame, keymask)
        last, video_error = None, None
        core.retro_run()
        if video_error or last is None:
            raise SystemExit(f"mGBA vídeo inválido en cuadro {frame + 1}: {video_error or 'sin callback'}")
        if frame+1 in capture:
            header, rgb = ppm(last)
            (ppm_path / f"frame-{frame+1:04}.ppm").write_bytes(header + rgb)
        if args.stable:
            stable_count = stable_count + 1 if last == previous else 1
            previous = last
finally:
    core.retro_unload_game()
    core.retro_deinit()
if last is None: raise SystemExit("mGBA no entregó vídeo")
if stable_count < args.stable:
    raise SystemExit(f"mGBA no estabilizó la imagen: {stable_count}/{args.stable} cuadros")
if capture: raise SystemExit(0)
header, out = ppm(last)
w,h=last[1:3]
ref = ppm_path.read_bytes()
if not ref.startswith(header) or len(ref) != len(header)+len(out):
    raise SystemExit("Dimensiones PPM diferentes")
target = ref[len(header):]
if args.rgb5:
    diff = sum((a>>3) != (b>>3) for a,b in zip(target,out))
    unit = "RGB5"
else:
    diff = sum(a != b for a,b in zip(target,out))
    unit = "RGB"
if diff:
    raise SystemExit(f"Frame diferente: {diff} canales {unit} no coinciden")
print(f"PASS mGBA independiente: {w*h} píxeles idénticos ({unit})")
