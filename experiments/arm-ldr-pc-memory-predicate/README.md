# ARM predicated load-to-PC from RAM: effects and audit

Run `check.sh /path/to/mgba_libretro.so` with Clang's integrated ARM
assembler, ARM GNU binutils, Bash, Node.js, Python 3, a Java 8-targeting
JDK, and trusted mGBA libretro **0.10.5**. Set `CLANG`,
`ARM_NONE_EABI_PREFIX` or `JAVA_HOME` for alternate tools.
The original fixture was tested with Clang 19.1.7 and GNU ARM linking.

The guest executes post-indexed `LDREQ pc,[r4],#4`. It seeds the
RAM destination pointer with an ADR followed by a store, not a literal
ROM pointer that could accidentally seed the target. Four cases:

- False predicate, RAM or MMIO source: zero observed Java reads, unchanged
  base, and exact fall-through registers and flags versus mGBA.
- True predicate, target retained by an independent direct edge: exact
  mGBA result and writeback, one Java RAM read. The alternate direct
  edge is never taken in this fixture; having emitted the destination
  elsewhere is not proof of this indirect memory edge.
- True predicate, target not otherwise emitted: mGBA completes. Java
  reads once and writes back the base, then reports the unsupported PC.
  This is **not** a before-effect guard.

The precise audit record stays `ldr-pc-memory` / `dynamic` in all four
cases; zero terminal unresolved edges is not evidence of full closure.
The reference and Java both start on cartridge-mapped code, but the
Java test uses the empty profile and deletes the synthetic input before
execution. No MMIO writes, timing, or hardware claims are involved.
