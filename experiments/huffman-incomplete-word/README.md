# Huffman output shorter than a BIOS word

```sh
bash experiments/huffman-incomplete-word/check.sh /trusted/mgba_libretro.so
```

Runs one original ARM SWI 0x13 fixture. Its declared output length is
three bytes; the two-leaf tree supplies alternating `0x15,0x63`. mGBA
0.10.5 writes a full word `0x63156315` and advances destination R1 by
four. The fourth byte is **decoded**, not zero-filled. Both adjacent
words stay unchanged; R0 advances over the one source word. The same
resource is not lowered by the stock compiler. An in-memory inspection
with only header size changed from three to four proves the tree,
bitstream and canonical destination otherwise qualify.

The static Huffman lowerer and Java's attached Huffman handler restrict
length to a whole number of words. This is a real gap relative to this
mGBA HLE fixture, but not yet evidence for a production change: a width
bound must cover the rounded store, sufficient symbols must be provable,
and physical-BIOS behavior has not been established. GBATEK documents
32-bit stores and recommends padding. It does not prove the exact
fourth decoded byte or cursor behavior for every input.

Existing RLE-to-VRAM SWI 0x15 fixtures already include a declared
five-byte stream at an aligned destination; tests expect complete
halfwords, no store for the unmatched byte, then padding to the word
boundary. The odd destination is separately prevented by the existing
halfword alignment guard. Those RLE behaviors are not generalized from
the Huffman fixture and are not rerun by this check.
