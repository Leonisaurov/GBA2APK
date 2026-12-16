# Snek v1.1 simultaneous direction replay

Reuses pinned detached Snek Java output from revision
`9b41723d3e0f330ffed18ffaee34a4b8390ec976`. Run:

```sh
bash check.sh JAVA 'FROZEN_CLASSES:FROZEN_GENERATED_RESOURCES' MGBA_LIBRETRO PINNED_AUTHOR_ROM SCRATCH_DIRECTORY
```

For a fresh compilation using the current translator with an empty profile,
run `java/check-snek-detached.sh --directions PINNED_AUTHOR_ROM MGBA_LIBRETRO`
from the repository root. The launcher removes the input cartridge after
translation and runs the same independent stock/Java checks below. The
expected timing difference remains a documented observation, not an accepted
claim of cycle parity.

After translation, the author ROM is used only by mGBA. The JVM creates a fresh empty cartridge for every run and checks
the detached program identity. No translated game contents or save
are part of this experiment. It reads head coordinates after each
completed frame of the initial game and stops at 260/268 frames.
Start is held for input indices 120–129; the direction mask begins at
index 201. Input indices are zero-based, printed event frames one-based.

* Held controls, first four movements: 20/20 coordinates across Up,
  Up+Down, Left+Right, Up+Left and Up+Right. Up travels vertically,
  either opposing pair maintains the original direction, and the
  two diagonals alternate their two axes.
* Releasing at index 250 in both: 18/20. The fourth step with a
  diagonal is horizontal in detached JVM but vertical in mGBA.
  Moving release only in mGBA to index 258 makes both fourth
  coordinates match. This local control supports a sampling-phase
  explanation, not proof of equal timing or identical general policy.

Board entry is mGBA F199 versus JVM F198; corresponding movement
events in this window are +8 in mGBA. The test compares event order
rather than deeming those frames equal. The JVM guest's direction
path reads active-low KEYINPUT, selects the axis perpendicular to
the current heading and compares exact single-direction bits.
This does not cover other start timings, menus, difficulty modes,
image/audio parity, Android or overall game compatibility.

The same command sweeps paired release indices 247–252 (Java) and
255–260 (mGBA) in both diagonals: all four coordinates match for each
pair when measured at movement events. This widens the local sampling
witness beyond a single offset. It does not identify the exact
transition edge or establish a global eight-frame offset.
