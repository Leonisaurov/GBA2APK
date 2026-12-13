// Execute one original ObjAffineSet opcode per vector in pinned stock mGBA.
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
    uint32_t key,src,dst,count,stride,a,b,t,ok;
    const char *rs[]={"r0","r1","r2","r3","r4","r14","cpsr"};
    while(fscanf(f,"%x %x %x %x %x %x %x %x %x",&key,&src,&dst,&count,&stride,&a,&b,&t,&ok)==9){
        if(!ok)continue;
        c->reset(c);
        c->busWrite32(c,src,a);c->busWrite32(c,src+4,0x9abd0000u|(t<<8)|0x6fu);
        c->busWrite32(c,src+8,b);c->busWrite32(c,src+12,0xe7d90000u|(((t+64)&255u)<<8)|0x89u);
        for(unsigned i=0;i<48;i++)c->busWrite16(c,dst-32+2*i,0xa830u+i);
        uint32_t pc=key&~1u,v[]={src,dst,count,stride,0x4767ba39u,0x080000c0u|(key&1u),0x900000dfu|((key&1u)<<5)};
        if(!c->writeRegister(c,"cpsr",&v[6])||!c->writeRegister(c,"pc",&pc))return 6;
        for(unsigned i=0;i<6;i++)if(!c->writeRegister(c,rs[i],&v[i]))return 7;
        for(unsigned i=0;i<5;i++){
            c->step(c);
            if(!c->readRegister(c,"pc",&pc)||!c->readRegister(c,"cpsr",&v[6]))return 8;
            if(pc-(v[6]&32?2:4)==0x080000c0u)break;
        }
        if(pc-(v[6]&32?2:4)!=0x080000c0u)return 9;
        for(unsigned i=0;i<7;i++){
            if(!c->readRegister(c,rs[i],&v[i]))return 10;
            printf("%08x ",v[i]);
        }
        printf("%08x %08x %08x %08x ",c->busRead32(c,src),c->busRead32(c,src+4),
            c->busRead32(c,src+8),c->busRead32(c,src+12));
        for(unsigned i=0;i<48;i++)printf("%s%04x",i?" ":"",c->busRead16(c,dst-32+2*i));
        puts("");
    }
    if(!feof(f))return 11;
    fclose(f);c->unloadROM(c);c->deinit(c);return 0;
}
