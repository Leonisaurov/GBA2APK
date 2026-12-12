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
// Consume the next eligible edge (never the current H/VBlank).
static int next(struct mCore *c,unsigned timing,uint32_t reg,uint32_t irq,int active) {
    unsigned flag=timing==1?1:2;
    int prev=!!(c->busRead16(c,0x04000004)&flag),edge=0;
    for(unsigned i=0;i<150000;i++){
        c->step(c);
        int v=!!(c->busRead16(c,0x04000004)&flag);
        unsigned row=c->busRead16(c,0x04000006);
        if(!prev&&v&&(timing==3?row>=2&&row<162:timing==1?row==160:row<160))edge=1;
        if(edge){
            if(active&&(c->busRead16(c,0x04000202)&irq)!=0)return 1;
            if(!active&&!v)return (c->busRead16(c,0x04000202)&irq)==0&&
                (c->busRead16(c,reg+10)&0x8000)==0;
        }
        prev=v;
    }
    return 0;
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
    const uint32_t p=(uint32_t)strtoul(argv[2],NULL,16);
    FILE *rows=fopen(argv[3],"r");
    if(!rows)return 5;
    unsigned t,ch,w,mode,timing,change;
    uint32_t start,base,phys[4],newDst;
    while(fscanf(rows,"%u %u %u %u %u %u %x %x %x",&t,&ch,&w,&mode,&timing,&change,&start,&base,&newDst)==9){
        c->reset(c);
        for(unsigned wait=0;c->busRead16(c,0x04000006)!=0;wait++){
            if(wait==150000)return 14;
            c->step(c);
        }
        uint32_t reg=0x040000b0+ch*12,irq=1u<<(ch+8),site=p+8*t;
        for(unsigned i=0;i<4;i++)if(fscanf(rows,"%x",&phys[i])!=1)return 6;
        c->busWrite16(c,0x04000000,0x80|mode);
        for(unsigned i=0;i<16;i++){
            put(c,w,base+w*i,0x53110007u+i*0x12bc1u);
            put(c,w,base+0x100+w*i,0xb61993c5u+i*0x1191u);
        }
        for(unsigned i=0;i<4;i++){
            put(c,w,phys[i],0x83445181u+i*0x3311u);
            put(c,w,newDst+w*i,0x76334312u+i*0x1122u);
        }
        uint32_t ctl=0xc200|(change==2?0x40:0x60)|(timing<<12)|(w==4?0x400:0);
        if(!store(c,site,t,reg,base)||!store(c,site,t,reg+4,start)||
           !store(c,site,t,reg+8,4|(ctl<<16)))return 7;
        for(unsigned phase=0;phase<4;phase++){
            if((change==1||change==2)&&phase==1&&!store(c,site,t,reg+4,newDst))return 11;
            if(change==3&&phase==1&&!store(c,site,t,reg,base+0x100))return 12;
            if(change==4&&(phase==1||phase==2)){
                unsigned count=phase==1?2:3;
                if(!store(c,p+16+8*t,t,reg+8,count|(ch==3?0:0xc000)))return 13;
            }
            int canceled=!change&&phase==2;
            if(canceled&&!store(c,site,t,reg+8,4|((ctl&0x7fff)<<16)))return 8;
            if(!change&&phase==3&&(!store(c,site,t,reg,base+8*w)||!store(c,site,t,reg+4,newDst)||
               !store(c,site,t,reg+8,4|(ctl<<16))))return 9;
            uint16_t expected=canceled?ctl&0x7fff:ctl;
            if(c->busRead16(c,reg+10)!=expected||(c->busRead16(c,0x04000202)&irq)||c->busRead16(c,reg+8)||
               !next(c,timing,reg,irq,!canceled)){
                fprintf(stderr,"native phase %u, timing %u, mode %u, ch %u\n",phase,timing,mode,ch);return 10;
            }
            for(unsigned i=0;i<4;i++)printf("%08x ",get(c,w,phys[i]));
            for(unsigned i=0;i<4;i++)printf("%08x ",get(c,w,newDst+w*i));
            printf("%04x %04x\n",c->busRead16(c,reg+10),c->busRead16(c,0x04000202)&irq);
            c->busWrite16(c,0x04000202,irq);
        }
    }
    fclose(rows);
    c->unloadROM(c);
    c->deinit(c);
    return 0;
}
