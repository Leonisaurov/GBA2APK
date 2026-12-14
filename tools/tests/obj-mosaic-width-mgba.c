/* Stock mGBA runner for an original synthetic mmio-store-only cartridge. */
#include <mgba/flags.h>
#include <mgba/core/core.h>
#include <mgba/core/log.h>
#include <mgba/gba/core.h>
#include <mgba-util/vfs.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <fcntl.h>
_Static_assert(sizeof(color_t)==4, "requires the stock 32-bit renderer build");

static void quiet(struct mLogger *l,int c,enum mLogLevel v,const char *f,va_list a) {
    (void)l;(void)c;(void)v;(void)f;(void)a;
}
static int row(struct mCore *c,unsigned y,unsigned blank) {
    for(unsigned i=0;i<300000;i++){
        if(c->busRead16(c,0x04000006)==y && !!(c->busRead16(c,0x04000004)&2)==blank)return 1;
        c->step(c);
    }
    return 0;
}
static int packed(color_t v) {
    return ((v>>3)&31)|(((v>>11)&31)<<5)|(((v>>19)&31)<<10);
}
static void emit(int px) {
    const char digits[]="0123456789abcdefghijklmnopqrstuv";
    for(unsigned shift=0;shift<=10;shift+=5)putchar(digits[(px>>shift)&31]);
}
static unsigned texel(unsigned u,unsigned v) {
    return (u+3*v)%5==0?0:1+(7*u+5*v)%13;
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
    color_t pixels[240*160];c->setVideoBuffer(c,pixels,240);
    const uint32_t p=(uint32_t)strtoul(argv[2],NULL,16);
    FILE *rows=fopen(argv[3],"r");
    if(!rows)return 5;
    unsigned thumb,blank,cut,kind,old,newV;
    while(fscanf(rows,"%u %u %u %u %u %u",&thumb,&blank,&cut,&kind,&old,&newV)==6){
        c->reset(c);
        uint32_t address=0x0400004c,status=0xa00000df|(thumb?32:0),pc=p+8*thumb;
        const unsigned deep=kind&1,x=kind==2?504:96;
        c->busWrite16(c,0x05000000,0x6208);
        for(unsigned i=1;i<=13;i++)c->busWrite16(c,0x05000200+i*2,i*0x421);
        for(unsigned i=0;i<128;i++)c->busWrite16(c,0x07000000+i*8,0x0200);
        c->busWrite16(c,0x07000000,42|(deep<<13)|(kind!=3?0x1000:0));
        c->busWrite16(c,0x07000002,x|(kind==1?0x1000:0)|(2<<14));
        c->busWrite16(c,0x07000004,0);
        for(unsigned v=0;v<32;v++)for(unsigned u=0;u<32;u+=2){
            unsigned tile=(v/8)*4+u/8,at=tile*(deep?64:32)+(v%8)*(deep?8:4);
            if(deep)c->busWrite16(c,0x06010000+at+u%8,texel(u,v)|(texel(u+1,v)<<8));
            else if(u%4==0)c->busWrite16(c,0x06010000+at+(u%8)/2,
                texel(u,v)|(texel(u+1,v)<<4)|(texel(u+2,v)<<8)|(texel(u+3,v)<<12));
        }
        c->busWrite16(c,0x04000000,0x1040);
        c->busWrite16(c,address,(old-1)<<8);
        newV=(newV-1)<<8;
        if(!row(c,160,0)||!row(c,0,0)||!row(c,cut,blank))return 6;
        if(!c->writeRegister(c,"cpsr",&status)||!c->writeRegister(c,"r0",&address)||
           !c->writeRegister(c,"r1",&newV)||!c->writeRegister(c,"pc",&pc))return 7;
        c->step(c);
        if(!row(c,160,0))return 8;
        for(unsigned i=0;i<240*160;i++)emit(packed(pixels[i]));
        putchar('\n');
    }
    fclose(rows);
    c->unloadROM(c);
    c->deinit(c);
    return 0;
}
