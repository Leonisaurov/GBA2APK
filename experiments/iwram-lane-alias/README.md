# IWRAM mirror as a discriminator for four-lane CRT initialization

Run against the already compiled detached Game/Program JVM classes.
No game logic is dispatched, and the constructor receives zero bytes.
Only the probe is compiled; the test does not use or reconstruct a ROM.

```sh
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
java -Xmx96m -XX:ActiveProcessorCount=1 -m jdk.compiler/com.sun.tools.javac.Main \
    -cp "$CLASS_PATH" -d "$tmp" AliasProbe.java
java -Xmx96m -XX:ActiveProcessorCount=1 -cp "$CLASS_PATH:$tmp" com.gba2apk.game.AliasProbe
```

The app loader must load both classes (source-file launch loads the
probe separately and cannot access package-private methods). Run on
the existing runtime at 85a2304, with a word observer. Compare
the production known CRT store helper with direct production
word store. Assert exactly one initial observer write, same two
subsequent observed reads, and actual signed/unsigned lane values
through IWRAM aliases. Writing only lane 2 by the +0x8000 alias changes
the canonical word from 0x02ada501 to 0x027ca501; neighbors are intact.
A separate unknown CRT word permits lane 2 once explicitly overwritten
but fails all three untouched byte reads and the mirrored word read.
Original test values have no relation to game data.

This establishes Java runtime access/monitoring parity for this
control, not the compiler's recognition, emitted Thumb instruction
retirement/cycle accounting or a hardware mGBA comparison.
