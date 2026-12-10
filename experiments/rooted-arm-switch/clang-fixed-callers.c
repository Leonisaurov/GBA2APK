/* Compiled separately from clang-tail.c: these are genuine ABI calls. */
typedef unsigned u32;
extern void jump(unsigned, volatile int *);
void caller_a(u32 i) { jump(i, (volatile int *)0x02000000u); }
void caller_b(u32 i) { jump(i, (volatile int *)0x02000100u); }
#ifdef THIRD
void caller_c(u32 i) { jump(i, (volatile int *)THIRD); }
#endif
