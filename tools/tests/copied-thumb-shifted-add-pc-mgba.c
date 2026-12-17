// Observe a cold CpuSet install and a real ARM/Thumb dispatch in the installed RAM.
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
    if(argc!=3&&argc!=4)return 2;
    struct mLogger logger={.log=quiet};
    mLogSetDefaultLogger(&logger);
    struct mCore *c=GBACoreCreate();
    if(!c||!c->init(c))return 3;
    mCoreInitConfig(c,NULL);
    struct VFile *f=VFileOpen(argv[1],O_RDONLY);
    if(!f||!c->loadROM(c,f))return 4;
    c->reset(c);
    uint32_t pc=0,ps=0,disp=0,marker=0,done=0,clean=0,expected=(uint32_t)strtoul(argv[2],NULL,16);
    unsigned seen=0;
    for(unsigned n=0;n<4000;n++){
        c->step(c);
        if(!c->readRegister(c,"pc",&pc)||!c->readRegister(c,"cpsr",&ps)||
            !c->readRegister(c,"r7",&done))return 5;
        if((pc-((ps&32)?2:4))==expected)seen=1;
        if(done==0x49)break;
    }
    if(!seen||done!=0x49||!c->readRegister(c,"r0",&marker)||
        !c->readRegister(c,"r3",&disp)||!c->readRegister(c,"r4",&clean))return 6;
    if(argc==4){
        uint32_t r6=0;
        if(!c->readRegister(c,"r6",&r6)||r6!=(uint32_t)strtoul(argv[3],NULL,16))return 7;
    }
    printf("%08x %08x %08x %08x\n",marker,disp,clean,ps&0xf000003f);
    c->unloadROM(c);c->deinit(c);
    return 0;
}
