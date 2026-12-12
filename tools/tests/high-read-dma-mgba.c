// Execute one noncontended immediate DMA and the following CPU loads in stock mGBA.
#include <mgba/flags.h>
#include <mgba/core/core.h>
#include <mgba/core/log.h>
#include <mgba/gba/core.h>
#include <mgba/internal/gba/gba.h>
#include <mgba-util/vfs.h>
#include <stdint.h>
#include <stdio.h>
#include <fcntl.h>
static void quiet(struct mLogger *l,int c,enum mLogLevel v,const char *f,va_list a){(void)l;(void)c;(void)v;(void)f;(void)a;}
int main(int argc,char **argv){
    if(argc!=3)return 2;
    struct mLogger logger={.log=quiet};mLogSetDefaultLogger(&logger);
    struct mCore *c=GBACoreCreate();
    if(!c||!c->init(c))return 3;
    mCoreInitConfig(c,NULL);
    struct VFile *rom=VFileOpen(argv[1],O_RDONLY);
    if(!rom||!c->loadROM(c,rom))return 4;
    FILE *f=fopen(argv[2],"r");if(!f)return 5;
    unsigned key,source,dst,target,control,data;
    while(fscanf(f,"%x %x %x %x %x %x",&key,&source,&dst,&target,&control,&data)==6){
        c->reset(c);
        struct GBA *gba=c->board;
        c->busWrite32(c,source,data);
        c->busWrite32(c,dst,0x9afb4328);
        c->busWrite32(c,target&0x0fffffffu,0xc4a13e57);
        c->busWrite32(c,0x040000d4,source);c->busWrite32(c,0x040000d8,dst);
        uint32_t cpsr=0xdf|((key&1)<<5),pc=key&~1u,r1=0x040000dc,done,r0;
        if(!c->writeRegister(c,"cpsr",&cpsr)||!c->writeRegister(c,"pc",&pc)||
           !c->writeRegister(c,"r1",&r1)||!c->writeRegister(c,"r2",&control)||
           !c->writeRegister(c,"r3",&target))return 6;
        for(unsigned i=0;i<1000;i++){
            c->step(c);
            if(!c->readRegister(c,"r7",&done))return 7;
            if(done==0x49)break;
        }
        if(done!=0x49||!c->readRegister(c,"r0",&r0))return 8;
        // dmaPC is a reference observation, never the expected loaded data.
        printf("%08x %08x %08x %08x\n",r0,c->busRead32(c,dst),c->busRead16(c,0x04000202),gba->dmaPC);
    }
    if(!feof(f))return 9;
    fclose(f);c->unloadROM(c);c->deinit(c);return 0;
}
