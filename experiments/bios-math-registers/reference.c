#include <mgba/flags.h>
#include <mgba/gba/core.h>
#include <mgba/core/core.h>
#include <mgba/core/log.h>
#include <mgba/internal/gba/bios.h>
#include <mgba/internal/arm/arm.h>
#include <mgba-util/vfs.h>
#include <fcntl.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>

static void quiet(struct mLogger *l,int category,enum mLogLevel level,const char *fmt,va_list args) {
    (void)l;(void)category;(void)level;(void)fmt;(void)args;
}
int main(int argc,char **argv) {
    if(argc!=5)return 2;
    struct mLogger logger={.log=quiet};
    mLogSetDefaultLogger(&logger);
    struct mCore *c=GBACoreCreate();
    if(!c||!c->init(c))return 3;
    mCoreInitConfig(c,NULL);
    struct VFile *file=VFileOpen(argv[1],O_RDONLY);
    if(!file||!c->loadROM(c,file))return 4;
    color_t pixels[240*160];c->setVideoBuffer(c,pixels,240);c->reset(c);
    struct ARMCore *cpu=c->cpu;
    uint32_t a=(uint32_t)strtol(argv[2],NULL,0),b=(uint32_t)strtol(argv[3],NULL,0);
    int thumb=atoi(argv[4])&1, service=atoi(argv[4])>>1;
    cpu->gprs[0]=a;
    cpu->gprs[1]=b;
    cpu->gprs[2]=0x517ab122;
    cpu->gprs[3]=0x1234abcd;
    if(thumb)GBASwi16(cpu,service);else GBASwi32(cpu,service<<16);
    printf("%08x %08x %08x %08x\n",cpu->gprs[0],cpu->gprs[1],cpu->gprs[2],cpu->gprs[3]);
    c->unloadROM(c);c->deinit(c);return 0;
}
