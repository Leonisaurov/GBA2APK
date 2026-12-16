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
        const unsigned wrap=kind&1,front=kind>>1;
        c->busWrite16(c,0x05000000,0x6208);
        c->busWrite16(c,0x05000002,0x001f);
        c->busWrite16(c,0x05000006,0x03e0);
        c->busWrite16(c,0x05000008,0x7c00);
        c->busWrite16(c,0x0400000c,0x0c08|(wrap<<13)|front);
        c->busWrite16(c,0x0400000e,0x2d8c|(front^1));
        for(unsigned bg=0x20;bg<=0x30;bg+=0x10){
            c->busWrite16(c,0x04000000+bg,0x0100);
            c->busWrite16(c,0x04000006+bg,0);
            c->busWrite32(c,0x04000008+bg,bg==0x20?0x0ffff800u:0);
        }
        for(unsigned n=0;n<64;n+=2){
            c->busWrite16(c,0x06008000+n,0x0301);
            c->busWrite16(c,0x0600c000+n,0x0404);
        }
        for(unsigned n=0;n<2048;n+=2){
            c->busWrite16(c,0x06006000+n,0);
            c->busWrite16(c,0x06006800+n,0);
        }
        unsigned bits=0xc00;
        if(kind>=4){
            const unsigned selected=kind&1, bg=0x20+16*selected;
            const unsigned chr=selected?0xc000:0x8000, cfg=0xc+2*selected;
            for(unsigned i=1;i<=8;i++)c->busWrite16(c,0x05000000+i*2,i*0x421);
            c->busWrite16(c,0x04000000+cfg,selected?0x2d8c:0x2c88);
            c->busWrite16(c,0x04000006+bg,kind>=6?0x300:0x100);
            c->busWrite32(c,0x04000008+bg,0);
            for(unsigned n=0;n<64;n+=2)c->busWrite16(c,0x06000000+chr+n,(1+n/8)*0x0101);
            bits=0x400<<selected;
        }
        c->busWrite16(c,address,bits|old);
        newV=bits|newV;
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
