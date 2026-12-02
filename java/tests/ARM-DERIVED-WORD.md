# ARM derived literal word: bounded literal propagation

Run `JAVA_HOME=/path/to/jdk bash java/check-arm-derived-word.sh`.
This was red on the prior compiler and now passes. It builds a
synthetic ROM, tests the control with ROM, removes it and runs detached.

The accounted instructions are LDR literal, SUB no-S immediate, an
independent instruction, then offset LDR. The fixture checks aligned
base−3+3, base−3+4 (same aligned physical word rotated right by 8), a
conditional overwrite to an unrelated WRAM source (both taken and
skipped), and rejection of a terminal incomplete physical word.

The current compiler already has readRomUnsignedScalar for the aligned
physical footprint and ARM rotation, and lowerArmInlineScalar plus
lowerThumbLiteralField demonstrate same-source value guards with normal
bus fallback. The derived ARM family uses those ideas within
one proven block: track loaded literal base and immediate derived
register, invalidate at clobbers/calls/mode changes unless a guard
and complete bounds prove both alternatives, emit one constant for one
proved bus word, preserve writes/flags and leave fallback intact.
Do not expose a neighboring ROM range or scan new code-looking words.
The ARM matcher caps the local lookback at eight instructions and
immediate derived deltas at 255, and does not discover or seed dispatch.
Only original single-word immediate LDR lowering is replaced, behind
the preexisting specialized lowerings and a runtime base equality guard.

ARMwrestler, detached with typed CRT, local ARM dispatch and mono glyphs:
Down on input frame 5, Start on input frame 8. The old instruction-read
gap at 0x08000ff8/0x080021ac is passed. The second test still halts before
completing displayed frame 9 on a separate glyph/text byte at 0x0800382b
(block 0x080004f0). The ROM-backed control completes 24 frames. This is
not a claim of full second-test parity.
