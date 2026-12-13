// Stock GBA HLE, bounded steps include its private timing loop.
#include <mgba/flags.h>
#include <mgba/core/core.h>
#include <mgba/core/log.h>
#include <mgba/gba/core.h>
#include <mgba-util/vfs.h>
#include <stdint.h>
#include <stdio.h>
#include <fcntl.h>
static void quiet(struct mLogger *l,int c,enum mLogLevel v,const char *f,va_list a){
    (void)l;(void)c;(void)v;(void)f;(void)a;
}
int main(int argc,char **argv){
    if(argc!=3)return 2;
    struct mLogger logger={.log=quiet};mLogSetDefaultLogger(&logger);
    struct mCore *c=GBACoreCreate();if(!c||!c->init(c))return 3;
    mCoreInitConfig(c,NULL);
    struct VFile *rom=VFileOpen(argv[1],O_RDONLY);
    if(!rom||!c->loadROM(c,rom))return 4;
    FILE *f=fopen(argv[2],"r");if(!f)return 5;
    uint32_t key,x,y,psr;
    const char *rs[]={"r0","r1","r2","r3","r4","r14","cpsr"};
    while(fscanf(f,"%x %x %x %x",&key,&x,&y,&psr)==4){
        c->reset(c);
        uint32_t pc=key&~1u,v[]={x,y,0x452377abu,0x9753210fu,0xf123d6e8u,0x080000c0u|(key&1u),psr};
        if(!c->writeRegister(c,"cpsr",&psr)||!c->writeRegister(c,"pc",&pc))return 6;
        for(unsigned i=0;i<6;i++)if(!c->writeRegister(c,rs[i],&v[i]))return 7;
        for(unsigned i=0;i<4096;i++){
            c->step(c);
            if(!c->readRegister(c,"pc",&pc)||!c->readRegister(c,"cpsr",&psr))return 8;
            if(pc-(psr&32?2:4)==0x080000c0u)break;
        }
        if(pc-(psr&32?2:4)!=0x080000c0u)return 9;
        for(unsigned i=0;i<7;i++)if(!c->readRegister(c,rs[i],&v[i]))return 10;
        for(unsigned i=0;i<7;i++)printf("%s%08x",i?" ":"",v[i]);
        puts("");
    }
    if(!feof(f))return 11;
    fclose(f);c->unloadROM(c);c->deinit(c);return 0;
}
