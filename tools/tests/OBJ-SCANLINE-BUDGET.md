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
