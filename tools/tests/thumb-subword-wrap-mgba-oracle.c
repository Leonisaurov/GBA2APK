// Stock mGBA single-instruction oracle. No Java model or expected-value code.
#include <mgba/flags.h>
#include <mgba/core/core.h>
#include <mgba/core/log.h>
#include <mgba/gba/core.h>
#include <mgba-util/vfs.h>
#include <stdint.h>
#include <stdio.h>
#include <fcntl.h>
static void quiet(struct mLogger *l,int c,enum mLogLevel v,const char *f,va_list a){
    (void)l;(void)c;(void)v;(void)f;(void)a;
}
int main(int argc,char **argv){
    if(argc!=3)return 2;
    struct mLogger logger={.log=quiet};
    mLogSetDefaultLogger(&logger);
    struct mCore *c=GBACoreCreate();
    if(!c||!c->init(c))return 3;
    mCoreInitConfig(c,NULL);
    struct VFile *rom=VFileOpen(argv[1],O_RDONLY);
    if(!rom||!c->loadROM(c,rom))return 4;
    FILE *vectors=fopen(argv[2],"r");
    if(!vectors)return 5;
    c->reset(c);
    const char *regs[]={"r0","r1","r2","r3"};
    const uint32_t init[]={0xf81e527a,0x93817f26,0x6f80fd64,0x0652eeaa};
    uint32_t pc,lo,hi,r0,r1;
    while(fscanf(vectors,"%x %x %x %x %x",&pc,&lo,&hi,&r0,&r1)==5){
        const uint32_t offsets[]={hi-4,hi,lo,lo+4};
        for(unsigned i=0;i<4;i++)c->busWrite32(c,offsets[i],init[i]);
        uint32_t status=0xa00000ff,r[]={r0,r1,0xa6c25a9d,0x1357bc9c},seen=0;
        pc&=~1u;
        if(!c->writeRegister(c,"cpsr",&status)||!c->writeRegister(c,"pc",&pc))return 6;
        for(unsigned i=0;i<4;i++)if(!c->writeRegister(c,regs[i],&r[i]))return 7;
        c->step(c);
        if(!c->readRegister(c,"cpsr",&seen))return 8;
        for(unsigned i=0;i<4;i++)if(!c->readRegister(c,regs[i],&r[i]))return 9;
        printf("%08x %08x %08x %08x %08x",r[0],r[1],r[2],r[3],seen&0xf00000ff);
        for(unsigned i=0;i<4;i++)printf(" %08x",c->busRead32(c,offsets[i]));
        puts("");
    }
    if(!feof(vectors))return 10;
    fclose(vectors);c->unloadROM(c);c->deinit(c);return 0;
}
