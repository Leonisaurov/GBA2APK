typedef void (*Entry)(unsigned, volatile int *, unsigned);
extern void tail_entry(unsigned, volatile int *, unsigned);
#if defined(CALLBACK)
static Entry volatile target_slot = tail_entry;
#endif
void entry_source(unsigned value, volatile int *out, unsigned bias) {
#if defined(CALLBACK)
    target_slot(value, out, bias);
#elif defined(DYNAMIC)
    (*(Entry volatile *)0x03000000u)(value, out, bias);
#else
    tail_entry(value, out, bias);
#endif
}
