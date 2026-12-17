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
        uint32_t address=0x07000000,status=0xa00000df|(thumb?32:0),pc=p+8*thumb;
        unsigned deep=kind&1,mode=kind&4,base=mode?512:0;
        c->busWrite16(c,0x04000000,0x1060|mode);
        c->busWrite16(c,0x05000000,0x6208);
        for(unsigned color=1;color<=15;color++)c->busWrite16(c,0x05000200+2*color,0x0421*color);
        for(unsigned i=0;i<128;i++)c->busWrite16(c,0x07000000+i*8,0x0200);
        c->busWrite16(c,address,old|0x8000|(deep<<13));c->busWrite16(c,address+2,32);c->busWrite16(c,0x07000004,base);
        c->busWrite16(c,0x07000008,40|0x8000|(deep<<13));c->busWrite16(c,0x0700000a,104);
        c->busWrite16(c,0x0700000c,base);
        unsigned rowBytes=deep?8:4,tileBytes=rowBytes*8;
        for(unsigned t=0;t<2;t++)for(unsigned y=0;y<8;y++)for(unsigned b=0;b<rowBytes;b+=2){
            unsigned x=(deep?b:2*b),value=0;
            for(unsigned k=0;k<(deep?2:4);k++)value|=((3*(x+k)+5*(y+8*t))%16)<<(k*(deep?8:4));
            c->busWrite16(c,0x06010000+base*32+t*tileBytes+y*rowBytes+b,value);
        }
        newV|=0x8000|(deep<<13);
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
