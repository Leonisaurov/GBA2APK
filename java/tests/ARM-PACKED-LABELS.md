# Packed result labels for the existing ARM NUL glyph painter

The wrapper restores an immediate index saved across the title painter and
computes each enabled suffix as a literal base plus index multiplied by five.
The recognizer accepts only the existing verified printer/wrapper shape,
the exact suffix-producing instructions, and independent direct callers
that publish the immediate index and an already verified title. Each
four-byte label and its NUL must fit before the next independently published
boundary; glyph IDs must fit the existing font. It does not recover the
whole bank by scanning printable bytes or map bytes at the general bus.

`node tools/tests/arm-nul-glyph.js <temp-directory>` checks the original
families and two layouts of the indexed witness. Negative controls change
the index, the R2 save/restore, the address calculation or the terminator;
adjacent but unwitnessed labels remain absent. No game ROM is used in this
fixture.

Separate 24-frame bounded JVM run on public ARMwrestler, with typed CRT,
local ARM dispatch and mono glyphs: its second selection crosses the earlier
text gap at 0x0800382b. Before completing displayed frame 9 it reaches a new
failure, an ARM cartridge word read at 0x080021ac in block 0x080010d0.
That second instruction family is deliberately unchanged here. No APK.
