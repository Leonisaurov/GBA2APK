# Regular OBJ scanline budget witness

`bash tools/tests/check-obj-scanline-budget-mgba.sh SOURCE STATIC_BUILD`
generates original ARM/Thumb guests and deletes them before running Java.
Both placements execute a DISPCNT halfword store in HBlank. The fixture
surrounds both measured stock mGBA OBJ limits (954 and 1210 cycles) with
transparent 32- and 64-pixel regular OBJs followed by a separate opaque
sentinel. The sentinel is either wholly before or wholly after the limit.
There are two cut lines and both directions of the control change.

Stock drops the entire late sentinel; the detached runtime currently
renders it regardless of earlier sprite costs. The fixture asserts the two
distinct models and the agreed backdrop, not universal hardware behavior.
In particular, stock’s renderer explicitly does not model partial sprite
drawing. This identity does not characterize physical clipping, affine/
OBJ-window budgeting, or exact sprite-fetch timing inside a scanline.

Run the same command with `GBA_OBJ_BUDGET_PARTIAL=1` to place the first
opaque sprite over the cutoff: it is 32 or 64 pixels wide, with 26 or 58
cycles remaining respectively. A different-colored eight-pixel sprite is
later in OAM. Across 64 separate cases the pinned stock renderer paints the
crossing sprite in full and omits the later one. Java without a budget draws
both. The fixture also computes a hypothetical left-to-right cutoff and
checks its image is distinguishable on each case. That alternative is not a
hardware oracle; do not infer the location or granularity of physical cuts
from these comparisons.

`GBA_OBJ_BUDGET_AFFINE=1` keeps the opaque sentinel regular and replaces
the transparent preceding sprites with identity-matrix affine sprites. The
source stays 32 pixels wide in both configurations. Stock's observed
threshold tracks 74 cycles with a 32-pixel bounding box and 138 cycles
with a doubled 64-pixel box (`10 + 2 × box width`). The 128-case comparison
surrounds both thresholds under each DISPCNT budget, with the same two
directions and cuts. This is a stock renderer diagnostic, not evidence of
physical affine raster-edge timing or partial drawing.

`GBA_OBJ_BUDGET_X=1` instead tests horizontal eligibility of transparent
regular sprites at X=240, X+width=511, X+width=512 and X+width=513. The
first two positions do not consume stock's budget. The latter two do,
including the exactly wrapped-offscreen box with no visible pixels.
Both 32- and 64-pixel widths, both budgets and both switch directions are
covered in 128 cases; 64 differ in Java. This exact-edge asymmetry makes
the fixture useful for distinguishing a stock-model port from a hardware
claim. It does not establish a physical chip's OAM clipping or fetch cost.

`GBA_OBJ_BUDGET_Y=1` compares vertical box ends 255, 256, 257 and 260
while an independent sentinel spans lines 0–7. Stock charges neither
fully invisible vertical box, including the exact Y+height=256 edge. It
charges the full width only on the one or four wrapped visible lines in
the latter cases. This differs from the exact horizontal boundary above.
A CPU store changes HBlank-free at line 0, so a one-line overlap cannot
consume a subsequent scanline's budget. The stock and Java-specific
models are compared independently; no physical cost is assumed.

The detached harness also invokes `Game.stockObjBudgetProbe()`, an
explicit stock-compatibility comparison path. It applies the stock
whole-OBJ cutoff only in enabled Mode 0 rows without windows, and only
with measured ordinary/affine 4-bit OBJ participants. The ordinary
constructor is unchanged; it does not enable this approximation. An
unsupported participant, such as a mosaicked sprite, leaves that row
on the ordinary renderer. OAM generations and per-line DISPCNT sampling
are preserved. This mode exists to compare against the pinned renderer,
not to claim hardware timing or change generated Android applications.
