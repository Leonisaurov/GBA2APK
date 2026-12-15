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
    unsigned thumb,blank,cut,width,count,old,newV,partial,affine,ghostX,ghostY;
    while(fscanf(rows,"%u %u %u %u %u %u %u %u %u %u %u",&thumb,&blank,&cut,&width,&count,&old,&newV,&partial,&affine,&ghostX,&ghostY)==11){
        c->reset(c);
        uint32_t address=0x04000000,status=0xa00000df|(thumb?32:0),pc=p+8*thumb;
        c->busWrite16(c,address,old);
        c->busWrite16(c,0x05000000,0x6208);
        c->busWrite16(c,0x05000202,0x2010);c->busWrite16(c,0x05000204,0x4108);
        for(unsigned i=0;i<128;i++)c->busWrite16(c,0x07000000+i*8,0x0200);
        // Transparent OBJs at the selected coordinate cannot obscure the distinct sentinel.
        const unsigned attr=affine==1?0x100:affine==2?0x300:0;
        if(affine){
            c->busWrite16(c,0x07000006,0x0100);c->busWrite16(c,0x0700000e,0);
            c->busWrite16(c,0x07000016,0);c->busWrite16(c,0x0700001e,0x0100);
        }
        for(unsigned i=0;i<count;i++){
            c->busWrite16(c,0x07000000+i*8,ghostY|attr);
            c->busWrite16(c,0x07000002+i*8,(width==64?0xc000:0x8000)|ghostX);
            c->busWrite16(c,0x07000004+i*8,0);
        }
        uint32_t end=0x07000000+count*8;
        const unsigned size=partial?(width==64?0xc000:0x8000):0;
        c->busWrite16(c,end,ghostY==40?40:0);c->busWrite16(c,end+2,size|88);c->busWrite16(c,end+4,128);
        for(unsigned i=0;i<64*32/2;i++)c->busWrite16(c,0x06010000+i*2,0);
        for(unsigned i=0;i<64*32/2;i++)c->busWrite16(c,0x06011000+i*2,0);
        for(unsigned i=0;i<(partial?(width/8)*16:16);i++)c->busWrite16(c,0x06011000+i*2,0x1111);
        if(partial){
            c->busWrite16(c,end+8,40);c->busWrite16(c,end+10,176);c->busWrite16(c,end+12,224);
            for(unsigned i=0;i<16;i++)c->busWrite16(c,0x06011c00+i*2,0x2222);
        }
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
