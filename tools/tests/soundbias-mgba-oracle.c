// Reference: mGBA core executes exactly the authored ARM or Thumb store.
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
    const uint32_t p=(uint32_t)strtoul(argv[2],NULL,16),bias=0x04000088;
    const uint32_t values[]={0,1,2,0xa5,0x301,0x3ff,0xc257,0xffff,0xa4c4ff3f};
    for(unsigned mode=0;mode<2;mode++)for(unsigned power=0;power<2;power++)
    for(unsigned j=0;j<4;j++)for(unsigned i=0;i<sizeof(values)/sizeof(values[0]);i++){
        uint32_t a=bias+(j==1),v=values[i],pc=p+8*(mode*3+(j>0?j-1:0)),
            status=0xa00000df|(mode?32:0);
        c->busWrite16(c,0x04000084,power?0x80:0);
        c->busWrite16(c,0x04000082,0x0103);
        c->busWrite16(c,bias,0xc2a0);
        if(!c->writeRegister(c,"cpsr",&status)||!c->writeRegister(c,"r0",&a)||
           !c->writeRegister(c,"r1",&v)||!c->writeRegister(c,"pc",&pc))return 5;
        c->step(c);
        printf("%04x %02x %02x %04x %04x\n",c->busRead16(c,bias),c->busRead8(c,bias),
            c->busRead8(c,bias+1),c->busRead16(c,0x04000082),c->busRead16(c,0x04000084));
    }
    c->unloadROM(c);
    c->deinit(c);
    return 0;
}
