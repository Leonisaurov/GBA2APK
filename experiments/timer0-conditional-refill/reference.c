/* Independent instruction stepping; only synthetic semantically valid branches. */
#include <mgba/flags.h>
#include <mgba/core/core.h>
#include <mgba/core/log.h>
#include <mgba/core/timing.h>
#include <mgba/gba/core.h>
#include <mgba-util/vfs.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
static void quiet(struct mLogger *l,int c,enum mLogLevel v,const char *f,va_list a) {
    (void)l;(void)c;(void)v;(void)f;(void)a;
}
int main(int argc,char **argv) {
    if(argc!=5)return 2;
    uint32_t wait=strtoul(argv[3],NULL,0),out=strtoul(argv[4],NULL,0),timer=0x04000100,mark=0x1234;
    if((wait!=0&&wait!=4&&wait!=16)||(out!=0x02000000&&out!=0x03000000))return 2;
    struct mLogger logger={.log=quiet};
    mLogSetDefaultLogger(&logger);
    struct mCore *c=GBACoreCreate();
    if(!c||!c->init(c))return 3;
    mCoreInitConfig(c,NULL);
    struct VFile *rom=VFileOpen(argv[1],O_RDONLY);
    if(!rom||!c->loadROM(c,rom))return 4;
    FILE *vectors=fopen(argv[2],"r");
    if(!vectors)return 5;
    unsigned key,flags,work;
    char line[80];
    while(fgets(line,sizeof line,vectors)){
        if(sscanf(line,"%x %u %u",&key,&flags,&work)!=3||flags>15||(work!=2&&work!=10))return 8;
        uint32_t cpsr=0xdf|((key&1)<<5)|(flags<<28),pc=key&~1u,r4=0;
        c->reset(c);
        c->busWrite16(c,0x04000204,wait);
        c->busWrite16(c,timer,0x4000);
        c->busWrite16(c,timer+2,0x80);
        if(!c->writeRegister(c,"cpsr",&cpsr)||!c->writeRegister(c,"pc",&pc)||
           !c->writeRegister(c,"r0",&out)||!c->writeRegister(c,"r1",&timer)||
           !c->writeRegister(c,"r3",&mark)||!c->writeRegister(c,"r4",&r4))return 6;
        unsigned n=0;int bc=-1, later=-1;
        while(c->busRead16(c,out+4)!=mark&&n<61){
            const int32_t start=mTimingCurrentTime(c->timing);
            c->step(c);
            if(n==8+work)bc=mTimingCurrentTime(c->timing)-start;
            if(n==10+work)later=mTimingCurrentTime(c->timing)-start;
            ++n;
        }
        if(n==61||bc<0||!c->readRegister(c,"r4",&r4))return 7;
        printf("%u %u %u %d %d\n",c->busRead16(c,out),c->busRead16(c,out+2),r4,bc,later);
    }
    fclose(vectors);c->unloadROM(c);c->deinit(c);return 0;
}
