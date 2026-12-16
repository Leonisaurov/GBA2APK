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
point. The script also repeats the wall path in two new detached Java
games. With a second Start the four-segment board returns and the snake
moves again; the no-input control stays at the title. It emits a
temporary audit and removes its copy of the cartridge before either Java
run. The supplied author's cartridge is read separately by the optional
mGBA reference, which checks RGB5 equality at neutral title
F120 and matching initial board (JVM F198 / mGBA F199). It does not assert
identical animation phases or cycle timing after movement: separately
observed first movement was JVM F231 / mGBA F239, and reset on the Up path
JVM F376 / mGBA F398. This regression
does not claim other paths, the full game or Android packaging.

## From an egg to a saved record

Run the same command with `--record` before the ROM path (Java 11+ for
this extra probe). Two new cold games are identical until one turns toward
the egg; only that game eats and grows from four to five segments, and it
reports a record of 8 rather than 4 after the two games collide. A second
JVM opens the ordinary SRAM regions and starts new four-segment boards;
only the record differs in the HUD. No checkpoint or resumed board is
used. With the pinned mGBA core, the test also opens the two JVM saves in
stock. It matches the record-difference pixels in the HUD and refuses
32 KiB conversion if Java wrote anything beyond that aperture.
The separate stock run can reach the same results by turning upon the
same tiles, not on the same frames. This does not prove timing parity
or Android save behavior. All generated ROM copies, classes, screen
captures and SRAM are temporary; nothing ships with the source.

## Separate no-input phase comparison

A separate cold no-input probe crossed the former detached asset stop at
F194 and ran through JVM F470. Read the following as matched visual
phases, not fixed clock offsets. Independent mGBA RGB5 comparisons yielded
38,400 identical pixels at JVM F194 / mGBA F194, JVM F200 / mGBA F223,
and JVM F430 / mGBA F477. Comparing the same frame numbers at F200 and
F430 instead yields different blink phases.

A chronological match of consecutive distinct RGB5 states after the
title settled (JVM F99 through F470, reference captured to F650) found
each JVM state in mGBA in the same order, including the transition out
of idle and back. The durations are not identical: title blink states
span 32 JVM frames and 35–38 reference frames in the measured intervals.
The early title fade before JVM F99 still has states without a pixel-exact
reference match in this comparison; no global rendering or timing parity
is established.

### Early fade diagnosis

The early RGB5 differences are now explained by darken rounding, not a
missing image or transfer. Matching by visible BLDY coefficient rather
than frame index puts the first non-black stage at JVM F4 / mGBA F6
(coefficient 15). At this point the full palette and VRAM CRC32 agree,
as do DISPCNT, BGCNT, BLDCNT and the effective low-nine-bit scroll values.

Using the shared fully visible frame (JVM F34 / mGBA F41) as input, the
17 stages for coefficients 16 through 0 reproduce every observed pixel.
For input component `c`, the JVM computes `c - floor(c*y/16)` for every
channel. The tested mGBA 0.10.5 binary computes that in the low packed
channel, while its masked shifted channels produce
`floor(c*(16-y)/16)`. See the
[mGBA _darken implementation](https://github.com/mgba-emu/mgba/blob/0.10.5/src/gba/renderers/software-private.h#L248-L267).
Observed differences are at most one RGB5 level in red and green and
zero in blue; both endpoints match exactly. This locates a reference
renderer arithmetic difference, not an independent GBA hardware ruling.
No production brightness behavior was changed.

## Pause and resume with Start

`bash java/check-snek-detached.sh --pause AUTHOR_ROM PINNED_MGBA_LIBRETRO`
starts three new detached Java games and three separate stock runs. All
enter the four-segment board. One keeps moving, one pauses and stays
paused, and one reuses the same pause input then presses Start again.
Each runtime must preserve the paused coordinates and then resume one
step from that position, not reset or jump. The comparison uses phase
brackets, not equality of frame indices between the runtimes. The game
cartridge is not read by Java and the temporary data is removed at exit.
