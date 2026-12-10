# Affine OBJ vertical mosaic diagnostic (known red on 6200855)

Run `bash java/check-affine-obj-vmosaic-diagnostic.sh /path/to/trusted/mgba_libretro.so`.
It checks independent mGBA output (pinned libretro 0.10.5) against translated
Java without a cartridge present at execution. No Android, physical capture or
commercial ROM is involved. The guest writes its PC upper byte to backdrop
color; both engines must report 0x08 (cart, not a multiboot address).

Two original ARM guests set up an 8×8 OBJ with affine matrix
PA=0, PB=+256, PC=−256, PD=0. All eight source columns have distinct colors.
OBJ X=32/Y=24 aligns Y to the four-scanline mosaic group. Horizontal mosaic is
unity. Both guests set the sprite's mosaic flag, but MOSAIC is 0 (unity)
in the control and 0x3000 (four vertical rows per group) in the experimental case.

Observed at frame 4 in both engines: control has identical 38,400-pixel
RGB555 frames. Column X=34 at Y=24–31 is [31,992,31744,1023,32736,31775,16912,32767].
mGBA's four-row mode gives [31,31,31,31,32736,32736,32736,32736],
i.e. quantization of the output scanline before the matrix transform.
Detached Java displays the original eight-row sequence unchanged.
The diagnostic deliberately exits nonzero on that disagreement. It is not
connected to the normal smoke workflow.

Additional geometries are evaluated against the full-frame mGBA oracles:
all five controls match at 38,400/38,400 pixels. On 6200855, enabled
mismatch counts are 42/35/21/72/40 for aligned/unaligned/wrap/double/normal.
- Unaligned Y=25: screen rows 25–27 use source row 0 (clamp to OBJ top);
  rows 28–31 use row 3; row 32 uses row 7.
- Wrapped Y=253 (-3): rows 0–3 use source row 3, row 4 uses row 7.
- Double-size Y=25: screen rows 29–31 remain transparent; rows 32–35 and
  36–39 use transformed source positions 3 and 7.
- Ordinary Y=25 with row-colored texture follows the same screen-space phase;
  this is NOT an affine-only gap.

All references match the simple model for these isolated static sprites:
preserve actual output-geometry bounds and compute the sampled row before
rotation/flips as `max(topSigned, screenY - screenY % 4)`. The bounds are
the double-size display box where applicable; texture clipping still happens
after transformation. This test does not cover overlap, register changes in
mid-scanout, OBJ window or dual-axis interaction.

The sixth case uses an affine OBJ window whose source columns alternate opaque
and transparent. Only the selected stencil can reveal BG0; a rectangular WIN0
always blocks BG0 at x34–35, and x31/x40 are outside the OBJ bounds. These
canaries remain backdrop. At x37, the output starts with three revealed
scanlines followed by five hidden scanlines. This is evidence for quantizing
the stencil sample before deciding transparency; it does not change window
precedence, horizontal mosaic, or behavior when MOSAIC changes mid-frame.
