/* vectors.c — generado por gen_vectors.js. NO editar. */
/* Ejecuta N instrucciones ARM traducidas y emite el estado final. */
typedef unsigned int u32;
typedef unsigned short u16;
typedef unsigned char u8;
typedef unsigned long long u64;

u32 R[16];
u32 CPSR;
#include "gba_ops.h"

#define MEMSZ 0x2000
#define MEMMASK (MEMSZ-1)
static u8 MEM[MEMSZ];
/* Accessores de memoria: little-endian con enmascaramiento por byte,
   idénticos al modelo JS (memRead/memWrite). Sustituyen a los del runtime. */
u32 gba_rw(u32 a){ a&=MEMMASK; return (u32)MEM[a] | ((u32)MEM[(a+1)&MEMMASK]<<8) | ((u32)MEM[(a+2)&MEMMASK]<<16) | ((u32)MEM[(a+3)&MEMMASK]<<24); }
void gba_ww(u32 a, u32 v){ a&=MEMMASK; MEM[a]=v&0xff; MEM[(a+1)&MEMMASK]=(v>>8)&0xff; MEM[(a+2)&MEMMASK]=(v>>16)&0xff; MEM[(a+3)&MEMMASK]=(v>>24)&0xff; }
u8  gba_rb(u32 a){ return MEM[a&MEMMASK]; }
void gba_wb(u32 a, u8 v){ MEM[a&MEMMASK]=v; }
u16 gba_rh(u32 a){ a&=MEMMASK; return (u16)((u16)MEM[a] | ((u16)MEM[(a+1)&MEMMASK]<<8)); }
void gba_wh(u32 a, u16 v){ a&=MEMMASK; MEM[a]=v&0xff; MEM[(a+1)&MEMMASK]=(v>>8)&0xff; }
u32 gba_swi_dummy; void gba_swi(u32 n){ gba_swi_dummy=n; }
/* semilla de memoria por vector: misma fórmula que gen_vectors.js */
static void seed_mem(u32 s0){ u32 s=s0; for(int i=0;i<MEMSZ;i++){ s^=s<<13; s^=s>>17; s^=s<<5; MEM[i]=(u8)(s&0xff); } }

/* Semihosting robusto: mueve operandos a x0/x1 dentro del asm y declara
   clobbers, para que funcione a cualquier nivel de optimización. */
__attribute__((noinline)) static long sh_call(long op, long arg){
  long ret;
  __asm__ volatile("mov x0, %1\nmov x1, %2\nhlt #0xf000\nmov %0, x0"
    : "=r"(ret) : "r"(op), "r"(arg) : "x0","x1","memory","cc");
  return ret;
}
static void sh_write0(const char* s){ sh_call(0x04,(long)s); }
static void sh_exit(int c){ sh_call(0x18, 0x20026|(c&0xFF)); for(;;){} }

static char hexd[]="0123456789abcdef";
static void append_hex(char* b, int* p, u32 v){
  for(int i=0;i<8;i++){ b[(*p)++]=hexd[(v>>(28-4*i))&0xF]; }
}
static void append_hex64(char* b, int* p, u64 v){
  for(int i=0;i<16;i++){ b[(*p)++]=hexd[(int)((v>>(60-4*i))&0xF)]; }
}
static void append_str(char* b, int* p, const char* s){ while(*s){ b[(*p)++]=(*s++); } }
/* hash FNV-1a 64 de la memoria — debe coincidir con ref.hashMem */
static u64 mem_hash(void){ u64 h=0xcbf29ce484222325ULL; for(int i=0;i<MEMSZ;i++){ h^=(u64)MEM[i]; h*=0x100000001b3ULL; } return h; }

