# Detached GNU Thumb CRT word initialization

Run `bash java/check-thumb-gnu-startup-copy.sh` (synthetic, no ROM
download). The initial ARM-to-Thumb startup path and three fixed
linker-initialization calls authenticating the ordinary word loop must
match. Each finite, aligned plan is bound to its own Thumb return link,
source and destination. Its generated load succeeds only while all
cursors and remaining bytes agree with that plan. The emitted original
instructions still control the stores, flags, register writeback and
loop termination. An unrelated entry to the shared load instruction
does not get access to these words. A count-taking alternate entry
is intentionally not translated; zero-sized rows generate no data.
There is no cartridge-wide address reader or runtime opcode decoder.

The synthetic test covers the same source at two different destinations,
in IWRAM and EWRAM, surrounding destination canaries, rebase, unchanged
loop/store shape, malformed control-flow and bounds, plus source-neighbor
and LR mutation on the JVM. None of the neighbor source words belong
to the generated plan.

Independent holdout: [wzzt 2048-gba 1.01](https://github.com/wzzt/2048-gba/releases/tag/1.01).
With empty profile and typed CRT, the unpatched short JVM run failed
before its first wrap at the Thumb word load (PC 080001a4; dispatcher
reports block PC 0800019c), trying to read 0803a044. The exact live
nonempty initializer is 16 bytes; the calls to the same loop with
empty ranges are kept as no-ops. The translated JVM now completes
frames 1 and 2, then stops on a separate cartridge read 08033fcc
in the routine at 08001210 in frame 3. Reaching frame 2 does not
establish visual parity or further game compatibility.
