# Public ZamGBA cold composition, no cartridge

`JAVA_HOME=/path/to/jdk bash experiments/zamgba-init-palette-composition/check.sh /path/to/compiler /path/to/local-author.gba`

Optional third/fourth arguments select the source folders
`zig-empty-queue-init` and `obj-palette-structural` if not yet installed in
that checkout. Their code is reused, not duplicated. This witness expects
exact public ZamGBA Tilemap Collision SHA-256
f475acec26630684dd7e4c534dffa5db8171c7154eb5e017f8cf0e40cbc1ce92.
The digest selects the exact regression fixture, not permission for
either independent structural lowering in the staged compiler.

Both opt-ins are applied to one disposable checkout, empty profile and
128-block cap. One generated Java code class plus typed helper classes
is enough. Nothing supplies a ROM to the JVM; the harness receives only
an independent expected SHA-256 of the 512-byte source palette. No ROM
or generated title asset is part of this experiment.

Positive: cold reaches the actual Thumb queue return, 216 original
writes, zero records/state and the original limit, IME off. Original
Thumb LDRH/STRH loop cursors and flags are witnessed on all 256
iterations and the fallthrough (Z/C set); digest of resulting OBJ
palette equals the independently read author source. The named LDRH
is the only palette load substituted; STRH and branch remain original.
Negative: an otherwise identical second JVM Game enables IME only
after successful queue initialization. The first palette load is denied
before writing any OBJ word, no palette fallthrough reached.

Next boundary is confirmed before F1: caller 0x08000216 retires BL with
LR 0x0800021b into 0x0800118c and R3=0x08001acc. Disassembly locates the
actual LDRB [r3,#9] at 0x08001194; the runtime reports the block start
0x0800118c, fault address 0x08001ad5. This runner does not supply the BG
options data. No frame completed, so there is no mGBA frame result.
