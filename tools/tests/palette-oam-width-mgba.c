// Execute the original authored ARM and Thumb load/store opcodes on mGBA.
#include <mgba/flags.h>
#include <mgba/core/core.h>
#include <mgba/core/log.h>
#include <mgba/gba/core.h>
#include <mgba-util/vfs.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <fcntl.h>

static const unsigned addresses[]={
    0x000,0x1fc,0x200,0x3fc,0x400,0x5fc,0x600,0x7fc,0x123400,0xfffffc
};
static void quiet(struct mLogger *l,int c,enum mLogLevel v,const char *f,va_list a) {
    (void)l;(void)c;(void)v;(void)f;(void)a;
}
static int op(struct mCore *c,uint32_t pc,unsigned t,uint32_t address,uint32_t value) {
    uint32_t status=0xa00000df|(t?32:0);
    if(!c->writeRegister(c,"cpsr",&status)||!c->writeRegister(c,"r0",&address)||
       !c->writeRegister(c,"r1",&value)||!c->writeRegister(c,"pc",&pc))return 0;
    c->step(c);
    return 1;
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
    for(unsigned t=0;t<2;t++)for(unsigned region=5;region<=7;region+=2)
    for(unsigned i=0;i<sizeof(addresses)/sizeof(addresses[0]);i++)for(unsigned j=0;j<3;j++)for(unsigned lane=0;lane<4;lane++){
        const uint32_t base=region<<24,phys=base+(addresses[i]&0x3ff),
            actual=base+addresses[i]+lane, site=p+48*t+8*j, guard=base+((addresses[i]+4)&0x3ff);
        c->busWrite16(c,0x04000000,0x80);
        c->busWrite32(c,guard,0x468acfeb);
        c->busWrite32(c,phys,0x624b3219);
        if(!op(c,site,t,actual,0xca7816d5)||!op(c,site+24,t,actual,0))return 5;
        uint32_t got=0;
        if(!c->readRegister(c,"r2",&got))return 6;
        printf("%08x %08x %08x\n",got,c->busRead32(c,phys),c->busRead32(c,guard));
    }
    c->unloadROM(c);
    c->deinit(c);
    return 0;
}
