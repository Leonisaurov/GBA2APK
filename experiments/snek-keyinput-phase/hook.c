#define _GNU_SOURCE
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <dlfcn.h>
static unsigned frame;
void set_frame(unsigned n){frame=n;}
uint32_t GBALoad8(void *c,uint32_t address,int *cycles){
  static uint32_t(*real)(void*,uint32_t,int*);
  if(!real){void *h=dlopen(getenv("CORE"),RTLD_NOLOAD|RTLD_NOW); if(!h)abort();real=dlsym(h,"GBALoad8");if(!real)abort();}
  uint32_t v=real(c,address,cycles);
  if(address==0x04000130 && frame>190)fprintf(stderr,"MGBA %u %08x %02x\n",frame,((uint32_t*)c)[15],v);
  return v;
}
