// Stock mGBA HLE reference for non-crossing physical writes; no hardware claim.
#include <mgba/flags.h>
#include <mgba/core/core.h>
#include <mgba/core/log.h>
#include <mgba/gba/core.h>
#include <mgba-util/vfs.h>
#include <stdio.h>
#include <string.h>
#include <fcntl.h>

static void quiet(struct mLogger *l,int c,enum mLogLevel v,const char *f,va_list a) {
    (void)l;(void)c;(void)v;(void)f;(void)a;
}
int main(int argc,char **argv) {
    if(argc!=3||(strcmp(argv[2],"arm")&&strcmp(argv[2],"thumb")))return 2;
    const unsigned thumb=!strcmp(argv[2],"thumb");
    struct mLogger logger={.log=quiet};mLogSetDefaultLogger(&logger);
    struct mCore *c=GBACoreCreate();
    if(!c||!c->init(c))return 3;
    mCoreInitConfig(c,NULL);
    struct VFile *f=VFileOpen(argv[1],O_RDONLY);
    if(!f||!c->loadROM(c,f))return 4;
    color_t pixels[240*160];
    c->setVideoBuffer(c,pixels,240);
    const uint32_t sources[]={0x020003c0,0x03001960};
    for(unsigned i=0;i<sizeof sources/sizeof *sources;i++)for(unsigned mode=0;mode<6;mode++)
    for(unsigned n=1;n<=3;n++){
        c->reset(c);
        uint32_t src=sources[i],dst=0x06017ffe,pc=thumb?0x08000162:0x080000c0,status=0xdf|(thumb?32:0);
        const uint8_t packet[]={0x10,n,0,0,0,0xad,0x7b,0x62,0x95};
        c->busWrite16(c,0x04000000,mode);
        c->busWrite16(c,dst,0xb386);
        c->busWrite16(c,dst-2,0x7956);
        c->busWrite16(c,0x06010000,0x9d80);
        for(unsigned k=0;k<sizeof packet;k++)c->busWrite8(c,src+k,packet[k]);
        if(!c->writeRegister(c,"cpsr",&status)||!c->writeRegister(c,"r0",&src)||
           !c->writeRegister(c,"r1",&dst)||!c->writeRegister(c,"pc",&pc))return 5;
        c->step(c);
        uint32_t r0,r1;
        if(!c->readRegister(c,"r0",&r0)||!c->readRegister(c,"r1",&r1))return 6;
        printf("%u %u %u %04x %04x %04x %08x %08x\n",i,mode,n,c->busRead16(c,dst),
            c->busRead16(c,dst-2),c->busRead16(c,0x06010000),r0,r1);
    }
    c->unloadROM(c);mCoreConfigDeinit(&c->config);c->deinit(c);return 0;
}
