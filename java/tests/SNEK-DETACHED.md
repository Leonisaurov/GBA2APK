# Snek authored-ROM holdout without a runtime cartridge

Supply the pinned author's Snek v1.1 ROM from
[LeonarthCG/Snek-GBA](https://github.com/LeonarthCG/Snek-GBA/tree/4d3fd595ce14f999a3aadd3b0c28e7e8917f3085)
to `bash java/check-snek-detached.sh path/to/rom.gba [mgba_libretro.so]`.
The ROM and generated images/assets are not included. The game is
compiled with the empty profile, typed CRT and no-cart mode; no pointer,
PCM, or video observation files are supplied. Two fresh Game instances
start with empty cartridge input and execute separate input paths.

Both paths press Start from zero-based index 120 through 129. The second
holds Up from index 201 through 249. The JVM test requires the four-segment
initial state, head coordinates and axis-correct movement, a top-wall
collision/reset, and that the horizontal control is still playing at that
point. The optional mGBA comparator checks RGB5 equality at neutral title
F120 and matching initial board (JVM F198 / mGBA F199). It does not assert
identical animation phases or cycle timing after movement: separately
observed first movement was JVM F231 / mGBA F239, and reset on the Up path
JVM F376 / mGBA F398. Pure neutral without Start after the title still
has a separately known detached resource gap; this regression does not
claim it, other paths, the full game or Android packaging.
