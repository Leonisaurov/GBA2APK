// Link against stock mGBA. Observe only one guest LDM or POP instruction.
#include <mgba/flags.h>
#include <mgba/gba/core.h>
#include <mgba/core/core.h>
#include <mgba/core/log.h>
#include <mgba-util/vfs.h>
#include <fcntl.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>

static void quiet(struct mLogger *l,int c,enum mLogLevel v,const char *f,va_list a) {
    (void)l;(void)c;(void)v;(void)f;(void)a;
}
int main(int argc,char **argv) {
    if(argc!=3)return 2;
    struct mLogger logger={.log=quiet};
    mLogSetDefaultLogger(&logger);
    struct mCore *c=GBACoreCreate();
    if(!c||!c->init(c))return 3;
    mCoreInitConfig(c,NULL);
    struct VFile *f=VFileOpen(argv[1],O_RDONLY);
    if(!f||!c->loadROM(c,f))return 4;
    c->reset(c);
    unsigned p=(unsigned)strtoul(argv[2],NULL,16);
    const uint32_t sites[]={p,p+4,p+8,p+13,p+15,p+17};
    const uint32_t buses[]={0x02001940,0x03002500,0x0e000380,0x0f008d04};
    for(unsigned j=0;j<6;j++)for(unsigned b=0;b<4;b++)for(unsigned lane=0;lane<4;lane++){
        uint32_t bus=buses[b],source=bus+lane,status=(j>=3?0xa00000ff:0xa00000df);
        uint32_t pc=sites[j]&~1u,ps=0,result=source,other=0x51d91309;
        const char *base=j>=4?"sp":"r3", *untouched=j>=4?"r3":"sp";
        unsigned delta=j==1?4:0;
        if(b<2)c->busWrite32(c,bus+delta,0x020047a7);
        else for(unsigned i=0;i<4;i++)c->busWrite8(c,bus+delta+i,i==1||i==3?3:2);
        if(!c->writeRegister(c,"cpsr",&status)||!c->writeRegister(c,base,&result)||
           !c->writeRegister(c,untouched,&other)||
           !c->writeRegister(c,"pc",&pc))return 5;
        c->step(c);
        if(!c->readRegister(c,"pc",&pc)||!c->readRegister(c,"cpsr",&ps)||!c->readRegister(c,base,&result)||
           !c->readRegister(c,untouched,&other)||other!=0x51d91309)return 6;
        // Native PC is a halfword/word ahead, and mGBA keeps bit 1
        // internally even when fetching an aligned ARM word. Its empty
        // Thumb POP does not refill in this C handler; inspect the raw
        // loaded destination for that probe, not later pipeline cycles.
        const uint32_t width=(ps&32)?2:4;
        printf("%08x %08x %08x\n",(j==4?pc:pc-width)&-width,result,ps&0xf00000ff);
    }
    c->unloadROM(c);
    c->deinit(c);
    return 0;
}
