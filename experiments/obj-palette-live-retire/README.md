# Experimental live AOT OBJ palette lease

Run `JAVA_HOME=/path/to/jdk bash experiments/obj-palette-live-retire/check.sh`.
Requires Node, Python 3, and Java 8-compatible compiler/runtime (javac
with --release). Optionally pass an explicit compiler checkout root to
check.sh. The script stages isolated copies of the compiler and Game
runtime. It assembles an original 2 KiB synthetic fixture, compiles it
to one Java block class plus a small typed helper, then deletes the
synthetic input **before** the JVM executes. No game ROM, keys, or
external assets are used. This does not alter the product, Factory,
Android behavior or default flags.

An opt-in overlay accepts only the exact synthetic fixture assembled from
the checked-in source. Java emitted for the actual Thumb owner and setup
retires the lease transitions. Only the original LDRH is substituted.
The original STRH to OBJ palette, cursor/flag/countdown operations and
the emitted BNE condition/target survive; the renewal runs inside the
original taken BNE branch before dispatch. Its fallthrough clears the
lease. The test JVM observes real execution and injects no permission:
the block observer is used to observe exact tuples, stop after exit and
assert a hardware IF request. Each game has separate lease state.
IRQ entry and frame re-entry in this overlay clear it conservatively.

The positive checks all 256 colors, both guards and normal ROM-read
denial. An independently generated Thumb branch constructs the genuinely
identical tuple but cannot acquire a lease; re-entry from it after
fallthrough is denied as well. An actual installed ARM IRQ handler runs
in Game, acknowledges IF and returns; the resumed loop is denied before
the next store. The failure path retains the existing stores already
retired before IRQ, not an invented rollback.

Scope: one closed synthetic fixture, one narrow overlay, no claim of
instruction-level timing parity or full title compatibility. Nothing here
proves all alternate roots for any real program. A production candidate
would need structural proof rather than fixture equality, complete reset
and state-restore handling, precise yield/IRQ semantics, and a separate
verification against current no-flag outputs.
