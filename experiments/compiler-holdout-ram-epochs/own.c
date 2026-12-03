typedef unsigned int u32;
__attribute__((section(SECTION))) u32 SYMBOL(u32 x){
    return (x*5u)^MASK;
}
