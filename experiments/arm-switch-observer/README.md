# ARM switch word-read observer regression

Run `./experiments/arm-switch-observer/check.sh` with Node and a JDK.
Optional `JAVA` / `JAVAC` select launchers. The test reuses original
synthetic compiler-switch fixtures, emits detached Java using the CLI,
and removes each input before executing that variant with `new byte[0]`.

The two absolute ARM LDR-to-PC fixtures use different base and index
registers and shifts (2 and 3). The probe verifies the exact effective
address, returned value and singular event before PC assignment. It
checks that an observer may throw before dispatch, that changing CPU
registers in the observer does not change a read already made, and that
the instruction retains normal word-read scope precedence and target
alignment. Two synthetic helper resources challenge the detached
scoped-word and per-byte fallback; neither is used in product emission.
There is no claim about physical GBA bus timing or Android performance.

Relative ARM byte cases also activate a temporary overlay that changes
the selected landing, with no spurious word observer. The same typed
byte-lane helpers are used for the bounded PC-relative Thumb byte and
halfword loads; the separate Thumb halfword holdout exercises their
normal and out-of-range behavior without the original ROM.
