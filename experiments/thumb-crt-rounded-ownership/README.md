# Thumb CRT rounded word transfers: distinguish data from code

```sh
bash experiments/thumb-crt-rounded-ownership/check.sh /trusted/mgba_libretro.so
```

An original ARM-to-Thumb startup calls one helper twice with literal R1
source, R2 destination and R4 logical end. A five-byte data span
physically copies two words and returns advanced R1/R2. A distinct
four-byte copy is then used as a Thumb branch target and returns the
marker that proves the copied function actually executed. mGBA verifies
one cold fixture with no production tool changes. The fixture is not a
complete modern GNU CRT layout, so it must not match that recognizer
merely because the loop has an equivalent shape.

The standalone assertions only check explicitly bound fixture spans and
owners. They refuse alias, source truncation after rounding, overflow,
missing neighboring scalar access, inconsistent owner, incorrect mode
and out-of-span root. They are neither a compiler matcher nor an
authorization to serialize unidentified cartridge content. No game
bytes, translated resources, or screenshots are included.

Production implication: recognizing the copy transport does not type the
transferred content. A closed devkitARM startup can have a data record
with mutable scalar defaults and bounded pointers, alongside a separate
IWRAM code transfer. Those owners need separate proofs; the first
unproved read must continue to refuse, regardless of the copy length.

## Optional mutable scalar candidate

`bash experiments/thumb-crt-rounded-ownership/check-scalar-owner.sh`
constructs two original relocated owner pairs. The deliberately
narrow proof ties one word to a two-branch signed clamp writer and the
same-slot gain reader with factor 28. It generates the initial value
from the bound encoded in the setter, requiring the data declaration
to agree, rather than retaining the word or surrounding bytes. An
exact CRT writeback guard still binds source, destination, remaining
length, caller link, and logical end. The next advancing cursor is
unadmitted even with consistent registers. The actual emitted Java
helper is tested for two cap values and rejects every queried other
lane. Extra direct and interior evidence is refused; this does not
claim global absence of computed aliases.

Default `collect(rom)` and all production arguments are unchanged.
The experimental caller must explicitly use
`collect(rom,{experimentalScalarGain:true})`. This worktree candidate
does not expose a production flag or prove startup completion for any
game. The recognized first word remains ordinary mutable RAM after
initialization; a future full integration should observe an actual
setter write/readback after installation.
