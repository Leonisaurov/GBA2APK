# ARM7TDMI block transfer with base in the list

This original, source-only diagnostic runs 36 ARM STM/LDM operations:
IA, IB, DA and DB, with Rn first, later or absent, writeback and no-writeback
controls, and one false-predicate store in every mode. It checks Rn, both
companion registers, full CPSR and eight distinct RAM words per operation.
Run `check.sh /path/to/mgba_libretro.so` with trusted mGBA libretro 0.10.5,
ARM GNU binutils, Bash, Node.js, Python 3, and a Java 8-targeting JDK.

The detached Java result must match the independent ARM7TDMI expectations
at all 432 words. With writeback, STM stores the original base when it is
first in transfer order, and the updated base when it is later. LDM with
the base in the list leaves the loaded value in that register.
Primary reference: Arm's [ARM7TDMI Data Sheet, ARM DDI 0029E,
§4.11.6](https://device.report/m/b1e5549001761015477873cfd81075e1726cb85bf64a898d278385d1de8f26de)
(vendor document, mirrored). Arm's separately hosted
[ARM7DI Data Sheet, §4.8.6](https://documentation-service.arm.com/static/5ed11a2dca06a95ce53f8f99#page=52)
documents the same ordering for that related core.

The mGBA libretro 0.10.5 reference agrees on 428 words, including flags and
final base registers, but the later-in-list writeback STM stores the old
base at four exact memory positions. These expected differences are
specific to the pinned reference and are not evidence that Java should
change. Do not generalize implementation-defined behavior on later cores
from this ARM7-specific witness. No banked user transfers, PC in the
register list, empty list, interrupts, timing, or physical-hardware
validation are claimed.
