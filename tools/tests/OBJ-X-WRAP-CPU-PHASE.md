# Regular OBJ X wrap across HBlank

Run `bash tools/tests/check-obj-x-wrap-cpu-phase-mgba.sh mGBA-source static-build`
with a clean mGBA 0.10.5 tree at `26b7884bc25a5933960f3cdcd98bac1ae14d42e2`.
The stock runner programs one original ARM or Thumb `STRH` to OBJ ATTR1 during
HBlank on scanline 42 or 45. The authored textures are asymmetric and include
transparent texels. Adjacent, unchanged OBJ pixels provide a control.

The independent RGB555 model treats the 9-bit X position as a 512-pixel plane:
X=507 or 511 clips at the left but keeps its texture origin; X=236 clips at the
right, and X=496/-16 and X=240 are both fully hidden. Both store directions,
4/8bpp, display mode 0/4 and two generated code placements produce 192 frames
(7,372,800 pixels) per engine. Omitting wrapping in the model changes 64 of
96 frames per placement; the fully clipped controls stay unchanged.

The same synthetic cart seeds the Java emitter with `--audit --no-cartridge`,
then is deleted before JVM compilation and execution. This is an mGBA-versus-
detached-JVM proof at scanline boundaries only, not physical GBA timing or
game compatibility.
