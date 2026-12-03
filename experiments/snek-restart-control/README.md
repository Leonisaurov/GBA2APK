# Snek v1.1 public author holdout: Start after a wall collision

Use the existing pinned detached translation classes, not a ROM file:
java -Xmx320m -XX:ActiveProcessorCount=1 -cp frozen/classes:frozen/gen Probe.java

Author asset SHA-256 is asserted from Program, and each branch constructs
its own empty runtime cartridge. Bounded JVM logic-only replay, 560
frames and at most 700000 dispatches per frame. No images, Android,
whole-game or emulator-parity claims, no bundled content.

The source-launch equivalent on installations without the full JDK
release data is:
java -Xmx320m -XX:ActiveProcessorCount=1 -cp frozen/classes:frozen/gen -m jdk.compiler/com.sun.tools.javac.launcher.Main Probe.java

Both arms reach F198 Start, F231 Up, F295 wall, F378 title/reset. The
active branch receives Start pulses at frame inputs 400..405, 420..425,
etc. It restarts F498 and moves F532. The matched branch receives none
after reset, and is still at title on F560. The Java source-launch
probe was executed in memory; this source copy has the same assertions.
