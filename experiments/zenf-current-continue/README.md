# ZenF: Continue and cursor movement without a runtime cartridge

This is a source-only harness regression of the author-published Rust/agb
ZenF title. Supply already-built detached Java classes including Program and
Headless, from the current compiler experiment verified at
`8597696bc3dca24e55ced5d8a9232b737f1b1afa`. The script reads the ROM SHA-256
stamp and detached flag from Program; it does not read or accept a ROM. The
stamp identifies the input, not the compiler revision: record the provenance
of the classpath separately.

Run with Python 3.9+ and a full Java 17+ JDK (a tiny Java source-mode probe
checks the stamp):

```sh
python3 experiments/zenf-current-continue/replay.py \
  --java /path/to/jdk/bin/java --classpath /path/to/existing/classes \
  --board-sram /local/advanced/board.sav --tower-sram /local/wide.sav
```

These are two **different** previously prepared local battery saves, not
snapshots. The exact SHA-256 values are pinned separately in the script:
the board save from the advanced replay fixture gives the visible Continue
contrast, whereas the wide/tower save is the seed for the movement fixture.
Substituting the former for the latter can leave the image unchanged despite
dispatch counts changing. Neither fixture, image, class file, nor ROM is
included. Only the supplied local saves are read; temporary captures are
discarded and no save is written. The script does not rebuild game classes.

* Both board and no-save cold branches complete 100 frames with identical
  Continue keys. At F70 loaded board and menu differ by 37,144 of 38,400
  pixels; both match the historical 2030786 images.
* The tower branches use the exact same SRAM and Continue keys, and have
  identical images at F70. Only one gets later directional presses. Both
  reach F140; there are 76 changed pixels in the inclusive box x10–38,
  y6–34, and the active F70/F140 images match the historical tower replay.

These are tested JVM harness interactions with zero runtime cartridge bytes.
They do not establish the rest of ZenF, fresh save generation, audio parity,
APK operation, Android permissions, or real hardware behavior. A changed
reference capture intentionally fails, even if it might be a valid change.
