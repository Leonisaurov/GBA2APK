/* Force GCC to keep code cases rather than fold the constants into a data
 * value lookup. No handwritten dispatch instructions in the positive. */
#define CASE(index, value) case index: asm volatile("":::"memory"); *out=value; break
void jump(unsigned index, volatile int *out) {
    switch (index) {
        CASE(0,38); CASE(1,19); CASE(2,23); CASE(3,25); CASE(4,77);
#ifdef SIDE_ENTRY
        /* For the pinned compiler this enters the real LDRB, skipping CMP.
         * The runner verifies the linked offset against the staged audit. */
        case 5: asm volatile("b jump+12"); __builtin_unreachable();
#else
        CASE(5,34);
#endif
        CASE(6,48); CASE(7,63);
        default: asm volatile("":::"memory"); *out=240;
    }
}
