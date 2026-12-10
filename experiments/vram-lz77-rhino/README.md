# SWI 0x12: VRAM halfword LZ77 boundary audit

```sh
ARM_NONE_EABI_PREFIX=arm-none-eabi- bash experiments/vram-lz77-rhino/check.sh \
    /trusted/babel.js /trusted/rhino.jar /trusted/mgba_libretro.so
```

Uses original synthetic ARM assembly, the pinned staged Factory compiler
under actual JVM Rhino, CLI Node, and mGBA HLE. No commercial ROM or Android.
All cases compare Node/Rhino Java byte-for-byte. The translated Java is then
executed after removing the synthetic input. Halfword canaries are set
before the SWI, and the guest captures both output words and R0/R1.

- Aligned length 2, aligned length 3 away from the VRAM end, and a length-2
  write to the final physical halfword are admitted and match mGBA HLE.
- mGBA length 3 discards the unmatched literal; length 1 writes nothing.
  R1 advances by declared length, even without the final physical write.
- mGBA's odd destination (test pointer +3) writes a partial byte lane, not
  the result of an ordinary aligned pair. The detached compiler refuses it.
- At the final halfword, length 3 writes the pair and nothing across the
  mirror in mGBA, but R1 passes the VRAM end. Detached compilation refuses
  this case and length 1; their destination canaries remain intact.
- The attached Java BIOS path currently pads the odd literal with zero and
  writes an additional halfword, unlike the static detached path and mGBA.

This is oracle-scoped evidence, not a claim about every physical BIOS.
There is no production change or broadening of the byte-output WRAM fix.
