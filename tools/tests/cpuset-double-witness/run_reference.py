"""Run one synthetic guest frame using an externally provided libretro core."""
import ctypes as c
from pathlib import Path
import sys
import os

core_path, guest_path, data_dir = map(Path, sys.argv[1:])
core = c.CDLL(str(core_path.resolve()), mode=c.RTLD_GLOBAL)
root = str(data_dir.resolve()).encode()
frame = None
pixel_format = 0
capture_grid = False
Env = c.CFUNCTYPE(c.c_bool, c.c_uint, c.c_void_p)
Video = c.CFUNCTYPE(None, c.c_void_p, c.c_uint, c.c_uint, c.c_size_t)
Audio = c.CFUNCTYPE(None, c.c_int16, c.c_int16)
Batch = c.CFUNCTYPE(c.c_size_t, c.c_void_p, c.c_size_t)
Poll = c.CFUNCTYPE(None)
Input = c.CFUNCTYPE(c.c_int16, c.c_uint, c.c_uint, c.c_uint, c.c_uint)
@Env
def env(cmd, data):
    global pixel_format
    if cmd == 10:
        pixel_format=c.cast(data,c.POINTER(c.c_int))[0]
        return pixel_format in (0, 1, 2)
    if cmd in (9, 31):
        c.cast(data, c.POINTER(c.c_char_p))[0] = root
        return True
    return False
@Video
def video(data,width,height,pitch):
    global frame
    if capture_grid and data:
        if (width,height)!=(240,160):
            raise ValueError('unexpected fixture geometry')
        pixel_bytes = 4 if pixel_format==1 else 2
        f=c.string_at(data,pitch*height)
        words=[]
        for y in range(36):
            pixels=[int.from_bytes(f[y*pitch+x*pixel_bytes:y*pitch+(x+1)*pixel_bytes],sys.byteorder) for x in range(16)]
            mask=0xffffff if pixel_format==1 else (0xffff if pixel_format==2 else 0x7fff)
            white=(0xffdf,mask) if pixel_format==2 else (mask,)
            if any(v&mask not in (0,*white) for v in pixels): return
            words.append(sum((1<<x) for x,v in enumerate(pixels) if v&mask))
        frame=words
callbacks = {
    'environment': env, 'video_refresh': video,
    'audio_sample': Audio(lambda *_: None),
    'audio_sample_batch': Batch(lambda _, n: n),
    'input_poll': Poll(lambda: None), 'input_state': Input(lambda *_: 0),
}
for name, callback in callbacks.items():
    f = getattr(core, 'retro_set_' + name)
    f.argtypes = [type(callback)]
    f(callback)
class Game(c.Structure):
    _fields_ = [('path',c.c_char_p), ('data',c.c_void_p), ('size',c.c_size_t), ('meta',c.c_char_p)]
rom = guest_path.read_bytes()
if len(rom) != 0x800:
    raise SystemExit("expected a synthetic 2048-byte fixture")
blob = c.create_string_buffer(rom)
game = Game(b'fixture.gba',c.addressof(blob),len(rom),None)
core.retro_load_game.argtypes = [c.POINTER(Game)]
core.retro_load_game.restype = c.c_bool
core.retro_init()
try:
    if not core.retro_load_game(c.byref(game)):
        raise SystemExit("mGBA could not load the fixture")
    try:
        core.retro_run()
        if os.environ.get('GBA2APK_READ_BINARY_GRID'):
            capture_grid = True
            core.retro_run()
            if frame is None: raise RuntimeError('missing video grid')
            print(' '.join(f'{w:04x}' for w in frame))
    finally:
        core.retro_unload_game()
finally:
    core.retro_deinit()
