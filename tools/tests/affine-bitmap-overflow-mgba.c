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
    unsigned thumb,blank,cut,mode,variant,old,newV;
    while(fscanf(rows,"%u %u %u %u %u %u %u",&thumb,&blank,&cut,&mode,&variant,&old,&newV)==7){
        c->reset(c);
        const unsigned w=mode==2?128:mode==5?160:240,h=mode==2||mode==5?128:160;
        const unsigned page=variant==1&&mode>=4?0xa000:0;
        const int ox=variant==0?-12:(int)w-55,oy=variant==0?-30:(int)h-30;
        uint32_t address=0x0400000c,status=0xdf|(thumb<<5),pc=p+8*thumb;
        c->busWrite16(c,0x04000000,0x0400|mode|(page?16:0));
        c->busWrite16(c,0x04000020,256);c->busWrite16(c,0x04000022,0);
        c->busWrite16(c,0x04000024,0);c->busWrite16(c,0x04000026,256);
        c->busWrite32(c,0x04000028,((uint32_t)ox<<8)&0x0fffffff);
        c->busWrite32(c,0x0400002c,((uint32_t)oy<<8)&0x0fffffff);
        c->busWrite16(c,0x05000000,0x6208);c->busWrite16(c,0x05000002,0x0382);
        if(mode==2){
            for(unsigned i=0;i<128;i++)c->busWrite16(c,0x06008000+i*2,0x0101);
            for(unsigned i=0;i<32;i++)c->busWrite16(c,0x06000040+i*2,0x0101);
        }else if(mode==4){
            for(unsigned i=0;i<w*h/2;i++)c->busWrite16(c,0x06000000+page+i*2,0x0101);
        }else{
            for(unsigned i=0;i<w*h;i++)c->busWrite16(c,0x06000000+page+i*2,0x0382);
        }
        c->busWrite16(c,address,old);
        if(!row(c,160,0)||!row(c,0,0)||!row(c,cut,blank))return 6;
        if(!c->writeRegister(c,"cpsr",&status)||!c->writeRegister(c,"r0",&address)||
           !c->writeRegister(c,"r1",&newV)||!c->writeRegister(c,"pc",&pc))return 7;
        c->step(c);
        if(!row(c,160,0))return 8;
        if((c->busRead16(c,address)&0x2000)!=(newV&0x2000))return 9;
        for(unsigned i=0;i<240*160;i++)emit(packed(pixels[i]));
        putchar('\n');
    }
    fclose(rows);
    c->unloadROM(c);
    c->deinit(c);
    return 0;
}
