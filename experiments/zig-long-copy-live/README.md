# Live translated long-copy caller, helper, and return

Run `bash experiments/zig-long-copy-live/check.sh` with Node, Python,
Git and a JDK. The test uses just one original 2 KiB synthetic ROM
and one generated code shard. Its fixture uses the already-audited
Zig Thumb instruction form, but its caller, memory layout and
payload are independent and generated locally; it does not read or
embed any released ROM. SHA-256 of the exact fixture qualifies the
isolated compiler option. The normal compiler, Factory and Game
stay untouched in the checkout. Both source-only patches apply
only inside the runner's temporary copy.

Unlike the write oracle, the staged compiler changes only the
proved byte-read and LDM word-read operations. Every guest STRB,
stack operation, arithmetic/condition, BL and BX runs from the
normal emitted Java. Synthetic word values are produced from an
arithmetic pattern, not a retained ROM span. Access outside the
proved caller/cursor or through ordinary ROM memory remains denied.

An actual ARM-to-Thumb start enters the supplied caller, executes
the linked Thumb BL, observes 52 live loop cursor/count pairs, the
final live tail values and all 216 guest writes (including the
repeated quartet), then returns by POP/BX to the tagged link with
balanced SP. The 212 bytes and both neighbors match exactly.
Wrong LR produces no target writes; wrong destination cursor after
the four leading writes cannot do the bulk writes. Cycle counts
advance monotonically under the JVM model but no hardware timing
or in-flight IRQ is validated. Not a lowering for the real ZamGBA
binary, general memory-copy admission, or Android claim.
