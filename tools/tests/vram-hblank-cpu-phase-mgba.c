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
    unsigned thumb,blank,cut,kind,old,newV,restore;
    while(fscanf(rows,"%u %u %u %u %u %u %u",&thumb,&blank,&cut,&kind,&old,&newV,&restore)==7){
        c->reset(c);
        unsigned depth=kind&1,cat=kind>>1,bytes=depth?8:4;
        uint32_t address=cat==0?0x06000000+bytes:cat==1?0x06004146:0x06010400+bytes;
        if(cat>=3&&cat<6)address=0x06000000+(depth?0xA000:0)+(cat==4?24:48);
        if(cat>=6)address=0x06000000+(cat==6?2:0x4002);
        uint32_t status=0xa00000df|(thumb?32:0),pc=p+8*thumb;
        c->busWrite16(c,0x04000000,cat>=6?(0x400|(1+depth)):cat>=3?(0x400|cat|(depth<<4)):cat==2?0x1060:0x100);
        if(cat>=6)c->busWrite16(c,0x0400000c,0x4800);
        c->busWrite16(c,0x04000020,0x100); c->busWrite16(c,0x04000026,0);
        c->busWrite16(c,0x04000008,0x0800|(depth<<7));
        c->busWrite16(c,0x05000000,0x6208);
        c->busWrite16(c,0x05000002,0x2010);c->busWrite16(c,0x05000004,0x4108);
        c->busWrite16(c,0x05000202,0x2010);c->busWrite16(c,0x05000204,0x4108);
        for(unsigned i=0;i<1024;i++)c->busWrite16(c,0x06004000+2*i,0);
        for(unsigned i=0;i<bytes*4;i++){
            const unsigned pix=depth?0x0101:0x1111;
            c->busWrite16(c,0x06000000+2*i,pix);
            c->busWrite16(c,0x06000000+8*bytes+2*i,pix*2);
            c->busWrite16(c,0x06010400+2*i,pix);
        }
        for(unsigned i=0;i<128;i++)c->busWrite16(c,0x07000000+i*8,0x0200);
        c->busWrite16(c,0x07000000,40|(depth<<13));
        c->busWrite16(c,0x07000002,88);c->busWrite16(c,0x07000004,32);
        if(cat>=3&&cat<6) {
            const unsigned page=depth?0xA000:0;
            const unsigned rowBytes=cat==3?480:cat==4?240:320;
            for(unsigned x=0;x<rowBytes;x+=2)
                c->busWrite16(c,0x06000000+page+x,cat==4?0x0101:0x2010);
        }
        if(cat>=6)for(unsigned i=0;i<32;i++){
            c->busWrite16(c,0x06000000+2*i,0x0101);c->busWrite16(c,0x06000040+2*i,0x0202);
        }
        c->busWrite16(c,address,old);
        if(!row(c,160,0)||!row(c,0,0)||!row(c,cut,blank))return 6;
        if(!c->writeRegister(c,"cpsr",&status)||!c->writeRegister(c,"r0",&address)||
           !c->writeRegister(c,"r1",&newV)||!c->writeRegister(c,"pc",&pc))return 7;
        c->step(c);
        if(restore<160){
            pc=p+8*(thumb^1);status^=32;
            if(!row(c,restore,blank))return 9;
            if(!c->writeRegister(c,"cpsr",&status)||!c->writeRegister(c,"r0",&address)||
               !c->writeRegister(c,"r1",&old)||!c->writeRegister(c,"pc",&pc))return 10;
            c->step(c);
        }
        if(!row(c,160,0))return 8;
        for(unsigned i=0;i<240*160;i++)emit(packed(pixels[i]));
        putchar('\n');
    }
    fclose(rows);
    c->unloadROM(c);
    c->deinit(c);
    return 0;
}
