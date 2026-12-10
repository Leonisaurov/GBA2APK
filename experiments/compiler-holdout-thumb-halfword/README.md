# Independent bounded Thumb halfword holdout

Run from any directory with Bash, Node.js, Python 3, a JDK, GNU ARM
binutils, and a trusted mGBA libretro core:

```sh
MGBA_CORE=/path/to/mgba_libretro.so \
ARM_NONE_EABI_PREFIX=arm-none-eabi- \
./experiments/compiler-holdout-thumb-halfword/check.sh
```

`JAVA` and `JAVAC` can override the JDK launchers. If a separate
`javac` launcher is missing, the runner uses the JDK compiler module.

The source is original, with a real Thumb `LDRH`, unsigned selector
bound, halfword table, and separate effective-address and PC-add bases.
The runner assembles four bootable fixtures, uses the mGBA library to
read actual guest EWRAM, runs the ordinary recompiler CLI with an empty
profile, and deletes the fixture ROM/ELF before compiling and running
detached Java. Only transient private outputs are created.

- Mode 0: four indexed cases, selector 4 and -1 fallbacks, an alternate
  checked index entering at the PC add, and an alternate EWRAM load
  give exactly `41, 77, 109, 203, 240, 240, 77, 203` in both systems.
  Headless also completes frame 1 using a zero-byte file.
- Mode 1: mGBA reads a real ROM halfword just outside the proved table
  and returns 240; detached Java rejects that cartridge read.
- Mode 2: the original instruction can branch directly to a non-table
  case and return 222; detached Java reports its untranslated target.
- Mode 3: direct entry at `LDRH` skips the recognized prefix. mGBA
  returns 77 using the raw ROM, but detached Java rejects that read.

The negative results are explicit coverage limits, not a claim that
those guest instructions are invalid on hardware.
