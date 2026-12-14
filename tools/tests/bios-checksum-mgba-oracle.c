// Execute the original SWI opcode with stock mGBA HLE, without a BIOS file.
#include <mgba/flags.h>
#include <mgba/core/core.h>
#include <mgba/core/log.h>
#include <mgba/gba/core.h>
#include <mgba-util/vfs.h>
#include <stdint.h>
#include <stdio.h>
#include <fcntl.h>
#include <string.h>
static void quiet(struct mLogger *l,int c,enum mLogLevel v,const char *f,va_list a){(void)l;(void)c;(void)v;(void)f;(void)a;}
int main(int argc,char **argv){
    if(argc!=3&&(argc!=4||(strcmp(argv[3],"stall")&&strcmp(argv[3],"pair"))))return 2;
    const int pair=argc==4&&!strcmp(argv[3],"pair");
    // Arithmetic HLE may enter the built-in BIOS delay loop after computing
    // the result. Give those cases a bounded window; checksum keeps five.
    const unsigned stepLimit=argc==4?4096u:5u;
    struct mLogger logger={.log=quiet};mLogSetDefaultLogger(&logger);
    struct mCore *c=GBACoreCreate();
    if(!c||!c->init(c))return 3;
    mCoreInitConfig(c,NULL);
    struct VFile *rom=VFileOpen(argv[1],O_RDONLY);
    if(!rom||!c->loadROM(c,rom))return 4;
    FILE *f=fopen(argv[2],"r");if(!f)return 5;
    const char *regs[]={"r0","r1","r2","r3","r4","r14","cpsr"};
    unsigned key,psr,pattern,end,second;
    while(fscanf(f,"%x %x %x %x",&key,&psr,&pattern,&end)==4){
        if(pair&&fscanf(f,"%x",&second)!=1)return 11;
        if(end==0)continue; // Unsupported guest services are only a Java control.
        c->reset(c);
        uint32_t pc=key&~1u, value[]={pattern,pattern^0x818b3c7f,pattern^0x8c79aa87,pattern^0x9f86b211,pattern^0x77743743,end|(key&1),psr};
        if(pair)value[1]=second;
        if(!c->writeRegister(c,"cpsr",&psr)||!c->writeRegister(c,"pc",&pc))return 6;
        for(unsigned i=0;i<6;i++)if(!c->writeRegister(c,regs[i],&value[i]))return 7;
        for(unsigned steps=0;steps<stepLimit;steps++){
            c->step(c);
            if(!c->readRegister(c,"pc",&pc)||!c->readRegister(c,"cpsr",&psr))return 8;
            if(pc-(psr&32?2:4)==end)break;
        }
        if(pc-(psr&32?2:4)!=end)return 9;
        for(unsigned i=0;i<7;i++)if(!c->readRegister(c,regs[i],&value[i]))return 10;
        for(unsigned i=0;i<7;i++)printf("%s%08x",i?" ":"",value[i]);
        puts("");
    }
    if(!feof(f))return 11;
    fclose(f);c->unloadROM(c);c->deinit(c);return 0;
}
