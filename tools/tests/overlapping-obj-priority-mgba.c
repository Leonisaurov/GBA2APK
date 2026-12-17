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
    unsigned thumb,blank,cut,pattern,old,newV;
    while(fscanf(rows,"%u %u %u %u %u %u",&thumb,&blank,&cut,&pattern,&old,&newV)==6){
        c->reset(c);
        uint32_t address=0x07000004+8*(pattern?5:1),status=0xdf|(thumb<<5),pc=p+8*thumb;
        c->busWrite16(c,0x04000000,0x1060);
        c->busWrite16(c,0x05000000,0x6208);
        c->busWrite16(c,0x05000202,0x0382);
        c->busWrite16(c,0x05000204,0x7a10);
        for(unsigned i=0;i<128;i++)c->busWrite16(c,0x07000000+8*i,0x0200);
        for(unsigned obj=0;obj<2;obj++){
            const unsigned first=(obj==0),slot=(first==pattern)?5:1,tile=first?0:16;
            c->busWrite16(c,0x07000000+8*slot,40);
            c->busWrite16(c,0x07000002+8*slot,0x4000|80);
            c->busWrite16(c,0x07000004+8*slot,tile|(2<<10));
            for(unsigned t=0;t<4;t++)for(unsigned y=0;y<8;y++)for(unsigned x=0;x<2;x++)
                c->busWrite16(c,0x06010000+(tile+t)*32+y*4+x*2,first?0x1010:(y&1)?0:0x2222);
        }
        c->busWrite16(c,address,old);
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
