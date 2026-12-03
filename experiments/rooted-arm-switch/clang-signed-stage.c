#define ARM_CASE(N,V) case N: __asm__("mov %0, #" #V : "=r"(v)); break
void jump(unsigned i,volatile int *out){
unsigned v;
switch(i){
ARM_CASE(0,13);ARM_CASE(1,29);ARM_CASE(2,37);ARM_CASE(3,45);ARM_CASE(4,77);
#ifdef SIDE_ENTRY
case 5: __asm__("b jump+12"); __builtin_unreachable();
#else
ARM_CASE(5,17);
#endif
ARM_CASE(6,53);ARM_CASE(7,21);
default:v=240;break;
}
*out=v;
}
