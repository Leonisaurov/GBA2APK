/* Native scheduler comparison: don't feed the Java guess back into this run. */
#include <mgba/flags.h>
#include <mgba/core/core.h>
#include <mgba/core/log.h>
#include <mgba/core/timing.h>
#include <mgba/gba/core.h>
#include <mgba-util/vfs.h>
#include <stdio.h>
#include <stdlib.h>
#include <fcntl.h>
static void quiet(struct mLogger *l,int c,enum mLogLevel v,const char *f,va_list a) {
    (void)l;(void)c;(void)v;(void)f;(void)a;
}
int main(int argc,char **argv) {
    if(argc!=3&&argc!=5)return 2;
    const int timed=argc==5;
    const unsigned wait=timed?strtoul(argv[3],NULL,0):0;
    const uint32_t dest=timed?strtoul(argv[4],NULL,0):0x02000000;
    if(wait>0x7fff||(dest!=0x02000000&&dest!=0x03000000))return 2;
    struct mLogger logger={.log=quiet};
    mLogSetDefaultLogger(&logger);
    struct mCore *c=GBACoreCreate();
    if(!c||!c->init(c))return 3;
    mCoreInitConfig(c,NULL);
    struct VFile *rom=VFileOpen(argv[1],O_RDONLY);
    if(!rom||!c->loadROM(c,rom))return 4;
    FILE *vectors=fopen(argv[2],"r");
    if(!vectors)return 5;
    unsigned key,work,split;
    char vector[80];
    while(fgets(vector,sizeof vector,vectors)){
        if(sscanf(vector,"%x %u %u",&key,&work,&split)!=3||
                (work!=2&&work!=6&&work!=10)||split>1)return 8;
        c->reset(c);
        uint32_t cpsr=0xdf|((key&1)<<5),pc=key&~1u,out=dest,timer=0x04000100,marker=0x1234,lr=0x12345678;
        c->busWrite16(c,0x04000204,wait);
        c->busWrite16(c,timer,0x4000);c->busWrite16(c,timer+2,0x80);
        if(!c->writeRegister(c,"cpsr",&cpsr)||!c->writeRegister(c,"pc",&pc)||
           !c->writeRegister(c,"r0",&out)||!c->writeRegister(c,"r1",&timer)||
           !c->writeRegister(c,"r3",&marker)||!c->writeRegister(c,"lr",&lr))return 6;
        unsigned n=0;
        int cycles[3]={0},branch[2]={0};
        const unsigned firstBranch=8+work,secondBranch=firstBranch+3+work;
        while(c->busRead16(c,out+6)!=marker&&n<256){
            const int32_t start=mTimingCurrentTime(c->timing);
            c->step(c);
            // Six warmup MOVs are followed by LDRH, STRH, then a MOV.
            if(timed&&n>=6&&n<=8)cycles[n-6]=mTimingCurrentTime(c->timing)-start;
            if(timed&&split&&(n==firstBranch||n==secondBranch))
                branch[n==secondBranch]=mTimingCurrentTime(c->timing)-start;
            ++n;
        }
        if(n>=256)return 7;
        printf("%u %u %u",c->busRead16(c,out),c->busRead16(c,out+2),c->busRead16(c,out+4));
        if(timed)printf(" %d %d %d %d %d",cycles[0],cycles[1],cycles[2],branch[0],branch[1]);
        if(!c->readRegister(c,"lr",&lr))return 9;
        printf(" %u\n",lr);
    }
    fclose(vectors);c->unloadROM(c);c->deinit(c);
    return 0;
}
