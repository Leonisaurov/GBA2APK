# KEYINPUT emitted-form recognition bridge

`node check.js` verifies an isolated extractor using two original
Java-emitter-form instruction sequences with relocated IWRAM and
register renaming. These are synthetic text fixtures, not assemblies
or complete emitted methods; no ROM, title/source names or hashes enter
the extractor. It derives the KEYINPUT halfword source, inversion and
zero-extended low ten bits, plus an unaligned owner word's byte
read / distinct byte write at offset +2. It rejects wrong GPIO/KEYCNT,
positive polarity, 11 bits, non-IWRAM, adjusted/rounded owner, shifted
write and unknown actions. All 16 negatives fail closed.

This is a straight-line candidate, not proof that the KEYINPUT value
controls the counter branch; the small fragment has no full repeat
output and makes no ownership claim for the neighboring lanes. It
does not validate linked initializers or authorize generating bytes.
The real emitter uses branches and additional ALU operators; do not
drop those operations from a real method to make it match. Next step
is a bounded CFG/dataflow proof tying the active-low result to Held,
then tracking the two counter assignments along actual successor edges.
