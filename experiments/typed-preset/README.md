# Typed instance preset experiment

Run `bash experiments/typed-preset/check.sh` with Node and a JDK.
This experiment uses the original synthetic images from
`experiments/instance-preset`, not an external game. Nothing here is in the emitter.

`TypedPreset` is an immutable initializer with two identified signed weights
and seven opaque words. `Live` is a bounded view of the mutable instance in
EWRAM. It performs a word read each time, and never substitutes an original
ROM value. Integer evaluation uses the same modulo-32-bit multiply/add as the
synthetic guest. The score is not a model of a complete game evaluator.

The test runs the original translated Thumb initializer and evaluator, then
initializes the same object through the typed path and compares its output to
the guest consumer. A rerun of the real translated CPU writes the original
words back; the already-created view observes the changes, including the
opaque words. A second instance keeps its own values, and a separate memory
write changes the view immediately. Overflow, immutable constructor input,
unaligned/bad addresses and untouched boundary sentinels are checked in both
layouts. This only validates the proposed representation and live-memory
contract, not compatibility or detached production output.
