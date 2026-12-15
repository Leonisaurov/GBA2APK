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
    unsigned thumb,cut,ch,word,obj,reverse;
    while(fscanf(rows,"%u %u %u %u %u %u",&thumb,&cut,&ch,&word,&obj,&reverse)==6){
        c->reset(c);
        uint32_t dma=0x040000b0+12*ch,address=dma+10,status=0xdf|(thumb<<5),pc=p+8*thumb;
        uint32_t pal=0x05000004+0x200*obj,source=0x02000700,newV=0xa000|(word<<10);
        unsigned bg0=0x121e,bg1=0x220d,ob0=0x11ef,ob1=0x445a,next0=0x16be,next1=0x62f3;
        c->busWrite16(c,0x04000000,0x1160);c->busWrite16(c,0x04000008,0x1000);
        c->busWrite16(c,0x05000000,0x6208);
        if(reverse){
            unsigned a=obj?ob0:bg0,b=obj?ob1:bg1;
            if(obj){ob0=next0;if(word)ob1=next1;}
            else{bg0=next0;if(word)bg1=next1;}
            next0=a;next1=b;
        }
        c->busWrite16(c,0x05000004,bg0);c->busWrite16(c,0x05000006,bg1);
        c->busWrite16(c,0x05000204,ob0);c->busWrite16(c,0x05000206,ob1);
        for(unsigned i=0;i<1024;i++)c->busWrite16(c,0x06008000+i*2,0);
        for(unsigned i=0;i<16;i++){
            c->busWrite16(c,0x06000000+i*2,0x0032);
            c->busWrite16(c,0x06010000+i*2,0x0032);
        }
        for(unsigned i=0;i<128;i++)c->busWrite16(c,0x07000000+i*8,0x0200);
        c->busWrite16(c,0x07000000,40);c->busWrite16(c,0x07000002,83);
        c->busWrite16(c,0x07000004,0);
        c->busWrite32(c,source,next0|(next1<<16));
        c->busWrite32(c,dma,source);c->busWrite32(c,dma+4,pal);c->busWrite16(c,dma+8,1);
        if(!row(c,160,0)||!row(c,0,0)||!row(c,cut,0))return 6;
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
