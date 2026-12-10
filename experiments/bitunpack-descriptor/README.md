# BitUnPack descriptor differential (SWI 0x10)

```sh
node tools/tests/dynamic-bios-bitunpack-differential.js /path/to/trusted-mgba-libretro.so
```

Requires Node, a JDK on PATH (or JAVA_HOME), and Python 3 for the optional
mGBA comparison. Without a core path, only the detached JVM and local reference
model are checked. The test generates its own cartridges in a temporary directory.
It runs the production CLI with an empty profile and `--no-cartridge`, deletes
each synthetic cartridge, compiles the result, and starts the real guest frame
entry point with an empty Java cartridge. The mGBA core runs the same input
separately using HLE, without a BIOS image.

The matrix runs ARM and Thumb SWIs across both EWRAM→IWRAM and IWRAM→EWRAM
layouts, with relocated code and odd source addresses. The guest initializes
aligned descriptors and destination guards itself. Four complete payloads use
source widths 1, 2, 4, and 8 and destination widths 4, 8, 16, and 32. Nonuniform
source bytes distinguish field order; both zero-value bias policies are covered.
Positive checks compare exact guest output words, surrounding guards, R0/R1
advances, and a continuation marker.

Two deliberately out-of-contract cases are separate from equivalence: a five-byte
8→8 payload leaves a partial output word, and a bias pushes a field outside its
destination width after a valid first word. Stock Java must refuse before writing
even that first destination word, preserve R0/R1/R2, and not continue the guest.
mGBA HLE commits complete words and discards the trailing partial word; on the
overflow case its unmasked addition affects adjacent fields in the output word.
These comparisons characterize divergence, not what the physical BIOS guarantees.
The test neither changes the runtime nor grants the static resource stage
permission to lower those descriptors. No hardware, malformed-descriptor BIOS
behavior, Android, or retail ROM claims.

Mutation control: forcing Java to add the bias to zero fields even when the
descriptor does not request it causes the first stock differential to fail on
both output words. The mutant was tested separately and is not included.
