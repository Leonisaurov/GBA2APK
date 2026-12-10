/* Original ARM fixture; the cart image and the host proof metadata have
   independent linker sections. No diagnostics or table rewriting on GBA. */
typedef unsigned char u8;
typedef unsigned short u16;
typedef unsigned u32;
#define OFF(T,member) __builtin_offsetof(T,member)
#define SECTION(name) __attribute__((section(name),used))
struct Row { const void *src; volatile u32 *dst; u32 control; };
_Static_assert(sizeof(struct Row)==12 && OFF(struct Row,dst)==4 && OFF(struct Row,control)==8,"ARM ABI");
#ifdef PARTIAL
struct Source0 { u32 first; u8 low; u16 high; };
_Static_assert(sizeof(struct Source0)==8 && OFF(struct Source0,high)==6,"deliberate padding");
const struct Source0 source0 SECTION(".crt.source0")={0x13002040,0xaa,0x55bb};
#else
struct Source0 { u32 first, second; };
const struct Source0 source0 SECTION(".crt.source0")={0x13002040,0x55bb00aa};
#endif
const u32 source1 SECTION(".crt.source1")=0x992c77d0;
const struct Row rows[] SECTION(".crt.rows")={
    {&source0,(volatile u32 *)0x02000080u,0x04000002u},
#if defined(BAD_CONTROL)
    {&source1,(volatile u32 *)0x02000100u,0x04000003u},
#elif defined(ALTERNATE)
    {&source1,(volatile u32 *)0x02000100u,0x04000001u},
#else
    {&source1,(volatile u32 *)0x02000100u,0x05000003u},
#endif
    {0,0,0}
};
struct Span { const void *base; u32 offset, width; };
#define FIELD(s,member) {&(s), OFF(__typeof__(s),member),sizeof((s).member)}
const struct Span witness[] SECTION(".witness")={
    FIELD(source0,first),
#ifdef PARTIAL
    FIELD(source0,low), FIELD(source0,high),
#else
    FIELD(source0,second),
#endif
    {&source1,0,sizeof(source1)}
};
void apply(const struct Row *r){
    for(;r->src;r++){
        register const void *r0 __asm__("r0")=r->src;
        register volatile u32 *r1 __asm__("r1")=r->dst;
        register u32 r2 __asm__("r2")=r->control;
        __asm__ volatile("svc #0x0b0000" : "+r"(r0),"+r"(r1),"+r"(r2) : : "r3","memory","cc");
    }
}
