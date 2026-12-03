# Mixed GNU CRT initializer contract (original semantic holdout)

Run `JAVA=/path/to/java bash check.sh` with Node and a full JDK. No ROM,
game asset, generated binary, JIT CPU interpreter or production change.
The three fixtures each assemble four separately typed lanes in a
different order than their physical layout. Byte consumers read Boolean,
unsigned, signed and enum state separately. Writes mutate two lanes and
check the untouched neighbors. The Java witness models one bus-visible
word store and separate load and store retirements: initialization is
not four externally visible byte writes, nor is it silently done before
the modeled load. The model's counters are abstract retirements, not
hardware cycle counts.

Proof metadata is fixture input. This does not infer it from real Thumb
code, and it does not establish the scheduler's timing/interrupt state.
Cases with absent or opaque lanes, duplicate offsets, invalid lane values,
pointer escape or an unclassified word consumer refuse the new path.
A proved lane alone is insufficient to substitute the CRT word read:
fallback must preserve the original exact semantics (or fail closed in
strict detached mode), not fill the unproved neighbor with zero. There is
no rule keyed by title or PC.
