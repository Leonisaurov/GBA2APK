// Single-instruction differential witness; synthetic cartridge only.
#include <mgba/flags.h>
#include <mgba/core/core.h>
#include <mgba/core/log.h>
#include <mgba/gba/core.h>
#include <mgba-util/vfs.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <fcntl.h>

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
    const uint32_t p=(uint32_t)strtoul(argv[2],NULL,16);
    const uint32_t banks[]={0x02001940,0x03002500,0x0e000380,0x0f008d04};
    const int offsets[]={-64,-60,0,4};
    for(unsigned j=0;j<7;j++)for(unsigned b=0;b<(j==0||j==1||j==5?4:2);b++)
    for(unsigned lane=0;lane<4;lane++){
        uint32_t base=banks[b],r=base+lane,pc=p+j*8,status=(j==6?0xa00000ff:0xa00000df);
        const char *reg=j==6?"sp":"r3";
        for(unsigned i=0;i<4;i++){
            if(b<2)c->busWrite32(c,base+offsets[i],0x02003000+i*0x200);
            else for(unsigned k=0;k<4;k++)c->busWrite8(c,base+offsets[i]+k,2+i*8+k);
        }
        if(!c->writeRegister(c,"cpsr",&status)||!c->writeRegister(c,reg,&r)||
           !c->writeRegister(c,"pc",&pc))return 5;
        c->step(c);
        if(!c->readRegister(c,"pc",&pc)||!c->readRegister(c,"cpsr",&status)||!c->readRegister(c,reg,&r))return 6;
        const uint32_t width=status&32?2:4;
        uint32_t a=0,d=0;
        if(b<2)for(unsigned i=0;i<4;i++){
            uint32_t w=c->busRead32(c,base+offsets[i]);
            if(w!=0x02003000+i*0x200){if(a!=0)return 7;a=base+offsets[i];d=w;}
        }
        printf("%08x %08x %08x %08x %08x\n",r,(j==0||j==1||j==5)?(pc-width)&-width:0,status&0xf00000ff,a,d);
    }
    c->unloadROM(c);
    c->deinit(c);
    return 0;
}
