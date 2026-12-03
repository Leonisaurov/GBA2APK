# Synthetic keypad-repeat ownership discriminator

Run `node check.js` with Node 18+. No ROM, game input, production change,
compiler or emulator. The semantic witness contrasts two routine shapes
using active-low samples, press, repeat and partial/full release; noisy
high bits do not enter Held/Last. Distinct observable repeat streams and
address/width footprints survive relocation. Delay/rate are arbitrary and
not used as signatures. The fixture rejects rounding a +2 byte-field
owner to an unrelated aligned word. A legitimately aligned libgba shape
is not rejected just for alignment.

The contracts reflect separate families: libgba accumulates DownRepeat
and clears released bits, with byte delay/rate/count; the modeled Tonc
form filters held keys via a separate mask and emits an eligible repeat,
not libgba's accumulated output. This is a small semantic discriminator,
not a full Tonc implementation, an exhaustive recognizer, proof of a
linked version, or permission to substitute bytes. No guest disassembly
or static ownership extraction here. A translator applying this principle
needs CFG proof of input identity, count update, reachable reload and
output, then separate read-use coverage and source initialization proof
for each lane. Reject unknown uses and conflicting ownership.
