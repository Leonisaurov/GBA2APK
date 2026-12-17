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
        uint32_t address=0x04000050,status=0xdf|(thumb<<5),pc=p+8*thumb;
        c->busWrite16(c,0x04000000,0x1c62);
        c->busWrite16(c,0x0400000c,0x3001);c->busWrite16(c,0x0400000e,0x3106);
        c->busWrite16(c,0x04000020,256);c->busWrite16(c,0x04000026,256);
        c->busWrite16(c,0x04000030,256);c->busWrite16(c,0x04000036,256);
        c->busWrite16(c,0x05000000,0x6208);c->busWrite16(c,0x05000002,0x0382);
        c->busWrite16(c,0x05000004,pattern==0?0x7a10:0x0382);c->busWrite16(c,0x05000202,0x50d8);
        c->busWrite16(c,0x04000052,0x0808);
        for(unsigned y=0;y<8;y++)for(unsigned x=0;x<8;x+=2){
            c->busWrite16(c,0x06000000+y*8+x,pattern==0?0x0100:0x0001);
            c->busWrite16(c,0x06004000+y*8+x,(y&1)==0?0x0202:0);
        }
        for(unsigned i=0;i<0x800;i+=2)c->busWrite16(c,0x06008000+i,0);
        for(unsigned i=0;i<128;i++)c->busWrite16(c,0x07000000+i*8,0x0200);
        c->busWrite16(c,0x07000000,0x400|40);c->busWrite16(c,0x07000002,0);
        c->busWrite16(c,0x07000004,0);
        c->busWrite16(c,0x07000008,0x400|40);c->busWrite16(c,0x0700000a,236);
        c->busWrite16(c,0x0700000c,0);
        for(unsigned i=0;i<16;i++)c->busWrite16(c,0x06010000+i*2,0x1111);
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
