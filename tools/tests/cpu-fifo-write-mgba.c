/* Pinned mGBA observes queued CPU stores after the guest completion marker.
 * No DMA, timer consumption, PCM timing or full/ring-overflow assertion. */
#include <mgba/flags.h>
#include <mgba/core/core.h>
#include <mgba/core/log.h>
#include <mgba/gba/core.h>
#include <mgba/internal/gba/gba.h>
#include <mgba-util/vfs.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <fcntl.h>

static void quiet(struct mLogger *l,int c,enum mLogLevel v,const char *f,va_list a) {
    (void)l;(void)c;(void)v;(void)f;(void)a;
}
int main(int argc,char **argv) {
    if(argc<3)return 2;
    struct mLogger logger={.log=quiet};
    mLogSetDefaultLogger(&logger);
    struct mCore *c=GBACoreCreate();
    if(!c||!c->init(c))return 3;
    mCoreInitConfig(c,NULL);
    struct VFile *f=VFileOpen(argv[1],O_RDONLY);
    if(!f||!c->loadROM(c,f))return 4;
    for(int row=2;row<argc;row++){
        c->reset(c);
        uint32_t entry=(uint32_t)strtoul(argv[row],NULL,16),psr=(entry&1)?0xff:0xdf;
        entry&=~1;
        if(!c->writeRegister(c,"cpsr",&psr)||!c->writeRegister(c,"pc",&entry))return 5;
        unsigned steps=0;
        while(c->busRead32(c,0x02000940)!=0x49bfd17c && steps++<768)c->step(c);
        if(c->busRead32(c,0x02000940)!=0x49bfd17c)return 6;
        const struct GBA *g=c->board;
        const struct GBAAudioFIFO *fifo[]={&g->audio.chA,&g->audio.chB};
        for(unsigned ch=0;ch<2;ch++){
            const struct GBAAudioFIFO *q=fifo[ch];
            if(q->fifoRead!=0||q->internalRemaining!=0||q->fifoWrite<0||q->fifoWrite>=8)return 7;
            printf("%08x ",q->fifoWrite);
            for(int i=0;i<q->fifoWrite;i++)printf("%08x ",q->fifo[i]);
            printf("%04x %04x ",g->memory.io[(0xa0+ch*4)>>1],g->memory.io[(0xa2+ch*4)>>1]);
        }
        printf("%04x\n",c->busRead16(c,0x04000082));
    }
    c->unloadROM(c);
    c->deinit(c);
    return 0;
}