static void __attribute__((noinline)) vec_0(void){
  seed_mem(0x00000008u);
  R[0]=0xe0216d25u;R[1]=0x7d3f5707u;R[2]=0x6c2fe1e8u;R[3]=0x924815c1u;
  R[4]=0x8ef04a99u;R[5]=0x73c98048u;R[6]=0x3bd494a8u;R[7]=0x81764108u;
  R[8]=0x63bbd1c3u;R[9]=0x29f41d42u;R[10]=0xe1d285ecu;R[11]=0x9c8b763bu;
  R[12]=0xbbce0cbdu;R[13]=0x316ba3b1u;R[14]=0xe6a986dfu;R[15]=0x183c3126u;
  CPSR=0x50000010u;
  if (gba_cond(0xb, CPSR)) { gba_dp(0xb020e3a2, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_1(void){
  seed_mem(0xa2598adbu);
  R[0]=0xffaf3e1eu;R[1]=0x15f2b728u;R[2]=0x21e542c3u;R[3]=0xbe1e25bdu;
  R[4]=0x2f9ea5c9u;R[5]=0x9fd7731au;R[6]=0x473573c0u;R[7]=0xc0e26ba6u;
  R[8]=0x3f44c0cdu;R[9]=0x4cf4df03u;R[10]=0x3581c5a9u;R[11]=0xaba88553u;
  R[12]=0xdb5a2292u;R[13]=0x7e020fd6u;R[14]=0xc0e2d56au;R[15]=0xd3bb51edu;
  CPSR=0x80000010u;
  if (gba_cond(0x9, CPSR)) { gba_dp(0x9386150e, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_2(void){
  seed_mem(0x449114aau);
  R[0]=0x8d96d605u;R[1]=0xbd9de86eu;R[2]=0x12952ce6u;R[3]=0x5630db22u;
  R[4]=0xe7c30c88u;R[5]=0x4c143b81u;R[6]=0xa7e43853u;R[7]=0x3d274ca4u;
  R[8]=0x42c8f95du;R[9]=0xe18d822cu;R[10]=0x68cd73c8u;R[11]=0x103982d2u;
  R[12]=0x2c198e83u;R[13]=0xa4f5ec87u;R[14]=0x35c50695u;R[15]=0x37e5efdeu;
  CPSR=0xc0000010u;
  if (gba_cond(0x6, CPSR)) { gba_dp(0x61c4d95d, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_3(void){
  seed_mem(0xe6ea9f7du);
  R[0]=0x90748be1u;R[1]=0x201dc7c5u;R[2]=0x844fdd57u;R[3]=0x83455605u;
  R[4]=0x1939ba27u;R[5]=0xe1d4ee39u;R[6]=0xfe6df630u;R[7]=0x55d11ac5u;
  R[8]=0xa7b9b1a1u;R[9]=0xa0397587u;R[10]=0x5fbc0aa3u;R[11]=0x03e73f37u;
  R[12]=0x643b8bd7u;R[13]=0xbd6d4f97u;R[14]=0x876b1ed8u;R[15]=0x72b27c80u;
  CPSR=0x90000010u;
  if (gba_cond(0xd, CPSR)) { gba_dp(0xd0137a43, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_4(void){
  seed_mem(0x892219ccu);
  R[0]=0x5655990au;R[1]=0x4bee5db0u;R[2]=0x8b542e1cu;R[3]=0xdc6283b7u;
  R[4]=0x0e9f121du;R[5]=0x774bca13u;R[6]=0xcf3c0ff7u;R[7]=0x969bda56u;
  R[8]=0x57f37b7eu;R[9]=0x2b084130u;R[10]=0x46e44447u;R[11]=0x03fb2d51u;
  R[12]=0xac76f159u;R[13]=0x39e0e697u;R[14]=0x837095ceu;R[15]=0xa8e5386au;
  CPSR=0xf0000010u;
  if (gba_cond(0x6, CPSR)) { gba_dp(0x60bf0c89, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_5(void){
  seed_mem(0x2b7ba39fu);
  R[0]=0xf4abbe02u;R[1]=0xee13c957u;R[2]=0x701abbabu;R[3]=0xca96cb9cu;
  R[4]=0x6f4d0faeu;R[5]=0x19a236b2u;R[6]=0xb1ff7808u;R[7]=0x8134b997u;
  R[8]=0xd6cc0014u;R[9]=0x8f1bc513u;R[10]=0x008d872fu;R[11]=0xbd605c7bu;
  R[12]=0x6b0c068cu;R[13]=0x906c1f22u;R[14]=0x62828a26u;R[15]=0x4b0c2b65u;
  CPSR=0x00000010u;
  if (gba_cond(0x7, CPSR)) { gba_dp(0x730743bf, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_6(void){
  seed_mem(0xcdb32a6eu);
  R[0]=0xdb2d4245u;R[1]=0x1fdea517u;R[2]=0xa4f7b589u;R[3]=0x1a9129eau;
  R[4]=0xca22b1bcu;R[5]=0x1eb50976u;R[6]=0x4ce6c1dbu;R[7]=0x0f6f1d15u;
  R[8]=0x757b2513u;R[9]=0x2af0f21fu;R[10]=0xa2d20086u;R[11]=0xba9b0d07u;
  R[12]=0xbc4413dau;R[13]=0xf9d6d465u;R[14]=0x4816dcc8u;R[15]=0xe272b4efu;
  CPSR=0x20000010u;
  if (gba_cond(0x1, CPSR)) { gba_dp(0x1274c565, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_7(void){
  seed_mem(0x6f8cb431u);
  R[0]=0x42e16509u;R[1]=0xa64e3709u;R[2]=0x754bcc9eu;R[3]=0x97d954b2u;
  R[4]=0x14a988b5u;R[5]=0x9258772au;R[6]=0x0b1dd7f4u;R[7]=0x8d8d6fa5u;
  R[8]=0x2f422cb9u;R[9]=0x307203b3u;R[10]=0x708f2d91u;R[11]=0x329a26efu;
  R[12]=0xbeb8444cu;R[13]=0x700df5d4u;R[14]=0x185ac36fu;R[15]=0x46d76df4u;
  CPSR=0xc0000010u;
  if (gba_cond(0x1, CPSR)) { R[3] = R[14] * R[6] + R[7]; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_8(void){
  seed_mem(0x11c43e80u);
  R[0]=0x4a60016cu;R[1]=0x03f92d0au;R[2]=0xed57bae6u;R[3]=0x5b658b83u;
  R[4]=0xa8a9cfa9u;R[5]=0xbac7c7e7u;R[6]=0x055bd9bau;R[7]=0xb3f8770cu;
  R[8]=0x1e231980u;R[9]=0x000000e5u;R[10]=0xd1ec4bf0u;R[11]=0x4ade9099u;
  R[12]=0x817de31fu;R[13]=0x9eddaf90u;R[14]=0x4ed8fae7u;R[15]=0x61027685u;
  CPSR=0xd0000010u;
  if (gba_cond(0x7, CPSR)) { { uint32_t _b9=R[9]; R[6] = gba_rb(_b9); R[9] = (_b9 + 236); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_9(void){
  seed_mem(0xb01db953u);
  R[0]=0x3a5336d1u;R[1]=0xcdae2a35u;R[2]=0x15f94661u;R[3]=0x000004bau;
  R[4]=0x3a4b69cfu;R[5]=0xb926ecb6u;R[6]=0xf2b3c32eu;R[7]=0xd0110ee5u;
  R[8]=0xc8789663u;R[9]=0x8c287c19u;R[10]=0xf6c7244cu;R[11]=0x5b9b000bu;
  R[12]=0x48d5c506u;R[13]=0xfed55abcu;R[14]=0xe5dcffddu;R[15]=0x3ecb3b0eu;
  CPSR=0x60000010u;
  if (gba_cond(0x8, CPSR)) { { uint32_t _t = gba_rb(R[3]); gba_wb(R[3], R[8]); R[3] = _t; } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_10(void){
  seed_mem(0x52554322u);
  R[0]=0x00000408u;R[1]=0x977d1a8au;R[2]=0xb1a4531cu;R[3]=0x433e111fu;
  R[4]=0xa2a403b1u;R[5]=0x789469d8u;R[6]=0x4042f2efu;R[7]=0xddfca1e0u;
  R[8]=0x71d02500u;R[9]=0xdb73e8b8u;R[10]=0x6afc4acau;R[11]=0x97059818u;
  R[12]=0xa4d7c97bu;R[13]=0xe2e87767u;R[14]=0x6c974dc5u;R[15]=0x20d5c512u;
  CPSR=0x90000010u;
  if (gba_cond(0x4, CPSR)) { { uint32_t _b0=R[0]; gba_ww((_b0 + 0), R[1]); gba_ww((_b0 + 4), R[2]); gba_ww((_b0 + 8), R[3]); gba_ww((_b0 + 12), R[4]); gba_ww((_b0 + 16), R[5]); gba_ww((_b0 + 20), R[6]); gba_ww((_b0 + 24), R[9]); gba_ww((_b0 + 28), R[10]); gba_ww((_b0 + 32), R[13]); gba_ww((_b0 + 36), R[14]); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_11(void){
  seed_mem(0xf4aecdf5u);
  R[0]=0x3bdd601eu;R[1]=0x6c0c15d1u;R[2]=0x00000011u;R[3]=0x4b120f0eu;
  R[4]=0x548a8497u;R[5]=0x8714b5fbu;R[6]=0x24d078eeu;R[7]=0x52780c08u;
  R[8]=0x2cdd9b74u;R[9]=0x0000000cu;R[10]=0x9f0e0f36u;R[11]=0x83f4e802u;
  R[12]=0xc0604878u;R[13]=0xe485352fu;R[14]=0x063e73dfu;R[15]=0xc0f4885du;
  CPSR=0x60000010u;
  if (gba_cond(0x6, CPSR)) { { uint32_t _b9=R[9]; uint32_t _o9=gba_shift_off(R[2], 3, 31); R[10] = gba_rw((_b9 - _o9)); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_12(void){
  seed_mem(0x96e65444u);
  R[0]=0xfc632020u;R[1]=0x00000100u;R[2]=0x0000006bu;R[3]=0x1c5904e3u;
  R[4]=0xa46a2aa1u;R[5]=0xc6febdfeu;R[6]=0x396fde9eu;R[7]=0x953c07c0u;
  R[8]=0xad45a962u;R[9]=0x15554f96u;R[10]=0x28526965u;R[11]=0xcaa1809au;
  R[12]=0xacea85a3u;R[13]=0x77826a0cu;R[14]=0x62bd1acdu;R[15]=0xfd701ddfu;
  CPSR=0x20000010u;
  { uint32_t _b1=R[1]; uint32_t _o1=R[2]; R[14] = (uint32_t)(int32_t)(int8_t)gba_rb((_b1 + _o1)); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_13(void){
  seed_mem(0x393fde17u);
  R[0]=0xb9534848u;R[1]=0xdb11acc5u;R[2]=0x3fa98ba1u;R[3]=0xd568352fu;
  R[4]=0xaa75a5e9u;R[5]=0xc7d9db2du;R[6]=0x6b332b13u;R[7]=0xc478cb5bu;
  R[8]=0x7f64ff92u;R[9]=0xf240b4f9u;R[10]=0x00000616u;R[11]=0xdd699025u;
  R[12]=0x02ca35f3u;R[13]=0xcafa8ee9u;R[14]=0xffd40c3au;R[15]=0xb43d1173u;
  CPSR=0xd0000010u;
  if (gba_cond(0x1, CPSR)) { { uint32_t _b10=R[10]; R[6] = (uint32_t)(int32_t)(int8_t)gba_rb((_b10 - 188)); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_14(void){
  seed_mem(0xdb7758e6u);
  R[0]=0xf81331b1u;R[1]=0x5a810ac3u;R[2]=0x00f3b2cfu;R[3]=0xa3e75adau;
  R[4]=0x5f3bee04u;R[5]=0x7d949059u;R[6]=0x1c68b556u;R[7]=0x528c76d7u;
  R[8]=0x5686677cu;R[9]=0xd7536348u;R[10]=0xdc726475u;R[11]=0x8f628d6bu;
  R[12]=0x0730438cu;R[13]=0xe77941acu;R[14]=0x26d7e74au;R[15]=0x9de800f5u;
  CPSR=0x20000010u;
  if (gba_cond(0xc, CPSR)) { R[15] = 167452856u; goto gba_dispatch; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_15(void){
  seed_mem(0x7d40e2a9u);
  R[0]=0x9b4b59a3u;R[1]=0xff98f21cu;R[2]=0xdab4dcd1u;R[3]=0x64f55486u;
  R[4]=0x02d40534u;R[5]=0xcc25c5adu;R[6]=0xe69ba345u;R[7]=0xcc958dbcu;
  R[8]=0xd964568du;R[9]=0x250e35b7u;R[10]=0x94a3a90bu;R[11]=0xd1da008au;
  R[12]=0xa8a5858fu;R[13]=0x1a995925u;R[14]=0x0601de9bu;R[15]=0x8786ae32u;
  CPSR=0x10000010u;
  if (gba_cond(0xc, CPSR)) { { CPSR = (CPSR & ~CPSR_T) | ((R[0] & 1u) ? CPSR_T : 0u); R[15] = R[0] & ~1u; goto gba_dispatch; } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_16(void){
  seed_mem(0x1f986d78u);
  R[0]=0x9341719cu;R[1]=0x1328cb85u;R[2]=0x4155bb89u;R[3]=0x32b773fbu;
  R[4]=0x45c84e7fu;R[5]=0xccf687fcu;R[6]=0x9d2836f8u;R[7]=0xe5179b63u;
  R[8]=0xd905fb9eu;R[9]=0xa8b71c05u;R[10]=0x2dc4aa5eu;R[11]=0xa9667539u;
  R[12]=0x9fedbdf9u;R[13]=0x2203b3d0u;R[14]=0xdb4aa46cu;R[15]=0x7724926fu;
  CPSR=0x40000010u;
  if (gba_cond(0xa, CPSR)) { gba_dp(0xa16fe000, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_17(void){
  seed_mem(0x81d1f7cbu);
  R[0]=0x9aa1d160u;R[1]=0xb13225e6u;R[2]=0x4452fb01u;R[3]=0x7d680598u;
  R[4]=0xc6bc55d5u;R[5]=0xccdca916u;R[6]=0x6636f8c9u;R[7]=0x9cd08f9eu;
  R[8]=0x294da8efu;R[9]=0x165f5e27u;R[10]=0x4eec5daau;R[11]=0x6e791fc6u;
  R[12]=0xfdbed9c6u;R[13]=0xf6475a25u;R[14]=0xbd7d6024u;R[15]=0x3e44fb98u;
  CPSR=0x80000010u;
  if (gba_cond(0x5, CPSR)) { gba_dp(0x527258d7, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_18(void){
  seed_mem(0x2029719au);
  R[0]=0x3b56a875u;R[1]=0x25581479u;R[2]=0xdd33d5d2u;R[3]=0x56be84d6u;
  R[4]=0x42ab7f44u;R[5]=0x853ed545u;R[6]=0xad5d0b4eu;R[7]=0x8aad67d4u;
  R[8]=0xeca96b1fu;R[9]=0xf89814bau;R[10]=0xbbe59e1du;R[11]=0x0ce17bceu;
  R[12]=0x508dea42u;R[13]=0x5571c8a0u;R[14]=0xe0da2cd2u;R[15]=0x0d487032u;
  CPSR=0x60000030u;
  gba_dp(0xe1b66ac6, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_19(void){
  seed_mem(0xc262f86du);
  R[0]=0xfb8b9ae9u;R[1]=0x9206aec2u;R[2]=0xbc07688du;R[3]=0x73cae0c6u;
  R[4]=0xd594d2cfu;R[5]=0xb66fb009u;R[6]=0x4db8b7feu;R[7]=0x33ac11fdu;
  R[8]=0x83e14fb4u;R[9]=0xe8eb4d5fu;R[10]=0xa952d21fu;R[11]=0x9137b977u;
  R[12]=0xa534251bu;R[13]=0x137defd0u;R[14]=0x7e7f2af3u;R[15]=0xff0e6b03u;
  CPSR=0x70000030u;
  gba_dp(0xe2965004, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_20(void){
  seed_mem(0x64bb823cu);
  R[0]=0xda81b4b9u;R[1]=0x6ec534f2u;R[2]=0xc3368b3fu;R[3]=0x587d20f7u;
  R[4]=0x701be606u;R[5]=0x97bf2d0bu;R[6]=0x31d0f484u;R[7]=0xc74c07a4u;
  R[8]=0xb0ac2b78u;R[9]=0x8da502b9u;R[10]=0x93b4bc40u;R[11]=0x83ab759eu;
  R[12]=0x4e0f2152u;R[13]=0xee8c3c40u;R[14]=0x49851082u;R[15]=0x993e0c48u;
  CPSR=0x40000030u;
  gba_dp(0xe351104d, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_21(void){
  seed_mem(0x06f30c8fu);
  R[0]=0xb890495fu;R[1]=0x86ca41c2u;R[2]=0x10b131dbu;R[3]=0xe7c3195eu;
  R[4]=0x19f47e6au;R[5]=0x51185bb6u;R[6]=0x17b866a1u;R[7]=0x76e529f7u;
  R[8]=0xa8a0235au;R[9]=0x35a212dfu;R[10]=0x88c0ed43u;R[11]=0x387fb917u;
  R[12]=0x24f56999u;R[13]=0xb108223au;R[14]=0x1ca7ab3du;R[15]=0xd1c0047du;
  CPSR=0xf0000030u;
  R[1] = R[1] * R[3]; gba_set_nz(R[1], &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_22(void){
  seed_mem(0xa8cc975eu);
  R[0]=0x1ad445b0u;R[1]=0xde2c1ca1u;R[2]=0xeaba5dddu;R[3]=0x813b86fdu;
  R[4]=0xcd601fefu;R[5]=0x1d210c81u;R[6]=0xaa9769f9u;R[7]=0xb2a52f8du;
  R[8]=0xfdc400c7u;R[9]=0xc6471b09u;R[10]=0x81e31adau;R[11]=0xb5b2db46u;
  R[12]=0x3598694bu;R[13]=0x2e93b773u;R[14]=0x57c292edu;R[15]=0xb6793462u;
  CPSR=0x80000030u;
  R[7] = R[9];
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_23(void){
  seed_mem(0x4b041121u);
  R[0]=0xf7eeac28u;R[1]=0x6f1c1ebdu;R[2]=0x75bd53d8u;R[3]=0x270e3b5bu;
  R[4]=0xeccfc649u;R[5]=0x94db650au;R[6]=0xf73effd7u;R[7]=0x30457d15u;
  R[8]=0x631a4e26u;R[9]=0x710df269u;R[10]=0x27598ce9u;R[11]=0xce5056ebu;
  R[12]=0x5528410du;R[13]=0xfc303ea9u;R[14]=0x8746883bu;R[15]=0x9e79a07bu;
  CPSR=0xe0000030u;
  { uint32_t _bx7=R[7] & 1u; CPSR = (CPSR & ~CPSR_T) | (_bx7 ? CPSR_T : 0u); R[15] = R[7] & ~1u; goto gba_dispatch; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_24(void){
  seed_mem(0xed5d9bf0u);
  R[0]=0xfd0e7d1au;R[1]=0x6709adccu;R[2]=0x04b09614u;R[3]=0xd831b88du;
  R[4]=0x0b220cbdu;R[5]=0x1c04b507u;R[6]=0xde299af5u;R[7]=0x4391458eu;
  R[8]=0x0f36b3deu;R[9]=0xf0e17078u;R[10]=0x03227eefu;R[11]=0xd308aa90u;
  R[12]=0x0d0c7e1du;R[13]=0xdb33f03au;R[14]=0x03a736a0u;R[15]=0x4b144739u;
  CPSR=0xb0000030u;
  R[1] = gba_rw(0x0800015c);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_25(void){
  seed_mem(0x8f952243u);
  R[0]=0x3e8e188cu;R[1]=0x4e6cae23u;R[2]=0xaeb35d17u;R[3]=0x000007f4u;
  R[4]=0x87e1006au;R[5]=0x5a61e01cu;R[6]=0x00000027u;R[7]=0x33ce5ed1u;
  R[8]=0xfa9bd9bbu;R[9]=0xb43c54cdu;R[10]=0xea18987fu;R[11]=0xdbf81a74u;
  R[12]=0xce67b3cfu;R[13]=0x3bd7b7c0u;R[14]=0x68da7bb7u;R[15]=0xd23d8441u;
  CPSR=0x30000030u;
  gba_wb((R[3] + R[6]), (uint8_t)R[1]);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_26(void){
  seed_mem(0x31eeac12u);
  R[0]=0x00000612u;R[1]=0xb184cd7bu;R[2]=0x2d5c94aeu;R[3]=0x46e7e20au;
  R[4]=0xee769479u;R[5]=0xa3cceaa5u;R[6]=0xed92e8c9u;R[7]=0xa1f6010cu;
  R[8]=0x5b218d07u;R[9]=0x3aaa50a7u;R[10]=0x676f97f8u;R[11]=0x2784fb30u;
  R[12]=0xa4b9cf61u;R[13]=0x37ee18abu;R[14]=0x6b94d816u;R[15]=0xe255ebfdu;
  CPSR=0xb0000030u;
  R[2] = (uint32_t)gba_rh(((R[0] + 30) & ~1u));
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_27(void){
  seed_mem(0xd02636e5u);
  R[0]=0x81f3a064u;R[1]=0x4a1b89fbu;R[2]=0x5fba7949u;R[3]=0x02f97100u;
  R[4]=0xb7f58aecu;R[5]=0xd3a93eb8u;R[6]=0x7bb95467u;R[7]=0x7786035du;
  R[8]=0x4a5d6dcbu;R[9]=0x1b643919u;R[10]=0x14a2307au;R[11]=0x07067cacu;
  R[12]=0xdaef0445u;R[13]=0x00001000u;R[14]=0xe8aad525u;R[15]=0xf3c42862u;
  CPSR=0xa0000030u;
  R[3] = gba_rw(((R[13] + 376) & ~3u));
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_28(void){
  seed_mem(0x727fb0b4u);
  R[0]=0xc22350d9u;R[1]=0xaf333c65u;R[2]=0xdf4f7f7au;R[3]=0x24a4c26au;
  R[4]=0x21dddfdeu;R[5]=0xdee38b6du;R[6]=0x5e4e69eau;R[7]=0xfd10ea33u;
  R[8]=0xea863918u;R[9]=0x9900d68au;R[10]=0xf9e4bb22u;R[11]=0xbe994022u;
  R[12]=0x453ba6ecu;R[13]=0x000010f4u;R[14]=0x615e92b0u;R[15]=0xd21e2db4u;
  CPSR=0xe0000030u;
  R[13] = (R[13] - 96) & ~3u;
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_29(void){
  seed_mem(0x14b73b07u);
  R[0]=0x72bb9c48u;R[1]=0x276106f1u;R[2]=0xf05b80eeu;R[3]=0x8889996du;
  R[4]=0xcf27735fu;R[5]=0x08dcfcd9u;R[6]=0x7fbaf83au;R[7]=0x3708a4e4u;
  R[8]=0x511290eeu;R[9]=0x62e57c49u;R[10]=0x60e4e51fu;R[11]=0x74a79cbcu;
  R[12]=0x61343ba4u;R[13]=0x00001400u;R[14]=0x4f8c7f4fu;R[15]=0xccd590ddu;
  CPSR=0xa0000030u;
  { uint32_t _sp=R[13]; uint32_t _ns=_sp - 16u; int _i, _k=0; for (_i=0; _i<8; _i++) if (198 & (1<<_i)) { gba_ww((_ns + 4*_k) & ~3u, R[_i]); _k++; } R[13]=_ns; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_30(void){
  seed_mem(0xb680c5d6u);
  R[0]=0x0000041cu;R[1]=0x33d697a8u;R[2]=0xc5508019u;R[3]=0x7f251cb0u;
  R[4]=0x4ad2afc9u;R[5]=0xfa5b8bdcu;R[6]=0xef2607ccu;R[7]=0xd42d9443u;
  R[8]=0xb21d2531u;R[9]=0xc1dac3ecu;R[10]=0xad4968dfu;R[11]=0x8a045636u;
  R[12]=0x18905cb7u;R[13]=0x73d013b4u;R[14]=0x4573c787u;R[15]=0x8de41186u;
  CPSR=0xf0000030u;
  { uint32_t _b=R[0]; int _i, _k=0; for (_i=0; _i<8; _i++) if (86 & (1<<_i)) { gba_ww((_b + 4*_k) & ~3u, R[_i]); _k++; } R[0] = (_b + 16) & ~3u; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_31(void){
  seed_mem(0x58d84f99u);
  R[0]=0xb0f843feu;R[1]=0xa873a81du;R[2]=0x73733205u;R[3]=0xb3408b1cu;
  R[4]=0xe6479badu;R[5]=0xb37417b4u;R[6]=0x01d361d5u;R[7]=0xd0d71301u;
  R[8]=0x6452611au;R[9]=0x26579162u;R[10]=0x5b0350bfu;R[11]=0x1381ae95u;
  R[12]=0xec30aa3cu;R[13]=0xd7920667u;R[14]=0x7c8494c8u;R[15]=0x2dae1b06u;
  CPSR=0x30000030u;
  if (gba_cond(0xd, CPSR)) { R[15] = 0x07ffff66; goto gba_dispatch; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_32(void){
  seed_mem(0xfb11d668u);
  R[0]=0x5c1ca3c9u;R[1]=0xc4d6989bu;R[2]=0xef7b9c59u;R[3]=0x02e13601u;
  R[4]=0xa0018631u;R[5]=0x8835a412u;R[6]=0xaa48b369u;R[7]=0x3893e21bu;
  R[8]=0xdec4ae13u;R[9]=0x2bdb9990u;R[10]=0x45df0964u;R[11]=0x3a8738bdu;
  R[12]=0x6f81b8d5u;R[13]=0x4bfda798u;R[14]=0x1eda5bffu;R[15]=0xe117b48du;
  CPSR=0xe0000030u;
  R[15] = 0x08000062; goto gba_dispatch;
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_33(void){
  seed_mem(0x9d69503bu);
  R[0]=0x8d3438fau;R[1]=0x4f44c00fu;R[2]=0x3fe3be0du;R[3]=0x4c65799cu;
  R[4]=0x89880ed7u;R[5]=0x8208753eu;R[6]=0x195e1e49u;R[7]=0x8872b342u;
  R[8]=0x1d4695afu;R[9]=0x319ed896u;R[10]=0xbb0e57d0u;R[11]=0x4f798a6au;
  R[12]=0xb8aa5b70u;R[13]=0x8b4ff0d2u;R[14]=0xdfe4c578u;R[15]=0xae373d7du;
  CPSR=0x70000030u;
  R[14] = 134217733u; R[15] = 0x082c4c0a; goto gba_dispatch;
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_34(void){
  seed_mem(0x3fa2da8au);
  R[0]=0x27ef25d4u;R[1]=0xa9e2cbbeu;R[2]=0xe2348d74u;R[3]=0x00dca399u;
  R[4]=0x0159700eu;R[5]=0xc44c53e2u;R[6]=0x8836abbau;R[7]=0xf579665au;
  R[8]=0xeff49ae3u;R[9]=0xe9b05257u;R[10]=0x9cad36eau;R[11]=0x747d1192u;
  R[12]=0x1fa7ec15u;R[13]=0xa68d1de7u;R[14]=0xa30e109fu;R[15]=0x42a5c231u;
  CPSR=0xa0000030u;
  gba_swi(207);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_35(void){
  seed_mem(0xa1fa655du);
  R[0]=0xab7351b2u;R[1]=0xe9e4d310u;R[2]=0x035bb0b3u;R[3]=0xdcf0a8b5u;
  R[4]=0xf5246486u;R[5]=0x4f2793dcu;R[6]=0x16da6332u;R[7]=0x0d3dc3ecu;
  R[8]=0x1d4cb0ccu;R[9]=0xe1f459a6u;R[10]=0x32d53406u;R[11]=0x1eedfbacu;
  R[12]=0x9292c760u;R[13]=0x85a569bfu;R[14]=0x3ac12336u;R[15]=0xca5a60c5u;
  CPSR=0x40000030u;
  gba_dp(0xe1766004, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_36(void){
  seed_mem(0x4033ef2cu);
  R[0]=0x8f43cd24u;R[1]=0x2a0e7cb7u;R[2]=0x568aa11bu;R[3]=0x5791c9afu;
  R[4]=0xba27c15du;R[5]=0x03844b3bu;R[6]=0xd681270au;R[7]=0xbe6c597au;
  R[8]=0x9d2378bbu;R[9]=0xb4b7d581u;R[10]=0x8efd82c2u;R[11]=0xea1e6f90u;
  R[12]=0xda63f0a6u;R[13]=0x2a94b13du;R[14]=0x2ad523e4u;R[15]=0x5b9af2b0u;
  CPSR=0xb0000010u;
  if (gba_cond(0x3, CPSR)) { gba_dp(0x338d9035, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_37(void){
  seed_mem(0xe20b69ffu);
  R[0]=0x7fb311fdu;R[1]=0xac1b585bu;R[2]=0x2514a1b3u;R[3]=0x957e3d62u;
  R[4]=0x0898d56bu;R[5]=0x54823251u;R[6]=0x4bcb7d95u;R[7]=0xab403a89u;
  R[8]=0x2e375ca1u;R[9]=0x71cf5070u;R[10]=0xe3ed2f90u;R[11]=0x85fe9f7fu;
  R[12]=0x943bda97u;R[13]=0x024f6943u;R[14]=0x038720f0u;R[15]=0x14bcb4bcu;
  CPSR=0xc0000010u;
  gba_dp(0xe0ce60c8, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_38(void){
  seed_mem(0x8444f04eu);
  R[0]=0x3cafbeb4u;R[1]=0xa45dba08u;R[2]=0x708ac346u;R[3]=0x34a0f1d7u;
  R[4]=0x79da97dau;R[5]=0x4f198b0au;R[6]=0xb16672f6u;R[7]=0x9829202au;
  R[8]=0x39a479bcu;R[9]=0x64e87c55u;R[10]=0x073fd564u;R[11]=0x4ff9de0du;
  R[12]=0xf330c631u;R[13]=0x952b6a8au;R[14]=0xf73f0057u;R[15]=0xf188926du;
  CPSR=0x90000010u;
  if (gba_cond(0x1, CPSR)) { gba_dp(0x128f4de8, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_39(void){
  seed_mem(0x269c7a11u);
  R[0]=0x179c0aa0u;R[1]=0x4fcff944u;R[2]=0xac0c87d7u;R[3]=0xa2394c2cu;
  R[4]=0xfc2237b2u;R[5]=0xe05ef1d8u;R[6]=0xf2d833aau;R[7]=0x6103b67cu;
  R[8]=0xee4b8edau;R[9]=0x6d8f2352u;R[10]=0xb54e53a0u;R[11]=0x9877eb9du;
  R[12]=0xc58b5affu;R[13]=0x7446df35u;R[14]=0x5baab445u;R[15]=0xa9604854u;
  CPSR=0xa0000010u;
  if (gba_cond(0x6, CPSR)) { gba_dp(0x6102b666, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_40(void){
  seed_mem(0xc8d504e0u);
  R[0]=0x8717d85fu;R[1]=0xff9ccc71u;R[2]=0xa4493078u;R[3]=0xca87da3bu;
  R[4]=0x09d4f9bbu;R[5]=0x4a960b8au;R[6]=0xf7094159u;R[7]=0x3b6c57c8u;
  R[8]=0x833b6f42u;R[9]=0x34b7dd4bu;R[10]=0x2cca0244u;R[11]=0xfcd434a5u;
  R[12]=0x32559925u;R[13]=0xaf51ca3du;R[14]=0x54dd87f6u;R[15]=0x604a0907u;
  CPSR=0x00000010u;
  if (gba_cond(0x4, CPSR)) { gba_dp(0x43c970e9, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_41(void){
  seed_mem(0x6b2e8eb3u);
  R[0]=0xca235661u;R[1]=0xbd0464d6u;R[2]=0x02493f39u;R[3]=0x906fb02eu;
  R[4]=0xab22207bu;R[5]=0x0a844a4du;R[6]=0xfa775ecbu;R[7]=0x2468f59cu;
  R[8]=0x61b676d1u;R[9]=0x42e3ad87u;R[10]=0xdd3993eeu;R[11]=0x07cf2dccu;
  R[12]=0xaca2c217u;R[13]=0x68e4d487u;R[14]=0xbcf27a1du;R[15]=0x858a5b65u;
  CPSR=0x10000010u;
  if (gba_cond(0x6, CPSR)) { gba_dp(0x60f4e36b, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_42(void){
  seed_mem(0x0d660902u);
  R[0]=0x10665929u;R[1]=0xb32e0588u;R[2]=0x0078b4a7u;R[3]=0xcb67a5f1u;
  R[4]=0xc4ead9bdu;R[5]=0x64747c33u;R[6]=0x95b0d08au;R[7]=0x7b94bc1au;
  R[8]=0x6ee94831u;R[9]=0xba063306u;R[10]=0xf0bf6b95u;R[11]=0xa4756b13u;
  R[12]=0x2bf6fc98u;R[13]=0x78dad3eau;R[14]=0x7657d599u;R[15]=0x107d4e8bu;
  CPSR=0x80000010u;
  if (gba_cond(0x5, CPSR)) { gba_dp(0x52d777ef, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_43(void){
  seed_mem(0xafbf93d5u);
  R[0]=0x0711cc1eu;R[1]=0xecd079b7u;R[2]=0x9f3460c4u;R[3]=0x76b1c312u;
  R[4]=0x94a72b1bu;R[5]=0x494a0cd9u;R[6]=0x12f43e91u;R[7]=0x31e35442u;
  R[8]=0x360c0717u;R[9]=0x6b36b060u;R[10]=0x1a68b15du;R[11]=0x8421f8fcu;
  R[12]=0xdcf50903u;R[13]=0xc77faac9u;R[14]=0x76f4e89au;R[15]=0x9713f049u;
  CPSR=0xc0000010u;
  if (gba_cond(0x5, CPSR)) { R[2] = R[12] * R[0]; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_44(void){
  seed_mem(0x51f71da4u);
  R[0]=0xde54f267u;R[1]=0x431e7f0bu;R[2]=0x131bf7f4u;R[3]=0x00000658u;
  R[4]=0xd3c670fcu;R[5]=0xa6e63c10u;R[6]=0x4de598e2u;R[7]=0x21c2d45eu;
  R[8]=0x126c16bau;R[9]=0x87d74207u;R[10]=0x9d652c4cu;R[11]=0x257ab77au;
  R[12]=0x012c18b0u;R[13]=0xc57eec0du;R[14]=0x07174e32u;R[15]=0x34f1d21au;
  CPSR=0xd0000010u;
  if (gba_cond(0x1, CPSR)) { { uint32_t _b3=R[3]; R[13] = gba_rb(_b3); R[3] = (_b3 - 3165); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_45(void){
  seed_mem(0xf3c0a477u);
  R[0]=0x13fe4078u;R[1]=0xa5db1d80u;R[2]=0x0b0b2815u;R[3]=0xaf3e5d31u;
  R[4]=0xf791a0ddu;R[5]=0xb2c9c218u;R[6]=0xdbd5ecfdu;R[7]=0x000001c2u;
  R[8]=0xec4fe9f7u;R[9]=0x3f5128afu;R[10]=0x52dc742du;R[11]=0x57617a21u;
  R[12]=0x7c89a053u;R[13]=0x58ff6652u;R[14]=0x32957548u;R[15]=0x1bb4d196u;
  CPSR=0xb0000010u;
  if (gba_cond(0x2, CPSR)) { { uint32_t _t = gba_rb(R[7]); gba_wb(R[7], R[8]); R[8] = _t; } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_46(void){
  seed_mem(0x92182ec6u);
  R[0]=0x29253b71u;R[1]=0x472f56d4u;R[2]=0x134a05eeu;R[3]=0x2d0a6eb5u;
  R[4]=0x00000448u;R[5]=0xe17d0261u;R[6]=0x67115dd9u;R[7]=0xd9e12a0cu;
  R[8]=0x68b5dfdcu;R[9]=0xba87791bu;R[10]=0xe1224ae9u;R[11]=0xa7976416u;
  R[12]=0x29a5b21cu;R[13]=0x6326400fu;R[14]=0xcfd6c61cu;R[15]=0xf5bcff56u;
  CPSR=0x20000010u;
  if (gba_cond(0x0, CPSR)) { { uint32_t _b4=R[4]; R[0] = gba_rw((_b4 + 0)); R[1] = gba_rw((_b4 + 4)); R[2] = gba_rw((_b4 + 8)); R[6] = gba_rw((_b4 + 12)); R[7] = gba_rw((_b4 + 16)); R[8] = gba_rw((_b4 + 20)); R[9] = gba_rw((_b4 + 24)); R[11] = gba_rw((_b4 + 28)); R[12] = gba_rw((_b4 + 32)); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_47(void){
  seed_mem(0x3451a889u);
  R[0]=0xb0dfc531u;R[1]=0x4741e0adu;R[2]=0x11dbdde7u;R[3]=0x26861254u;
  R[4]=0x7d5f6672u;R[5]=0xa3b339fau;R[6]=0x5500ec3cu;R[7]=0x586e479fu;
  R[8]=0x00000033u;R[9]=0x43a02a19u;R[10]=0x9a860468u;R[11]=0x00000074u;
  R[12]=0xa5016ff6u;R[13]=0x970d1aa9u;R[14]=0xbf5c3025u;R[15]=0x12491da9u;
  CPSR=0x00000010u;
  if (gba_cond(0xb, CPSR)) { { uint32_t _b11=R[11]; uint32_t _o11=gba_shift_off(R[8], 2, 28); gba_wb(_b11, R[14]); R[11] = (_b11 + _o11); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_48(void){
  seed_mem(0xd6a93358u);
  R[0]=0x81412f36u;R[1]=0x305f91c5u;R[2]=0x00000366u;R[3]=0x3fc75714u;
  R[4]=0x719d8d46u;R[5]=0xc69f06dcu;R[6]=0xeed62a3eu;R[7]=0x59ae0136u;
  R[8]=0xa896b3b2u;R[9]=0xa2f95482u;R[10]=0x854cc676u;R[11]=0xadc31e57u;
  R[12]=0x0f353333u;R[13]=0x833c74dau;R[14]=0xb9417329u;R[15]=0x73a88fdbu;
  CPSR=0x20000010u;
  if (gba_cond(0x1, CPSR)) { { uint32_t _b2=R[2]; R[5] = (uint32_t)gba_rh((_b2 + 249)); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_49(void){
  seed_mem(0x78e2bd2bu);
  R[0]=0x5964d8cbu;R[1]=0x8dc96755u;R[2]=0x855eef44u;R[3]=0x4e7e20ffu;
  R[4]=0xc65ebc2fu;R[5]=0x2ab1cc82u;R[6]=0x77112752u;R[7]=0x2c929b4fu;
  R[8]=0x8093d2f2u;R[9]=0xa37f9d14u;R[10]=0x00000070u;R[11]=0x000003eeu;
  R[12]=0x41e4f6dcu;R[13]=0x38d3b123u;R[14]=0x90093d58u;R[15]=0x43e137a9u;
  CPSR=0xc0000010u;
  if (gba_cond(0x2, CPSR)) { { uint32_t _b11=R[11]; uint32_t _o11=R[10]; R[3] = (uint32_t)(int32_t)(int8_t)gba_rb(_b11); R[11] = (_b11 + _o11); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_50(void){
  seed_mem(0x1b3a47fau);
  R[0]=0x7e0ef032u;R[1]=0xa11b66f6u;R[2]=0x75724294u;R[3]=0x993b5c84u;
  R[4]=0xa7d09ff1u;R[5]=0x31fdd926u;R[6]=0xd1fd550au;R[7]=0x10d93c24u;
  R[8]=0xdce956cau;R[9]=0x30325792u;R[10]=0x22c574b2u;R[11]=0x0632a1fbu;
  R[12]=0x13b0f75du;R[13]=0xa6316ff0u;R[14]=0xf225e8f7u;R[15]=0xa85ec22au;
  CPSR=0x70000010u;
  if (gba_cond(0x9, CPSR)) { R[14] = 134217732u; R[15] = 156741740u; goto gba_dispatch; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_51(void){
  seed_mem(0xbd73ce4du);
  R[0]=0xfb3a0019u;R[1]=0xdc194d25u;R[2]=0x4200e89bu;R[3]=0xbd674552u;
  R[4]=0xec68d934u;R[5]=0x1e85f0f3u;R[6]=0xb3ec577eu;R[7]=0x1972f41fu;
  R[8]=0xb9d7cb07u;R[9]=0x565660dcu;R[10]=0xd3f792bau;R[11]=0x15b88f2au;
  R[12]=0x8fe46d84u;R[13]=0x48c9796eu;R[14]=0x9b75d91cu;R[15]=0x2a9f6fd7u;
  CPSR=0x20000010u;
  if (gba_cond(0x8, CPSR)) { { CPSR = (CPSR & ~CPSR_T) | ((R[5] & 1u) ? CPSR_T : 0u); R[15] = R[5] & ~1u; goto gba_dispatch; } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_52(void){
  seed_mem(0x5f4b481cu);
  R[0]=0x6bfc2f98u;R[1]=0x2febcb7fu;R[2]=0x8604079du;R[3]=0xd8033826u;
  R[4]=0x5ffcd305u;R[5]=0x7611a8abu;R[6]=0x2399cc09u;R[7]=0x5904c1a5u;
  R[8]=0xe73fa69du;R[9]=0x6e6de20bu;R[10]=0x97be08bdu;R[11]=0x8399fec9u;
  R[12]=0x345f1dc9u;R[13]=0x2b23117au;R[14]=0x6882ca7cu;R[15]=0x086701dau;
  CPSR=0xe0000010u;
  if (gba_cond(0xd, CPSR)) { gba_dp(0xd16f100d, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_53(void){
  seed_mem(0xc184d2efu);
  R[0]=0x4425ad19u;R[1]=0xc157ce9au;R[2]=0x2816c9d8u;R[3]=0xd494188eu;
  R[4]=0xa73b9accu;R[5]=0x5823ef5du;R[6]=0x9cc3ea99u;R[7]=0xd3887071u;
  R[8]=0x6d4e68f2u;R[9]=0xaa50e39au;R[10]=0x725369ebu;R[11]=0xf2aecddcu;
  R[12]=0x49be5296u;R[13]=0xfe793f60u;R[14]=0xeb30a6eau;R[15]=0x02513a9cu;
  CPSR=0x80000010u;
  if (gba_cond(0xb, CPSR)) { gba_dp(0xb1292283, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_54(void){
  seed_mem(0x63dc5cbeu);
  R[0]=0x8ecd7fdeu;R[1]=0x07e347e5u;R[2]=0x8ce5dd2au;R[3]=0xdf5057cau;
  R[4]=0x60895edeu;R[5]=0x2105d597u;R[6]=0xed57f1ccu;R[7]=0x7ea1771bu;
  R[8]=0x5805d87au;R[9]=0x8258561fu;R[10]=0x9bea3812u;R[11]=0x41e55aa6u;
  R[12]=0xbc83903eu;R[13]=0x1e0d58fcu;R[14]=0x174d4cd5u;R[15]=0x642e447eu;
  CPSR=0x30000030u;
  gba_dp(0xe1b00f02, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_55(void){
  seed_mem(0x0215e701u);
  R[0]=0xcc696e3eu;R[1]=0xd47a83c9u;R[2]=0x047058c8u;R[3]=0xe242b0fcu;
  R[4]=0x3fffb092u;R[5]=0xf45098e4u;R[6]=0x0ece8302u;R[7]=0x0b74a6f5u;
  R[8]=0x6aeced20u;R[9]=0x1e55c604u;R[10]=0x74383c8eu;R[11]=0x06916e1au;
  R[12]=0x41154dd3u;R[13]=0xfd4be904u;R[14]=0x8d018f11u;R[15]=0x20925d60u;
  CPSR=0x00000030u;
  gba_dp(0xe2910000, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_56(void){
  seed_mem(0xa46d61d0u);
  R[0]=0xca68077fu;R[1]=0x9a7845bcu;R[2]=0xcb3197bbu;R[3]=0xc1186058u;
  R[4]=0x6f7c5cf1u;R[5]=0x78ac5e80u;R[6]=0x9cf740feu;R[7]=0xe9ffebcau;
  R[8]=0x845290a9u;R[9]=0x1eb32acau;R[10]=0x06a0b0dfu;R[11]=0x07d048c2u;
  R[12]=0xd7c9fb66u;R[13]=0xfc0329b4u;R[14]=0xbf86c0eeu;R[15]=0x94fd5743u;
  CPSR=0xf0000030u;
  gba_dp(0xe2522002, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_57(void){
  seed_mem(0x46a6eba3u);
  R[0]=0xd12a83a4u;R[1]=0xaa99a26bu;R[2]=0x444aad21u;R[3]=0x2c3e3f16u;
  R[4]=0x904255f8u;R[5]=0x8555a846u;R[6]=0x3bf37d68u;R[7]=0xdf94bfa7u;
  R[8]=0x446f0977u;R[9]=0x0d794137u;R[10]=0x8ea9c098u;R[11]=0x61e66365u;
  R[12]=0x1cd7a1a0u;R[13]=0xf496eff1u;R[14]=0x0473b3e5u;R[15]=0x33ea76a2u;
  CPSR=0xd0000030u;
  gba_dp(0xe1b00570, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_58(void){
  seed_mem(0xe8fe7272u);
  R[0]=0xd05613edu;R[1]=0x575ce5f8u;R[2]=0xb79c0129u;R[3]=0xc09e6455u;
  R[4]=0x8e8c89bfu;R[5]=0xe8d7aa22u;R[6]=0xafef798bu;R[7]=0x5b190564u;
  R[8]=0x0d02af7eu;R[9]=0x45452208u;R[10]=0xc18183cau;R[11]=0xcee05df6u;
  R[12]=0x6e8e9479u;R[13]=0x3c332559u;R[14]=0x4b9d0bb5u;R[15]=0xb79f86c0u;
  CPSR=0xa0000030u;
  R[12] = R[2];
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_59(void){
  seed_mem(0x8b37fcc5u);
  R[0]=0x37987d84u;R[1]=0x3d34d390u;R[2]=0x4f990653u;R[3]=0x85396ebau;
  R[4]=0xb52ea36du;R[5]=0x49254a4cu;R[6]=0xedf4753au;R[7]=0x093396f3u;
  R[8]=0x0654aba5u;R[9]=0xf7278495u;R[10]=0xf111ceafu;R[11]=0xd042936du;
  R[12]=0xc7cebd3au;R[13]=0x1d5754ceu;R[14]=0x0e1c8a09u;R[15]=0x74eed147u;
  CPSR=0x70000030u;
  { uint32_t _bx10=R[10] & 1u; CPSR = (CPSR & ~CPSR_T) | (_bx10 ? CPSR_T : 0u); R[15] = R[10] & ~1u; goto gba_dispatch; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_60(void){
  seed_mem(0x2d008694u);
  R[0]=0xfa06e483u;R[1]=0xf4446ec8u;R[2]=0x4a3712c6u;R[3]=0xa590d8d1u;
  R[4]=0x6fd1d514u;R[5]=0xfb1c8a0du;R[6]=0x21fefb43u;R[7]=0x2c45e508u;
  R[8]=0x8c7e823au;R[9]=0xdb0468e6u;R[10]=0x9508feaau;R[11]=0xd16d0344u;
  R[12]=0x51b2c306u;R[13]=0x3392fa0fu;R[14]=0xf6b6a0a6u;R[15]=0x76ec4f17u;
  CPSR=0x10000030u;
  R[4] = gba_rw(0x08000200);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_61(void){
  seed_mem(0xcf580167u);
  R[0]=0x997558deu;R[1]=0x7fbebcc9u;R[2]=0x00000007u;R[3]=0x52e7c9abu;
  R[4]=0x00000448u;R[5]=0x6f5303e3u;R[6]=0xeac3eaf4u;R[7]=0x6436867au;
  R[8]=0x2bc59cc6u;R[9]=0x93f08de8u;R[10]=0xcbfbd50eu;R[11]=0x9a1c79c3u;
  R[12]=0xb1a67971u;R[13]=0xaf84a095u;R[14]=0x4955b69eu;R[15]=0x0f48a2fdu;
  CPSR=0x70000030u;
  R[6] = gba_rw(((R[4] + R[2])) & ~3u);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_62(void){
  seed_mem(0x71918b36u);
  R[0]=0x2e52eaffu;R[1]=0x12ab5c59u;R[2]=0x5d2859e9u;R[3]=0x94bf0e83u;
  R[4]=0xd885d2b4u;R[5]=0x38bf187du;R[6]=0xada5e105u;R[7]=0x0000048au;
  R[8]=0x4e1f92c3u;R[9]=0x34bdb0e0u;R[10]=0xd69047b0u;R[11]=0x12acb8e3u;
  R[12]=0x33ac5d5bu;R[13]=0xb8e4ca58u;R[14]=0x14548b6fu;R[15]=0x22139793u;
  CPSR=0x40000030u;
  R[2] = (uint32_t)gba_rh(((R[7] + 50) & ~1u));
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_63(void){
  seed_mem(0x13e915f9u);
  R[0]=0x947e9017u;R[1]=0x89f63609u;R[2]=0xa9d103d2u;R[3]=0xbcc467e7u;
  R[4]=0x372b609bu;R[5]=0x3c3d8de7u;R[6]=0x3dabcfc7u;R[7]=0xce32b02eu;
  R[8]=0x9edf3a95u;R[9]=0x48396c33u;R[10]=0xd258e36cu;R[11]=0x089a0ab6u;
  R[12]=0x70512450u;R[13]=0x00001000u;R[14]=0x47a2f9f9u;R[15]=0x0b276357u;
  CPSR=0x00000030u;
  gba_ww(((R[13] + 752) & ~3u), R[6]);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_64(void){
  seed_mem(0xb2229c48u);
  R[0]=0x51586e82u;R[1]=0xcd881806u;R[2]=0x1f90d702u;R[3]=0xab6222fau;
  R[4]=0x089039e4u;R[5]=0xfa3b7872u;R[6]=0x3394afe8u;R[7]=0x6b59e75cu;
  R[8]=0xa1fbdc25u;R[9]=0x9592b25au;R[10]=0xb8e46576u;R[11]=0xbd1d5533u;
  R[12]=0xe0dce32eu;R[13]=0x00001014u;R[14]=0x0266944cu;R[15]=0xcd0f7b5bu;
  CPSR=0x60000030u;
  R[6] = 134218644u;
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_65(void){
  seed_mem(0x547a261bu);
  R[0]=0xbe5673e2u;R[1]=0x756b7517u;R[2]=0x62fa8693u;R[3]=0x77370f67u;
  R[4]=0x4da0a54au;R[5]=0x7830f00eu;R[6]=0xa01161d6u;R[7]=0x09589fa3u;
  R[8]=0x4f32ac55u;R[9]=0x4db82029u;R[10]=0x7e19ba17u;R[11]=0x6234a9fau;
  R[12]=0x16765d9fu;R[13]=0x00001400u;R[14]=0x3f9e18a8u;R[15]=0x6de83b4du;
  CPSR=0x30000030u;
  { uint32_t _sp=R[13]; int _i, _k=0; for (_i=0; _i<8; _i++) if (225 & (1<<_i)) { R[_i]=gba_rw((_sp + 4*_k) & ~3u); _k++; } R[13] = (_sp + 16) & ~3u; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_66(void){
  seed_mem(0xf6b3a0eau);
  R[0]=0x40b022c1u;R[1]=0x00000464u;R[2]=0xbaf989c2u;R[3]=0xf3ff8862u;
  R[4]=0x5c8aea7bu;R[5]=0x3974d9b9u;R[6]=0xea393b98u;R[7]=0x640e7a9du;
  R[8]=0xc0e3e953u;R[9]=0x04fca157u;R[10]=0x8a18aebcu;R[11]=0x662cca3bu;
  R[12]=0x121ee44eu;R[13]=0x1c70a3a5u;R[14]=0x0884f347u;R[15]=0x4b68de11u;
  CPSR=0x40000030u;
  { uint32_t _b=R[1]; int _i, _k=0; for (_i=0; _i<8; _i++) if (153 & (1<<_i)) { R[_i]=gba_rw((_b + 4*_k) & ~3u); _k++; } R[1] = (_b + 16) & ~3u; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_67(void){
  seed_mem(0x988b2abdu);
  R[0]=0xc8ddda44u;R[1]=0x0139124eu;R[2]=0x4d68bd36u;R[3]=0x03045a71u;
  R[4]=0x810274d4u;R[5]=0x3c857018u;R[6]=0xc24e923bu;R[7]=0x1136bddfu;
  R[8]=0x17256db9u;R[9]=0xe8df8ef0u;R[10]=0x3931cc70u;R[11]=0x174649cfu;
  R[12]=0x118898f0u;R[13]=0x5045aedbu;R[14]=0x5646be94u;R[15]=0xb314359eu;
  CPSR=0x80000030u;
  if (gba_cond(0xa, CPSR)) { R[15] = 0x080000e8; goto gba_dispatch; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_68(void){
  seed_mem(0x3ac4b50cu);
  R[0]=0xc0a4de68u;R[1]=0x3657885cu;R[2]=0x2cde95b2u;R[3]=0x33727a46u;
  R[4]=0xfb6a0f3bu;R[5]=0xeb24fdddu;R[6]=0xe77395d2u;R[7]=0x2cf5f9f6u;
  R[8]=0xeaaaf273u;R[9]=0x28724821u;R[10]=0x4fbd4bdau;R[11]=0x3e06ef99u;
  R[12]=0x9d4df203u;R[13]=0x42bdf325u;R[14]=0x67f30469u;R[15]=0xe8badd16u;
  CPSR=0xd0000030u;
  R[15] = 0x080007e0; goto gba_dispatch;
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_69(void){
  seed_mem(0xdd1c3fdfu);
  R[0]=0xcba0dcbau;R[1]=0xd6c6e081u;R[2]=0x500e78aau;R[3]=0x7c7a13c7u;
  R[4]=0xfe5f7406u;R[5]=0x0b283149u;R[6]=0xad23eee9u;R[7]=0xcf25f456u;
  R[8]=0x444e9ca1u;R[9]=0x6c8b9eccu;R[10]=0xf5103dc5u;R[11]=0xa7bbf6b1u;
  R[12]=0xf4d57ae7u;R[13]=0x2abf5343u;R[14]=0xda32b628u;R[15]=0x12067a33u;
  CPSR=0x70000030u;
  R[14] = 134217733u; R[15] = 0x07fa8ac4; goto gba_dispatch;
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_70(void){
  seed_mem(0x7f55b9aeu);
  R[0]=0xde72351au;R[1]=0x82f99732u;R[2]=0xb3e1e89du;R[3]=0x50bc7364u;
  R[4]=0x04cc9d8cu;R[5]=0x78d81072u;R[6]=0x201bce39u;R[7]=0x62449837u;
  R[8]=0xd90d9256u;R[9]=0x03ab9955u;R[10]=0x60a123b5u;R[11]=0xde239a1eu;
  R[12]=0x016e196eu;R[13]=0x8a3b31afu;R[14]=0x6dd5d2a8u;R[15]=0x27981468u;
  CPSR=0x80000030u;
  gba_swi(188);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_71(void){
  seed_mem(0xe1ad4071u);
  R[0]=0xa24d6635u;R[1]=0xdff3ef70u;R[2]=0xe1a5f1beu;R[3]=0xadd1d097u;
  R[4]=0x6fa395b6u;R[5]=0xbfbe3cbcu;R[6]=0x7d1995a8u;R[7]=0xba3afdbeu;
  R[8]=0x542b2078u;R[9]=0x34a3352au;R[10]=0x12cdd909u;R[11]=0x9476921fu;
  R[12]=0x809f71a5u;R[13]=0xbbd738f0u;R[14]=0xc5ebc414u;R[15]=0x1045cea0u;
  CPSR=0x90000030u;
  gba_dp(0xe1b33313, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_72(void){
  seed_mem(0x83e6cac0u);
  R[0]=0x3bc4b334u;R[1]=0x19e15945u;R[2]=0x6bf5e401u;R[3]=0x39cfd8dbu;
  R[4]=0x98406f91u;R[5]=0x23fd2c48u;R[6]=0x48f60132u;R[7]=0x92df2e1au;
  R[8]=0x9496e714u;R[9]=0x46fc26eeu;R[10]=0x861ef83eu;R[11]=0x7a3b82f2u;
  R[12]=0x46dd3fc0u;R[13]=0xc5832512u;R[14]=0x850805c2u;R[15]=0x33bf645au;
  CPSR=0x30000010u;
  if (gba_cond(0x9, CPSR)) { gba_dp(0x91020610, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_73(void){
  seed_mem(0x223e5493u);
  R[0]=0x0993ed95u;R[1]=0xf00f8725u;R[2]=0x1d8fcd50u;R[3]=0x609dd702u;
  R[4]=0x95cd3dbcu;R[5]=0x7d2e34a1u;R[6]=0xccfce6fcu;R[7]=0x544a934du;
  R[8]=0xc2453bdcu;R[9]=0xc2efa123u;R[10]=0xefb09286u;R[11]=0x41ea22b6u;
  R[12]=0xb220ed68u;R[13]=0x5e356f6eu;R[14]=0x88cd86c2u;R[15]=0x3aae83c8u;
  CPSR=0xb0000010u;
  if (gba_cond(0xa, CPSR)) { gba_dp(0xa0a28a2a, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_74(void){
  seed_mem(0xc477df62u);
  R[0]=0x793c2e11u;R[1]=0x633ffdaeu;R[2]=0x0dcb8e8bu;R[3]=0xff40c046u;
  R[4]=0x0e498fa2u;R[5]=0xc807dffcu;R[6]=0x4cf08600u;R[7]=0xda25ab18u;
  R[8]=0x87950bdbu;R[9]=0xfb216d2cu;R[10]=0x061bcbaeu;R[11]=0x92a8b739u;
  R[12]=0x0dbaf6deu;R[13]=0x3f42f2aeu;R[14]=0x43f74685u;R[15]=0xcfde51d6u;
  CPSR=0xb0000010u;
  if (gba_cond(0x6, CPSR)) { gba_dp(0x6399263d, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_75(void){
  seed_mem(0x664f5935u);
  R[0]=0x966fd907u;R[1]=0xc4aefba0u;R[2]=0x60843fedu;R[3]=0x084be671u;
  R[4]=0xe43a7a53u;R[5]=0xc576328bu;R[6]=0x67cd3018u;R[7]=0xf80bcf1fu;
  R[8]=0xbcea128bu;R[9]=0x29d53716u;R[10]=0x69ce212du;R[11]=0x109eacd8u;
  R[12]=0x65b3851au;R[13]=0xb7093dd2u;R[14]=0x86da04ebu;R[15]=0x0ea87ec8u;
  CPSR=0x20000010u;
  if (gba_cond(0x4, CPSR)) { gba_dp(0x40a03300, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_76(void){
  seed_mem(0x0898e384u);
  R[0]=0xafa1b5fau;R[1]=0xbac617d5u;R[2]=0x7fadf2abu;R[3]=0xfee938b7u;
  R[4]=0xe606bd48u;R[5]=0x045b167fu;R[6]=0xb40c6395u;R[7]=0x37a52aeau;
  R[8]=0xcdf3d156u;R[9]=0x4cff9dfau;R[10]=0x575f491au;R[11]=0x71f912a4u;
  R[12]=0x261ad532u;R[13]=0xeb29c6ecu;R[14]=0xad7e4dd6u;R[15]=0xfc534934u;
  CPSR=0x30000010u;
  if (gba_cond(0x9, CPSR)) { gba_dp(0x9309eb4b, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_77(void){
  seed_mem(0xaad06a57u);
  R[0]=0xd8c5d614u;R[1]=0x22eb85f7u;R[2]=0x18fcd77du;R[3]=0xc07a78f4u;
  R[4]=0x63fcd786u;R[5]=0xd88e8b00u;R[6]=0x343f7117u;R[7]=0x99adff39u;
  R[8]=0xef134f9cu;R[9]=0x5afe916cu;R[10]=0x92b675a5u;R[11]=0xdc5d8f24u;
  R[12]=0xda9e06f8u;R[13]=0x526070d8u;R[14]=0xd3108245u;R[15]=0xa85fbec9u;
  CPSR=0xa0000010u;
  if (gba_cond(0x2, CPSR)) { gba_dp(0x21eb810d, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_78(void){
  seed_mem(0x4d29f426u);
  R[0]=0x624823d7u;R[1]=0xa06ce90eu;R[2]=0x94ebc2a8u;R[3]=0x7b67aa17u;
  R[4]=0x4a8b2da5u;R[5]=0xc8ccdd7au;R[6]=0x3f152dabu;R[7]=0xceaf9f9bu;
  R[8]=0x96c0c795u;R[9]=0x4879b10cu;R[10]=0xb559ca20u;R[11]=0x0fa389eeu;
  R[12]=0xad50a281u;R[13]=0x99149e21u;R[14]=0x50c7d269u;R[15]=0xfbd1c2acu;
  CPSR=0xb0000010u;
  if (gba_cond(0xc, CPSR)) { gba_dp(0xc2dac664, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_79(void){
  seed_mem(0xef617ee9u);
  R[0]=0xf435b62du;R[1]=0x1cf6ddf5u;R[2]=0x2e445471u;R[3]=0x3d816494u;
  R[4]=0x336e6fbdu;R[5]=0x2da02ed1u;R[6]=0x2739476cu;R[7]=0xf54cd046u;
  R[8]=0x87c0db64u;R[9]=0x09213372u;R[10]=0xc6a3fe75u;R[11]=0x94c2daa3u;
  R[12]=0x3d42f068u;R[13]=0x0ab7f82fu;R[14]=0x43f1bc36u;R[15]=0xfa9f87adu;
  CPSR=0x40000010u;
  if (gba_cond(0x2, CPSR)) { R[6] = R[11] * R[0] + R[9]; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_80(void){
  seed_mem(0x91baf8b8u);
  R[0]=0xcc8d64f4u;R[1]=0x62694b5du;R[2]=0x2b5b155cu;R[3]=0x77e68524u;
  R[4]=0x4f070625u;R[5]=0x57b24944u;R[6]=0xcdc20729u;R[7]=0x000004b0u;
  R[8]=0xd06da197u;R[9]=0xefb104b8u;R[10]=0x2be5864bu;R[11]=0xfeb6507du;
  R[12]=0xa384ae01u;R[13]=0xfed63143u;R[14]=0x2737eabcu;R[15]=0x966f760cu;
  CPSR=0x60000010u;
  if (gba_cond(0x2, CPSR)) { { uint32_t _b7=R[7]; R[11] = gba_rb(_b7); R[7] = (_b7 - 91); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_81(void){
  seed_mem(0x33f3830bu);
  R[0]=0x0370f78au;R[1]=0x00000220u;R[2]=0x894a15f1u;R[3]=0xb571d16bu;
  R[4]=0x64cdae65u;R[5]=0xf1223a45u;R[6]=0x7b3d6f70u;R[7]=0x0cbc0739u;
  R[8]=0x0738c394u;R[9]=0xf603ca11u;R[10]=0x677b9b91u;R[11]=0x953f8335u;
  R[12]=0xce7b22b9u;R[13]=0xefa9224fu;R[14]=0xb7fbd05fu;R[15]=0x73f50247u;
  CPSR=0xa0000010u;
  if (gba_cond(0x8, CPSR)) { { uint32_t _t = gba_rb(R[1]); gba_wb(R[1], R[9]); R[11] = _t; } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_82(void){
  seed_mem(0xd5cb0ddau);
  R[0]=0x273e4609u;R[1]=0x1012af36u;R[2]=0xfb7df44cu;R[3]=0xfb7e8076u;
  R[4]=0x457aec0eu;R[5]=0x0000042cu;R[6]=0xa9f5589du;R[7]=0x5e39c42eu;
  R[8]=0xb13ad970u;R[9]=0xa88ea33au;R[10]=0xe1d2748eu;R[11]=0x473006cfu;
  R[12]=0xbad1625bu;R[13]=0x45dcebd6u;R[14]=0xcc613725u;R[15]=0xba362e87u;
  CPSR=0x80000010u;
  if (gba_cond(0x0, CPSR)) { { uint32_t _b5=R[5]; gba_ww((_b5 - 36 + 0), R[0]); gba_ww((_b5 - 36 + 4), R[4]); gba_ww((_b5 - 36 + 8), R[6]); gba_ww((_b5 - 36 + 12), R[7]); gba_ww((_b5 - 36 + 16), R[8]); gba_ww((_b5 - 36 + 20), R[10]); gba_ww((_b5 - 36 + 24), R[11]); gba_ww((_b5 - 36 + 28), R[13]); gba_ww((_b5 - 36 + 32), R[14]); R[5] = _b5 - 36; } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_83(void){
  seed_mem(0x740497adu);
  R[0]=0x61b056fcu;R[1]=0x06938a2bu;R[2]=0x0000002cu;R[3]=0x16a8da9au;
  R[4]=0xb2881087u;R[5]=0xa38231abu;R[6]=0x535ccd70u;R[7]=0x94a82929u;
  R[8]=0xa02afc0fu;R[9]=0x0ac8989au;R[10]=0x22a15a97u;R[11]=0x378473aeu;
  R[12]=0x000000c4u;R[13]=0x19597beeu;R[14]=0xf2b0bf7cu;R[15]=0x4eb977b3u;
  CPSR=0x60000010u;
  if (gba_cond(0x3, CPSR)) { { uint32_t _b12=R[12]; uint32_t _o12=gba_shift_off(R[2], 3, 27); R[5] = gba_rb(_b12); R[12] = (_b12 + _o12); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_84(void){
  seed_mem(0x165c1e7cu);
  R[0]=0x31223bc2u;R[1]=0xbd125d0fu;R[2]=0x20c48c96u;R[3]=0x9b9b139du;
  R[4]=0xc4fea249u;R[5]=0x00000058u;R[6]=0x36df9974u;R[7]=0x7bd18a0cu;
  R[8]=0x1895c7c4u;R[9]=0xadc069b2u;R[10]=0xbe36c0e9u;R[11]=0xa351ac7cu;
  R[12]=0x4d1d0573u;R[13]=0x5bdee6eau;R[14]=0x00000184u;R[15]=0xb0437153u;
  CPSR=0x10000010u;
  if (gba_cond(0x3, CPSR)) { { uint32_t _b14=R[14]; uint32_t _o14=R[5]; R[2] = (uint32_t)gba_rh((_b14 - _o14)); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_85(void){
  seed_mem(0xb89598cfu);
  R[0]=0x0fa43f9au;R[1]=0x82bfcd91u;R[2]=0x1ab7d2f7u;R[3]=0xfdce92e3u;
  R[4]=0xddce406au;R[5]=0xada25bebu;R[6]=0x3d39d804u;R[7]=0xc1123818u;
  R[8]=0x44319910u;R[9]=0x9567f1b9u;R[10]=0x014c6631u;R[11]=0x00000002u;
  R[12]=0x6e6fe7d1u;R[13]=0xc02bddfbu;R[14]=0xc9076611u;R[15]=0x9d6fca93u;
  CPSR=0xe0000010u;
  if (gba_cond(0xa, CPSR)) { { uint32_t _b11=R[11]; R[7] = (uint32_t)(int32_t)(int16_t)gba_rh(_b11); R[11] = (_b11 - 245); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_86(void){
  seed_mem(0x5aed229eu);
  R[0]=0xf308d2d1u;R[1]=0xc30dc978u;R[2]=0x3e7c7949u;R[3]=0x9bfabd83u;
  R[4]=0x45124f66u;R[5]=0x932faa39u;R[6]=0xab7f98adu;R[7]=0x55288798u;
  R[8]=0xfeaf0bd5u;R[9]=0xe56123dfu;R[10]=0xe2414912u;R[11]=0xa70178c3u;
  R[12]=0x8b3d452fu;R[13]=0x508e2883u;R[14]=0x2651cbccu;R[15]=0xfa20cf58u;
  CPSR=0x90000010u;
  if (gba_cond(0xb, CPSR)) { R[14] = 134217732u; R[15] = 120971904u; goto gba_dispatch; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_87(void){
  seed_mem(0xfd26ad61u);
  R[0]=0xc7129f26u;R[1]=0x0a3b3efdu;R[2]=0xd171a9efu;R[3]=0x6dc4c2e9u;
  R[4]=0x46a51c85u;R[5]=0x43838dffu;R[6]=0x75b2e8c1u;R[7]=0x3df14e14u;
  R[8]=0x924b45adu;R[9]=0xa5220292u;R[10]=0x4b79b56au;R[11]=0xc74dbb80u;
  R[12]=0x778df05eu;R[13]=0xf943473du;R[14]=0xa53ed20fu;R[15]=0x909ebbb0u;
  CPSR=0xb0000010u;
  if (gba_cond(0x4, CPSR)) { { CPSR = (CPSR & ~CPSR_T) | ((R[14] & 1u) ? CPSR_T : 0u); R[15] = R[14] & ~1u; goto gba_dispatch; } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_88(void){
  seed_mem(0x9f7e3730u);
  R[0]=0x9be03d54u;R[1]=0x151b1d51u;R[2]=0xa091c729u;R[3]=0x96ee4973u;
  R[4]=0xa7c0d4f3u;R[5]=0x168c21dcu;R[6]=0xc4457867u;R[7]=0x027c15a3u;
  R[8]=0x99c10d27u;R[9]=0xb4dc13b5u;R[10]=0xe3ffb4e0u;R[11]=0xb9147471u;
  R[12]=0xc4d3b83cu;R[13]=0xc957db16u;R[14]=0x7495438cu;R[15]=0x407e923eu;
  CPSR=0xd0000010u;
  if (gba_cond(0xb, CPSR)) { gba_dp(0xb16f5007, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_89(void){
  seed_mem(0x01b7b183u);
  R[0]=0xdf20fb56u;R[1]=0xc90eb513u;R[2]=0xea378265u;R[3]=0x551ec458u;
  R[4]=0x3f2a50d2u;R[5]=0xd335630au;R[6]=0x95d788a0u;R[7]=0xfcb4e2e1u;
  R[8]=0x7df6a035u;R[9]=0x97f54d6du;R[10]=0xf546ba61u;R[11]=0x635be7e4u;
  R[12]=0xeb4a6ed7u;R[13]=0x7484ee7fu;R[14]=0xc02ba19au;R[15]=0x37004956u;
  CPSR=0xf0000010u;
  if (gba_cond(0x3, CPSR)) { gba_dp(0x33dbe39a, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_90(void){
  seed_mem(0xa38f3852u);
  R[0]=0xc1e095e7u;R[1]=0xb8d01569u;R[2]=0xf5dfe2b7u;R[3]=0x38a9c813u;
  R[4]=0x34deb006u;R[5]=0xb911ac49u;R[6]=0x1f8e0aa5u;R[7]=0x058dfcc8u;
  R[8]=0xf88f1982u;R[9]=0x6c55dffdu;R[10]=0x22e71128u;R[11]=0xd883d869u;
  R[12]=0xd2541c6eu;R[13]=0x6ae764c2u;R[14]=0x499c185du;R[15]=0x9863ffd6u;
  CPSR=0x10000030u;
  gba_dp(0xe1b44ea3, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_91(void){
  seed_mem(0x45d8c225u);
  R[0]=0x310f9d14u;R[1]=0x970d7402u;R[2]=0x08283044u;R[3]=0xca365dd4u;
  R[4]=0x30177f52u;R[5]=0x2058c52cu;R[6]=0x27567312u;R[7]=0xcfb33688u;
  R[8]=0x8521a519u;R[9]=0x81d6e6d8u;R[10]=0xfcb4c39eu;R[11]=0xfc210e5du;
  R[12]=0x60bd55a8u;R[13]=0x8b01a52cu;R[14]=0x4b24a53eu;R[15]=0x2fedd51fu;
  CPSR=0x30000030u;
  gba_dp(0xe0955000, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_92(void){
  seed_mem(0xe4104cf4u);
  R[0]=0xd3b31a24u;R[1]=0xae0009bfu;R[2]=0x49cffaa4u;R[3]=0x65f09cc9u;
  R[4]=0xbb59785du;R[5]=0x1e0f5cf4u;R[6]=0x47aae1bcu;R[7]=0x6830e232u;
  R[8]=0xfaa59929u;R[9]=0x799320c9u;R[10]=0xaccbcf8cu;R[11]=0x72710731u;
  R[12]=0x0076c13au;R[13]=0xd263cf52u;R[14]=0xdabd0856u;R[15]=0x0d49442du;
  CPSR=0x90000030u;
  gba_dp(0xe3b770d1, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_93(void){
  seed_mem(0x8669d747u);
  R[0]=0x7edb5f51u;R[1]=0xb31fcce9u;R[2]=0x1adbfca8u;R[3]=0xcc970fefu;
  R[4]=0x8035d21au;R[5]=0x74a76b01u;R[6]=0xa1287ba2u;R[7]=0x65de7d0cu;
  R[8]=0xe5852e53u;R[9]=0x49a2a0f4u;R[10]=0xaa39eb6au;R[11]=0x7dc778c0u;
  R[12]=0xc936844fu;R[13]=0x2e527a90u;R[14]=0x41090810u;R[15]=0x616c3ab5u;
  CPSR=0x20000030u;
  gba_dp(0xe1144001, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_94(void){
  seed_mem(0x28a15116u);
  R[0]=0xd29f4d61u;R[1]=0x5d5d6ff8u;R[2]=0xe4ef6289u;R[3]=0x1f769c16u;
  R[4]=0x527cf7ecu;R[5]=0x5caca42cu;R[6]=0xcd0ec738u;R[7]=0xa8d0744cu;
  R[8]=0x6d62cb60u;R[9]=0xb5d4fd87u;R[10]=0x66e51e15u;R[11]=0x61d3cc46u;
  R[12]=0x133b0d0bu;R[13]=0x21d0dc86u;R[14]=0x72403566u;R[15]=0xe9752d10u;
  CPSR=0xd0000030u;
  R[13] = 134217732u;
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_95(void){
  seed_mem(0xcafadbd9u);
  R[0]=0xcf3b4addu;R[1]=0x6a78044du;R[2]=0x34c3b795u;R[3]=0x0417e72du;
  R[4]=0xe6bad1d4u;R[5]=0x2c8e7d14u;R[6]=0x86b29cc2u;R[7]=0x7073fcb7u;
  R[8]=0xf34673e5u;R[9]=0x9a636278u;R[10]=0x33a0b4aeu;R[11]=0x8399a0b4u;
  R[12]=0x466f9513u;R[13]=0x2d77c1d5u;R[14]=0x7ce3e513u;R[15]=0x08712353u;
  CPSR=0xa0000030u;
  { uint32_t _bx1=R[1] & 1u; CPSR = (CPSR & ~CPSR_T) | (_bx1 ? CPSR_T : 0u); R[15] = R[1] & ~1u; goto gba_dispatch; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_96(void){
  seed_mem(0x6d3265a8u);
  R[0]=0x0bf38a41u;R[1]=0x2dc9749cu;R[2]=0x68045311u;R[3]=0xaea9c662u;
  R[4]=0x5ad3e750u;R[5]=0xe1077dccu;R[6]=0xd961a8f3u;R[7]=0x6387e74cu;
  R[8]=0x72a4b79bu;R[9]=0x6eac93b0u;R[10]=0x6788d67du;R[11]=0xd5ae531eu;
  R[12]=0xe67e03f8u;R[13]=0xe6230ff8u;R[14]=0x7c5a4ed6u;R[15]=0x859216d6u;
  CPSR=0x20000030u;
  R[7] = gba_rw(0x080000b4);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_97(void){
  seed_mem(0x0f0bec7bu);
  R[0]=0x87fd634eu;R[1]=0x59026604u;R[2]=0xad9f7045u;R[3]=0x3169c04eu;
  R[4]=0x25609b3eu;R[5]=0x00000414u;R[6]=0xdd81faf3u;R[7]=0x0000003cu;
  R[8]=0x5ffc346bu;R[9]=0xf759a2b3u;R[10]=0xa2f445b4u;R[11]=0x6218c235u;
  R[12]=0x3195bc5au;R[13]=0x45c6d5f5u;R[14]=0x7070f369u;R[15]=0xada16887u;
  CPSR=0x90000030u;
  gba_wh(((R[5] + R[7])) & ~1u, (uint16_t)R[6]);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_98(void){
  seed_mem(0xb14376cau);
  R[0]=0xeac20973u;R[1]=0xd6642c25u;R[2]=0x2ff41f75u;R[3]=0x2f484678u;
  R[4]=0xd76de2dbu;R[5]=0x00000484u;R[6]=0xc703d4c4u;R[7]=0x0ef5cb29u;
  R[8]=0x45892cc1u;R[9]=0x6236a5e9u;R[10]=0x67ff8b2cu;R[11]=0x45ddcc41u;
  R[12]=0x76e85f0bu;R[13]=0xdc29306fu;R[14]=0xbebe82ddu;R[15]=0xb247a04fu;
  CPSR=0x80000030u;
  gba_wh(((R[5] + 50) & ~1u), (uint16_t)R[1]);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_99(void){
  seed_mem(0x539cf09du);
  R[0]=0x4640cf6fu;R[1]=0xaa0d1799u;R[2]=0x17384f26u;R[3]=0xc54c8948u;
  R[4]=0xd8d1cc3au;R[5]=0xcb86eeb1u;R[6]=0xdc4876b9u;R[7]=0x81774136u;
  R[8]=0x4367065eu;R[9]=0xd631e688u;R[10]=0xb6fd6cf8u;R[11]=0x772e4869u;
  R[12]=0x7a4a5878u;R[13]=0x00001000u;R[14]=0xe1599875u;R[15]=0x98b2fa9eu;
  CPSR=0x30000030u;
  R[3] = gba_rw(((R[13] + 632) & ~3u));
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_100(void){
  seed_mem(0xf5d47b6cu);
  R[0]=0xc04acc67u;R[1]=0xa105f004u;R[2]=0xffaa8f46u;R[3]=0x660e9487u;
  R[4]=0x275477c8u;R[5]=0x9c06c0deu;R[6]=0xc7b978d0u;R[7]=0xfccd1ca1u;
  R[8]=0xb47b72adu;R[9]=0x9ff6c8fau;R[10]=0x9bdcda4eu;R[11]=0x12365a84u;
  R[12]=0xf5bff0d7u;R[13]=0x000010dcu;R[14]=0xbfd6fefcu;R[15]=0x612091f8u;
  CPSR=0x10000030u;
  R[2] = 134218360u;
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_101(void){
  seed_mem(0x942d053fu);
  R[0]=0xf1582dd2u;R[1]=0x68af63c3u;R[2]=0x1e30f4a8u;R[3]=0x141b6bbau;
  R[4]=0x54eef68cu;R[5]=0xcdd6c1f3u;R[6]=0xa8fdcbe7u;R[7]=0x21a547c7u;
  R[8]=0xa2ee0e49u;R[9]=0x07c4e49au;R[10]=0xf1a54f11u;R[11]=0x50af2572u;
  R[12]=0x34295132u;R[13]=0x00001400u;R[14]=0xdb3507aau;R[15]=0x03cf330au;
  CPSR=0x50000030u;
  { uint32_t _sp=R[13]; int _i, _k=0; for (_i=0; _i<8; _i++) if (252 & (1<<_i)) { R[_i]=gba_rw((_sp + 4*_k) & ~3u); _k++; } { uint32_t _pv=gba_rw((_sp + 24) & ~3u); CPSR = (CPSR & ~CPSR_T) | ((_pv & 1u) ? CPSR_T : 0u); R[15] = _pv & ~1u; } R[13] = (_sp + 28) & ~3u; } goto gba_dispatch;
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_102(void){
  seed_mem(0x36668f8eu);
  R[0]=0x6476849cu;R[1]=0x2841032eu;R[2]=0x0cbc20bcu;R[3]=0x9dd8f9c9u;
  R[4]=0xdedd0f99u;R[5]=0x00000478u;R[6]=0x026e6924u;R[7]=0x2614dea1u;
  R[8]=0x05db2861u;R[9]=0x7a30394au;R[10]=0xde31bf06u;R[11]=0xd3fff62eu;
  R[12]=0x8a7e36d3u;R[13]=0xd82a60a1u;R[14]=0x13f0dd7eu;R[15]=0x03bc3371u;
  CPSR=0x30000030u;
  { uint32_t _b=R[5]; int _i, _k=0; for (_i=0; _i<8; _i++) if (12 & (1<<_i)) { gba_ww((_b + 4*_k) & ~3u, R[_i]); _k++; } R[5] = (_b + 8) & ~3u; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_103(void){
  seed_mem(0xd8be1651u);
  R[0]=0x74d2ad24u;R[1]=0x0fb18e7fu;R[2]=0xf1b05940u;R[3]=0xa993258cu;
  R[4]=0x697520bdu;R[5]=0x6131a78cu;R[6]=0xedc1a0ecu;R[7]=0xe25a4c42u;
  R[8]=0xd196eccbu;R[9]=0x8dfed34cu;R[10]=0xa5786867u;R[11]=0xa6e0d7fdu;
  R[12]=0x3ff597b2u;R[13]=0x2d7e3753u;R[14]=0x991ff1b9u;R[15]=0x8234a78du;
  CPSR=0xc0000030u;
  if (gba_cond(0xc, CPSR)) { R[15] = 0x07ffffac; goto gba_dispatch; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_104(void){
  seed_mem(0x7af79020u);
  R[0]=0x745c7112u;R[1]=0xb5b8498du;R[2]=0x2db0cee9u;R[3]=0xb9d36f3fu;
  R[4]=0x52a7c185u;R[5]=0xf87e2d0eu;R[6]=0x86218fc1u;R[7]=0x4ce8f18du;
  R[8]=0x09f664c1u;R[9]=0x68a568b6u;R[10]=0x73c5078fu;R[11]=0xb5aaccb5u;
  R[12]=0x6bb0cfcbu;R[13]=0x3b7b4b0fu;R[14]=0x114ac242u;R[15]=0x69567ea3u;
  CPSR=0x70000030u;
  R[15] = 0x0800051e; goto gba_dispatch;
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_105(void){
  seed_mem(0x1ccf1af3u);
  R[0]=0x5cfe2cf0u;R[1]=0xb563e840u;R[2]=0xc51582d5u;R[3]=0xdcac1632u;
  R[4]=0x932559e7u;R[5]=0x3b2d188bu;R[6]=0x9fb52635u;R[7]=0x5500ea0cu;
  R[8]=0x40688bacu;R[9]=0x72b94762u;R[10]=0x10f06348u;R[11]=0x8fb4cd84u;
  R[12]=0xd68c9646u;R[13]=0xcccaf8e4u;R[14]=0xe91f90efu;R[15]=0x7b4dd0aeu;
  CPSR=0xe0000030u;
  R[14] = 134217733u; R[15] = 0x07e9a714; goto gba_dispatch;
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_106(void){
  seed_mem(0xbf18a542u);
  R[0]=0x6c8a842au;R[1]=0xbdf49f8du;R[2]=0xeea0396fu;R[3]=0xd8379889u;
  R[4]=0x4ff30e5au;R[5]=0xe9337186u;R[6]=0x677232e7u;R[7]=0x04f68c70u;
  R[8]=0x7a6bbf4cu;R[9]=0xbdc5082du;R[10]=0x84d46fedu;R[11]=0x2c10a459u;
  R[12]=0x2be89a94u;R[13]=0x2ffadfe9u;R[14]=0xf4ff78aau;R[15]=0x66ac9ebfu;
  CPSR=0x50000030u;
  gba_swi(42);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_107(void){
  seed_mem(0x21502f15u);
  R[0]=0xfb0c1fdfu;R[1]=0x660fb724u;R[2]=0x8d8b1571u;R[3]=0x0b829e83u;
  R[4]=0x520887eau;R[5]=0x1c493490u;R[6]=0x61be165du;R[7]=0xcdc69b07u;
  R[8]=0xca68fed4u;R[9]=0x63ff15adu;R[10]=0xa81bd408u;R[11]=0x81c295e5u;
  R[12]=0xbcba571au;R[13]=0x3d7b6af6u;R[14]=0x5495de64u;R[15]=0x047390c8u;
  CPSR=0xb0000030u;
  gba_dp(0xe1900007, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_108(void){
  seed_mem(0xc3a9a9e4u);
  R[0]=0x047dcd5au;R[1]=0x07032591u;R[2]=0x1597bd69u;R[3]=0xa568e2f4u;
  R[4]=0x9ffe738fu;R[5]=0x6078d248u;R[6]=0x3c0c0550u;R[7]=0x2862bb63u;
  R[8]=0x9ed27864u;R[9]=0xea0301ebu;R[10]=0xcdf53a74u;R[11]=0x3dca6a09u;
  R[12]=0x61e53bccu;R[13]=0x150848c2u;R[14]=0x9e10df8au;R[15]=0x39d5f23au;
  CPSR=0x70000010u;
  if (gba_cond(0x5, CPSR)) { gba_dp(0x50e0e22e, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_109(void){
  seed_mem(0x65e133b7u);
  R[0]=0xa7edac60u;R[1]=0x5e550f50u;R[2]=0x085ee16fu;R[3]=0x5a118196u;
  R[4]=0x2e4de467u;R[5]=0xcae76de7u;R[6]=0xcc28570au;R[7]=0x1fe879aeu;
  R[8]=0x0b6b89c0u;R[9]=0x302529c9u;R[10]=0x369baba7u;R[11]=0x3e022050u;
  R[12]=0x3b0bb7d4u;R[13]=0xf3d334acu;R[14]=0x3d96bfefu;R[15]=0xa701f19au;
  CPSR=0xb0000010u;
  if (gba_cond(0x1, CPSR)) { gba_dp(0x117db9aa, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_110(void){
  seed_mem(0x043aba06u);
  R[0]=0x7c6fc679u;R[1]=0x10bba109u;R[2]=0xf7ccdbc4u;R[3]=0xfa39de5eu;
  R[4]=0xffb22a47u;R[5]=0xe5a7f07au;R[6]=0x6ebf086eu;R[7]=0x79ecf957u;
  R[8]=0x3e04acb4u;R[9]=0xd9d2d6ddu;R[10]=0xe2205c79u;R[11]=0xdc419d6eu;
  R[12]=0x1266f998u;R[13]=0x67e9f972u;R[14]=0x40353731u;R[15]=0x3cb06f58u;
  CPSR=0x10000010u;
  if (gba_cond(0x1, CPSR)) { gba_dp(0x128a7848, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_111(void){
  seed_mem(0xa67244c9u);
  R[0]=0xf33840ffu;R[1]=0x9fd3f0ecu;R[2]=0xd801816bu;R[3]=0xedb1baddu;
  R[4]=0x87ab02a8u;R[5]=0x183fdbb7u;R[6]=0x8a6f8873u;R[7]=0x175b6da3u;
  R[8]=0x27092a54u;R[9]=0x4a36c5d5u;R[10]=0xc3063ef3u;R[11]=0x9fd3cf7fu;
  R[12]=0x21b85041u;R[13]=0x5dbcd6b9u;R[14]=0x2a16b48cu;R[15]=0x6c61932fu;
  CPSR=0x90000010u;
  if (gba_cond(0xc, CPSR)) { gba_dp(0xc1487155, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_112(void){
  seed_mem(0x484bce98u);
  R[0]=0x6be80835u;R[1]=0x373d3502u;R[2]=0xa235044cu;R[3]=0x552c2752u;
  R[4]=0xe9087991u;R[5]=0x2170fb0cu;R[6]=0xfc3de484u;R[7]=0x5505de92u;
  R[8]=0x342556d9u;R[9]=0x41368d66u;R[10]=0x83d5204bu;R[11]=0xdc562705u;
  R[12]=0x0e67e09eu;R[13]=0xbcf0ed24u;R[14]=0x8bdc0c4eu;R[15]=0x40ece5e4u;
  CPSR=0x50000010u;
  if (gba_cond(0x7, CPSR)) { gba_dp(0x7246e0ab, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_113(void){
  seed_mem(0xea83496bu);
  R[0]=0x1b51cba5u;R[1]=0x668a2c57u;R[2]=0x431b6737u;R[3]=0xd04f89e9u;
  R[4]=0x0f259350u;R[5]=0x14b9f317u;R[6]=0x71bbc93au;R[7]=0x1b0d23f4u;
  R[8]=0x5103f5edu;R[9]=0xd8760472u;R[10]=0x07f149ceu;R[11]=0xf7db4beau;
  R[12]=0x4a615399u;R[13]=0x625a3190u;R[14]=0xa96c5724u;R[15]=0x52901ae0u;
  CPSR=0x60000010u;
  if (gba_cond(0x4, CPSR)) { gba_dp(0x42eb38e7, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_114(void){
  seed_mem(0x8cdcd33au);
  R[0]=0xfd70baa1u;R[1]=0xaeb699d3u;R[2]=0xcc1425b5u;R[3]=0x5cf69d64u;
  R[4]=0x641e83e9u;R[5]=0x381342d8u;R[6]=0x5945357cu;R[7]=0x02bc1ba9u;
  R[8]=0xb8e992edu;R[9]=0xdc350157u;R[10]=0xffe43458u;R[11]=0x548e150fu;
  R[12]=0x53d7fd18u;R[13]=0x22ee4f62u;R[14]=0x8b42a683u;R[15]=0x2dc8000au;
  CPSR=0x90000010u;
  if (gba_cond(0x2, CPSR)) { gba_dp(0x21ed9719, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_115(void){
  seed_mem(0x2f145d8du);
  R[0]=0xbb5a0dc6u;R[1]=0xa6bb2657u;R[2]=0x8c4aca8fu;R[3]=0x767cc042u;
  R[4]=0x20e59878u;R[5]=0xeebf602du;R[6]=0x55e2ef70u;R[7]=0x099185b6u;
  R[8]=0x1dcc7d85u;R[9]=0xdde183dbu;R[10]=0x5ec7b7d6u;R[11]=0xaf96dac8u;
  R[12]=0xed33f54fu;R[13]=0xe0de4cc2u;R[14]=0x01851441u;R[15]=0xc2ae5d27u;
  CPSR=0x20000010u;
  if (gba_cond(0x5, CPSR)) { R[14] = R[9] * R[11] + R[10]; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_116(void){
  seed_mem(0xd16de45cu);
  R[0]=0xdab9618fu;R[1]=0x279823abu;R[2]=0x5e4719fdu;R[3]=0x126b8f61u;
  R[4]=0x13744ae2u;R[5]=0xdf2f3936u;R[6]=0x39354372u;R[7]=0xba3db03fu;
  R[8]=0x8b709262u;R[9]=0xbea0c17cu;R[10]=0x7762d55bu;R[11]=0x00000482u;
  R[12]=0xe0b24fe4u;R[13]=0x80927323u;R[14]=0x10377f58u;R[15]=0x04539676u;
  CPSR=0xa0000010u;
  if (gba_cond(0x9, CPSR)) { { uint32_t _b11=R[11]; gba_wb(_b11, R[0]); R[11] = (_b11 - 3364); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_117(void){
  seed_mem(0x73a56e2fu);
  R[0]=0xb9a32921u;R[1]=0x4c640b22u;R[2]=0x6d0a19e2u;R[3]=0xe8ff91d9u;
  R[4]=0x42532bdbu;R[5]=0xc22351afu;R[6]=0xaac5d124u;R[7]=0x000003f0u;
  R[8]=0x14aa830cu;R[9]=0xddaf0c49u;R[10]=0xb8e0791au;R[11]=0x4fa0bd9bu;
  R[12]=0x5a6dc3d2u;R[13]=0xa0e629f9u;R[14]=0xdefe59b5u;R[15]=0xacd69971u;
  CPSR=0x80000010u;
  if (gba_cond(0x0, CPSR)) { { uint32_t _t = gba_rw(R[7]); gba_ww(R[7], R[14]); R[5] = _t; } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_118(void){
  seed_mem(0x15fee8feu);
  R[0]=0x079f4f59u;R[1]=0x20f89403u;R[2]=0x00000474u;R[3]=0x53e958c0u;
  R[4]=0x66ddf3b8u;R[5]=0xcdf6e24du;R[6]=0x265618d2u;R[7]=0x4cc6e4f4u;
  R[8]=0x9b5237d8u;R[9]=0x688df88cu;R[10]=0x2411fb02u;R[11]=0x754761fau;
  R[12]=0xb67a4586u;R[13]=0x279a2683u;R[14]=0x0a0493e6u;R[15]=0x9774649au;
  CPSR=0x60000010u;
  if (gba_cond(0x7, CPSR)) { { uint32_t _b2=R[2]; R[0] = gba_rw((_b2 - 20 + 0)); R[1] = gba_rw((_b2 - 20 + 4)); R[5] = gba_rw((_b2 - 20 + 8)); R[6] = gba_rw((_b2 - 20 + 12)); R[7] = gba_rw((_b2 - 20 + 16)); R[14] = gba_rw((_b2 - 20 + 20)); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_119(void){
  seed_mem(0xb4367341u);
  R[0]=0x8987577eu;R[1]=0x00000680u;R[2]=0xb02d16ccu;R[3]=0x4c676976u;
  R[4]=0x88794392u;R[5]=0xa16ea177u;R[6]=0xdd4f0137u;R[7]=0x90560fe3u;
  R[8]=0x64e2a1f6u;R[9]=0x2b534a98u;R[10]=0x020d1898u;R[11]=0x82d8caf7u;
  R[12]=0xeb4501b4u;R[13]=0x00000009u;R[14]=0xf7e1cbf4u;R[15]=0x1d753bdbu;
  CPSR=0xf0000010u;
  if (gba_cond(0x1, CPSR)) { { uint32_t _b1=R[1]; uint32_t _o1=gba_shift_off(R[13], 3, 6); gba_ww(_b1, R[10]); R[1] = (_b1 - _o1); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_120(void){
  seed_mem(0x560ffd10u);
  R[0]=0x57f71558u;R[1]=0x1eda3136u;R[2]=0x47677448u;R[3]=0x9425b75fu;
  R[4]=0x7b068138u;R[5]=0xcf14c1a8u;R[6]=0xb31cad38u;R[7]=0xf1cc72c5u;
  R[8]=0x8d094cefu;R[9]=0x3604aa05u;R[10]=0x00000011u;R[11]=0x1b23aa33u;
  R[12]=0xa2da5d21u;R[13]=0xc6b0ba5eu;R[14]=0xee96c6c3u;R[15]=0xff990164u;
  CPSR=0x20000010u;
  if (gba_cond(0x2, CPSR)) { { uint32_t _b10=R[10]; uint32_t _o10=R[10]; R[11] = (uint32_t)(int32_t)(int16_t)gba_rh((_b10 - _o10)); R[10] = (_b10 - _o10); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_121(void){
  seed_mem(0xf85887e3u);
  R[0]=0x3f3c73dau;R[1]=0x99a58459u;R[2]=0x0cf8a90eu;R[3]=0x22f5d9a2u;
  R[4]=0xa1f4fd02u;R[5]=0x000007aeu;R[6]=0xec98747au;R[7]=0xa0f06b51u;
  R[8]=0x1ed62e1cu;R[9]=0xb9a23156u;R[10]=0x0e96dcd2u;R[11]=0x749dbcd4u;
  R[12]=0xa3e377b7u;R[13]=0x6fa4569du;R[14]=0x4b8880e6u;R[15]=0x00000002u;
  CPSR=0x10000010u;
  if (gba_cond(0x2, CPSR)) { { uint32_t _b5=R[5]; uint32_t _o5=R[15]; R[11] = (uint32_t)(int32_t)(int16_t)gba_rh(_b5); R[5] = (_b5 + _o5); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_122(void){
  seed_mem(0x9a9001b2u);
  R[0]=0x71adf859u;R[1]=0x1a7ede4au;R[2]=0xf747acb1u;R[3]=0x58e036f9u;
  R[4]=0x99d80526u;R[5]=0xb6e23a98u;R[6]=0xc7968a40u;R[7]=0xcd0ea4cfu;
  R[8]=0x2b7e4884u;R[9]=0xafb60fd3u;R[10]=0xa7c74655u;R[11]=0xaeb5fbb3u;
  R[12]=0x29b1f912u;R[13]=0xc4e5f93bu;R[14]=0x03963f9au;R[15]=0x48c928a8u;
  CPSR=0xd0000010u;
  if (gba_cond(0x2, CPSR)) { R[14] = 134217732u; R[15] = 143895936u; goto gba_dispatch; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_123(void){
  seed_mem(0x3ce98805u);
  R[0]=0x1cd279bdu;R[1]=0x2f5bf9afu;R[2]=0x5da80298u;R[3]=0xe29ea0c5u;
  R[4]=0xe6456b46u;R[5]=0x2e9c54d0u;R[6]=0x24c95cb3u;R[7]=0xe4b8589cu;
  R[8]=0x1ad1c669u;R[9]=0x61821b87u;R[10]=0x7cafb53eu;R[11]=0xcb01b77au;
  R[12]=0x4030382du;R[13]=0xa182cd57u;R[14]=0xfd2df923u;R[15]=0x033ebcc7u;
  CPSR=0x40000010u;
  if (gba_cond(0x9, CPSR)) { { CPSR = (CPSR & ~CPSR_T) | ((R[8] & 1u) ? CPSR_T : 0u); R[15] = R[8] & ~1u; goto gba_dispatch; } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_124(void){
  seed_mem(0xdf2112d4u);
  R[0]=0xcf5fc50au;R[1]=0xc82d4055u;R[2]=0x64ddd886u;R[3]=0x266c1b60u;
  R[4]=0x0506f5e0u;R[5]=0xace61f9du;R[6]=0x8da48af7u;R[7]=0x83b6f5cau;
  R[8]=0xfcfcf2edu;R[9]=0x368d141du;R[10]=0x15debd5au;R[11]=0x8cc99060u;
  R[12]=0x6673af42u;R[13]=0x60e7376fu;R[14]=0x4757992au;R[15]=0x3a2d6173u;
  CPSR=0x50000010u;
  if (gba_cond(0x8, CPSR)) { gba_dp(0x816f6001, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_125(void){
  seed_mem(0x417a9ca7u);
  R[0]=0xd6e8f59au;R[1]=0xc32e6757u;R[2]=0xf7549615u;R[3]=0xd7569f1eu;
  R[4]=0x921ef5c4u;R[5]=0xd86c2177u;R[6]=0xd41f0596u;R[7]=0xa11627c0u;
  R[8]=0xd82cb3d7u;R[9]=0x8498eb7cu;R[10]=0xa71c5767u;R[11]=0x93e4927fu;
  R[12]=0x34c527eau;R[13]=0x97325136u;R[14]=0x7f84883cu;R[15]=0x3ee310ddu;
  CPSR=0xc0000010u;
  if (gba_cond(0x4, CPSR)) { gba_dp(0x426aab7c, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_126(void){
  seed_mem(0xe3b22776u);
  R[0]=0x08a0dd35u;R[1]=0x73c8e276u;R[2]=0x9f44a315u;R[3]=0x6fe6d646u;
  R[4]=0x10e856f1u;R[5]=0x5cf906aau;R[6]=0xf9a36f3cu;R[7]=0x1cdf86deu;
  R[8]=0x6c8dab5cu;R[9]=0xe521324fu;R[10]=0xae714c9bu;R[11]=0x7ba0022au;
  R[12]=0x074a84d8u;R[13]=0xade44930u;R[14]=0xbc893171u;R[15]=0xce435862u;
  CPSR=0x00000030u;
  gba_dp(0xe1b00804, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_127(void){
  seed_mem(0x858ba139u);
  R[0]=0x993dcca4u;R[1]=0x3582c2f0u;R[2]=0xd64277deu;R[3]=0x8f890bc2u;
  R[4]=0x70dd0bfau;R[5]=0xe5e9c64bu;R[6]=0x793653bbu;R[7]=0xdb63a97bu;
  R[8]=0x67d0d5fdu;R[9]=0xd086220au;R[10]=0x8c2a6549u;R[11]=0xd0e80408u;
  R[12]=0xdd4b6bbcu;R[13]=0xb7a547e2u;R[14]=0xf478018eu;R[15]=0x7d714eeau;
  CPSR=0xc0000030u;
  gba_dp(0xe2531000, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_128(void){
  seed_mem(0x27c32b88u);
  R[0]=0x6f31dba8u;R[1]=0xdcdac0cau;R[2]=0x1cb417cbu;R[3]=0x57e5a54du;
  R[4]=0x8acd698bu;R[5]=0xd87f54d5u;R[6]=0x6e585947u;R[7]=0xcb61f41fu;
  R[8]=0x49a0332eu;R[9]=0xb77f4d4cu;R[10]=0x840aa6c7u;R[11]=0xca987b6eu;
  R[12]=0x7b416b14u;R[13]=0x925bc0a5u;R[14]=0xa3a225c2u;R[15]=0x04575fafu;
  CPSR=0x10000030u;
  gba_dp(0xe2511030, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_129(void){
  seed_mem(0xc61cb25bu);
  R[0]=0x56f79c21u;R[1]=0x0b01bd98u;R[2]=0xaae6dbe1u;R[3]=0x42c2a6acu;
  R[4]=0xd4f29947u;R[5]=0x7c92efeau;R[6]=0x0c9854fdu;R[7]=0xc6f9083eu;
  R[8]=0x182643e1u;R[9]=0xdb14f24cu;R[10]=0xeef74ca2u;R[11]=0xeb02ed73u;
  R[12]=0x63399285u;R[13]=0x7c4a5c11u;R[14]=0xcec49955u;R[15]=0xe02ce3e2u;
  CPSR=0xf0000030u;
  gba_dp(0xe1f44000, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_130(void){
  seed_mem(0x68543c2au);
  R[0]=0x904b2de0u;R[1]=0x4b12347bu;R[2]=0xbe370415u;R[3]=0x8804e2afu;
  R[4]=0x9e701867u;R[5]=0x32e5edf9u;R[6]=0x640440d4u;R[7]=0x6fc7edbbu;
  R[8]=0xdc67d4e3u;R[9]=0xf98f545eu;R[10]=0x7397265cu;R[11]=0x7cced3b2u;
  R[12]=0x71af5d2eu;R[13]=0xdb5f554bu;R[14]=0x0f339bb0u;R[15]=0xf4f117d2u;
  CPSR=0x10000030u;
  R[12] = R[6];
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_131(void){
  seed_mem(0x0aadc6fdu);
  R[0]=0xa9229f7cu;R[1]=0xa36ea15au;R[2]=0x9ffe85f8u;R[3]=0xa775e958u;
  R[4]=0x51826a97u;R[5]=0x86c01b1fu;R[6]=0x31db000eu;R[7]=0x6a87f483u;
  R[8]=0x16e38f88u;R[9]=0x85453c21u;R[10]=0x7ae0a561u;R[11]=0xa7dafaa7u;
  R[12]=0xe94d3ae0u;R[13]=0x8c32a0e8u;R[14]=0xddd9d31fu;R[15]=0x10fdd882u;
  CPSR=0xd0000030u;
  { uint32_t _bx5=R[5] & 1u; CPSR = (CPSR & ~CPSR_T) | (_bx5 ? CPSR_T : 0u); R[15] = R[5] & ~1u; goto gba_dispatch; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_132(void){
  seed_mem(0xace5414cu);
  R[0]=0xb3d98a37u;R[1]=0xd175c478u;R[2]=0x56a4e025u;R[3]=0x9eab0bd5u;
  R[4]=0x05e4d39du;R[5]=0x6d7f3696u;R[6]=0xfe145b40u;R[7]=0xdaf05e3eu;
  R[8]=0xf7c6a205u;R[9]=0x53446b06u;R[10]=0x1ab3c694u;R[11]=0x2e4f8324u;
  R[12]=0x1b496a11u;R[13]=0xf7617394u;R[14]=0xfb6ffcbdu;R[15]=0x9bf386e1u;
  CPSR=0x80000030u;
  R[6] = gba_rw(0x0800020c);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_133(void){
  seed_mem(0x4f3ecb1fu);
  R[0]=0x00000029u;R[1]=0xab21c0f5u;R[2]=0xf4d5842au;R[3]=0xce4c2642u;
  R[4]=0x1a0c2300u;R[5]=0x000001d0u;R[6]=0x48a3d06eu;R[7]=0x676f2e19u;
  R[8]=0xd72a26afu;R[9]=0xec01e550u;R[10]=0xc5d5ada5u;R[11]=0x7c478735u;
  R[12]=0x1882cdc5u;R[13]=0x6673e658u;R[14]=0x4da58b84u;R[15]=0x6674482eu;
  CPSR=0x00000030u;
  gba_ww(((R[5] + R[0])) & ~3u, R[0]);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_134(void){
  seed_mem(0xf17655eeu);
  R[0]=0x1345bb42u;R[1]=0x219703d4u;R[2]=0xfc5e0762u;R[3]=0xaaf97e5bu;
  R[4]=0x23764482u;R[5]=0x9727df51u;R[6]=0xf574efd7u;R[7]=0x0000034du;
  R[8]=0x5f17540du;R[9]=0x074cf606u;R[10]=0xa80ca2c0u;R[11]=0xb6c321aau;
  R[12]=0x8c3892f1u;R[13]=0x52b6c582u;R[14]=0xcad150a1u;R[15]=0xf86a98a3u;
  CPSR=0xc0000030u;
  R[5] = (uint32_t)gba_rb((R[7] + 19));
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_135(void){
  seed_mem(0x934fdfb1u);
  R[0]=0x9b4683ecu;R[1]=0x2c5fe851u;R[2]=0xfbee3f9bu;R[3]=0xbfb57335u;
  R[4]=0x2ba8a05cu;R[5]=0xcbc4ce2du;R[6]=0x1229a28du;R[7]=0xe97a2791u;
  R[8]=0x1c8dfbf5u;R[9]=0xdd9dcb8cu;R[10]=0xf96346bau;R[11]=0xa7320260u;
  R[12]=0x08bfca3fu;R[13]=0x00001000u;R[14]=0x8a937b97u;R[15]=0x59d34587u;
  CPSR=0x10000030u;
  R[2] = gba_rw(((R[13] + 784) & ~3u));
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_136(void){
  seed_mem(0x35876600u);
  R[0]=0xbee1aa92u;R[1]=0xfdc9c62bu;R[2]=0x649bd10du;R[3]=0xc9f5b450u;
  R[4]=0x908ef60fu;R[5]=0x87a91428u;R[6]=0x00ab117eu;R[7]=0x3218e7bcu;
  R[8]=0xf30169abu;R[9]=0x18b73091u;R[10]=0x2a0717a3u;R[11]=0xd69ee89au;
  R[12]=0x7a3806dcu;R[13]=0x00001064u;R[14]=0x55fc8547u;R[15]=0x6fdb7a4du;
  CPSR=0x10000030u;
  R[2] = (R[13] + 400) & ~3u;
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_137(void){
  seed_mem(0xd7d0e0d3u);
  R[0]=0x486f3ed9u;R[1]=0x5932e963u;R[2]=0x87cfe6ecu;R[3]=0x195937c5u;
  R[4]=0xcb908ab5u;R[5]=0x82013d16u;R[6]=0x11d9d727u;R[7]=0x4c997599u;
  R[8]=0x2766f50cu;R[9]=0xc129b40fu;R[10]=0x02a254bbu;R[11]=0x4e970481u;
  R[12]=0x6ee683c2u;R[13]=0x00001400u;R[14]=0xa001589eu;R[15]=0xe946fff7u;
  CPSR=0xe0000030u;
  { uint32_t _sp=R[13]; uint32_t _ns=_sp - 20u; int _i, _k=0; for (_i=0; _i<8; _i++) if (62 & (1<<_i)) { gba_ww((_ns + 4*_k) & ~3u, R[_i]); _k++; } R[13]=_ns; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_138(void){
  seed_mem(0x76286aa2u);
  R[0]=0x4f48d91cu;R[1]=0xd9051609u;R[2]=0x0000047cu;R[3]=0x1f13c861u;
  R[4]=0xa5e4b6aeu;R[5]=0x551c89f6u;R[6]=0x4068d707u;R[7]=0x0b8b5223u;
  R[8]=0x582f5a44u;R[9]=0xdf987d17u;R[10]=0xd76bd44au;R[11]=0x11b515dbu;
  R[12]=0xd2c427dcu;R[13]=0x91ce14a3u;R[14]=0x3811fcceu;R[15]=0xf68fde4au;
  CPSR=0xa0000030u;
  { uint32_t _b=R[2]; int _i, _k=0; for (_i=0; _i<8; _i++) if (200 & (1<<_i)) { R[_i]=gba_rw((_b + 4*_k) & ~3u); _k++; } R[2] = (_b + 12) & ~3u; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_139(void){
  seed_mem(0x1861f575u);
  R[0]=0x5b67e50cu;R[1]=0x5f0f6b0fu;R[2]=0xffbb1538u;R[3]=0x3e98ad76u;
  R[4]=0x4df9654du;R[5]=0x4b4e4945u;R[6]=0xcebc26b6u;R[7]=0x0732b3e3u;
  R[8]=0x789193c4u;R[9]=0x17cfe0b0u;R[10]=0x90e4bedcu;R[11]=0xe0d89523u;
  R[12]=0xbde28fbdu;R[13]=0x6eb1ef57u;R[14]=0x383ff9bau;R[15]=0x261c1dfeu;
  CPSR=0x10000030u;
  if (gba_cond(0x1, CPSR)) { R[15] = 0x07ffff54; goto gba_dispatch; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_140(void){
  seed_mem(0xbab97fc4u);
  R[0]=0x811b081fu;R[1]=0xe3041a73u;R[2]=0x69030096u;R[3]=0x2b2947deu;
  R[4]=0x798240d7u;R[5]=0x028fbb7bu;R[6]=0x49fb10ebu;R[7]=0x572ac618u;
  R[8]=0xf2d1fc6cu;R[9]=0x66d0c282u;R[10]=0xae970582u;R[11]=0x8acb30b1u;
  R[12]=0x777e3d3fu;R[13]=0xabe6af33u;R[14]=0xbe1ef653u;R[15]=0x7a406119u;
  CPSR=0xb0000030u;
  R[15] = 0x07fffa5e; goto gba_dispatch;
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_141(void){
  seed_mem(0x5cf2f997u);
  R[0]=0x275e0433u;R[1]=0x1cd56c3fu;R[2]=0x9b07c656u;R[3]=0x1a6bc1b0u;
  R[4]=0x29e3e35eu;R[5]=0xe4893adau;R[6]=0xb99efd53u;R[7]=0xa0a16769u;
  R[8]=0x05c3a8afu;R[9]=0x6a186844u;R[10]=0x850ba24cu;R[11]=0xd906874du;
  R[12]=0x340b54fau;R[13]=0x8c134db0u;R[14]=0x510d5322u;R[15]=0x964b3c56u;
  CPSR=0xc0000030u;
  R[14] = 134217733u; R[15] = 0x0825c102; goto gba_dispatch;
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_142(void){
  seed_mem(0xfecb8066u);
  R[0]=0x063aa4b5u;R[1]=0x07299183u;R[2]=0x96248aefu;R[3]=0xe8544333u;
  R[4]=0x6670766au;R[5]=0x7f1d44b4u;R[6]=0x26f1c151u;R[7]=0xc5a629bcu;
  R[8]=0x12a49774u;R[9]=0x890f3d71u;R[10]=0xba846e01u;R[11]=0xdfcee1c3u;
  R[12]=0x7d268738u;R[13]=0x15f46ad8u;R[14]=0x8d44776fu;R[15]=0x769b41dbu;
  CPSR=0xc0000030u;
  gba_swi(110);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_143(void){
  seed_mem(0x61030a29u);
  R[0]=0x44c0f3aau;R[1]=0x0c0640f0u;R[2]=0x4713fd7cu;R[3]=0x2f304562u;
  R[4]=0xd41ec32cu;R[5]=0x8313e731u;R[6]=0x014d21abu;R[7]=0x0a75f1f7u;
  R[8]=0x3d2db192u;R[9]=0xe8e6b7bdu;R[10]=0xfc301e15u;R[11]=0x01a57c6cu;
  R[12]=0x6b324478u;R[13]=0x5417e166u;R[14]=0xaf5a5a1bu;R[15]=0x673fcaf7u;
  CPSR=0x50000030u;
  gba_dp(0xe1b00370, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_144(void){
  seed_mem(0x035c94f8u);
  R[0]=0x2f430728u;R[1]=0xbb623f9bu;R[2]=0x6eba9bb3u;R[3]=0x84504ff5u;
  R[4]=0x38740d62u;R[5]=0x82d5a04eu;R[6]=0xed531f20u;R[7]=0x5853d71bu;
  R[8]=0x74a46e23u;R[9]=0xd561a0f3u;R[10]=0xce8639ccu;R[11]=0x3e481f73u;
  R[12]=0x896a55a0u;R[13]=0xb8173dafu;R[14]=0xabfcbdbeu;R[15]=0xb52710fbu;
  CPSR=0xb0000010u;
  if (gba_cond(0x2, CPSR)) { gba_dp(0x229089c2, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_145(void){
  seed_mem(0xa5941f4bu);
  R[0]=0x97855952u;R[1]=0xa94fe7a5u;R[2]=0xe2d6c278u;R[3]=0x69a239b4u;
  R[4]=0xfc01713eu;R[5]=0x96f25d8du;R[6]=0x753e76acu;R[7]=0xc6914079u;
  R[8]=0x3d5371f6u;R[9]=0x3ede9040u;R[10]=0x7605a34bu;R[11]=0x8ff76dddu;
  R[12]=0x2bd3639bu;R[13]=0xb3a4292bu;R[14]=0xe6ab1f0bu;R[15]=0x2c02086eu;
  CPSR=0xc0000010u;
  gba_dp(0xe0d63358, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_146(void){
  seed_mem(0x47ed991au);
  R[0]=0x30f385b8u;R[1]=0x48d016dau;R[2]=0x0b65083fu;R[3]=0xe63a9cceu;
  R[4]=0x01cc45ffu;R[5]=0xa7004986u;R[6]=0x68248d5eu;R[7]=0xc86682b9u;
  R[8]=0x1e047a81u;R[9]=0xbbd9d74bu;R[10]=0xa7218db3u;R[11]=0x446cf9f8u;
  R[12]=0xb12e9e71u;R[13]=0x3ef16f21u;R[14]=0x71bd93cbu;R[15]=0xbb595709u;
  CPSR=0xa0000010u;
  gba_dp(0xe1a8a181, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_147(void){
  seed_mem(0xe62523edu);
  R[0]=0xee716288u;R[1]=0x862ff098u;R[2]=0x7fa55c46u;R[3]=0x519cbc50u;
  R[4]=0x04c2b43bu;R[5]=0x1afa5e39u;R[6]=0x76978247u;R[7]=0x5d348428u;
  R[8]=0x7b823cf0u;R[9]=0xbf987d3eu;R[10]=0xb7ccc101u;R[11]=0xd2722817u;
  R[12]=0x796f764fu;R[13]=0x6372ee1cu;R[14]=0xe89f59c4u;R[15]=0x775cdaf7u;
  CPSR=0x60000010u;
  if (gba_cond(0x3, CPSR)) { gba_dp(0x334eba7e, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_148(void){
  seed_mem(0x887eadbcu);
  R[0]=0xe890e904u;R[1]=0x43bde85cu;R[2]=0x287b77e7u;R[3]=0x96712024u;
  R[4]=0xfcc55adeu;R[5]=0xa4489331u;R[6]=0x73fc6ce6u;R[7]=0x32752916u;
  R[8]=0x7dac751du;R[9]=0x92f5bfdau;R[10]=0x84d346fdu;R[11]=0x6d910f9bu;
  R[12]=0xc02b7ceau;R[13]=0x59748d11u;R[14]=0xd200663au;R[15]=0x0621e279u;
  CPSR=0x70000010u;
  if (gba_cond(0x4, CPSR)) { gba_dp(0x40e128e9, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_149(void){
  seed_mem(0x2ab6340fu);
  R[0]=0x5e0eb661u;R[1]=0x90971200u;R[2]=0x2832460bu;R[3]=0x7e91d832u;
  R[4]=0xf760e5d9u;R[5]=0x90a236b4u;R[6]=0x18e0ec4eu;R[7]=0xa84cf1bau;
  R[8]=0xf90efa67u;R[9]=0xee032186u;R[10]=0xcc48b77fu;R[11]=0x8e4fffacu;
  R[12]=0x46f2a951u;R[13]=0x68c8971du;R[14]=0x3f4a4b08u;R[15]=0xb34573bdu;
  CPSR=0xb0000010u;
  if (gba_cond(0x4, CPSR)) { gba_dp(0x43921b51, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_150(void){
  seed_mem(0xcc8fbedeu);
  R[0]=0x83226215u;R[1]=0x237b9105u;R[2]=0x7a382ca8u;R[3]=0x8a0f7cbeu;
  R[4]=0xd6894032u;R[5]=0x2f6f11d5u;R[6]=0x67e0b89fu;R[7]=0x6e9f7c26u;
  R[8]=0xa26be9cbu;R[9]=0x3501aa22u;R[10]=0x08f8aa00u;R[11]=0xaaac3f5cu;
  R[12]=0x85b2961fu;R[13]=0x395d2947u;R[14]=0x12cae8ddu;R[15]=0xb5fc8995u;
  CPSR=0xb0000010u;
  if (gba_cond(0x3, CPSR)) { gba_dp(0x33402deb, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_151(void){
  seed_mem(0x6ec738a1u);
  R[0]=0x8f14ee65u;R[1]=0x49d0a629u;R[2]=0xffa0bcc3u;R[3]=0xef22333fu;
  R[4]=0x81faf43du;R[5]=0x30d5cbe3u;R[6]=0xbc9b89d7u;R[7]=0x798f6fe7u;
  R[8]=0x1a04fe1eu;R[9]=0x3d27635du;R[10]=0xf8d6549bu;R[11]=0x7ae09a99u;
  R[12]=0x5fc24640u;R[13]=0xf643f565u;R[14]=0x9502b352u;R[15]=0xae754e26u;
  CPSR=0xf0000010u;
  if (gba_cond(0x2, CPSR)) { R[13] = R[3] * R[5] + R[3]; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_152(void){
  seed_mem(0x1110c370u);
  R[0]=0x8a1faf45u;R[1]=0x8111277eu;R[2]=0x1a2785a1u;R[3]=0xb8e64de8u;
  R[4]=0x5a35dde5u;R[5]=0xd0a72901u;R[6]=0x85656b82u;R[7]=0x00000348u;
  R[8]=0x1f1d1019u;R[9]=0x1edc3c56u;R[10]=0xb38f2f5du;R[11]=0x9af0298fu;
  R[12]=0x67fecb8fu;R[13]=0x6f6e6dc8u;R[14]=0xf83f28c3u;R[15]=0xb9cf8c50u;
  CPSR=0x40000010u;
  if (gba_cond(0x7, CPSR)) { { uint32_t _b7=R[7]; gba_wb((_b7 + 650), R[10]); R[7] = (_b7 + 650); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_153(void){
  seed_mem(0xb3684dc3u);
  R[0]=0xc3432da2u;R[1]=0x781f65f9u;R[2]=0x00ae7a89u;R[3]=0x301713b6u;
  R[4]=0x000001acu;R[5]=0xd1200a0eu;R[6]=0xdc5a65feu;R[7]=0x8c57dc0cu;
  R[8]=0x8d1a9b07u;R[9]=0x1137137au;R[10]=0x9852f016u;R[11]=0x0c55b4feu;
  R[12]=0xe3809afbu;R[13]=0xeb205014u;R[14]=0xc5793025u;R[15]=0x8cce52fbu;
  CPSR=0x90000010u;
  if (gba_cond(0x6, CPSR)) { { uint32_t _t = gba_rw(R[4]); gba_ww(R[4], R[2]); R[5] = _t; } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_154(void){
  seed_mem(0x55a1d792u);
  R[0]=0x308002dau;R[1]=0x2bb00c57u;R[2]=0x6d65d00au;R[3]=0x3bf40cb8u;
  R[4]=0xf606e0a9u;R[5]=0x686961a0u;R[6]=0xcff5324eu;R[7]=0x5e241490u;
  R[8]=0x00000418u;R[9]=0x5e7d99eau;R[10]=0x455ac60au;R[11]=0xaeea9027u;
  R[12]=0x61204450u;R[13]=0x5ce46025u;R[14]=0xccfa22f5u;R[15]=0x9c339247u;
  CPSR=0x20000010u;
  { uint32_t _b8=R[8]; gba_ww((_b8 - 36 + 0), R[0]); gba_ww((_b8 - 36 + 4), R[1]); gba_ww((_b8 - 36 + 8), R[2]); gba_ww((_b8 - 36 + 12), R[3]); gba_ww((_b8 - 36 + 16), R[7]); gba_ww((_b8 - 36 + 20), R[9]); gba_ww((_b8 - 36 + 24), R[10]); gba_ww((_b8 - 36 + 28), R[11]); gba_ww((_b8 - 36 + 32), R[12]); R[8] = _b8 - 36; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_155(void){
  seed_mem(0xf7f95e65u);
  R[0]=0x2adcdd75u;R[1]=0x9f391c4cu;R[2]=0x2aa70094u;R[3]=0x9c06dc0eu;
  R[4]=0x00000510u;R[5]=0x5a0486dbu;R[6]=0x91207534u;R[7]=0x6f5e6417u;
  R[8]=0xd849ead9u;R[9]=0x474a3250u;R[10]=0x210668d0u;R[11]=0x6f90451eu;
  R[12]=0x81456667u;R[13]=0x9cbb84c3u;R[14]=0x00000039u;R[15]=0x88c8deb4u;
  CPSR=0xf0000010u;
  if (gba_cond(0x1, CPSR)) { { uint32_t _b4=R[4]; uint32_t _o4=gba_shift_off(R[14], 0, 25); R[1] = gba_rw((_b4 - _o4)); R[4] = (_b4 - _o4); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_156(void){
  seed_mem(0x9632d834u);
  R[0]=0x58df4b66u;R[1]=0x87c6245fu;R[2]=0x2af15ad9u;R[3]=0x34e53b8cu;
  R[4]=0xe1053a86u;R[5]=0x8ceeec2cu;R[6]=0x7c03d7b9u;R[7]=0xd86a6ca3u;
  R[8]=0x00000042u;R[9]=0x7bd38bbdu;R[10]=0x5e21f30fu;R[11]=0x000004beu;
  R[12]=0xf32886a1u;R[13]=0x9c69bcbfu;R[14]=0xd430a140u;R[15]=0xc30f68ccu;
  CPSR=0xe0000010u;
  if (gba_cond(0x6, CPSR)) { { uint32_t _b11=R[11]; uint32_t _o11=R[8]; R[3] = (uint32_t)gba_rh(_b11); R[11] = (_b11 + _o11); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_157(void){
  seed_mem(0x380a6287u);
  R[0]=0x821d1c3bu;R[1]=0x12d7f236u;R[2]=0x7eb64bbeu;R[3]=0x4ff45b9eu;
  R[4]=0x00000746u;R[5]=0x3b20b041u;R[6]=0x88385c75u;R[7]=0xf56e886eu;
  R[8]=0xa80811bfu;R[9]=0xedc4b0a0u;R[10]=0x01c12448u;R[11]=0x8c4eeb6cu;
  R[12]=0x754b3c5du;R[13]=0x00000015u;R[14]=0x9cb30f7du;R[15]=0x56c96bb3u;
  CPSR=0x00000010u;
  if (gba_cond(0x5, CPSR)) { { uint32_t _b4=R[4]; uint32_t _o4=R[13]; R[10] = (uint32_t)(int32_t)(int16_t)gba_rh(_b4); R[4] = (_b4 - _o4); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_158(void){
  seed_mem(0xda43ed56u);
  R[0]=0xda1f2e44u;R[1]=0xc521844fu;R[2]=0x40a44dfbu;R[3]=0xea7de7b6u;
  R[4]=0x87ea9293u;R[5]=0x62a411afu;R[6]=0xf2ae3d07u;R[7]=0x94d63780u;
  R[8]=0x16e5ccf3u;R[9]=0x400b128eu;R[10]=0x6902b7c3u;R[11]=0xc0a3cffeu;
  R[12]=0x92d9b950u;R[13]=0x1b811e89u;R[14]=0x32547681u;R[15]=0x2c0a90a3u;
  CPSR=0xb0000010u;
  if (gba_cond(0xa, CPSR)) { R[14] = 134217732u; R[15] = 141400244u; goto gba_dispatch; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_159(void){
  seed_mem(0x7c9b7719u);
  R[0]=0x1d69d2a2u;R[1]=0xc08da6bcu;R[2]=0xff198eb1u;R[3]=0x17397316u;
  R[4]=0x122e58dbu;R[5]=0xff905c61u;R[6]=0x77934b8fu;R[7]=0xc2b63b3eu;
  R[8]=0xbfeec316u;R[9]=0x960a2ad0u;R[10]=0xb957ac78u;R[11]=0xd7c9c894u;
  R[12]=0x35b340d9u;R[13]=0xe8a18fadu;R[14]=0xf3d3a3e7u;R[15]=0x72408630u;
  CPSR=0x30000010u;
  if (gba_cond(0x5, CPSR)) { { CPSR = (CPSR & ~CPSR_T) | ((R[9] & 1u) ? CPSR_T : 0u); R[15] = R[9] & ~1u; goto gba_dispatch; } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_160(void){
  seed_mem(0x1ed4f1e8u);
  R[0]=0xaf0681ffu;R[1]=0x98129203u;R[2]=0x800ff26au;R[3]=0xb613242bu;
  R[4]=0x805c0160u;R[5]=0x0e702a58u;R[6]=0x6c5ed765u;R[7]=0x60f82bbcu;
  R[8]=0xd47cb61bu;R[9]=0x15411fc4u;R[10]=0xe1891798u;R[11]=0xac3b3285u;
  R[12]=0x871a81b0u;R[13]=0x32be2ee6u;R[14]=0x1b3fbfb7u;R[15]=0x75e393b3u;
  CPSR=0xf0000010u;
  if (gba_cond(0x5, CPSR)) { gba_dp(0x516fc00f, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_161(void){
  seed_mem(0x812c7bbbu);
  R[0]=0xf8c924a0u;R[1]=0x57fb9b4eu;R[2]=0xb6db69e7u;R[3]=0xa714e694u;
  R[4]=0x43091597u;R[5]=0x56c36c0au;R[6]=0x530404cbu;R[7]=0xa0332da5u;
  R[8]=0x757583a6u;R[9]=0x652a85e6u;R[10]=0x875dba8du;R[11]=0x318c53ebu;
  R[12]=0xc5d32c73u;R[13]=0xabf117fdu;R[14]=0xa8df1c3au;R[15]=0x20574b56u;
  CPSR=0xe0000010u;
  if (gba_cond(0x9, CPSR)) { gba_dp(0x932a0a37, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_162(void){
  seed_mem(0x2365020au);
  R[0]=0x0100f07bu;R[1]=0xfefc607cu;R[2]=0x2c88f9a5u;R[3]=0x44344f1bu;
  R[4]=0x7731f7f0u;R[5]=0x7035b1f7u;R[6]=0x0762ecb2u;R[7]=0x0464b8c8u;
  R[8]=0xfccc5fb6u;R[9]=0x906e214bu;R[10]=0xdcaa0668u;R[11]=0x1081c33bu;
  R[12]=0x34305e48u;R[13]=0xc0d17734u;R[14]=0x28c805cfu;R[15]=0x264fcf17u;
  CPSR=0x20000030u;
  gba_dp(0xe1b55486, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_163(void){
  seed_mem(0xc5be8cddu);
  R[0]=0x02f4dd29u;R[1]=0xb36801a1u;R[2]=0xd8dcf9efu;R[3]=0xbbc679ffu;
  R[4]=0xebcdd3e3u;R[5]=0x6782fc5bu;R[6]=0x39398bbfu;R[7]=0x01839c98u;
  R[8]=0x30041790u;R[9]=0xec30138bu;R[10]=0x266e11cbu;R[11]=0x6eb8ffe0u;
  R[12]=0x59dc2f02u;R[13]=0x5bb3a29cu;R[14]=0xd3e698ecu;R[15]=0x1f980ab1u;
  CPSR=0xc0000030u;
  gba_dp(0xe2966007, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_164(void){
  seed_mem(0x67f616acu);
  R[0]=0x58633b2fu;R[1]=0xdfde512cu;R[2]=0xaa80a1f1u;R[3]=0x696a8b6eu;
  R[4]=0x38edbacdu;R[5]=0x79307ff7u;R[6]=0xaf1a3690u;R[7]=0xd0cf8cf4u;
  R[8]=0x0b7297dcu;R[9]=0x68ae5818u;R[10]=0xd603b00eu;R[11]=0xa049a1efu;
  R[12]=0x1afaf175u;R[13]=0xde5a10ffu;R[14]=0x14fde57du;R[15]=0xa21fbbd4u;
  CPSR=0xf0000030u;
  gba_dp(0xe29220f7, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_165(void){
  seed_mem(0x09cf917fu);
  R[0]=0x00ece703u;R[1]=0x1d9a69a5u;R[2]=0x4572dfb2u;R[3]=0xce168ef0u;
  R[4]=0xe6d8a394u;R[5]=0xa7ee82e1u;R[6]=0x81e1be38u;R[7]=0x72f5c04bu;
  R[8]=0x956be395u;R[9]=0xca305439u;R[10]=0xd65a1822u;R[11]=0x3e93c32du;
  R[12]=0x983e4a96u;R[13]=0x7cf8e620u;R[14]=0x67a611feu;R[15]=0x16a66572u;
  CPSR=0x90000030u;
  gba_dp(0xe1f22006, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_166(void){
  seed_mem(0xa8071bceu);
  R[0]=0x576ef1f6u;R[1]=0xa3515e9eu;R[2]=0x98d6013fu;R[3]=0x46c865a7u;
  R[4]=0x05e8b3b9u;R[5]=0x606cd4b6u;R[6]=0xa5b8d0abu;R[7]=0x4a1f80ddu;
  R[8]=0xfa84463fu;R[9]=0x3a307cdeu;R[10]=0x80df676bu;R[11]=0xea741f32u;
  R[12]=0x5bdf149bu;R[13]=0x90c6af9du;R[14]=0xe3908de7u;R[15]=0xb7a10ad1u;
  CPSR=0x40000030u;
  R[15] = R[1] & ~1u; goto gba_dispatch;
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_167(void){
  seed_mem(0x4a50a591u);
  R[0]=0x58591985u;R[1]=0x16590211u;R[2]=0xf57c1a9cu;R[3]=0xb3db90ebu;
  R[4]=0xf91b1108u;R[5]=0xfc7e4e35u;R[6]=0x82a669c9u;R[7]=0xbc72aec6u;
  R[8]=0xdce6d873u;R[9]=0xfaffcb67u;R[10]=0x71f67f6eu;R[11]=0x7d686c03u;
  R[12]=0x6deeba97u;R[13]=0xed337ee9u;R[14]=0xdf226c5eu;R[15]=0xc79ac44au;
  CPSR=0x70000030u;
  { uint32_t _bx2=R[2] & 1u; CPSR = (CPSR & ~CPSR_T) | (_bx2 ? CPSR_T : 0u); R[15] = R[2] & ~1u; goto gba_dispatch; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_168(void){
  seed_mem(0xeca82c60u);
  R[0]=0x1d63b2c9u;R[1]=0x0c6e4dd4u;R[2]=0x7f4ec8feu;R[3]=0x6c75a116u;
  R[4]=0xd2b92a9du;R[5]=0x0abb5c68u;R[6]=0x47fbf293u;R[7]=0x0c9846a7u;
  R[8]=0x8dd834a1u;R[9]=0xe2c9f1e7u;R[10]=0x42550c3du;R[11]=0x9986e754u;
  R[12]=0xe8e4f9a2u;R[13]=0x8dc0cb0au;R[14]=0x00966a1au;R[15]=0x777352f0u;
  CPSR=0xb0000030u;
  R[3] = gba_rw(0x08000010);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_169(void){
  seed_mem(0x8ee1b633u);
  R[0]=0x72859ee2u;R[1]=0xea61f78eu;R[2]=0x000003b8u;R[3]=0x8ca3439cu;
  R[4]=0x0000002cu;R[5]=0xbbd3bc07u;R[6]=0x463bffeeu;R[7]=0x010242adu;
  R[8]=0x63af06c6u;R[9]=0xed88e8ddu;R[10]=0xe2faa214u;R[11]=0x61b8d048u;
  R[12]=0x0d8c5f90u;R[13]=0x49b2094fu;R[14]=0x1be64d42u;R[15]=0x9b8d68c5u;
  CPSR=0xe0000030u;
  R[6] = (uint32_t)(int32_t)(int16_t)gba_rh(((R[2] + R[4])) & ~1u);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_170(void){
  seed_mem(0x31393082u);
  R[0]=0xb6aeb9a0u;R[1]=0x52cba4cdu;R[2]=0x00000207u;R[3]=0xdef1e89au;
  R[4]=0x9fb6740bu;R[5]=0x77d0ae90u;R[6]=0x22516db1u;R[7]=0xf30e0202u;
  R[8]=0x5a852f05u;R[9]=0x13d46657u;R[10]=0x7cc872d8u;R[11]=0x20fa39b1u;
  R[12]=0x9e4960b7u;R[13]=0xf9ab6a98u;R[14]=0x0bf3bc64u;R[15]=0xf39f493bu;
  CPSR=0x40000030u;
  R[4] = (uint32_t)gba_rh(((R[2] + 44) & ~1u));
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_171(void){
  seed_mem(0xd372bb55u);
  R[0]=0x006c8b43u;R[1]=0xb19f5be1u;R[2]=0x06898490u;R[3]=0xf5686c3du;
  R[4]=0xe516390au;R[5]=0x64da6a31u;R[6]=0x1a17811fu;R[7]=0xacb914a5u;
  R[8]=0x4b9c05d3u;R[9]=0xafe98840u;R[10]=0x42d6a130u;R[11]=0x48e22348u;
  R[12]=0x9def84adu;R[13]=0x00001000u;R[14]=0xcf7335adu;R[15]=0x9111688eu;
  CPSR=0x30000030u;
  R[5] = gba_rw(((R[13] + 12) & ~3u));
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_172(void){
  seed_mem(0x754a4524u);
  R[0]=0x6d65df77u;R[1]=0x07ee5272u;R[2]=0x79a160e2u;R[3]=0xe21c4dbcu;
  R[4]=0x1ed4f549u;R[5]=0x8fc0bb97u;R[6]=0x8eff6e0eu;R[7]=0x04ed6db1u;
  R[8]=0x8237ba9cu;R[9]=0xd9e405eeu;R[10]=0x7264c102u;R[11]=0xa2d5f020u;
  R[12]=0x86ee3748u;R[13]=0x0000108cu;R[14]=0x1b3356dbu;R[15]=0x4ce9cbcfu;
  CPSR=0xc0000030u;
  R[13] = (R[13] - 104) & ~3u;
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_173(void){
  seed_mem(0x1783cff7u);
  R[0]=0xd36d8d9cu;R[1]=0x3919a293u;R[2]=0xa43342f6u;R[3]=0x41defcc0u;
  R[4]=0x569f4f83u;R[5]=0x528ef6b4u;R[6]=0x0751a398u;R[7]=0x5775fb29u;
  R[8]=0xea0acb01u;R[9]=0xde336434u;R[10]=0xe40d90aeu;R[11]=0x95170fe2u;
  R[12]=0xe985c777u;R[13]=0x00001400u;R[14]=0x7dae791fu;R[15]=0xe33a4b79u;
  CPSR=0xe0000030u;
  { uint32_t _sp=R[13]; uint32_t _ns=_sp - 8u; int _i, _k=0; for (_i=0; _i<8; _i++) if (17 & (1<<_i)) { gba_ww((_ns + 4*_k) & ~3u, R[_i]); _k++; } R[13]=_ns; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_174(void){
  seed_mem(0xb9db5646u);
  R[0]=0xb777d35eu;R[1]=0xee9a8fd0u;R[2]=0x53755c60u;R[3]=0xe7d2a39cu;
  R[4]=0x00000464u;R[5]=0xcefead30u;R[6]=0x704cb31cu;R[7]=0x23c8c16bu;
  R[8]=0x47522fb9u;R[9]=0x5604d38bu;R[10]=0x42c0e391u;R[11]=0x88ef75c8u;
  R[12]=0xac9e9a83u;R[13]=0x861669e4u;R[14]=0x2e734251u;R[15]=0x811168edu;
  CPSR=0x20000030u;
  { uint32_t _b=R[4]; int _i, _k=0; for (_i=0; _i<8; _i++) if (168 & (1<<_i)) { gba_ww((_b + 4*_k) & ~3u, R[_i]); _k++; } R[4] = (_b + 12) & ~3u; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_175(void){
  seed_mem(0x5814d009u);
  R[0]=0x7f88805du;R[1]=0x9fe1e41cu;R[2]=0xcf2b000du;R[3]=0x4a7b8498u;
  R[4]=0x67fba46cu;R[5]=0x7db39737u;R[6]=0xe5fb633du;R[7]=0xba03f993u;
  R[8]=0x63011a6bu;R[9]=0x49c713edu;R[10]=0xdce9a030u;R[11]=0xf51adca7u;
  R[12]=0x7f4c97e0u;R[13]=0x5ba34638u;R[14]=0x5fefaecau;R[15]=0xecee41f1u;
  CPSR=0xb0000030u;
  if (gba_cond(0x9, CPSR)) { R[15] = 0x07ffff66; goto gba_dispatch; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_176(void){
  seed_mem(0xfa6c5ad8u);
  R[0]=0x97cd802fu;R[1]=0xdec60aabu;R[2]=0xedffc922u;R[3]=0x8fabeaafu;
  R[4]=0xad3f89d0u;R[5]=0xdcb15d92u;R[6]=0x17602473u;R[7]=0x6e27fd04u;
  R[8]=0xa16e0d27u;R[9]=0x79917502u;R[10]=0xb112cddau;R[11]=0xfd99484eu;
  R[12]=0x468322c6u;R[13]=0x79a586cbu;R[14]=0xe6e34cd5u;R[15]=0x60434649u;
  CPSR=0x10000030u;
  R[15] = 0x07fff8fe; goto gba_dispatch;
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_177(void){
  seed_mem(0x9ca5e4abu);
  R[0]=0x588bb03bu;R[1]=0xff1428ddu;R[2]=0x3bf90e9au;R[3]=0x5f62326fu;
  R[4]=0x3cd401f8u;R[5]=0x218f2e2du;R[6]=0x4d18ed08u;R[7]=0x47816fd4u;
  R[8]=0x250087c9u;R[9]=0x8ace1b95u;R[10]=0x7e2f762bu;R[11]=0x8dae159eu;
  R[12]=0xaca3b010u;R[13]=0x8e95f540u;R[14]=0x3780469eu;R[15]=0xd520bfd7u;
  CPSR=0x90000030u;
  R[14] = 134217733u; R[15] = 0x07fb73dc; goto gba_dispatch;
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_178(void){
  seed_mem(0x3efd6f7au);
  R[0]=0xee2884abu;R[1]=0x29016555u;R[2]=0xb0d33780u;R[3]=0x12474eb1u;
  R[4]=0x89bcfc59u;R[5]=0xd0cd3f02u;R[6]=0x9285d614u;R[7]=0x20af04d7u;
  R[8]=0xc68a9d6du;R[9]=0x31c6083eu;R[10]=0xe8f83b9eu;R[11]=0x1ef5873bu;
  R[12]=0x6c4b3672u;R[13]=0x5a2b1530u;R[14]=0x292c27b6u;R[15]=0x16831a3bu;
  CPSR=0xc0000030u;
  gba_swi(44);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_179(void){
  seed_mem(0xa136e9cdu);
  R[0]=0xdc9383b7u;R[1]=0x304c0d65u;R[2]=0x8df1c735u;R[3]=0x17ff0a7eu;
  R[4]=0x20a915e6u;R[5]=0x40af496cu;R[6]=0x99dea80du;R[7]=0xd73ae222u;
  R[8]=0xe4ad943du;R[9]=0x9369fa28u;R[10]=0x29b6abfeu;R[11]=0x65e426dau;
  R[12]=0xc6d25ee5u;R[13]=0x2cd63422u;R[14]=0xa01da06bu;R[15]=0x96098603u;
  CPSR=0x70000030u;
  gba_dp(0xe0133002, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_180(void){
  seed_mem(0x430e739cu);
  R[0]=0x680605c6u;R[1]=0xbf6322b9u;R[2]=0xbdb60b43u;R[3]=0xe714f0acu;
  R[4]=0x5928c9acu;R[5]=0x43b05de2u;R[6]=0x498b0564u;R[7]=0x0dd5af17u;
  R[8]=0xbedaf28cu;R[9]=0xf1e4dbe9u;R[10]=0x39a01a05u;R[11]=0x66f449d5u;
  R[12]=0x1612d872u;R[13]=0xee8b617cu;R[14]=0xd63f25eeu;R[15]=0x62dd694fu;
  CPSR=0x30000010u;
  if (gba_cond(0xb, CPSR)) { gba_dp(0xb2f04cd0, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_181(void){
  seed_mem(0xe547fa6fu);
  R[0]=0x6f03f211u;R[1]=0x397a8c91u;R[2]=0x75fb8445u;R[3]=0xab17f97cu;
  R[4]=0xd3323f60u;R[5]=0x0f1f54efu;R[6]=0x55d583eeu;R[7]=0x50a1967au;
  R[8]=0x2fb20eedu;R[9]=0xa39ca29au;R[10]=0xce30d6ddu;R[11]=0x498709a8u;
  R[12]=0xbef663d1u;R[13]=0x23032877u;R[14]=0x87b08551u;R[15]=0x7448b55cu;
  CPSR=0x30000010u;
  if (gba_cond(0xa, CPSR)) { gba_dp(0xa2e54c67, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_182(void){
  seed_mem(0x8790843eu);
  R[0]=0xe2b021dau;R[1]=0x37e6c17fu;R[2]=0x16ec05fbu;R[3]=0x5c397492u;
  R[4]=0x27cab527u;R[5]=0x5ca3df90u;R[6]=0xcd684b38u;R[7]=0x45e58edfu;
  R[8]=0x73f30cc0u;R[9]=0x5f0bbb55u;R[10]=0x2440e3c5u;R[11]=0x3f33a4f9u;
  R[12]=0x3e3884cfu;R[13]=0xfa8f007fu;R[14]=0x4a9d4adfu;R[15]=0x9b123cbcu;
  CPSR=0x40000010u;
  gba_dp(0xe28e18da, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_183(void){
  seed_mem(0x29e80e81u);
  R[0]=0xb29aa364u;R[1]=0x3833d3ffu;R[2]=0x0bce49f9u;R[3]=0x9cdf98a1u;
  R[4]=0x96ba67c4u;R[5]=0x921c5645u;R[6]=0x024bbfcfu;R[7]=0xc3fec7d6u;
  R[8]=0x7b8540d4u;R[9]=0xa0650a7bu;R[10]=0x2467372eu;R[11]=0x92dfdb8fu;
  R[12]=0x5c6fe458u;R[13]=0xbc7db16au;R[14]=0x404e7c02u;R[15]=0x760e8745u;
  CPSR=0x70000010u;
  gba_dp(0xe0b5a1e9, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_184(void){
  seed_mem(0xc8218950u);
  R[0]=0x56266b64u;R[1]=0xf211fee1u;R[2]=0x747538e7u;R[3]=0xbe501b33u;
  R[4]=0x1bfd10a8u;R[5]=0x84ee47dcu;R[6]=0xcea9db16u;R[7]=0x4ca8df93u;
  R[8]=0xbc0813feu;R[9]=0x70899465u;R[10]=0x02a7b987u;R[11]=0x477ccaccu;
  R[12]=0x1a8e1e1eu;R[13]=0xf0f465b8u;R[14]=0xf42828b9u;R[15]=0xd6def4e6u;
  CPSR=0x00000010u;
  if (gba_cond(0xc, CPSR)) { gba_dp(0xc146517a, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_185(void){
  seed_mem(0x6a791323u);
  R[0]=0xfa50b9cfu;R[1]=0x4043401bu;R[2]=0x2046b35bu;R[3]=0x339721edu;
  R[4]=0x22f82d38u;R[5]=0xccb8ec77u;R[6]=0xf7f5796cu;R[7]=0x43c27500u;
  R[8]=0xa12c0591u;R[9]=0x12589e9eu;R[10]=0x30e0953bu;R[11]=0x6abb6718u;
  R[12]=0xcd54e2b4u;R[13]=0x714b0c95u;R[14]=0x0bed3bd9u;R[15]=0x3e507fd2u;
  CPSR=0x00000010u;
  if (gba_cond(0x4, CPSR)) { gba_dp(0x42e6608b, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_186(void){
  seed_mem(0x0cb29df2u);
  R[0]=0xe79dc475u;R[1]=0xbd7a347cu;R[2]=0x85437946u;R[3]=0xa71dc213u;
  R[4]=0xf4aa1a3cu;R[5]=0x4a5a788au;R[6]=0xac2c7fcfu;R[7]=0x59644a85u;
  R[8]=0xd6ab517fu;R[9]=0x2c16889du;R[10]=0x5da015ffu;R[11]=0xbce49470u;
  R[12]=0xe33aebe5u;R[13]=0x768b0c06u;R[14]=0xf67337e3u;R[15]=0x81636b24u;
  CPSR=0x60000010u;
  if (gba_cond(0x9, CPSR)) { gba_dp(0x91c41a7a, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_187(void){
  seed_mem(0xae8a2445u);
  R[0]=0xf0df52eau;R[1]=0x4ac1eacbu;R[2]=0x848e91e7u;R[3]=0x80f90d7eu;
  R[4]=0x8b8aa775u;R[5]=0x33e6f027u;R[6]=0x51a13c16u;R[7]=0xb25b27e7u;
  R[8]=0x025dba34u;R[9]=0x1678f799u;R[10]=0x19f1a85cu;R[11]=0xb3bdfa01u;
  R[12]=0x9346539fu;R[13]=0x7f867fa5u;R[14]=0xbe2df41cu;R[15]=0x1560fd2bu;
  CPSR=0x50000010u;
  if (gba_cond(0x7, CPSR)) { R[12] = R[15] * R[10]; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_188(void){
  seed_mem(0x50c3ae14u);
  R[0]=0xbb9bfaddu;R[1]=0x000003a4u;R[2]=0x6c4e5a88u;R[3]=0x44f1a9e7u;
  R[4]=0x48635121u;R[5]=0x6aab6042u;R[6]=0xd2c74173u;R[7]=0x67cebce7u;
  R[8]=0xba1d1d0eu;R[9]=0x2e26ebd0u;R[10]=0x98c15dbeu;R[11]=0xdda1c4a5u;
  R[12]=0x439851dfu;R[13]=0x7dd134ceu;R[14]=0x3253f42au;R[15]=0xd604da61u;
  CPSR=0xe0000010u;
  if (gba_cond(0x1, CPSR)) { { uint32_t _b1=R[1]; R[8] = gba_rw(_b1); R[1] = (_b1 - 2460); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_189(void){
  seed_mem(0xf31b28e7u);
  R[0]=0x991b51adu;R[1]=0x96f00f7au;R[2]=0x74f01a55u;R[3]=0x80eab088u;
  R[4]=0x098f2555u;R[5]=0x49940b27u;R[6]=0xd6eee4bfu;R[7]=0x455931e3u;
  R[8]=0x0fc96a71u;R[9]=0x726c3d72u;R[10]=0x4d8d75f3u;R[11]=0x8550692au;
  R[12]=0x00000068u;R[13]=0x899a69cau;R[14]=0x50c5b8fbu;R[15]=0x1c8049d6u;
  CPSR=0xa0000010u;
  if (gba_cond(0x7, CPSR)) { { uint32_t _t = gba_rw(R[12]); gba_ww(R[12], R[11]); R[6] = _t; } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_190(void){
  seed_mem(0x9554b2b6u);
  R[0]=0x77273af2u;R[1]=0x9f50eb0eu;R[2]=0xc413a8d6u;R[3]=0x9020ba12u;
  R[4]=0x6b3a0dc3u;R[5]=0x7acd68c2u;R[6]=0x2d72a628u;R[7]=0x4f44c493u;
  R[8]=0x2d00a078u;R[9]=0x18f8231fu;R[10]=0x8fe26712u;R[11]=0xa30714d2u;
  R[12]=0x7233f79cu;R[13]=0x94ce4e7cu;R[14]=0x0000042cu;R[15]=0x18999cb5u;
  CPSR=0x40000010u;
  if (gba_cond(0xd, CPSR)) { { uint32_t _b14=R[14]; gba_ww((_b14 - 32 + 0), R[0]); gba_ww((_b14 - 32 + 4), R[3]); gba_ww((_b14 - 32 + 8), R[4]); gba_ww((_b14 - 32 + 12), R[6]); gba_ww((_b14 - 32 + 16), R[8]); gba_ww((_b14 - 32 + 20), R[9]); gba_ww((_b14 - 32 + 24), R[10]); gba_ww((_b14 - 32 + 28), R[11]); R[14] = _b14 - 32; } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_191(void){
  seed_mem(0x37ac3d79u);
  R[0]=0x644d0499u;R[1]=0x5f191836u;R[2]=0xffe32119u;R[3]=0x000003ecu;
  R[4]=0x1e1187e7u;R[5]=0xf34362b1u;R[6]=0x7dbb2a5bu;R[7]=0x06f88243u;
  R[8]=0xc0adca7bu;R[9]=0x45b047cau;R[10]=0xe46d0caeu;R[11]=0xfae52412u;
  R[12]=0x00000017u;R[13]=0xbaaab276u;R[14]=0x706b0484u;R[15]=0x0f8a13d9u;
  CPSR=0xf0000010u;
  if (gba_cond(0xd, CPSR)) { { uint32_t _b3=R[3]; uint32_t _o3=gba_shift_off(R[12], 2, 13); R[4] = gba_rb((_b3 + _o3)); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_192(void){
  seed_mem(0xd9e5c7c8u);
  R[0]=0x1b674dd4u;R[1]=0xa964a3fau;R[2]=0x00000022u;R[3]=0x96c18a1cu;
  R[4]=0x57c6e27du;R[5]=0xfaa67099u;R[6]=0xa21c12a3u;R[7]=0x29443267u;
  R[8]=0x4e17b983u;R[9]=0x9dd8a710u;R[10]=0xae69122du;R[11]=0x000007c6u;
  R[12]=0x4d005eb0u;R[13]=0x9c19c6bbu;R[14]=0x3d1fef5cu;R[15]=0xde7a6be6u;
  CPSR=0xf0000010u;
  if (gba_cond(0x5, CPSR)) { { uint32_t _b11=R[11]; uint32_t _o11=R[2]; R[2] = (uint32_t)(int32_t)(int16_t)gba_rh((_b11 - _o11)); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_193(void){
  seed_mem(0x783d419bu);
  R[0]=0x64139e3au;R[1]=0xed4e6fd0u;R[2]=0x363b8ecau;R[3]=0xbbbf4a5bu;
  R[4]=0x0c746701u;R[5]=0x921b6e2bu;R[6]=0x000006d6u;R[7]=0x5bde4c3fu;
  R[8]=0xd96ac773u;R[9]=0xb1179191u;R[10]=0x27979063u;R[11]=0x66e74f6eu;
  R[12]=0x6e5c558bu;R[13]=0x794a385du;R[14]=0xf67168ddu;R[15]=0xb6318868u;
  CPSR=0x60000010u;
  if (gba_cond(0x3, CPSR)) { { uint32_t _b6=R[6]; R[14] = (uint32_t)(int32_t)(int8_t)gba_rb((_b6 + 222)); R[6] = (_b6 + 222); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_194(void){
  seed_mem(0x1a76c86au);
  R[0]=0x6c0042c8u;R[1]=0xef776c64u;R[2]=0x5d864e39u;R[3]=0x1c6a2739u;
  R[4]=0x4928449fu;R[5]=0x76cb0c02u;R[6]=0xfe23b347u;R[7]=0x81267b22u;
  R[8]=0x86019c63u;R[9]=0x0436f205u;R[10]=0x94be58feu;R[11]=0xab9752eeu;
  R[12]=0x789cf36bu;R[13]=0x38c26273u;R[14]=0xe50b3e95u;R[15]=0xd9eda0d9u;
  CPSR=0xd0000010u;
  if (gba_cond(0x5, CPSR)) { R[14] = 134217732u; R[15] = 104959732u; goto gba_dispatch; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_195(void){
  seed_mem(0xbc4e523du);
  R[0]=0x8e000955u;R[1]=0x6a78b6c0u;R[2]=0xe8b19a90u;R[3]=0xa7929b41u;
  R[4]=0x6bad66bcu;R[5]=0x2825a521u;R[6]=0x0cb72741u;R[7]=0xe3be9eaeu;
  R[8]=0x3d0395fbu;R[9]=0xb8269685u;R[10]=0x34367c3eu;R[11]=0x8d867d26u;
  R[12]=0x06711ad7u;R[13]=0x8056e002u;R[14]=0xd6874b09u;R[15]=0xc328ebbau;
  CPSR=0x10000010u;
  if (gba_cond(0x3, CPSR)) { { CPSR = (CPSR & ~CPSR_T) | ((R[5] & 1u) ? CPSR_T : 0u); R[15] = R[5] & ~1u; goto gba_dispatch; } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_196(void){
  seed_mem(0x5e87dc8cu);
  R[0]=0x518cdf16u;R[1]=0x87aebe01u;R[2]=0x5db870f6u;R[3]=0x2775bd85u;
  R[4]=0x88606907u;R[5]=0x2d563f47u;R[6]=0xbd646918u;R[7]=0x38a9565bu;
  R[8]=0x5e25d22au;R[9]=0x6873635au;R[10]=0x871c0b96u;R[11]=0xcbb7dc81u;
  R[12]=0x34db76d2u;R[13]=0x1a226192u;R[14]=0x941159dau;R[15]=0x5a6d0fafu;
  CPSR=0x80000010u;
  if (gba_cond(0x0, CPSR)) { gba_dp(0x016f7006, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_197(void){
  seed_mem(0xc0df675fu);
  R[0]=0xf3e8059cu;R[1]=0x982bfa11u;R[2]=0x0a531d05u;R[3]=0x5782b67cu;
  R[4]=0x28ebed9au;R[5]=0xfe4861f6u;R[6]=0xbca2416du;R[7]=0x65737e6au;
  R[8]=0x5d795d95u;R[9]=0xafb318f0u;R[10]=0x590d2a66u;R[11]=0x747c9c86u;
  R[12]=0x1a664170u;R[13]=0x9b42a2d4u;R[14]=0x2c1f6e58u;R[15]=0xfb5a58f2u;
  CPSR=0xb0000010u;
  if (gba_cond(0x2, CPSR)) { gba_dp(0x20324b70, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_198(void){
  seed_mem(0x6328e12eu);
  R[0]=0xe5e0433bu;R[1]=0x5d626af8u;R[2]=0x17913e26u;R[3]=0x3ae9278cu;
  R[4]=0xdd0db880u;R[5]=0x29ac3c4eu;R[6]=0x6a9f40dcu;R[7]=0xd21b325eu;
  R[8]=0x3e4a26b6u;R[9]=0x2907a4f8u;R[10]=0x6e8e0cb4u;R[11]=0x4c0c3c38u;
  R[12]=0xbaefe65du;R[13]=0x82a8ccafu;R[14]=0xfc9ec711u;R[15]=0xabe250cfu;
  CPSR=0xd0000030u;
  gba_dp(0xe1b002c4, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_199(void){
  seed_mem(0x05606bf1u);
  R[0]=0x35fa8ef1u;R[1]=0xe0b70083u;R[2]=0x144b7ad0u;R[3]=0x1939ac58u;
  R[4]=0xbae5fa21u;R[5]=0xb19ac6d1u;R[6]=0xc15d5c51u;R[7]=0x303e6e7au;
  R[8]=0x43d4c0c2u;R[9]=0xa25ec9a4u;R[10]=0x1624f631u;R[11]=0x94bf5a40u;
  R[12]=0x811bd2dbu;R[13]=0x9356a01bu;R[14]=0xade99591u;R[15]=0x742b3dbcu;
  CPSR=0x60000030u;
  gba_dp(0xe2545003, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_200(void){
  seed_mem(0xa7b9f240u);
  R[0]=0x5b42392au;R[1]=0x90899439u;R[2]=0xe3ddc2feu;R[3]=0x2bc7c8dfu;
  R[4]=0x895bf791u;R[5]=0x0293a4e5u;R[6]=0xb7e8c3a2u;R[7]=0x5c09d9ecu;
  R[8]=0x81b924b6u;R[9]=0x00d6f201u;R[10]=0x0c4e940au;R[11]=0x073756cdu;
  R[12]=0x5031077au;R[13]=0x6b119db5u;R[14]=0x4c452d26u;R[15]=0xd5dd2316u;
  CPSR=0x40000030u;
  gba_dp(0xe3b5507f, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_201(void){
  seed_mem(0x49f17c13u);
  R[0]=0xf2220f49u;R[1]=0xcaaa232cu;R[2]=0x573ced2bu;R[3]=0x99ab6487u;
  R[4]=0x524bbd5au;R[5]=0x99fd1aeau;R[6]=0x6ea8b0fau;R[7]=0x6e4e5881u;
  R[8]=0x0e94efeeu;R[9]=0xfe4a2d1au;R[10]=0xc6c0ad2eu;R[11]=0xbfca171cu;
  R[12]=0x581b5888u;R[13]=0x524260adu;R[14]=0xd4ae3f46u;R[15]=0x7b982a45u;
  CPSR=0xa0000030u;
  gba_dp(0xe0b44004, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_202(void){
  seed_mem(0xebca06e2u);
  R[0]=0xc0afb2d4u;R[1]=0xe8501c6eu;R[2]=0x90671980u;R[3]=0x19b3254bu;
  R[4]=0xde550306u;R[5]=0xb88a7f9cu;R[6]=0x18468020u;R[7]=0xc011e421u;
  R[8]=0x6e2d770bu;R[9]=0xd94d1acdu;R[10]=0x38847f27u;R[11]=0x5b77d677u;
  R[12]=0x969a33cbu;R[13]=0xcc8bccfau;R[14]=0x17819870u;R[15]=0xb57eccd7u;
  CPSR=0xf0000030u;
  gba_cmpv(134217732u, R[5], &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_203(void){
  seed_mem(0x8a0380b5u);
  R[0]=0x1173f27au;R[1]=0x88ac3964u;R[2]=0xff976a24u;R[3]=0x48af8aedu;
  R[4]=0x87b33494u;R[5]=0xc516c484u;R[6]=0xad4f02a7u;R[7]=0xee63416au;
  R[8]=0x4f898bedu;R[9]=0xa0768677u;R[10]=0x67b39b4bu;R[11]=0x8f84d5e6u;
  R[12]=0xb23bf03au;R[13]=0x4ba992a4u;R[14]=0x4658e51au;R[15]=0x058a8487u;
  CPSR=0xf0000030u;
  { uint32_t _bx6=R[6] & 1u; CPSR = (CPSR & ~CPSR_T) | (_bx6 ? CPSR_T : 0u); R[15] = R[6] & ~1u; goto gba_dispatch; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_204(void){
  seed_mem(0x2c5b0b04u);
  R[0]=0x0a16c2eau;R[1]=0x9b39122fu;R[2]=0x96e6fcb1u;R[3]=0x676ff929u;
  R[4]=0x9117b48cu;R[5]=0x9746eeafu;R[6]=0x18f65726u;R[7]=0x9042bbcfu;
  R[8]=0x2053b212u;R[9]=0x942afa5au;R[10]=0xa755a2aau;R[11]=0x731d8e6au;
  R[12]=0x98cacf42u;R[13]=0xe57095b3u;R[14]=0x0f18c450u;R[15]=0xe5cb3cb9u;
  CPSR=0xc0000030u;
  R[7] = gba_rw(0x0800028c);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_205(void){
  seed_mem(0xce9495d7u);
  R[0]=0x00000006u;R[1]=0x45960c66u;R[2]=0x0744c30bu;R[3]=0x7b97ffb9u;
  R[4]=0x087caca9u;R[5]=0x20de09fdu;R[6]=0xddd578adu;R[7]=0x2adcd86du;
  R[8]=0x8bfab025u;R[9]=0x623e259au;R[10]=0x77246d5cu;R[11]=0xab72137bu;
  R[12]=0xcab27955u;R[13]=0x368468b9u;R[14]=0xc9fe3b70u;R[15]=0xdc97bb38u;
  CPSR=0x50000030u;
  R[1] = gba_rw(((R[0] + R[0])) & ~3u);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_206(void){
  seed_mem(0x70ec1fa6u);
  R[0]=0x919468cfu;R[1]=0x8d3d57a9u;R[2]=0xdec4ededu;R[3]=0x2c54e671u;
  R[4]=0xa3c6d9bcu;R[5]=0x66dddd44u;R[6]=0x00000739u;R[7]=0xa13bdb73u;
  R[8]=0x90e09d79u;R[9]=0xeabfe71eu;R[10]=0xddd9aa30u;R[11]=0xfb6b919fu;
  R[12]=0xa2511353u;R[13]=0x8752da8eu;R[14]=0x5c62656fu;R[15]=0x093e2c08u;
  CPSR=0x50000030u;
  R[5] = (uint32_t)gba_rh(((R[6] + 48) & ~1u));
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_207(void){
  seed_mem(0x1325a669u);
  R[0]=0x208455a9u;R[1]=0xec1ab691u;R[2]=0xe3de3555u;R[3]=0x8be47a0fu;
  R[4]=0x901693fdu;R[5]=0x0f4b4be9u;R[6]=0xa0fd46b2u;R[7]=0x0d4b5647u;
  R[8]=0x97f33546u;R[9]=0xda25b08bu;R[10]=0xeaa834b1u;R[11]=0x6bfdb76eu;
  R[12]=0x7f1ca526u;R[13]=0x00001000u;R[14]=0x8519fa7bu;R[15]=0xf081ad50u;
  CPSR=0x60000030u;
  gba_ww(((R[13] + 992) & ~3u), R[3]);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_208(void){
  seed_mem(0xb57d2038u);
  R[0]=0x3b232e40u;R[1]=0x838b2795u;R[2]=0x0848f109u;R[3]=0xdb529d9du;
  R[4]=0x94c1c44du;R[5]=0x2541ff49u;R[6]=0x4fb291bdu;R[7]=0xad22d09fu;
  R[8]=0x1117abe7u;R[9]=0x69038392u;R[10]=0x37482a6au;R[11]=0x72ab1e68u;
  R[12]=0x3da4cdbbu;R[13]=0x00001040u;R[14]=0xbce1a9dcu;R[15]=0xb2984b11u;
  CPSR=0xc0000030u;
  R[13] = (R[13] + 104) & ~3u;
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_209(void){
  seed_mem(0x57b6aa8bu);
  R[0]=0x83caf6e1u;R[1]=0x7fce352au;R[2]=0x94019a7fu;R[3]=0x4e8492d8u;
  R[4]=0x472fea57u;R[5]=0xf6c03bc5u;R[6]=0xc6ab0039u;R[7]=0x732d9e8fu;
  R[8]=0xdf7040d1u;R[9]=0x3a24e7e4u;R[10]=0x7dd12588u;R[11]=0x75612e38u;
  R[12]=0x4466cb0bu;R[13]=0x00001400u;R[14]=0x4bdae07au;R[15]=0xed60d990u;
  CPSR=0x30000030u;
  { uint32_t _sp=R[13]; int _i, _k=0; for (_i=0; _i<8; _i++) if (214 & (1<<_i)) { R[_i]=gba_rw((_sp + 4*_k) & ~3u); _k++; } R[13] = (_sp + 20) & ~3u; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_210(void){
  seed_mem(0xf98e355au);
  R[0]=0x00000468u;R[1]=0x77f66a17u;R[2]=0xec21beedu;R[3]=0xa47d9173u;
  R[4]=0xdc2cb11au;R[5]=0x0bf557bdu;R[6]=0x8159c0bcu;R[7]=0x90821f7bu;
  R[8]=0xbec04f6du;R[9]=0x5294ab9bu;R[10]=0x3b1d2568u;R[11]=0x69b2bcb0u;
  R[12]=0xfab0d7e2u;R[13]=0xe9df9f44u;R[14]=0x5cd559bfu;R[15]=0x0bb50b8eu;
  CPSR=0xf0000030u;
  { uint32_t _b=R[0]; int _i, _k=0; for (_i=0; _i<8; _i++) if (12 & (1<<_i)) { gba_ww((_b + 4*_k) & ~3u, R[_i]); _k++; } R[0] = (_b + 8) & ~3u; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_211(void){
  seed_mem(0x9bc7bf2du);
  R[0]=0xe584f7adu;R[1]=0x155c28b5u;R[2]=0x991d5290u;R[3]=0x5aa62dd7u;
  R[4]=0x7c834979u;R[5]=0xa020164fu;R[6]=0xffd2c05bu;R[7]=0x5ce80557u;
  R[8]=0xd41ba5b6u;R[9]=0xb50409e0u;R[10]=0xb33a6c7cu;R[11]=0x280877e6u;
  R[12]=0xf860371cu;R[13]=0x2ef543fdu;R[14]=0x57d137b8u;R[15]=0x55e7ea4bu;
  CPSR=0xb0000030u;
  if (gba_cond(0xc, CPSR)) { R[15] = 0x0800002a; goto gba_dispatch; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_212(void){
  seed_mem(0x3a1f39fcu);
  R[0]=0x6bc63f12u;R[1]=0x28ae8900u;R[2]=0xc85fcd27u;R[3]=0x0e9d8e9au;
  R[4]=0x5693369du;R[5]=0x3851591du;R[6]=0x7d2ce424u;R[7]=0xd4a50af0u;
  R[8]=0xca9d31adu;R[9]=0xf9bc58d9u;R[10]=0x264f70cau;R[11]=0xc29348c1u;
  R[12]=0xdae31d84u;R[13]=0x9324648du;R[14]=0xe90ca1b7u;R[15]=0xda759a6au;
  CPSR=0x40000030u;
  R[15] = 0x07fffbf4; goto gba_dispatch;
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_213(void){
  seed_mem(0xdc68c04fu);
  R[0]=0x946320c6u;R[1]=0xff07079bu;R[2]=0xe1796441u;R[3]=0x73daf599u;
  R[4]=0x8051a68du;R[5]=0x2484456du;R[6]=0x29105c59u;R[7]=0x71f6cf94u;
  R[8]=0xa888e956u;R[9]=0x01e38367u;R[10]=0x40642fa0u;R[11]=0x77966068u;
  R[12]=0xc8f30905u;R[13]=0x93a3c06cu;R[14]=0x9e6702dbu;R[15]=0xb9b7e565u;
  CPSR=0xe0000030u;
  R[14] = 134217733u; R[15] = 0x080c748e; goto gba_dispatch;
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_214(void){
  seed_mem(0x7ea04a1eu);
  R[0]=0xd3e12d9cu;R[1]=0x3c078015u;R[2]=0x4ca204f7u;R[3]=0x8ba0bfc9u;
  R[4]=0x176c6d45u;R[5]=0xc25b04c7u;R[6]=0xfaba8166u;R[7]=0xf85b118du;
  R[8]=0xd73aebb8u;R[9]=0xc3f7fd5eu;R[10]=0xb7d84d70u;R[11]=0x70bbdb2bu;
  R[12]=0x70096644u;R[13]=0xc4f8cca4u;R[14]=0x70e7e052u;R[15]=0x115ea2a4u;
  CPSR=0x60000030u;
  gba_swi(221);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_215(void){
  seed_mem(0xe0f9d4e1u);
  R[0]=0x340f03d7u;R[1]=0x5acb344du;R[2]=0xb413c7ecu;R[3]=0x512592fbu;
  R[4]=0x8c256b86u;R[5]=0x0be2deacu;R[6]=0x56d9a057u;R[7]=0x38bd56feu;
  R[8]=0xde36a62fu;R[9]=0x549b2996u;R[10]=0x0497d902u;R[11]=0x0944bdf9u;
  R[12]=0x418e0204u;R[13]=0xb8191e83u;R[14]=0xe2e0df87u;R[15]=0xdb17a2efu;
  CPSR=0xc0000030u;
  gba_dp(0xe1b55675, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_216(void){
  seed_mem(0x83315eb0u);
  R[0]=0xa0fbeab9u;R[1]=0x6837a98fu;R[2]=0x3dc9668cu;R[3]=0x32052e00u;
  R[4]=0x6f6659a2u;R[5]=0x2e14baebu;R[6]=0x9076cfafu;R[7]=0x79e266aeu;
  R[8]=0x93c03a95u;R[9]=0x06c74b5cu;R[10]=0x1a34adcau;R[11]=0x7e376b8cu;
  R[12]=0xfb9d67cfu;R[13]=0xbbf123ddu;R[14]=0x6edccf18u;R[15]=0x10c6a467u;
  CPSR=0x40000010u;
  if (gba_cond(0xd, CPSR)) { gba_dp(0xd3452d16, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_217(void){
  seed_mem(0x250ad903u);
  R[0]=0x2f5eb426u;R[1]=0xc29491abu;R[2]=0x449ae69bu;R[3]=0x1178dd5fu;
  R[4]=0x50b43ef6u;R[5]=0x3a37bd23u;R[6]=0x7feb46aau;R[7]=0xf0ffab95u;
  R[8]=0xb42c2333u;R[9]=0x390139d6u;R[10]=0xd9452fabu;R[11]=0xeabe4f93u;
  R[12]=0x4acbf895u;R[13]=0x8ef10d59u;R[14]=0x441aa474u;R[15]=0x0211abfeu;
  CPSR=0xd0000010u;
  if (gba_cond(0x1, CPSR)) { gba_dp(0x105f337e, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_218(void){
  seed_mem(0xc74263d2u);
  R[0]=0x8ce1f6e2u;R[1]=0xf58f907cu;R[2]=0xf782643cu;R[3]=0xdbbd0e7eu;
  R[4]=0x342c9ba7u;R[5]=0x4c52a96bu;R[6]=0x36877f54u;R[7]=0xf4d06fa2u;
  R[8]=0xdda1b530u;R[9]=0x8bf056d3u;R[10]=0xa46b3e86u;R[11]=0xb4c7f43bu;
  R[12]=0x0256927bu;R[13]=0xd3255497u;R[14]=0x4f4681ccu;R[15]=0x70990013u;
  CPSR=0x40000010u;
  if (gba_cond(0x5, CPSR)) { gba_dp(0x53fcca77, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_219(void){
  seed_mem(0x699beda5u);
  R[0]=0x3e454fd8u;R[1]=0x607104e7u;R[2]=0x5d5556b1u;R[3]=0x07ed2370u;
  R[4]=0xd3e2a491u;R[5]=0x6967a209u;R[6]=0x39f0dfdau;R[7]=0x637a553fu;
  R[8]=0x12699bf1u;R[9]=0x03e2c43au;R[10]=0x37d09888u;R[11]=0xbcf0d7e8u;
  R[12]=0x67b2992eu;R[13]=0xa67f2fc5u;R[14]=0x33726ec6u;R[15]=0xabf8a3f3u;
  CPSR=0x40000010u;
  if (gba_cond(0xd, CPSR)) { gba_dp(0xd1d30838, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_220(void){
  seed_mem(0x0bd37474u);
  R[0]=0xd1f45cf8u;R[1]=0x1705486du;R[2]=0x7f11da49u;R[3]=0xcf43d4c5u;
  R[4]=0x0eb16b28u;R[5]=0x595b2282u;R[6]=0x9c64fce7u;R[7]=0x7cfbbe7bu;
  R[8]=0x6dafa7c1u;R[9]=0xb3a1262au;R[10]=0x7bee1e98u;R[11]=0xbf9a9246u;
  R[12]=0x5799314fu;R[13]=0x47addb77u;R[14]=0x64a467d6u;R[15]=0xe38b2cd9u;
  CPSR=0x40000010u;
  if (gba_cond(0x8, CPSR)) { gba_dp(0x83cd9aff, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_221(void){
  seed_mem(0xaa2cfec7u);
  R[0]=0x521bb6edu;R[1]=0xbc06954eu;R[2]=0xbb432139u;R[3]=0x33e63febu;
  R[4]=0x77701926u;R[5]=0xfec8828cu;R[6]=0x3db84dc0u;R[7]=0xb40aafc0u;
  R[8]=0xdfa6b819u;R[9]=0x1c16152bu;R[10]=0x08dfd432u;R[11]=0xb96bcedeu;
  R[12]=0xd6b23e46u;R[13]=0xbe23e99bu;R[14]=0xa1026a73u;R[15]=0x65cc76f5u;
  CPSR=0x80000010u;
  if (gba_cond(0x0, CPSR)) { gba_dp(0x02b38c45, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_222(void){
  seed_mem(0x4c647896u);
  R[0]=0xcf1e1f4du;R[1]=0x92009ff6u;R[2]=0xbe327e29u;R[3]=0xcf1c7c92u;
  R[4]=0x514d8675u;R[5]=0xd1e60034u;R[6]=0x2df19044u;R[7]=0xe0dae8b8u;
  R[8]=0x0474fd9eu;R[9]=0xe326ffddu;R[10]=0xa77577d3u;R[11]=0x386d7194u;
  R[12]=0x5da76ddbu;R[13]=0xb3996f75u;R[14]=0x5088098eu;R[15]=0x6685cb12u;
  CPSR=0x20000010u;
  if (gba_cond(0x5, CPSR)) { gba_dp(0x52f27ef9, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_223(void){
  seed_mem(0xeebd0359u);
  R[0]=0xbe4979a1u;R[1]=0xbed0b2ffu;R[2]=0xb96051b8u;R[3]=0xd9b98a73u;
  R[4]=0xf60bdf08u;R[5]=0x30b6265du;R[6]=0x7bcdf003u;R[7]=0x7c7c2e45u;
  R[8]=0xcf25217fu;R[9]=0x0a546bbau;R[10]=0x6341ed4bu;R[11]=0x83fce5dfu;
  R[12]=0xf7a645fcu;R[13]=0xdc229470u;R[14]=0x5b3937e6u;R[15]=0xc57ce984u;
  CPSR=0x50000010u;
  if (gba_cond(0x5, CPSR)) { R[12] = R[4] * R[2] + R[14]; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_224(void){
  seed_mem(0x90f68d28u);
  R[0]=0xb7a267e9u;R[1]=0x000003bcu;R[2]=0xb207bb55u;R[3]=0xe8ca0583u;
  R[4]=0xa733867eu;R[5]=0x28761d80u;R[6]=0x9304e403u;R[7]=0xff14fbe1u;
  R[8]=0x6d759175u;R[9]=0x343f05d8u;R[10]=0x44061cdau;R[11]=0x74317d94u;
  R[12]=0x2bf9daf5u;R[13]=0x04492666u;R[14]=0x303b32a4u;R[15]=0x9b9cabf3u;
  CPSR=0xd0000010u;
  if (gba_cond(0xb, CPSR)) { { uint32_t _b1=R[1]; R[8] = gba_rb((_b1 - 1206)); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_225(void){
  seed_mem(0x32ce17fbu);
  R[0]=0x869918cau;R[1]=0x158ecb4au;R[2]=0x5015ca19u;R[3]=0xc38ac8f2u;
  R[4]=0xc803f2b8u;R[5]=0x7cce1bd2u;R[6]=0x493b0508u;R[7]=0x1ad82965u;
  R[8]=0xe164557fu;R[9]=0x12bb93dau;R[10]=0x78dc94fau;R[11]=0x000004f8u;
  R[12]=0x8c85eb8cu;R[13]=0x0f7a1db6u;R[14]=0xd55381d0u;R[15]=0x085c3fe4u;
  CPSR=0x70000010u;
  if (gba_cond(0xd, CPSR)) { { uint32_t _t = gba_rw(R[11]); gba_ww(R[11], R[12]); R[3] = _t; } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_226(void){
  seed_mem(0xd5079e4au);
  R[0]=0x4e66c110u;R[1]=0x5eda4c72u;R[2]=0x00000424u;R[3]=0x2bb6721fu;
  R[4]=0x5b467c45u;R[5]=0x0d13d262u;R[6]=0x9caa906du;R[7]=0x1a4230feu;
  R[8]=0xd7e604d0u;R[9]=0xf8fde2aeu;R[10]=0xd1a81fbau;R[11]=0x99b66435u;
  R[12]=0xf32d3b0du;R[13]=0xddda944bu;R[14]=0x652a4fa2u;R[15]=0xb71d206du;
  CPSR=0x70000010u;
  if (gba_cond(0xa, CPSR)) { { uint32_t _b2=R[2]; gba_ww((_b2 + 0), R[0]); gba_ww((_b2 + 4), R[1]); gba_ww((_b2 + 8), R[5]); gba_ww((_b2 + 12), R[6]); gba_ww((_b2 + 16), R[8]); gba_ww((_b2 + 20), R[10]); gba_ww((_b2 + 24), R[11]); gba_ww((_b2 + 28), R[12]); gba_ww((_b2 + 32), R[13]); R[2] = _b2 + 36; } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_227(void){
  seed_mem(0x775f181du);
  R[0]=0x7693676au;R[1]=0x55bb60f5u;R[2]=0x0d1e58c7u;R[3]=0x06d22344u;
  R[4]=0x00000210u;R[5]=0xf4753c3fu;R[6]=0x2dac4d06u;R[7]=0x2598bf00u;
  R[8]=0x7d6c61bcu;R[9]=0xda273b31u;R[10]=0x9561b7b1u;R[11]=0xd160893au;
  R[12]=0xc8bd0a39u;R[13]=0x56b9c644u;R[14]=0xa05f5efcu;R[15]=0x0000002eu;
  CPSR=0xc0000010u;
  if (gba_cond(0x6, CPSR)) { { uint32_t _b4=R[4]; uint32_t _o4=gba_shift_off(R[15], 3, 29); R[0] = gba_rw(_b4); R[4] = (_b4 - _o4); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_228(void){
  seed_mem(0x19a8a2ecu);
  R[0]=0x7d014631u;R[1]=0xed2ed692u;R[2]=0xc86d20ecu;R[3]=0xe2624c54u;
  R[4]=0xd6f42da0u;R[5]=0x3b408400u;R[6]=0x53d2ade0u;R[7]=0xcbbb7437u;
  R[8]=0x028a9389u;R[9]=0x0000047eu;R[10]=0x0000000du;R[11]=0x700a08f0u;
  R[12]=0x13961f3au;R[13]=0xde585742u;R[14]=0x42b05e5au;R[15]=0x661c6607u;
  CPSR=0xb0000010u;
  if (gba_cond(0x3, CPSR)) { { uint32_t _b9=R[9]; uint32_t _o9=R[10]; R[9] = (uint32_t)(int32_t)(int8_t)gba_rb((_b9 + _o9)); R[9] = (_b9 + _o9); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_229(void){
  seed_mem(0xbbe02cbfu);
  R[0]=0xcb766215u;R[1]=0x0000007eu;R[2]=0x8b84d85fu;R[3]=0x01693318u;
  R[4]=0xc64e333du;R[5]=0x051bf609u;R[6]=0x00879764u;R[7]=0xbf092471u;
  R[8]=0xeb61fff2u;R[9]=0x476ae21du;R[10]=0x7e00bea9u;R[11]=0x5360e223u;
  R[12]=0xabb01391u;R[13]=0x91810970u;R[14]=0xa54af5c7u;R[15]=0x85b0effeu;
  CPSR=0x90000010u;
  { uint32_t _b1=R[1]; R[2] = (uint32_t)(int32_t)(int8_t)gba_rb((_b1 - 254)); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_230(void){
  seed_mem(0x5a39b70eu);
  R[0]=0x3a882c27u;R[1]=0xde96a781u;R[2]=0x46b6d4f2u;R[3]=0x193c0626u;
  R[4]=0xa6e6519au;R[5]=0xf671d9f0u;R[6]=0x64b7d5b7u;R[7]=0x5e21ac57u;
  R[8]=0x1ec449c2u;R[9]=0x687b85bcu;R[10]=0x014d329au;R[11]=0x44d583b5u;
  R[12]=0x60c7e564u;R[13]=0x1101c171u;R[14]=0x0cd14926u;R[15]=0x9b46e05cu;
  CPSR=0xa0000010u;
  if (gba_cond(0xb, CPSR)) { R[15] = 122614184u; goto gba_dispatch; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_231(void){
  seed_mem(0xfc7131d1u);
  R[0]=0xaab20520u;R[1]=0xa8d7f54bu;R[2]=0x99a970f4u;R[3]=0x414d4ecfu;
  R[4]=0xfa000a25u;R[5]=0x93d1a767u;R[6]=0x40900bd9u;R[7]=0x7c8a6eacu;
  R[8]=0x1aa13663u;R[9]=0xb1c442f5u;R[10]=0x0ac53938u;R[11]=0x11a016e9u;
  R[12]=0x7cdad5b7u;R[13]=0xebe8f6a1u;R[14]=0x52a6abdfu;R[15]=0x7c738e11u;
  CPSR=0xb0000010u;
  if (gba_cond(0x4, CPSR)) { { CPSR = (CPSR & ~CPSR_T) | ((R[11] & 1u) ? CPSR_T : 0u); R[15] = R[11] & ~1u; goto gba_dispatch; } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_232(void){
  seed_mem(0x9e4abba0u);
  R[0]=0xcb39de90u;R[1]=0xed90fa45u;R[2]=0xa9d3c609u;R[3]=0xf34cde80u;
  R[4]=0x7b01b30eu;R[5]=0xe16ae27eu;R[6]=0x1985616cu;R[7]=0x00b04cb8u;
  R[8]=0x2dce4d4bu;R[9]=0x68833078u;R[10]=0xdf0ad0feu;R[11]=0x27b09cf4u;
  R[12]=0xb1eeda83u;R[13]=0x3d6f745cu;R[14]=0xaf78a86eu;R[15]=0xf4dc1fd4u;
  CPSR=0x90000010u;
  if (gba_cond(0xc, CPSR)) { gba_dp(0xc16f8007, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_233(void){
  seed_mem(0x00824273u);
  R[0]=0x4e5ca820u;R[1]=0xb04ff40cu;R[2]=0x97043e0bu;R[3]=0x086f9b49u;
  R[4]=0x9bd19f8au;R[5]=0xac3e78dau;R[6]=0x07842048u;R[7]=0xf22ed04eu;
  R[8]=0x2cc78ffdu;R[9]=0x7a3fed41u;R[10]=0x7569dfcau;R[11]=0x9c87a8c2u;
  R[12]=0x5a645dadu;R[13]=0xebecbde5u;R[14]=0xf6545a6du;R[15]=0xde2158c1u;
  CPSR=0x50000010u;
  if (gba_cond(0x9, CPSR)) { gba_dp(0x9294619c, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_234(void){
  seed_mem(0xa2dbccc2u);
  R[0]=0xd521782fu;R[1]=0xbeb7c29du;R[2]=0x9a6c7c0fu;R[3]=0xa85f49d9u;
  R[4]=0x6ded640bu;R[5]=0xecef731du;R[6]=0x5316993bu;R[7]=0x86091d43u;
  R[8]=0x118b5df3u;R[9]=0x3c951dc9u;R[10]=0x7aadb9bfu;R[11]=0x7ed25132u;
  R[12]=0xaa756248u;R[13]=0xc1b04b96u;R[14]=0xd0909117u;R[15]=0x94ff998eu;
  CPSR=0x90000030u;
  gba_dp(0xe1b44e47, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_235(void){
  seed_mem(0x45135695u);
  R[0]=0x89d1a5a5u;R[1]=0x11c1b9f7u;R[2]=0xf9161b88u;R[3]=0x7687d1dbu;
  R[4]=0x1b2d8725u;R[5]=0xd2e8aae1u;R[6]=0x31264e5bu;R[7]=0xe548978du;
  R[8]=0x009f4671u;R[9]=0xe27cd979u;R[10]=0x532b7fd0u;R[11]=0xa6fd56b8u;
  R[12]=0x8960450du;R[13]=0xb9fa984du;R[14]=0xb4956bb4u;R[15]=0x259f0fe5u;
  CPSR=0x40000030u;
  gba_dp(0xe0922000, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_236(void){
  seed_mem(0xe76cd164u);
  R[0]=0x0f4563eeu;R[1]=0xc4293c32u;R[2]=0x96413145u;R[3]=0xbd5f6751u;
  R[4]=0x67189eebu;R[5]=0xec7d55a9u;R[6]=0x9fc28f6du;R[7]=0x0bc9c73au;
  R[8]=0x56fd4b0du;R[9]=0x0c018ca3u;R[10]=0x8f2bbf49u;R[11]=0xe0910628u;
  R[12]=0xcad72642u;R[13]=0xedf158edu;R[14]=0x1b7068fbu;R[15]=0xdb8f7a4cu;
  CPSR=0xa0000030u;
  gba_dp(0xe2577096, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_237(void){
  seed_mem(0x89a45b37u);
  R[0]=0x58057cb9u;R[1]=0x05d94970u;R[2]=0xb21cbe6bu;R[3]=0x9fe85ce3u;
  R[4]=0x1af52df9u;R[5]=0x560f99dcu;R[6]=0x03b2a386u;R[7]=0xaf8b4487u;
  R[8]=0x246ca64au;R[9]=0xa41dfd18u;R[10]=0x6c60e827u;R[11]=0x5de22235u;
  R[12]=0x2d355207u;R[13]=0x69c4461du;R[14]=0xc1fac55eu;R[15]=0xb377f736u;
  CPSR=0xf0000030u;
  gba_dp(0xe1d44002, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_238(void){
  seed_mem(0x2bfde586u);
  R[0]=0x6c8c8f09u;R[1]=0x50d8665fu;R[2]=0xde66a296u;R[3]=0x4cb8960cu;
  R[4]=0x915e1f30u;R[5]=0x05befbecu;R[6]=0x82ae472du;R[7]=0x03338308u;
  R[8]=0x1905ee81u;R[9]=0x3e69818bu;R[10]=0xc5443247u;R[11]=0x22928be1u;
  R[12]=0x0e3cd0d6u;R[13]=0x10e28265u;R[14]=0x556e4472u;R[15]=0x21e69ac2u;
  CPSR=0xa0000030u;
  R[11] = R[3];
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_239(void){
  seed_mem(0xca356c49u);
  R[0]=0x1c4b49b2u;R[1]=0xdadb528cu;R[2]=0xa1d453e9u;R[3]=0x5e85a19du;
  R[4]=0xbc776c06u;R[5]=0x6f071b5du;R[6]=0x01fcd00bu;R[7]=0xe44dc355u;
  R[8]=0xd8cee586u;R[9]=0x8bbad099u;R[10]=0xe49511edu;R[11]=0x93bac599u;
  R[12]=0xaa3603bdu;R[13]=0x2273453du;R[14]=0x104ccab7u;R[15]=0xaa58297au;
  CPSR=0x40000030u;
  { uint32_t _bx12=R[12] & 1u; CPSR = (CPSR & ~CPSR_T) | (_bx12 ? CPSR_T : 0u); R[15] = R[12] & ~1u; goto gba_dispatch; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_240(void){
  seed_mem(0x6c0ef618u);
  R[0]=0xcbfebabbu;R[1]=0x8993490fu;R[2]=0xf6e67396u;R[3]=0x2a01545cu;
  R[4]=0x11d05739u;R[5]=0x7dd82ee2u;R[6]=0x788e0ee0u;R[7]=0x93179b69u;
  R[8]=0x6f2be1d4u;R[9]=0x713c63dcu;R[10]=0x55bbb29fu;R[11]=0x5ee02e0bu;
  R[12]=0x3f0d10fbu;R[13]=0x3f5a7032u;R[14]=0x5add1b1cu;R[15]=0xce6d9fa3u;
  CPSR=0xc0000030u;
  R[0] = gba_rw(0x080000d0);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_241(void){
  seed_mem(0x0e4670ebu);
  R[0]=0x0000000du;R[1]=0xd19048f2u;R[2]=0xc94d7215u;R[3]=0x86f3d3d2u;
  R[4]=0x6dbbdf56u;R[5]=0xdc739bbeu;R[6]=0x4f8a0bbcu;R[7]=0x00000028u;
  R[8]=0x2853d0ecu;R[9]=0x1b8140abu;R[10]=0x41131541u;R[11]=0x54dfb71cu;
  R[12]=0xe5bf2642u;R[13]=0x2f9bb9d9u;R[14]=0x4cb604a9u;R[15]=0x0840b5b8u;
  CPSR=0xc0000030u;
  R[2] = (uint32_t)(int32_t)(int16_t)gba_rh(((R[7] + R[0])) & ~1u);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_242(void){
  seed_mem(0xb09ffabau);
  R[0]=0x000006dfu;R[1]=0x31d054f2u;R[2]=0x528f23f5u;R[3]=0x68c5492du;
  R[4]=0xfdfe327du;R[5]=0x4d807b05u;R[6]=0x1effb4d5u;R[7]=0xe4c6fc07u;
  R[8]=0x53863524u;R[9]=0x31728915u;R[10]=0x6a533e9du;R[11]=0xbd9393fdu;
  R[12]=0x3269556bu;R[13]=0x00431829u;R[14]=0x0b8738cau;R[15]=0x7f505e25u;
  CPSR=0xe0000030u;
  R[6] = gba_rw(((R[0] + 124) & ~3u));
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_243(void){
  seed_mem(0x52e8850du);
  R[0]=0xa4e782c3u;R[1]=0xc346db1cu;R[2]=0x1c8fb6ceu;R[3]=0xa099ff45u;
  R[4]=0x715c8f5du;R[5]=0xf6533fc6u;R[6]=0xa4d2d573u;R[7]=0x31ea03edu;
  R[8]=0x4364ffe6u;R[9]=0x4f9de4eau;R[10]=0x9314f02au;R[11]=0xaf2762e2u;
  R[12]=0x2c1b68bfu;R[13]=0x00001000u;R[14]=0xfa2e1124u;R[15]=0x395b2901u;
  CPSR=0xd0000030u;
  R[5] = gba_rw(((R[13] + 20) & ~3u));
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_244(void){
  seed_mem(0xf5200fdcu);
  R[0]=0x4c61f1b3u;R[1]=0x38a2bb98u;R[2]=0x95e00270u;R[3]=0x2068dc47u;
  R[4]=0x47e41757u;R[5]=0x64d3afd0u;R[6]=0x341d4fc4u;R[7]=0x215a27f6u;
  R[8]=0xd13e71a4u;R[9]=0xfe553a01u;R[10]=0x7bb3e7ebu;R[11]=0xee9e0dccu;
  R[12]=0xcbd4d1bfu;R[13]=0x00001050u;R[14]=0x19a96d86u;R[15]=0xb72f46cau;
  CPSR=0xa0000030u;
  R[2] = 134218572u;
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_245(void){
  seed_mem(0x977989afu);
  R[0]=0x82ca45b2u;R[1]=0x85fff10cu;R[2]=0x0017d083u;R[3]=0xbaf1fd80u;
  R[4]=0x2d79db20u;R[5]=0xd5a7d5eeu;R[6]=0xcc5a4e03u;R[7]=0x36d8750eu;
  R[8]=0x374c8f72u;R[9]=0x72fe9843u;R[10]=0x9f2c3fb8u;R[11]=0x03bd4975u;
  R[12]=0xf8ebbbbcu;R[13]=0x00001400u;R[14]=0xb91ca8ffu;R[15]=0xac68813eu;
  CPSR=0x30000030u;
  { uint32_t _sp=R[13]; int _i, _k=0; for (_i=0; _i<8; _i++) if (68 & (1<<_i)) { R[_i]=gba_rw((_sp + 4*_k) & ~3u); _k++; } { uint32_t _pv=gba_rw((_sp + 8) & ~3u); CPSR = (CPSR & ~CPSR_T) | ((_pv & 1u) ? CPSR_T : 0u); R[15] = _pv & ~1u; } R[13] = (_sp + 12) & ~3u; } goto gba_dispatch;
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_246(void){
  seed_mem(0x39b1107eu);
  R[0]=0x423d5886u;R[1]=0xcc9fee10u;R[2]=0x00000448u;R[3]=0xa7571d18u;
  R[4]=0xda73d322u;R[5]=0xa2e02609u;R[6]=0x62047639u;R[7]=0x74a8ab58u;
  R[8]=0x59b0ec99u;R[9]=0xc05e3f88u;R[10]=0xf248b7bfu;R[11]=0x735419e0u;
  R[12]=0xfd6bdb54u;R[13]=0x462d92d4u;R[14]=0x7a95f50fu;R[15]=0x42b515b5u;
  CPSR=0xe0000030u;
  { uint32_t _b=R[2]; int _i, _k=0; for (_i=0; _i<8; _i++) if (11 & (1<<_i)) { R[_i]=gba_rw((_b + 4*_k) & ~3u); _k++; } R[2] = (_b + 12) & ~3u; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_247(void){
  seed_mem(0xdb8a9ac1u);
  R[0]=0x115605b8u;R[1]=0xedc34448u;R[2]=0x2c055b4du;R[3]=0x6af4279bu;
  R[4]=0x2eeea398u;R[5]=0xa9298416u;R[6]=0xacc590a3u;R[7]=0xc4ee06abu;
  R[8]=0x8357f276u;R[9]=0xde3893bau;R[10]=0x45b6863du;R[11]=0x3b537c25u;
  R[12]=0xce293f8eu;R[13]=0xd2c66722u;R[14]=0xda672e53u;R[15]=0xca076125u;
  CPSR=0xe0000030u;
  if (gba_cond(0x9, CPSR)) { R[15] = 0x08000056; goto gba_dispatch; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_248(void){
  seed_mem(0x7dc22490u);
  R[0]=0x9adb9dafu;R[1]=0xc4a0aa18u;R[2]=0xed941fc9u;R[3]=0xa3cc171fu;
  R[4]=0x04d31688u;R[5]=0xa64694a9u;R[6]=0xeea256c0u;R[7]=0x2b351b5du;
  R[8]=0x838e9132u;R[9]=0x64b7c526u;R[10]=0x1e75aecfu;R[11]=0xde20f839u;
  R[12]=0xe5df2deau;R[13]=0x0c2fd6bbu;R[14]=0x29eef527u;R[15]=0x1e083ec2u;
  CPSR=0x20000030u;
  R[15] = 0x07fffd6a; goto gba_dispatch;
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_249(void){
  seed_mem(0x1c1baf63u);
  R[0]=0x8801ed87u;R[1]=0x03943cbfu;R[2]=0x047fc97eu;R[3]=0x57510d16u;
  R[4]=0xa88d3b8fu;R[5]=0xf0675251u;R[6]=0x5f8297a7u;R[7]=0xa3b8529cu;
  R[8]=0x9494cb49u;R[9]=0xb2405b57u;R[10]=0x9c799f82u;R[11]=0x5eb70086u;
  R[12]=0x6a5be575u;R[13]=0xc85c8fefu;R[14]=0x6d8924dfu;R[15]=0x6b4eea96u;
  CPSR=0x70000030u;
  R[14] = 134217733u; R[15] = 0x0839320c; goto gba_dispatch;
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_250(void){
  seed_mem(0xbe532932u);
  R[0]=0xedacceacu;R[1]=0xfb57e690u;R[2]=0xf7394f12u;R[3]=0x05b8ef9fu;
  R[4]=0x112b74fau;R[5]=0x89356f20u;R[6]=0xbefed448u;R[7]=0xea8b2813u;
  R[8]=0x7ea77537u;R[9]=0x9035fbd7u;R[10]=0xc6ae8270u;R[11]=0xcaf1a900u;
  R[12]=0x05e48be8u;R[13]=0x07ae7524u;R[14]=0xe8572581u;R[15]=0x90077db2u;
  CPSR=0x80000030u;
  gba_swi(159);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_251(void){
  seed_mem(0x20acb385u);
  R[0]=0x6dabe43au;R[1]=0x34b9392cu;R[2]=0x600aaca2u;R[3]=0x86403bcdu;
  R[4]=0xa60d3171u;R[5]=0x04413d60u;R[6]=0x5e48be56u;R[7]=0x79c90877u;
  R[8]=0x403f4694u;R[9]=0xb5504ea2u;R[10]=0x2c01cce0u;R[11]=0xa62503eeu;
  R[12]=0xcd40d882u;R[13]=0x1c4106eau;R[14]=0xaf174c24u;R[15]=0x94ee02cdu;
  CPSR=0xc0000030u;
  gba_dp(0xe0100001, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_252(void){
  seed_mem(0xc2e43a54u);
  R[0]=0x3c4df647u;R[1]=0xd22037a5u;R[2]=0x4e44c42fu;R[3]=0x0ee726afu;
  R[4]=0xac6b4576u;R[5]=0x5c768594u;R[6]=0x1443bd36u;R[7]=0x1f4cd444u;
  R[8]=0x3d494266u;R[9]=0xb5b49464u;R[10]=0xc038f8f8u;R[11]=0x3bdafa0bu;
  R[12]=0xf7eea086u;R[13]=0x5c305e59u;R[14]=0xa891e124u;R[15]=0x021fc4beu;
  CPSR=0xa0000010u;
  if (gba_cond(0x1, CPSR)) { gba_dp(0x120db9e4, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_253(void){
  seed_mem(0x653dc427u);
  R[0]=0x3f4a17e8u;R[1]=0xcb520f53u;R[2]=0xddb2ebefu;R[3]=0x9929ba88u;
  R[4]=0x616adb34u;R[5]=0x7b848072u;R[6]=0x9ad38357u;R[7]=0xbd94576bu;
  R[8]=0xd85cb637u;R[9]=0x9dd45e3au;R[10]=0xd471b353u;R[11]=0xa160699eu;
  R[12]=0x26238957u;R[13]=0xb62118b3u;R[14]=0x33def728u;R[15]=0x4a443715u;
  CPSR=0x50000010u;
  if (gba_cond(0x6, CPSR)) { gba_dp(0x62b36c79, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_254(void){
  seed_mem(0x07754ef6u);
  R[0]=0x48ddcd4bu;R[1]=0xdfe1ebd1u;R[2]=0xb1e3691cu;R[3]=0x44dfe8fcu;
  R[4]=0x81c9379cu;R[5]=0x4069e421u;R[6]=0xe152b0b7u;R[7]=0x5fcae9b5u;
  R[8]=0x5d7551abu;R[9]=0x1f468b6bu;R[10]=0x0b5583beu;R[11]=0xdf6e5bcfu;
  R[12]=0x96e18944u;R[13]=0x5eed8ea0u;R[14]=0x08095ebcu;R[15]=0x58072533u;
  CPSR=0x20000010u;
  if (gba_cond(0x0, CPSR)) { gba_dp(0x02b1bbf6, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_255(void){
  seed_mem(0xa94ec8b9u);
  R[0]=0x6445214eu;R[1]=0xcdf32e78u;R[2]=0xafbcb6a6u;R[3]=0x14652852u;
  R[4]=0x9c86ac45u;R[5]=0x68cb3082u;R[6]=0xd5b58a0fu;R[7]=0xfa7f56d5u;
  R[8]=0x041a2e67u;R[9]=0x7b0b3f0cu;R[10]=0x81bc9e59u;R[11]=0x5c815b22u;
  R[12]=0x8b413ad0u;R[13]=0x2f79777du;R[14]=0x334c2176u;R[15]=0x5b3a6227u;
  CPSR=0xf0000010u;
  if (gba_cond(0xb, CPSR)) { gba_dp(0xb0acd04b, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_256(void){
  seed_mem(0x4b865308u);
  R[0]=0x2fa9045cu;R[1]=0xeb72fa6du;R[2]=0x33d08e32u;R[3]=0x60cd3819u;
  R[4]=0x3e0e843eu;R[5]=0x3fa0dc3au;R[6]=0xa0d64b09u;R[7]=0x5f5ca592u;
  R[8]=0xb6310cc5u;R[9]=0x629a8531u;R[10]=0x75ab39cfu;R[11]=0x40c8c046u;
  R[12]=0x40c5a8e6u;R[13]=0x4ef4d34au;R[14]=0x472d5984u;R[15]=0x6fa7decau;
  CPSR=0x10000010u;
  gba_dp(0xe2d20298, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_257(void){
  seed_mem(0xeddfdddbu);
  R[0]=0xd9e174b2u;R[1]=0x19912e29u;R[2]=0xb6d61063u;R[3]=0xef930bceu;
  R[4]=0x53b49bdbu;R[5]=0xd9336c3cu;R[6]=0x222dfaa6u;R[7]=0x3258775au;
  R[8]=0xaad60963u;R[9]=0x14b1cf5eu;R[10]=0x86192793u;R[11]=0xff864a26u;
  R[12]=0xee90b9a7u;R[13]=0xcd2f0bd5u;R[14]=0xa6e2021fu;R[15]=0x329c38afu;
  CPSR=0x00000010u;
  if (gba_cond(0x9, CPSR)) { gba_dp(0x90ae7067, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_258(void){
  seed_mem(0x8c1767aau);
  R[0]=0x9cd74123u;R[1]=0xea90701au;R[2]=0x76f48833u;R[3]=0x19ae628au;
  R[4]=0x6a19c6d5u;R[5]=0x0aaab934u;R[6]=0xec0ee9b2u;R[7]=0x162e94eeu;
  R[8]=0x52da6057u;R[9]=0xc4c168dfu;R[10]=0xd28afa72u;R[11]=0x3554ee90u;
  R[12]=0xb85e60b3u;R[13]=0xfd4f6877u;R[14]=0x18718ab7u;R[15]=0x0dc8baa4u;
  CPSR=0x40000010u;
  if (gba_cond(0x6, CPSR)) { gba_dp(0x60038e3f, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_259(void){
  seed_mem(0x2e60ee7du);
  R[0]=0xf32ac5d6u;R[1]=0xd995d3deu;R[2]=0x1e2a6709u;R[3]=0x0ba6a3ecu;
  R[4]=0x24bd4c21u;R[5]=0x2a13fd1du;R[6]=0xe3be8f65u;R[7]=0x7814ffccu;
  R[8]=0x1a430b7au;R[9]=0x1ea2ab6cu;R[10]=0x322edfebu;R[11]=0xd3a52b42u;
  R[12]=0xaf6754a4u;R[13]=0xfb8d3dfdu;R[14]=0xda64cf64u;R[15]=0x3285baa0u;
  CPSR=0x30000010u;
  if (gba_cond(0x3, CPSR)) { R[0] = R[7] * R[2] + R[6]; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_260(void){
  seed_mem(0xd0b868ccu);
  R[0]=0x862b7cbeu;R[1]=0xde2a4460u;R[2]=0x42686953u;R[3]=0xa707f0b2u;
  R[4]=0x7b221b7au;R[5]=0x31e5acdcu;R[6]=0x0bbc3283u;R[7]=0x30611ad5u;
  R[8]=0x744dda48u;R[9]=0x2f9c848au;R[10]=0x00000705u;R[11]=0x4df88dfcu;
  R[12]=0xd4a3583fu;R[13]=0x4b379a4du;R[14]=0xb7bd2832u;R[15]=0x45d74c8fu;
  CPSR=0x20000010u;
  { uint32_t _b10=R[10]; R[1] = gba_rb((_b10 + 161)); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_261(void){
  seed_mem(0x72f1f29fu);
  R[0]=0xf8eb76f0u;R[1]=0x509d00aau;R[2]=0xe180a52eu;R[3]=0x5189683cu;
  R[4]=0xed54191bu;R[5]=0xa09e8a20u;R[6]=0x4a8ceb6du;R[7]=0x2bcab33du;
  R[8]=0xc808908bu;R[9]=0x9925ad67u;R[10]=0xbda23f43u;R[11]=0xb301eea6u;
  R[12]=0x0000011cu;R[13]=0x61b16913u;R[14]=0xdef6c41au;R[15]=0xc8c56320u;
  CPSR=0xf0000010u;
  if (gba_cond(0x5, CPSR)) { { uint32_t _t = gba_rb(R[12]); gba_wb(R[12], R[11]); R[12] = _t; } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_262(void){
  seed_mem(0x14c97d6eu);
  R[0]=0x35d8e6f1u;R[1]=0x09dc9c32u;R[2]=0x00000454u;R[3]=0xdc41e333u;
  R[4]=0xe4d61720u;R[5]=0xe0728319u;R[6]=0xb2211931u;R[7]=0xb1e6c7f2u;
  R[8]=0x4a0edcbeu;R[9]=0xa2bc5a32u;R[10]=0x16bbd72fu;R[11]=0xe79e2100u;
  R[12]=0x54782b3fu;R[13]=0x72e395b0u;R[14]=0x0ae726dau;R[15]=0x29b1a944u;
  CPSR=0x80000010u;
  if (gba_cond(0x2, CPSR)) { { uint32_t _b2=R[2]; gba_ww((_b2 + 0), R[0]); gba_ww((_b2 + 4), R[1]); gba_ww((_b2 + 8), R[3]); gba_ww((_b2 + 12), R[6]); gba_ww((_b2 + 16), R[10]); gba_ww((_b2 + 20), R[12]); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_263(void){
  seed_mem(0xb7020731u);
  R[0]=0x8586a147u;R[1]=0x64635b90u;R[2]=0xed3adf18u;R[3]=0x6de68af4u;
  R[4]=0x2bbd41a8u;R[5]=0xf2878decu;R[6]=0x0000001au;R[7]=0x9204a169u;
  R[8]=0xc319cdddu;R[9]=0xaeef810cu;R[10]=0x870be30bu;R[11]=0x00000708u;
  R[12]=0xa1bb9674u;R[13]=0xbdd5060eu;R[14]=0xbf8dd804u;R[15]=0x95261202u;
  CPSR=0xb0000010u;
  if (gba_cond(0xc, CPSR)) { { uint32_t _b11=R[11]; uint32_t _o11=gba_shift_off(R[6], 3, 16); gba_ww(_b11, R[5]); R[11] = (_b11 - _o11); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_264(void){
  seed_mem(0x595b8180u);
  R[0]=0x7fd27760u;R[1]=0x16f3901fu;R[2]=0xfaf80e87u;R[3]=0x9e357173u;
  R[4]=0x337a26beu;R[5]=0x00000254u;R[6]=0xcf719ac5u;R[7]=0x790e5ef1u;
  R[8]=0xe8db54b9u;R[9]=0xcbc5067fu;R[10]=0x0a50acbau;R[11]=0x00000018u;
  R[12]=0x50a70f03u;R[13]=0x99ae43a0u;R[14]=0x6a9702edu;R[15]=0xd3999688u;
  CPSR=0xc0000010u;
  if (gba_cond(0x3, CPSR)) { { uint32_t _b5=R[5]; uint32_t _o5=R[11]; R[1] = (uint32_t)(int32_t)(int8_t)gba_rb(_b5); R[5] = (_b5 + _o5); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_265(void){
  seed_mem(0xfb930853u);
  R[0]=0x59fd54fbu;R[1]=0x9f24640au;R[2]=0x670096d8u;R[3]=0xceae2a95u;
  R[4]=0x746d620bu;R[5]=0xddae2dbdu;R[6]=0x1b29b791u;R[7]=0x00000000u;
  R[8]=0x8df03786u;R[9]=0x0000018cu;R[10]=0x6d745ca6u;R[11]=0x3af29516u;
  R[12]=0x625c46feu;R[13]=0xbaf2045fu;R[14]=0xb5453503u;R[15]=0x6f4ec2d1u;
  CPSR=0x50000010u;
  if (gba_cond(0x3, CPSR)) { { uint32_t _b9=R[9]; uint32_t _o9=R[7]; R[9] = (uint32_t)gba_rh(_b9); R[9] = (_b9 - _o9); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_266(void){
  seed_mem(0x9dec9222u);
  R[0]=0xeeafcca2u;R[1]=0xf04b60dfu;R[2]=0x16469017u;R[3]=0x4cc9d495u;
  R[4]=0xbd32b8b8u;R[5]=0xae93f8eau;R[6]=0xe05b558du;R[7]=0xd7b32ff8u;
  R[8]=0xfbcd2d1eu;R[9]=0x93b68709u;R[10]=0x29a752e2u;R[11]=0xbc9a90ffu;
  R[12]=0x3e2a701du;R[13]=0x7514e929u;R[14]=0xee099b11u;R[15]=0x701ee124u;
  CPSR=0x20000010u;
  if (gba_cond(0x0, CPSR)) { R[15] = 119792740u; goto gba_dispatch; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_267(void){
  seed_mem(0x3c241cf5u);
  R[0]=0x7add9a19u;R[1]=0xfa4a8416u;R[2]=0xf3c5bf32u;R[3]=0xc0587943u;
  R[4]=0x2170219bu;R[5]=0x8d29347au;R[6]=0xdf6d9489u;R[7]=0xd26ccc97u;
  R[8]=0x343f2468u;R[9]=0xc6f44a11u;R[10]=0xb97ff48au;R[11]=0xba3c78ddu;
  R[12]=0x91df8b8eu;R[13]=0x756100f9u;R[14]=0xfabf4286u;R[15]=0x4f1ef5d1u;
  CPSR=0xa0000010u;
  if (gba_cond(0xa, CPSR)) { { CPSR = (CPSR & ~CPSR_T) | ((R[4] & 1u) ? CPSR_T : 0u); R[15] = R[4] & ~1u; goto gba_dispatch; } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_268(void){
  seed_mem(0xde7da744u);
  R[0]=0xf7d07b79u;R[1]=0xef5443e6u;R[2]=0x823ebe32u;R[3]=0xeae24d0eu;
  R[4]=0xcb37c94fu;R[5]=0x71d83840u;R[6]=0xacd06628u;R[7]=0xa2bc7262u;
  R[8]=0xb2f4a75au;R[9]=0xe5e17ef5u;R[10]=0x8dc746aau;R[11]=0xc754b043u;
  R[12]=0x7ac3e54du;R[13]=0xcb228978u;R[14]=0xdbbacbbeu;R[15]=0xdb6b91d8u;
  CPSR=0x80000010u;
  if (gba_cond(0xd, CPSR)) { gba_dp(0xd16f4009, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_269(void){
  seed_mem(0x40b52117u);
  R[0]=0x79b284c5u;R[1]=0x0c6c3a50u;R[2]=0xefe607a3u;R[3]=0xcd5c756au;
  R[4]=0x3dd386d2u;R[5]=0xec35ea96u;R[6]=0x7d874685u;R[7]=0x3fada9eeu;
  R[8]=0xd89a3866u;R[9]=0x6d4fc20du;R[10]=0x34c4b9cau;R[11]=0xdc472eb4u;
  R[12]=0x0ba7fdfcu;R[13]=0x771779f0u;R[14]=0x9d000964u;R[15]=0x19bba932u;
  CPSR=0xf0000010u;
  gba_dp(0xe290497b, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_270(void){
  seed_mem(0xe28eabe6u);
  R[0]=0x397fe1bcu;R[1]=0x6c47e018u;R[2]=0x98de2f7au;R[3]=0xfb197da2u;
  R[4]=0x41082974u;R[5]=0xc0f7e787u;R[6]=0xbce42904u;R[7]=0x01520926u;
  R[8]=0x4eabcabdu;R[9]=0xc8725923u;R[10]=0xe996e988u;R[11]=0xa05988bbu;
  R[12]=0xb895239cu;R[13]=0x8033100fu;R[14]=0xa46d23d6u;R[15]=0x02eb987du;
  CPSR=0x40000030u;
  gba_dp(0xe1b66047, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_271(void){
  seed_mem(0x84c635a9u);
  R[0]=0x8b048829u;R[1]=0x5a350009u;R[2]=0xbcb07f73u;R[3]=0xd8991d5cu;
  R[4]=0x9d617865u;R[5]=0xffd22b33u;R[6]=0xec395b49u;R[7]=0x2d5c84c1u;
  R[8]=0x05543e43u;R[9]=0xd1107eadu;R[10]=0x067c082fu;R[11]=0x684359f3u;
  R[12]=0x6cda31edu;R[13]=0x7617175eu;R[14]=0x0b60b920u;R[15]=0x94d25742u;
  CPSR=0x10000030u;
  gba_dp(0xe2536003, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_272(void){
  seed_mem(0x271fbc78u);
  R[0]=0xb1145da5u;R[1]=0x6ebcfe55u;R[2]=0xdfbd7b2eu;R[3]=0x6bc8eb02u;
  R[4]=0xa3ba9a96u;R[5]=0xede3fea2u;R[6]=0xd4c68099u;R[7]=0x9e61fc93u;
  R[8]=0x9f85c12au;R[9]=0xd3b2cdbau;R[10]=0xcab35fb8u;R[11]=0x89ca6c5au;
  R[12]=0x4c67013au;R[13]=0x244d745au;R[14]=0xd207d619u;R[15]=0x3058ad1bu;
  CPSR=0x90000030u;
  gba_dp(0xe3555030, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_273(void){
  seed_mem(0xc95746cbu);
  R[0]=0x58a7d1d6u;R[1]=0xf13ad398u;R[2]=0xc276c1bcu;R[3]=0x5268df1cu;
  R[4]=0x78e400f9u;R[5]=0xe79f4c04u;R[6]=0xcde6aa6bu;R[7]=0x0dd301feu;
  R[8]=0xd0721608u;R[9]=0xc4d73571u;R[10]=0x6d598dedu;R[11]=0xc064707fu;
  R[12]=0x831d5e0au;R[13]=0x335d46e4u;R[14]=0xebbf6fa4u;R[15]=0xcf367ca1u;
  CPSR=0x10000030u;
  gba_dp(0xe1b11651, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_274(void){
  seed_mem(0x6ba0c09au);
  R[0]=0xa0c645bau;R[1]=0x665701c2u;R[2]=0x4b80dc55u;R[3]=0x5140de50u;
  R[4]=0x1bd599b5u;R[5]=0xb4815544u;R[6]=0x5b155050u;R[7]=0xd2f5b33fu;
  R[8]=0xf6de4fb6u;R[9]=0xda3a9462u;R[10]=0x9e6b1719u;R[11]=0x6d8ee2fdu;
  R[12]=0x8bfdd8b5u;R[13]=0x2d8778c0u;R[14]=0x9173a86fu;R[15]=0x6bb6f050u;
  CPSR=0x00000030u;
  R[15] = (134217732u + R[4]) & ~1u; goto gba_dispatch;
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_275(void){
  seed_mem(0x0df84b6du);
  R[0]=0x0cfb5f98u;R[1]=0x8605ef9cu;R[2]=0x45383e87u;R[3]=0x1ff70193u;
  R[4]=0x07695051u;R[5]=0x810fbae0u;R[6]=0xbc23b8e9u;R[7]=0xaceed3b6u;
  R[8]=0xa59d37bau;R[9]=0x6e24b7efu;R[10]=0xe3f3dbe3u;R[11]=0x897e8324u;
  R[12]=0x7a5fda89u;R[13]=0xa0d67bceu;R[14]=0x9a5e0f39u;R[15]=0x2c995e45u;
  CPSR=0xe0000030u;
  { uint32_t _bx9=R[9] & 1u; CPSR = (CPSR & ~CPSR_T) | (_bx9 ? CPSR_T : 0u); R[15] = R[9] & ~1u; goto gba_dispatch; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_276(void){
  seed_mem(0xac31d53cu);
  R[0]=0xe3eae6cau;R[1]=0x59435333u;R[2]=0x57807e81u;R[3]=0x525e2789u;
  R[4]=0x4349571eu;R[5]=0x5cfedaabu;R[6]=0x72db56beu;R[7]=0x199fcdb8u;
  R[8]=0xe530882cu;R[9]=0x7294b4f6u;R[10]=0x65455893u;R[11]=0x04b328b8u;
  R[12]=0x5527152au;R[13]=0x47cc538bu;R[14]=0x7a187ff5u;R[15]=0xc93a45c6u;
  CPSR=0xb0000030u;
  R[6] = gba_rw(0x08000008);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_277(void){
  seed_mem(0x4e095f8fu);
  R[0]=0x00000408u;R[1]=0x62d335c0u;R[2]=0x890dc955u;R[3]=0x34c95986u;
  R[4]=0x00000024u;R[5]=0xf668454cu;R[6]=0x26f97facu;R[7]=0x28939e6au;
  R[8]=0x30808b65u;R[9]=0x1c6b49f3u;R[10]=0xdff77879u;R[11]=0x2ff040a5u;
  R[12]=0xdb7a99b7u;R[13]=0x81c40fb1u;R[14]=0x0677daa8u;R[15]=0x5979a319u;
  CPSR=0xc0000030u;
  R[4] = (uint32_t)(int32_t)(int8_t)gba_rb((R[0] + R[4]));
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_278(void){
  seed_mem(0xf042e65eu);
  R[0]=0x0681ccafu;R[1]=0xdd925785u;R[2]=0x7b3abab4u;R[3]=0xa1e9bcc2u;
  R[4]=0x000004d9u;R[5]=0x6aaaaab5u;R[6]=0xc07ebc2bu;R[7]=0xe8812d16u;
  R[8]=0x695d7b67u;R[9]=0x0001779fu;R[10]=0xf0a29c26u;R[11]=0xc7e83b15u;
  R[12]=0xd1da1150u;R[13]=0xedf4cda8u;R[14]=0xfc7f0688u;R[15]=0x896f133fu;
  CPSR=0x00000030u;
  R[7] = (uint32_t)gba_rb((R[4] + 13));
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_279(void){
  seed_mem(0x929a6021u);
  R[0]=0x57c3bf86u;R[1]=0x265e9c7fu;R[2]=0x4ffe5477u;R[3]=0x2b61af2fu;
  R[4]=0xce0c4dcdu;R[5]=0xb10c0cf7u;R[6]=0x22cc637eu;R[7]=0x7ad2f1cfu;
  R[8]=0xb98b74fau;R[9]=0x35903170u;R[10]=0x447b3d4fu;R[11]=0x598b5866u;
  R[12]=0x6277a585u;R[13]=0x00001000u;R[14]=0xe0d96694u;R[15]=0x4d7412b1u;
  CPSR=0x20000030u;
  gba_ww(((R[13] + 200) & ~3u), R[4]);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_280(void){
  seed_mem(0x34d3eaf0u);
  R[0]=0x43505456u;R[1]=0x728ca7dbu;R[2]=0x288ea8e0u;R[3]=0x4fc79309u;
  R[4]=0x0974d69au;R[5]=0xe753b669u;R[6]=0xa24a8a66u;R[7]=0x93cfcf45u;
  R[8]=0x2ecc1096u;R[9]=0x3701d9d9u;R[10]=0x8b650744u;R[11]=0x5a3fc2c2u;
  R[12]=0xee922dd1u;R[13]=0x00001024u;R[14]=0xd23b055du;R[15]=0xe080feb5u;
  CPSR=0x10000030u;
  R[4] = (R[13] + 796) & ~3u;
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_281(void){
  seed_mem(0xd72b7543u);
  R[0]=0xd101c87du;R[1]=0xe9c2133au;R[2]=0xdf0a5be8u;R[3]=0x1a9aabb3u;
  R[4]=0xb27164e5u;R[5]=0x435379f3u;R[6]=0xa1ccf765u;R[7]=0xdb295655u;
  R[8]=0xcd9dda24u;R[9]=0xadf54848u;R[10]=0x9b750cf6u;R[11]=0x6791e1e3u;
  R[12]=0x2e182a95u;R[13]=0x00001400u;R[14]=0xcad6ba4fu;R[15]=0xae75c480u;
  CPSR=0xc0000030u;
  { uint32_t _sp=R[13]; int _i, _k=0; for (_i=0; _i<8; _i++) if (217 & (1<<_i)) { R[_i]=gba_rw((_sp + 4*_k) & ~3u); _k++; } { uint32_t _pv=gba_rw((_sp + 20) & ~3u); CPSR = (CPSR & ~CPSR_T) | ((_pv & 1u) ? CPSR_T : 0u); R[15] = _pv & ~1u; } R[13] = (_sp + 24) & ~3u; } goto gba_dispatch;
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_282(void){
  seed_mem(0x7964ff12u);
  R[0]=0x91603f33u;R[1]=0x00000454u;R[2]=0x85a416b2u;R[3]=0xe938f46bu;
  R[4]=0x01079991u;R[5]=0xb48251ebu;R[6]=0x29591834u;R[7]=0x41ac3e7bu;
  R[8]=0x0a0b140au;R[9]=0x79c669afu;R[10]=0x2a862916u;R[11]=0x1b38c644u;
  R[12]=0x7df8b03cu;R[13]=0x141fbda3u;R[14]=0x96d1a2b6u;R[15]=0xf26ecd55u;
  CPSR=0x50000030u;
  { uint32_t _b=R[1]; int _i, _k=0; for (_i=0; _i<8; _i++) if (88 & (1<<_i)) { R[_i]=gba_rw((_b + 4*_k) & ~3u); _k++; } R[1] = (_b + 12) & ~3u; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_283(void){
  seed_mem(0x1bbc79e5u);
  R[0]=0x363be09au;R[1]=0x0f38344eu;R[2]=0x3f8fe256u;R[3]=0xbb62b534u;
  R[4]=0x5543b916u;R[5]=0x6e4c6ce6u;R[6]=0x99c4fcceu;R[7]=0xcdfac3e0u;
  R[8]=0x25582d43u;R[9]=0x3efbfa5bu;R[10]=0x77a7eae3u;R[11]=0xd58dbc5eu;
  R[12]=0x22cfe6fdu;R[13]=0x1c1a9755u;R[14]=0x90f2158du;R[15]=0x9a37c92cu;
  CPSR=0x00000030u;
  if (gba_cond(0x5, CPSR)) { R[15] = 0x07ffff66; goto gba_dispatch; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_284(void){
  seed_mem(0xbdf503b4u);
  R[0]=0xad8700abu;R[1]=0xffda8a22u;R[2]=0x7d42b0cdu;R[3]=0x403ba960u;
  R[4]=0x97e1ce8bu;R[5]=0x68204bf3u;R[6]=0x4a9d70dcu;R[7]=0x7459517fu;
  R[8]=0x90a556c4u;R[9]=0x75c4b4bau;R[10]=0x892ca773u;R[11]=0xa59bfbd2u;
  R[12]=0x86d482e2u;R[13]=0xc791fd66u;R[14]=0xff9aee78u;R[15]=0xe8edd512u;
  CPSR=0x10000030u;
  R[15] = 0x07fffe1a; goto gba_dispatch;
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_285(void){
  seed_mem(0x5fce8a07u);
  R[0]=0x306c588cu;R[1]=0xd4c2a372u;R[2]=0x953747a4u;R[3]=0xc5bcd1e5u;
  R[4]=0xaf8b9a85u;R[5]=0x47be49e8u;R[6]=0x5eed5b89u;R[7]=0x4613a9a7u;
  R[8]=0x57cd56b4u;R[9]=0x5e612f19u;R[10]=0x0bc469d8u;R[11]=0x5915fe47u;
  R[12]=0x3d7f4809u;R[13]=0x5bb1c4f6u;R[14]=0x06c99941u;R[15]=0x89d5d591u;
  CPSR=0x50000030u;
  R[14] = 134217733u; R[15] = 0x080e0de8; goto gba_dispatch;
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_286(void){
  seed_mem(0xfe0614d6u);
  R[0]=0x1ab7a860u;R[1]=0x18cfa81du;R[2]=0x544c219bu;R[3]=0xdf959d24u;
  R[4]=0xea144cbcu;R[5]=0x13fc52ddu;R[6]=0xad5fffceu;R[7]=0x0664c53du;
  R[8]=0x46a9e1dcu;R[9]=0x28d9ce35u;R[10]=0x32f3b1fau;R[11]=0xdd56a01cu;
  R[12]=0x23f1b276u;R[13]=0xa2506d89u;R[14]=0x53cdd559u;R[15]=0xc5b93caau;
  CPSR=0xa0000030u;
  gba_swi(9);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_287(void){
  seed_mem(0x605f9e99u);
  R[0]=0x0219c0bfu;R[1]=0x7bc98ab8u;R[2]=0x194b5117u;R[3]=0x1e589cc3u;
  R[4]=0xb5dfbe43u;R[5]=0x00e81648u;R[6]=0x4603fc58u;R[7]=0x0894f31cu;
  R[8]=0x481fb487u;R[9]=0x6f61f3c0u;R[10]=0x7222b2ccu;R[11]=0xab1f3ed1u;
  R[12]=0xd4622ed3u;R[13]=0xa6b747efu;R[14]=0x871a998au;R[15]=0x5152407fu;
  CPSR=0x30000030u;
  gba_dp(0xe1d66007, &CPSR);
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_288(void){
  seed_mem(0x02971968u);
  R[0]=0xd8f413eau;R[1]=0x0ba6ab6eu;R[2]=0x07a4056bu;R[3]=0x66227b0fu;
  R[4]=0x01327a6eu;R[5]=0x818c3771u;R[6]=0xeb208cc0u;R[7]=0xada9421cu;
  R[8]=0x38b51dc9u;R[9]=0xfa8df9afu;R[10]=0xf2bf5513u;R[11]=0x1bba1abdu;
  R[12]=0x455f4fabu;R[13]=0x39eac63eu;R[14]=0x448be3a8u;R[15]=0x27210537u;
  CPSR=0xf0000010u;
  if (gba_cond(0x0, CPSR)) { gba_dp(0x035f731c, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_289(void){
  seed_mem(0xa4e0a33bu);
  R[0]=0x30418a73u;R[1]=0x20f2b474u;R[2]=0xb9fde60au;R[3]=0xa2a83614u;
  R[4]=0x2939e001u;R[5]=0xb200993du;R[6]=0x85c5dc6eu;R[7]=0xf7486a0au;
  R[8]=0xbb2c36ceu;R[9]=0x8348eeb4u;R[10]=0x4d559e9bu;R[11]=0x2e593ad8u;
  R[12]=0x2945f579u;R[13]=0x6ab6cf0cu;R[14]=0xd9ba4247u;R[15]=0xafa03d7eu;
  CPSR=0xa0000010u;
  if (gba_cond(0x3, CPSR)) { gba_dp(0x31ca3de2, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_290(void){
  seed_mem(0x47382d8au);
  R[0]=0xf6b47fa9u;R[1]=0x516d0229u;R[2]=0xd42c8d1du;R[3]=0xf46ef49au;
  R[4]=0x75499d64u;R[5]=0x9a42fcd6u;R[6]=0x7edc197au;R[7]=0x439857e3u;
  R[8]=0x65e67971u;R[9]=0xf3c60eb5u;R[10]=0x7006401du;R[11]=0xb8bdbfffu;
  R[12]=0xe709539eu;R[13]=0x622bd143u;R[14]=0x18741502u;R[15]=0xc0589568u;
  CPSR=0x80000010u;
  if (gba_cond(0x2, CPSR)) { gba_dp(0x20d5d91a, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_291(void){
  seed_mem(0xe971b45du);
  R[0]=0x55992addu;R[1]=0x6894e53cu;R[2]=0x725f7b85u;R[3]=0x38d2b752u;
  R[4]=0xa920c98eu;R[5]=0xb234e146u;R[6]=0xed9aff48u;R[7]=0xfc08e851u;
  R[8]=0xc15a22d0u;R[9]=0x2503ea50u;R[10]=0x517108f4u;R[11]=0x7d99a8a3u;
  R[12]=0x59307045u;R[13]=0xb02780f9u;R[14]=0x47289c45u;R[15]=0xc0a2d4b5u;
  CPSR=0xd0000010u;
  if (gba_cond(0x8, CPSR)) { gba_dp(0x80b8eb4b, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_292(void){
  seed_mem(0x8b493e2cu);
  R[0]=0xd9bfe1c4u;R[1]=0x956913e7u;R[2]=0x55af25cdu;R[3]=0x93c2f586u;
  R[4]=0x6337b4dfu;R[5]=0x20205f29u;R[6]=0x536833abu;R[7]=0xf6b25d85u;
  R[8]=0x1d594384u;R[9]=0x9012fb10u;R[10]=0x216c89a8u;R[11]=0xbb6c6104u;
  R[12]=0xded3aee2u;R[13]=0xcaf757c5u;R[14]=0x21f31f82u;R[15]=0x026caee3u;
  CPSR=0x60000010u;
  if (gba_cond(0x2, CPSR)) { gba_dp(0x20ae1810, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_293(void){
  seed_mem(0x2d82b8ffu);
  R[0]=0x301ce1adu;R[1]=0x29046099u;R[2]=0x07fad052u;R[3]=0xe3e76beau;
  R[4]=0xdddfb847u;R[5]=0x703ee8acu;R[6]=0x08437919u;R[7]=0x8b6d3f89u;
  R[8]=0xbf1d3127u;R[9]=0x3e026adbu;R[10]=0x187f5d97u;R[11]=0x8a7aca51u;
  R[12]=0xb52f7ae9u;R[13]=0x143c8dd0u;R[14]=0x3550ad73u;R[15]=0x3f257c8cu;
  CPSR=0x80000010u;
  if (gba_cond(0x0, CPSR)) { gba_dp(0x032f730d, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_294(void){
  seed_mem(0xcfda434eu);
  R[0]=0x3b281db9u;R[1]=0x2b7b1f36u;R[2]=0x5b229478u;R[3]=0x3c1f856eu;
  R[4]=0x5af9c5d7u;R[5]=0x2a218a36u;R[6]=0x778fb725u;R[7]=0xac0e2590u;
  R[8]=0x7f3e280eu;R[9]=0xfdc69731u;R[10]=0xcb34b481u;R[11]=0xe933f033u;
  R[12]=0x71812e89u;R[13]=0xde54b081u;R[14]=0x40d220c3u;R[15]=0x9d821666u;
  CPSR=0x30000010u;
  if (gba_cond(0x8, CPSR)) { gba_dp(0x82350e11, &CPSR); }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_295(void){
  seed_mem(0x6e13cd11u);
  R[0]=0x1aad4fcdu;R[1]=0xd9cdfa87u;R[2]=0xb53810e9u;R[3]=0x5387841bu;
  R[4]=0xc39d86b9u;R[5]=0x1a197c9cu;R[6]=0x84d62d79u;R[7]=0x6e5c9565u;
  R[8]=0x62f6a8bdu;R[9]=0x4bc4baedu;R[10]=0x4fb86081u;R[11]=0x36a44bf5u;
  R[12]=0x4483b718u;R[13]=0x7e756b28u;R[14]=0xb11fd6a0u;R[15]=0x32b59be5u;
  CPSR=0xb0000010u;
  if (gba_cond(0x7, CPSR)) { R[0] = R[11] * R[0]; }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_296(void){
  seed_mem(0x106b57e0u);
  R[0]=0x474e447du;R[1]=0x77fa503du;R[2]=0x824036a3u;R[3]=0x0000041cu;
  R[4]=0xd3267979u;R[5]=0x9d23b8ddu;R[6]=0xad3a55e1u;R[7]=0x17494262u;
  R[8]=0xdfa6a1e0u;R[9]=0x78ce218du;R[10]=0x230ba1b2u;R[11]=0xb0848facu;
  R[12]=0x0f52fd94u;R[13]=0x4ceae964u;R[14]=0x290a5167u;R[15]=0x07f69e74u;
  CPSR=0x50000010u;
  if (gba_cond(0x0, CPSR)) { { uint32_t _b3=R[3]; R[12] = gba_rw((_b3 + 3396)); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_297(void){
  seed_mem(0xb2a4d1b3u);
  R[0]=0xd5f10e1au;R[1]=0x727b3463u;R[2]=0x8a1c9d18u;R[3]=0x2e4da927u;
  R[4]=0xf64616f3u;R[5]=0xa795fb5fu;R[6]=0x073cf320u;R[7]=0xb240ce0cu;
  R[8]=0xdbade24cu;R[9]=0x9b6e667eu;R[10]=0x000003f8u;R[11]=0x37276e20u;
  R[12]=0x868ce971u;R[13]=0x6ffa50a0u;R[14]=0x982608b7u;R[15]=0x7f2841cfu;
  CPSR=0x90000010u;
  if (gba_cond(0x0, CPSR)) { { uint32_t _t = gba_rw(R[10]); gba_ww(R[10], R[4]); R[0] = _t; } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_298(void){
  seed_mem(0x54fc5802u);
  R[0]=0x8dc38877u;R[1]=0x65605431u;R[2]=0x932e3b82u;R[3]=0xdf94640du;
  R[4]=0x31a85d67u;R[5]=0x7a90acc5u;R[6]=0x8e0f5361u;R[7]=0x0000046cu;
  R[8]=0x294b95e0u;R[9]=0x2500bb7bu;R[10]=0x7f978bccu;R[11]=0x53285bdbu;
  R[12]=0x5231e9b2u;R[13]=0x8ff45811u;R[14]=0x9a39372au;R[15]=0x275681c4u;
  CPSR=0x10000010u;
  if (gba_cond(0x6, CPSR)) { { uint32_t _b7=R[7]; gba_ww((_b7 - 24 + 0), R[0]); gba_ww((_b7 - 24 + 4), R[1]); gba_ww((_b7 - 24 + 8), R[3]); gba_ww((_b7 - 24 + 12), R[6]); gba_ww((_b7 - 24 + 16), R[9]); gba_ww((_b7 - 24 + 20), R[14]); } }
gba_dispatch: ;
}
static void __attribute__((noinline)) vec_299(void){
  seed_mem(0xf735e2d5u);
  R[0]=0x71e7e342u;R[1]=0x3c7cd525u;R[2]=0x7dd36f69u;R[3]=0x17f6a9b6u;
  R[4]=0x00000036u;R[5]=0x5902bc50u;R[6]=0xdf9fd994u;R[7]=0xb1043382u;
  R[8]=0xd9f96f38u;R[9]=0x77d333d7u;R[10]=0x2492bb63u;R[11]=0x0c22b11cu;
  R[12]=0x1a229f9cu;R[13]=0x73f655f4u;R[14]=0x00000778u;R[15]=0xd3bd208eu;
  CPSR=0x80000010u;
  if (gba_cond(0x8, CPSR)) { { uint32_t _b14=R[14]; uint32_t _o14=gba_shift_off(R[4], 2, 24); R[0] = gba_rb((_b14 - _o14)); } }
gba_dispatch: ;
}
static void (*const vecs[])(void) = {
  vec_0,
  vec_1,
  vec_2,
  vec_3,
  vec_4,
  vec_5,
  vec_6,
  vec_7,
  vec_8,
  vec_9,
  vec_10,
  vec_11,
  vec_12,
  vec_13,
  vec_14,
  vec_15,
  vec_16,
  vec_17,
  vec_18,
  vec_19,
  vec_20,
  vec_21,
  vec_22,
  vec_23,
  vec_24,
  vec_25,
  vec_26,
  vec_27,
  vec_28,
  vec_29,
  vec_30,
  vec_31,
  vec_32,
  vec_33,
  vec_34,
  vec_35,
  vec_36,
  vec_37,
  vec_38,
  vec_39,
  vec_40,
  vec_41,
  vec_42,
  vec_43,
  vec_44,
  vec_45,
  vec_46,
  vec_47,
  vec_48,
  vec_49,
  vec_50,
  vec_51,
  vec_52,
  vec_53,
  vec_54,
  vec_55,
  vec_56,
  vec_57,
  vec_58,
  vec_59,
  vec_60,
  vec_61,
  vec_62,
  vec_63,
  vec_64,
  vec_65,
  vec_66,
  vec_67,
  vec_68,
  vec_69,
  vec_70,
  vec_71,
  vec_72,
  vec_73,
  vec_74,
  vec_75,
  vec_76,
  vec_77,
  vec_78,
  vec_79,
  vec_80,
  vec_81,
  vec_82,
  vec_83,
  vec_84,
  vec_85,
  vec_86,
  vec_87,
  vec_88,
  vec_89,
  vec_90,
  vec_91,
  vec_92,
  vec_93,
  vec_94,
  vec_95,
  vec_96,
  vec_97,
  vec_98,
  vec_99,
  vec_100,
  vec_101,
  vec_102,
  vec_103,
  vec_104,
  vec_105,
  vec_106,
  vec_107,
  vec_108,
  vec_109,
  vec_110,
  vec_111,
  vec_112,
  vec_113,
  vec_114,
  vec_115,
  vec_116,
  vec_117,
  vec_118,
  vec_119,
  vec_120,
  vec_121,
  vec_122,
  vec_123,
  vec_124,
  vec_125,
  vec_126,
  vec_127,
  vec_128,
  vec_129,
  vec_130,
  vec_131,
  vec_132,
  vec_133,
  vec_134,
  vec_135,
  vec_136,
  vec_137,
  vec_138,
  vec_139,
  vec_140,
  vec_141,
  vec_142,
  vec_143,
  vec_144,
  vec_145,
  vec_146,
  vec_147,
  vec_148,
  vec_149,
  vec_150,
  vec_151,
  vec_152,
  vec_153,
  vec_154,
  vec_155,
  vec_156,
  vec_157,
  vec_158,
  vec_159,
  vec_160,
  vec_161,
  vec_162,
  vec_163,
  vec_164,
  vec_165,
  vec_166,
  vec_167,
  vec_168,
  vec_169,
  vec_170,
  vec_171,
  vec_172,
  vec_173,
  vec_174,
  vec_175,
  vec_176,
  vec_177,
  vec_178,
  vec_179,
  vec_180,
  vec_181,
  vec_182,
  vec_183,
  vec_184,
  vec_185,
  vec_186,
  vec_187,
  vec_188,
  vec_189,
  vec_190,
  vec_191,
  vec_192,
  vec_193,
  vec_194,
  vec_195,
  vec_196,
  vec_197,
  vec_198,
  vec_199,
  vec_200,
  vec_201,
  vec_202,
  vec_203,
  vec_204,
  vec_205,
  vec_206,
  vec_207,
  vec_208,
  vec_209,
  vec_210,
  vec_211,
  vec_212,
  vec_213,
  vec_214,
  vec_215,
  vec_216,
  vec_217,
  vec_218,
  vec_219,
  vec_220,
  vec_221,
  vec_222,
  vec_223,
  vec_224,
  vec_225,
  vec_226,
  vec_227,
  vec_228,
  vec_229,
  vec_230,
  vec_231,
  vec_232,
  vec_233,
  vec_234,
  vec_235,
  vec_236,
  vec_237,
  vec_238,
  vec_239,
  vec_240,
  vec_241,
  vec_242,
  vec_243,
  vec_244,
  vec_245,
  vec_246,
  vec_247,
  vec_248,
  vec_249,
  vec_250,
  vec_251,
  vec_252,
  vec_253,
  vec_254,
  vec_255,
  vec_256,
  vec_257,
  vec_258,
  vec_259,
  vec_260,
  vec_261,
  vec_262,
  vec_263,
  vec_264,
  vec_265,
  vec_266,
  vec_267,
  vec_268,
  vec_269,
  vec_270,
  vec_271,
  vec_272,
  vec_273,
  vec_274,
  vec_275,
  vec_276,
  vec_277,
  vec_278,
  vec_279,
  vec_280,
  vec_281,
  vec_282,
  vec_283,
  vec_284,
  vec_285,
  vec_286,
  vec_287,
  vec_288,
  vec_289,
  vec_290,
  vec_291,
  vec_292,
  vec_293,
  vec_294,
  vec_295,
  vec_296,
  vec_297,
  vec_298,
  vec_299,
};
#define NVEC 300

void compute(void){
  char L[512]; int p; /* buffer único reutilizado — evita desbordar la pila con N vectores */
  sh_write0("BEGIN\n");
  for (int i = 0; i < NVEC; i++){
    vecs[i]();
    p=0;
    append_str(L,&p,"0="); append_hex(L,&p,R[0]); append_str(L,&p,";");
    append_str(L,&p,"1="); append_hex(L,&p,R[1]); append_str(L,&p,";");
    append_str(L,&p,"2="); append_hex(L,&p,R[2]); append_str(L,&p,";");
    append_str(L,&p,"3="); append_hex(L,&p,R[3]); append_str(L,&p,";");
    append_str(L,&p,"4="); append_hex(L,&p,R[4]); append_str(L,&p,";");
    append_str(L,&p,"5="); append_hex(L,&p,R[5]); append_str(L,&p,";");
    append_str(L,&p,"6="); append_hex(L,&p,R[6]); append_str(L,&p,";");
    append_str(L,&p,"7="); append_hex(L,&p,R[7]); append_str(L,&p,";");
    append_str(L,&p,"8="); append_hex(L,&p,R[8]); append_str(L,&p,";");
    append_str(L,&p,"9="); append_hex(L,&p,R[9]); append_str(L,&p,";");
    append_str(L,&p,"a="); append_hex(L,&p,R[10]); append_str(L,&p,";");
    append_str(L,&p,"b="); append_hex(L,&p,R[11]); append_str(L,&p,";");
    append_str(L,&p,"c="); append_hex(L,&p,R[12]); append_str(L,&p,";");
    append_str(L,&p,"d="); append_hex(L,&p,R[13]); append_str(L,&p,";");
    append_str(L,&p,"e="); append_hex(L,&p,R[14]); append_str(L,&p,";");
    append_str(L,&p,"f="); append_hex(L,&p,R[15]); append_str(L,&p,";");
    append_str(L,&p,"p="); append_hex(L,&p,CPSR); append_str(L,&p,";");
    append_str(L,&p,"m="); append_hex64(L,&p,mem_hash()); append_str(L,&p,"\n"); L[p]=0; sh_write0(L);
  }
  sh_write0("END\n");
  sh_exit(0);
}

char stack[32768] __attribute__((aligned(16), used));
__attribute__((naked, section(".text.start"))) void _start(void){
  /* FP/SIMD habilitado: sin CPACR_EL1.FPEN (valor de reset) cualquier
     instrucción NEON que emita clang atrapa y cae en la tabla de vectores. */
  __asm__ volatile("mov x0, #0x300000; msr cpacr_el1, x0; isb; adr x0, stack; add x0,x0,#32768; mov sp,x0; bl compute; b .");
}
