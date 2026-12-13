// Original ARM/Thumb SWI 1F witness using pinned stock mGBA HLE.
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
    struct mCore *c=GBACoreCreate();
    if(!c||!c->init(c))return 3;
    mCoreInitConfig(c,NULL);
    struct VFile *rom=VFileOpen(argv[1],O_RDONLY);
    if(!rom||!c->loadROM(c,rom))return 4;
    FILE *f=fopen(argv[2],"r");if(!f)return 5;
    const char *regs[]={"r0","r1","r2","r3","r4","r14","cpsr"};
    uint32_t key,psr,addr,note,fine,word,end,ok;
    while(fscanf(f,"%x %x %x %x %x %x %x %x",&key,&psr,&addr,&note,&fine,&word,&end,&ok)==8){
        if(!ok)continue;
        c->reset(c);
        c->busWrite32(c,addr,0x62cb304au);
        c->busWrite32(c,addr+4,word);
        uint32_t pc=key&~1u,v[]={addr,note,fine,0x76598734u,0x342198abu,end|(key&1u),psr};
        if(!c->writeRegister(c,"cpsr",&psr)||!c->writeRegister(c,"pc",&pc))return 6;
        for(unsigned i=0;i<6;i++)if(!c->writeRegister(c,regs[i],&v[i]))return 7;
        for(unsigned i=0;i<5;i++){
            c->step(c);
            if(!c->readRegister(c,"pc",&pc)||!c->readRegister(c,"cpsr",&psr))return 8;
            if(pc-(psr&32?2:4)==end)break;
        }
        if(pc-(psr&32?2:4)!=end)return 9;
        for(unsigned i=0;i<7;i++){
            if(!c->readRegister(c,regs[i],&v[i]))return 10;
            printf("%08x ",v[i]);
        }
        printf("%08x %08x\n",c->busRead32(c,addr),c->busRead32(c,addr+4));
    }
    if(!feof(f))return 11;
    fclose(f);c->unloadROM(c);c->deinit(c);return 0;
}
