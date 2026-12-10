# Direct Sound gain across A/B and left/right/both

The shared gain diagnostic already covers A's route matrix, and A/B
mixed PSG. This smaller complement extends the independent reference's
half/full and inactive-side controls to **all** B routes, and exercises
the production Java FIFO output directly without a game compile.

```sh
JAVA=/path/to/jdk/bin/java bash check.sh /path/to/repo /path/to/classes /path/to/mgba_libretro.so
```

Node, Python/NumPy and a full JDK are required. `check.sh` pins mGBA
0.10.5 and the exact already built Game/Program class fingerprints
(source freeze `85a23044fade2e83975354e0d5278339d97518ab`). It compiles
only the probe and never starts a game in Java. mGBA runs synthetic
ARM test inputs generated in scratch by the existing fixture builder.
No ROM, PCM capture, class files or other outputs are distributed.
No changes are made to the repository code or runtime options.

Java uses one positive FIFO sample and verifies gain in mono, not
separate stereo channels. mGBA checks each 512 Hz spectrum against
its own full route, and opposite sides are silent. Neither test
equates the two PCM scales, checks listening experience, nor validates
hardware or the Android adapter. PSG and cross-channel summing are
not new claims of this experiment.
