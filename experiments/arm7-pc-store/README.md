# ARM7TDMI PC-source store witness
The generated cartridges test the separately phased PC source used by word
STR and STM on the GBA, compared with an ordinary ARM MOV reading PC. Each
relocation exercises 80 cases in EWRAM/IWRAM: pre/post and immediate/register
offsets, increment/decrement before/after STM, and unconditional or taken and
skipped EQ/NE stores. Each case records the writeback register, an ordinary
PC read at a different site, and five sentinel-controlled destination words.

`./check.sh /path/to/trusted/mgba_libretro.so --mutation-control` requires
mGBA 0.10.5, Node, Python, and a JDK. Run the oracle before deleting the ROM;
then start the detached Java output cold. Check the translation audit and all
seven observations against a separate address formula. The optional isolated
mutant changes only the STR/STM PC data from instruction address +12 to +8
and must fail in every taken case without affecting skipped cases.
No commercial ROM, Android run, unaligned data, or unpredictable encoding
is involved; this does not claim ARM versions other than the GBA ARM7TDMI.
