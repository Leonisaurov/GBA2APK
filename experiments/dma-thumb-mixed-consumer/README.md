# Thumb mixed-width DMA3 consumer evidence

Run `node experiments/dma-thumb-mixed-consumer/test.js`. Two relocated original
synthetic fixtures and ten negative tests exercise actual Thumb words using
the checkout's translator. The exact bounded slice checks 12-byte stride,
an LDRH count and zero branch, an LDRB mode, two address words, then a
halfword disable at DMA3 CNT_H followed by SAD/DAD word stores and the
halfword count at CNT_L. Mode bit 0 selects 0x8000 or 0x8400 via the
flags from the shift; both branches converge on the same STRH to CNT_H.
A literal's upper half cannot reach that store. Nothing executes, lowers,
or authorizes an initializer.

Optional independent local static audit:
`node experiments/dma-thumb-mixed-consumer/mixed.js /path/to/author.gba 0x08000b6c`.
ZamGBA Tilemap Collision (SHA-256 f475acec26630684dd7e4c534dffa5db8171c7154eb5e017f8cf0e40cbc1ce92)
matched that slice, with convergence at 0x08000b50 and zero-count branch
destination 0x08000b5a. The SHA identifies what was tested, not authority.
This result doesn't establish the behavior at the external zero-count
destination, who set r0/r3, exclusivity of entry, whether any DMA target
aliases the descriptor region, or how its budget is maintained.

Keep budget evidence separate. In the exact inspected title, the producer
at 0x08000ac2 reads used, 0x08000ac4 uses wrapping ADD, 0x08000ac8 reads
limit, and the subsequent unsigned CMP/BHI rejects sums above the limit.
Carry of the ADD is not tested (CMP supplies the branch flags). This is
not by itself the safer checked-add contract: need actual bounds and
provenance of the masked/shifted cost and maintained accumulator plus
absence of uncontrolled writes. Don't infer domination/coverage from a
match of this consumer alone.
