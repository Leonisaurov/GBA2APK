# BGX real holdout: isolated visible-entry pilot

Use the frozen detached 91-block BGX classes built on runtime
`88b948a77e429ac69732a05136d18109b03d7ded`. Retrieve that exact
revision's `java/src/com/gba2apk/game/Game.java` as a local input
and run:

```sh
bash check.sh FROZEN_CLASSES FROZEN_RESOURCES PINNED_GAME_JAVA SCRATCH_DIRECTORY
```

The runner checks exact source, Program.class and Game.class identities
and layers small source edits over the original experimental overlay.
Program's original author ROM SHA must be
`4c27a5091974980b73128bbe5ba86c99ab6779b649352e5973363e0b17dcf304`,
but **no ROM is read** by this runner; the detached Game gets zero bytes.
No full Game.java, game binary, translated artifacts or capture are bundled.

Only F12 is inspected. Default keeps the bright stripe at x0 every row.
Both explicit tie policies give x0 in row 0 and x129 in the remaining
159 rows, and both experimental frames agree pixel-for-pixel with each
other. The two policies were tested independently, not selected by
screenshot. The new stripe positions agree with the separate author
geometry diagnostic, not with mGBA 0.10.5 and not with a hardware capture
made here. Exact cycle, latch edge/order, subline sampling and general
compatibility remain unresolved.

The pilot admits only this shape: DMA0 one-shot, count 240, canonical
IWRAM source and fixed BG2X low halfword, while rejecting armed/queued
competitors. It removes the synthetic test-only 219-cycle delay and
initializes row zero. It is still an isolated shape exercise, not a
production policy, mixed bus arbitration model or claim about IRQ
handler behavior on real hardware.
