// Stock mGBA architectural probes: independent timers slow -> fast with residual time.
#include <mgba/flags.h>
#include <mgba/core/core.h>
#include <mgba/core/timing.h>
#include <mgba/gba/core.h>
#include <mgba-util/vfs.h>
#include <stdint.h>
#include <stdio.h>
#include <fcntl.h>
static int op(struct mCore *c, uint32_t key, uint32_t value, uint32_t addr, uint32_t *out) {
    uint32_t cpsr=0xdf|((key&1)<<5), pc=key&~1u;
    if(!c->writeRegister(c,"cpsr",&cpsr)||!c->writeRegister(c,"pc",&pc)||
       !c->writeRegister(c,"r0",&value)||!c->writeRegister(c,"r1",&addr))return 0;
    c->step(c);
    return c->readRegister(c,"r0",out);
}
int main(int argc,char **argv){
    if(argc!=3)return 2;
    struct mCore *c=GBACoreCreate();
    if(!c||!c->init(c))return 3;
    mCoreInitConfig(c,NULL);
    struct VFile *rom=VFileOpen(argv[1],O_RDONLY);
    if(!rom||!c->loadROM(c,rom))return 4;
    FILE *f=fopen(argv[2],"r");
    if(!f)return 5;
    char row[180];
    while(fgets(row,sizeof row,f)){
        unsigned store,read,elapsed,rate,channel=0;
        int fields=sscanf(row,"%x %x %u %u %u",&store,&read,&elapsed,&rate,&channel);
        if(fields<4||channel>3)return 9;
        c->reset(c);
        uint32_t scratch=0, before,after;
        const uint32_t timer=0x04000100+4*channel;
        if(!op(c,store,0x4000,timer,&scratch)||!op(c,store,0x80|rate,timer+2,&scratch))return 6;
        mTimingTick(c->timing,elapsed);
        if(!op(c,read,0,timer,&before))return 7;
        uint32_t start=mTimingCurrentTime(c->timing);
        if(!op(c,store,0x80,timer+2,&scratch)||!op(c,read,0,timer,&after))return 8;
        uint32_t stop=mTimingCurrentTime(c->timing);
        printf("%u %u %u\n",before,after,stop-start);
    }
    if(!feof(f))return 9;
    fclose(f);c->unloadROM(c);c->deinit(c);return 0;
}
