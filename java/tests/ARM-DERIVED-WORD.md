# ARM derived literal word: intentional RED fixture

Run `JAVA_HOME=/path/to/jdk bash java/check-arm-derived-word.sh`.
This is a strict future regression (nonzero on the currently missing
translation); do not quietly add it to a green matrix. It builds a
synthetic ROM, tests the control with ROM, removes it and runs detached.

The accounted instructions are LDR literal, SUB no-S immediate, an
independent instruction, then offset LDR. The fixture checks aligned
base−3+3, base−3+4 (same aligned physical word rotated right by 8), a
conditional overwrite to an unrelated WRAM source (both taken and
skipped), and rejection of a terminal incomplete physical word.

The current compiler already has readRomUnsignedScalar for the aligned
physical footprint and ARM rotation, and lowerArmInlineScalar plus
lowerThumbLiteralField demonstrate same-source value guards with normal
bus fallback. A narrow future ARM family can use those ideas within
one proven block: track loaded literal base and immediate derived
register, invalidate at clobbers/calls/mode changes unless a guard
and complete bounds prove both alternatives, emit one constant for one
proved bus word, preserve writes/flags and leave fallback intact.
Do not expose a neighboring ROM range or scan new code-looking words.
No recompiler or runtime changes in this reproduction.
