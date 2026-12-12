// Cold CpuSet installation; execute original RAM instructions in stock mGBA.
#include <mgba/flags.h>
#include <mgba/core/core.h>
#include <mgba/core/log.h>
#include <mgba/gba/core.h>
#include <mgba-util/vfs.h>
#include <stdint.h>
#include <stdio.h>
#include <fcntl.h>
static int op(struct mCore *c,uint32_t key,uint32_t addr,uint32_t value,uint32_t *out){
    uint32_t cpsr=0xdf|((key&1)<<5),pc=key&~1u;
    if(!c->writeRegister(c,"cpsr",&cpsr)||!c->writeRegister(c,"pc",&pc)||
       !c->writeRegister(c,"r0",&value)||!c->writeRegister(c,"r1",&addr))return 0;
    c->step(c);
    return c->readRegister(c,"r0",out);
}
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
    c->reset(c);
    uint32_t done=0;
    for(unsigned i=0;i<4000&&done!=0x49;i++){
        c->step(c);
        if(!c->readRegister(c,"r7",&done))return 8;
    }
    if(done!=0x49)return 9;
    unsigned key,addr,value,out;
    while(fscanf(f,"%x %x %x",&key,&addr,&value)==3){
        if(!key){c->busWrite32(c,addr,value);continue;}
        if(!op(c,key,addr,value,&out))return 6;
        printf("%08x\n",out);
    }
    if(!feof(f))return 7;
    fclose(f);c->unloadROM(c);c->deinit(c);return 0;
}
