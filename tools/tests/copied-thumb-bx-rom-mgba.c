#include <mgba/flags.h>
#include <mgba/core/core.h>
#include <mgba/core/log.h>
#include <mgba/gba/core.h>
#include <mgba-util/vfs.h>
#include <stdint.h>
#include <stdio.h>
#include <fcntl.h>
static void quiet(struct mLogger *l,int c,enum mLogLevel v,const char *f,va_list a){(void)l;(void)c;(void)v;(void)f;(void)a;}
int main(int argc,char **argv){
    if(argc!=2)return 2;
    struct mLogger logger={.log=quiet};mLogSetDefaultLogger(&logger);
    struct mCore *c=GBACoreCreate();
    if(!c||!c->init(c))return 3;
    mCoreInitConfig(c,NULL);
    struct VFile *rom=VFileOpen(argv[1],O_RDONLY);
    if(!rom||!c->loadROM(c,rom))return 4;
    c->reset(c);
    uint32_t r[4]={0};
    const char *name[]={"r7","r0","r3","cpsr"};
    for(unsigned i=0;i<5000&&r[0]!=0x49;i++){
        c->step(c);
        if(!c->readRegister(c,name[0],&r[0]))return 5;
    }
    if(r[0]!=0x49)return 6;
    for(unsigned i=1;i<4;i++)if(!c->readRegister(c,name[i],&r[i]))return 7;
    printf("%08x %08x %08x\n",r[1],r[2],r[3]&0xf000003f);
    c->unloadROM(c);c->deinit(c);return 0;
}
