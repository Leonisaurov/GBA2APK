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
    unsigned thumb,blank,cut,kind,old,newV;
    while(fscanf(rows,"%u %u %u %u %u %u",&thumb,&blank,&cut,&kind,&old,&newV)==6){
        c->reset(c);
        uint32_t address=0x04000000,status=0xa00000df|(thumb?32:0),pc=p+8*thumb;
        const unsigned deep=kind&1,page=kind>>1, bmp=page?0x0600a000:0x06000000;
        c->busWrite16(c,0x05000000,0x6208);
        c->busWrite16(c,0x05000006,0x03e0);
        // Text uses charblock 2 and map block 15. The bitmap fixture only
        // samples one fixed row (64), disjoint from these addresses.
        c->busWrite16(c,0x0400000c,0x0f08|(deep<<7));
        c->busWrite16(c,0x04000020,0x0100);
        c->busWrite16(c,0x04000026,0);
        c->busWrite32(c,0x0400002c,64<<8);
        for(unsigned x=0;x<160;x++)c->busWrite16(c,bmp+2*(160*64+x),0x001f);
        for(unsigned n=0;n<(deep?64:32);n+=2)
            c->busWrite16(c,0x06008000+n,deep?0x0303:0x3333);
        for(unsigned n=0;n<1024;n++)c->busWrite16(c,0x06007800+n*2,0);
        c->busWrite16(c,address,0x0400|(page<<4)|old);
        newV=0x0400|(page<<4)|newV;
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
