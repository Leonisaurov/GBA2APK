# Experimental MapLayerData dimension-only permission

`JAVA_HOME=/path/to/jdk bash experiments/zig-map-dimensions-grant/check.sh /path/to/compiler`
runs two original AOT fixtures, 32x32 and 64x64. These take different
height branches and distinct width load sites, and check the actual size
selection in guest stack state. Mutations cover dimensions, count,
bounds, widths and branch targets; an otherwise identical tuple at
the live height reader without the earlier retired options grant
is denied. The immediately adjacent TileSet pointer remains denied.

The optional staged compiler module selects the preexisting exact
caller-based options plan and can begin its separate lease only after
the last authorized options read in generated code. It derives the map
layout from the same identity, verifies aligned 16-byte descriptor,
legal 16-bit dimensions 32 or 64, count==width*height, in-ROM halfword
grid bounds, and non-aliasing against the audited code/literal
corridors. These validations don't give data authority. The dimension
lease covers exactly +14 LDRH and one conditional +12 LDRH, scoped by
live partner/LR/SP, mode, consumer path, and IME off. No pointer,
entry contents, raw descriptor span, collision mask table, tile graphics
or separate palette is exposed. It preserves all consumer branches.

Optional real reproduction: `bash experiments/zig-map-dimensions-grant/cold.sh ROOT ROM`.
Optional following arguments supply the previous queue/palette/composition/
options source folders. Public ZamGBA Tilemap Collision SHA-256
f475acec26630684dd7e4c534dffa5db8171c7154eb5e017f8cf0e40cbc1ce92
admitted four dimension-owner pairs. The one bounded detached cold route
verified 64x64 inference, earlier queue/palette/options, and reached
the next distinct denied LDR at Thumb 0x0800125e (block 0x08001256),
MAP+0=0x08001b28. Its optional TileSet pointer is compared with the
manager's occupied Charblock identities (e.g. 0x08001278-0x0800127c).
The four descriptors each point to the same TileSet but different
ScreenEntry grids. A future proof must distinguish TileSet identity,
tile graphics and palette transfer, collision tables, and ScreenEntry
accesses rather than opening either resource as a byte window. This
test stops before the pointer and makes no F1 claim. Nothing affects
default, Factory, Android or production.
