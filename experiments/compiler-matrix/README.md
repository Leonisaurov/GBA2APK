# ARM7TDMI compiler matrix

Try the same guest operations across different generated instruction
sequences before extending the translator based on a particular title.
The current matrix uses two original LLVM IR kernels, ARM and Thumb-1
code generation, and backend optimization levels 0 and 2. No game,
profile seeds, retained ROM, or hand-translated reference implementation
is required. The shared GNU assembler wrapper only initializes guest
RAM, calls the generated kernel and records the return value.

```sh
ARM_NONE_EABI_PREFIX=arm-none-eabi- \
MGBA_CORE=/path/to/trusted/mgba_libretro.so \
bash experiments/compiler-matrix/check.sh /path/to/libLLVM-17.so /path/to/libLLVM-19.so
```

Requires GNU ARM binutils, an ARM-enabled libLLVM, Python 3, Node and a
JDK able to compile for Java 8. Omitting `MGBA_CORE` runs only the
detached JVM check, not an emulator comparison. The ROM is deleted
before building or running Java. Both engines check four words and a
return value against a small expected-value oracle. The executable
does not use runtime cartridge reads; the Java test also checks the
guest completion marker. The runner prints a SHA-256 of each LLVM
library and the generated kernel's `.text`, so repeated machine code
is visible rather than counted as a new pattern.

Initial measurement: 16 out of 16 cells passed against mGBA 0.10.5 and
Java without cartridge. There were 8 distinct kernel machine-code
hashes, not 16. This measures backend diversity, **not** C/C++/Rust/Zig
front-end diversity or whole-game compatibility.

## Extending by behavior

Keep separate columns for frontend, backend, version, optimization,
ISA and linker. Next add actual freestanding ARM GCC/Clang inputs and
Zig inputs: exact target, CPU, compiler version and input provenance,
with explicit missing-tool results. Keep unseen source shapes and
link layouts out of the development group. Check the CPU and RAM
effects against the reference before claiming coverage.

Prioritize bounded copy and initialization (including overlap, widths
and tails), call/return and dispatch (including ARM/Thumb changes),
and typed resources (alignment, masks, counts and optional fields).
Match proved ranges, value origins and side effects rather than exact
instruction sequences or title hashes. Unknown inputs should stay
unsupported with a specific diagnostic, not fall back to embedding
the ROM. Real games remain independent smoke tests, not the input
set used to design the rules.

## Front-end runs

Pass exact tools explicitly. GCC and Clang compile the same freestanding
C source. Zig compiles an independently written Zig source with the same
observable contract, not Zig's C driver.

```sh
MGBA_CORE=/path/to/trusted/mgba_libretro.so \
bash experiments/compiler-matrix/check.sh \
  --gcc /path/to/arm-none-eabi-gcc \
  --clang /path/to/clang \
  --zig /path/to/zig
```

Each tool builds the two kernels for ARM7TDMI in ARM and Thumb-1.
For GCC and Clang, variants 0 and 2 mean `-O0` and `-O2`. For Zig,
they mean `ReleaseSmall` and `ReleaseFast`, not equivalent optimization
levels. GCC emits assembly and the same GNU ARM toolset assembles and
links it with the wrapper. Clang and Zig emit ELF objects directly;
all lanes use the same ARM linker and executable probe. There is no
dependency on target startup libraries.

Measured [ARM GCC 14.2.1](https://packages.debian.org/trixie/gcc-arm-none-eabi),
[Clang 19.1.7](https://packages.debian.org/trixie/clang-19) and
[Zig 0.14.1](https://ziglang.org/download/): 24/24 additional comparisons
passed in mGBA 0.10.5 and Java without a ROM, with 22 distinct kernel
machine-code hashes. Across the earlier LLVM run and these language
front ends, that is 40 combinations and 30 distinct sequences, not
40 distinct sequences. These two operations are a baseline. They do
not establish support for all C/Zig programs, resource formats, or
a full game. The next high-value probes are indexed dispatch, typed
startup sections and overlapping copy, with independent inputs and
failures grouped by behavior.
