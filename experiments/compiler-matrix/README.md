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
