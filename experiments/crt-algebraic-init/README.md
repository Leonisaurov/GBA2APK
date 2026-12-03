# Algebraic initializer receipt (original Node fixture)

Run `node experiments/crt-algebraic-init/check.js`. No ROM, emulator
or build is used. The closed fixture has two explicitly enumerated
paths and an independent source-level law: its endpoint must equal
the geometrically defined total of 16 cells by 8 rows by 4 units.
The law is not an observed guest value or an assertion supplied by
untrusted metadata. Both paths imply 3*x + 7 = 512 in the ring of
32-bit words. The verifier derives the unique x using the inverse of
odd coefficient 3 modulo 2^32. The assembly shape, address and
initializer bytes are not inputs.

Negatives include even coefficient (more than one possible seed),
an assignment that overwrites the initial state entirely, disagreeing
paths, a missing path, an otherwise plausible observed endpoint without
the law, missing law, and an unproven alias. A later constant store can
show a known state after that store; it cannot identify the overwritten
initial state.

The optional static case inventory runs with a separately supplied
public Apotris 4.2.0 and the historical unflagged narrow Java and the
historical wider Java artifacts:

```sh
node experiments/crt-algebraic-init/apotris.js /path/to/public/Apotris.gba \
  /path/to/historical-narrow-java /path/to/historical-wider-java
```

The field at relative +0x2c has at least two typed reads (08037e34
and 08037e8a) and two writes (08037e8e writes the old word plus
an input; 080174bc stores the locally established value 1 through the
base of a containing record). The three local live decode corridors
and corresponding existing generated reads/writes match. These are
lower bounds, not an exhaustive alias analysis or a claim that a
particular block runs first. The scanner forbids reading the original
initializer word while checking instruction/callsite bytes. It does
not find a semantic endpoint law, a closed cycle with known increments,
or a dominance proof that would allow replacing the incoming CRT state.

For a production receipt one would need an independently justified
state law, CFG/alias/phase closure from reset through the first required
observation and all relevant alternatives, and exact modular transfer
effects (including intervening stores, IRQ and observer constraints).
Finding a later store of 1 or an initialized zero pattern supplies none
of those things. Even a proof of a dominating later overwrite is not
a proof of the original initializer, and does not license eliding
observable bus transfers. No policy or data is changed here.
