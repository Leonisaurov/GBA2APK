# Detached neighbor canvas row proof (synthetic only)

Run `java NeighborCanvasProof.java` from this directory (JDK 17+). This
checks the proposed guarded row operation, not a real link reader or a
BIOS implementation. There are no commercial resources.

The normal world renderer's full-width row check has different live
registers and cannot justify this clipped operation. A separate decoder
must first prove the exact Thumb CpuSet veneer and the odd return edge
from the rectangle row loop, the stack width slot, the loop's register
roles, the original canvas initializer and its live state location. Do
not pass a state inferred from the neighboring map's dimensions. The
production adapter must also prove the saved stack word and live RAM
state can be sampled without changing hardware/bus observers; all runtime
assumptions here are explicit inputs.

Use only linked world-layout grids of unambiguous ROM ownership. Verify
that the source offset plus count stays in one row, both remaining row
limits hold, the destination is even and physically within its
independently verified canvas allocation, and the runtime stride/height
agree with that allocation. The example preflights backing data before
any access, then interleaves each proved cartridge halfword read and WRAM
halfword write like the modeled CpuSet. Failure performs the original
CpuSet through the existing fallback, exactly once, with no preceding
read/write, and leaves registers untouched. Matcher and runtime hook
remain intentionally unimplemented in production.
