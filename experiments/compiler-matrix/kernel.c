typedef unsigned int Word;
_Static_assert(sizeof(Word) == 4, "32-bit word ABI");

Word kernel(const volatile Word *src, volatile Word *dst) {
    Word acc = 0;
    for (unsigned i = 0; i != 4; ++i) {
        Word v = src[i];
#ifdef MATRIX_BRANCH
        /* Spell the arithmetic right shift with defined unsigned operations. */
        if (v & 1u) v ^= 85u;
        else v = (v >> 2) | ((v & 0x80000000u) ? 0xc0000000u : 0);
#endif
        dst[i] = v;
        acc ^= v;
    }
    return acc;
}
