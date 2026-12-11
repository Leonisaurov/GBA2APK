// Stock mGBA executes the same synthetic guest stores used by the Java probe.
#include <mgba/flags.h>
#include <mgba/core/core.h>
#include <mgba/core/log.h>
#include <mgba/gba/core.h>
#include <mgba-util/vfs.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <fcntl.h>

static void quiet(struct mLogger *l,int c,enum mLogLevel v,const char *f,va_list a) {
    (void)l;(void)c;(void)v;(void)f;(void)a;
}
static int store(struct mCore *c,uint32_t pc,unsigned t,uint32_t a,uint32_t v) {
    uint32_t status=0xa00000df|(t?32:0);
    if(!c->writeRegister(c,"cpsr",&status)||!c->writeRegister(c,"r0",&a)||
       !c->writeRegister(c,"r1",&v)||!c->writeRegister(c,"pc",&pc))return 0;
    c->step(c);
    return 1;
}
static void put(struct mCore *c,unsigned w,uint32_t a,uint32_t v) {
    if(w==4)c->busWrite32(c,a,v);else c->busWrite16(c,a,v);
}
static uint32_t get(struct mCore *c,unsigned w,uint32_t a) {
    return w==4?c->busRead32(c,a):c->busRead16(c,a);
}
int main(int argc,char **argv) {
    if(argc!=4)return 2;
    struct mLogger logger={.log=quiet};
    mLogSetDefaultLogger(&logger);
    struct mCore *c=GBACoreCreate();
    if(!c||!c->init(c))return 3;
    mCoreInitConfig(c,NULL);
    struct VFile *f=VFileOpen(argv[1],O_RDONLY);
    if(!f||!c->loadROM(c,f))return 4;
    c->reset(c);
    const uint32_t p=(uint32_t)strtoul(argv[2],NULL,16);
    FILE *rows=fopen(argv[3],"r");
    if(!rows)return 5;
    unsigned t,ch,w,mode,in,dec,timing;
    uint32_t start,base,values[8];
    while(fscanf(rows,"%u %u %u %u %u %u %u %x %x",&t,&ch,&w,&mode,&in,&dec,&timing,&start,&base)==9){
        if(timing)c->reset(c);
        uint32_t phys[4],reg=0x040000b0+ch*12;
        for(unsigned i=0;i<4;i++)if(fscanf(rows,"%x",&phys[i])!=1)return 6;
        c->busWrite16(c,0x04000000,0x80|mode);
        c->busWrite16(c,0x04000202,0x0f00);
        for(unsigned i=0;i<4;i++){
            put(c,w,phys[i],0x56a00010u+i*0x113d1u);
            put(c,w,base+w*i,0x97e00001u+i*0x217c7u);
        }
        const uint32_t edge=start+(dec?3*w:0),ctl=0xc000|(timing<<12)|(w==4?0x400:0)|(dec?(in?0x20:0x80):0),
            src=in?base:edge,dst=in?edge:base,site=p+8*t;
        if(!store(c,site,t,reg,src)||!store(c,site,t,reg+4,dst)||
           !store(c,site,t,reg+8,4|(ctl<<16)))return 7;
        if(timing) {
            if(!(c->busRead16(c,reg+10)&0x8000)||(c->busRead16(c,0x04000202)&(1<<(8+ch))))return 9;
            const uint32_t mask=w==4?0xffffffffu:0xffff;
            for(unsigned i=0;i<4;i++)if(get(c,w,phys[i])!=((0x56a00010u+i*0x113d1u)&mask)||
                get(c,w,base+w*i)!=((0x97e00001u+i*0x217c7u)&mask))return 10;
        }
        unsigned steps=0;
        while(c->busRead16(c,reg+10)&0x8000){if(++steps>(timing?160000:128))return 8;c->step(c);}
        if(timing) {
            const uint32_t stat=c->busRead16(c,0x04000004),row=c->busRead16(c,0x04000006);
            if(timing==1?(!(stat&1)||row!=160):(!(stat&2)||row>=160)){
                fprintf(stderr,"wrong native DMA trigger timing %u STAT=%x VCOUNT=%u\n",timing,stat,row);
                return 11;
            }
        }
        for(unsigned i=0;i<4;i++){
            values[i]=get(c,w,phys[i]);
            values[i+4]=get(c,w,base+w*i);
        }
        for(unsigned i=0;i<8;i++)printf("%08x ",values[i]);
        printf("%04x %04x\n",c->busRead16(c,reg+10),c->busRead16(c,0x04000202)&0x0f00);
    }
    fclose(rows);
    c->unloadROM(c);
    c->deinit(c);
    return 0;
}
