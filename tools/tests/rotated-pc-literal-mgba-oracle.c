// Optional independent ARM7 execution for detached-arm-rotated-pc-literal.js.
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
    if(argc!=4)return 2;
    struct mLogger logger={.log=quiet};
    mLogSetDefaultLogger(&logger);
    struct mCore *c=GBACoreCreate();
    if(!c||!c->init(c))return 3;
    mCoreInitConfig(c,NULL);
    struct VFile *f=VFileOpen(argv[1],O_RDONLY);
    if(!f||!c->loadROM(c,f))return 4;
    unsigned sink=(unsigned)strtoul(argv[3],NULL,16);
    const uint32_t flags[]={0x800000df,0x600000df};
    for(unsigned i=0;i<2;i++){
        c->reset(c);
        uint32_t pc=(uint32_t)strtoul(argv[2],NULL,16),status=flags[i];
        if(!c->writeRegister(c,"cpsr",&status)||!c->writeRegister(c,"pc",&pc))return 5;
        for(unsigned n=0;n<12;n++)c->step(c);
        if(!c->readRegister(c,"cpsr",&status))return 6;
        printf("%08x %08x\n",c->busRead32(c,sink),status&0xf00000ff);
    }
    c->unloadROM(c);
    c->deinit(c);
    return 0;
}
