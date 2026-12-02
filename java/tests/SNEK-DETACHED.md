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
JVM F376 / mGBA F398. This regression
does not claim other paths, the full game or Android packaging.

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
