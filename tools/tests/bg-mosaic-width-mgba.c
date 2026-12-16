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
static unsigned indexAt(unsigned x) {
    return x%13==0?0:1+(x%7);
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
        unsigned mosaic=kind!=3?0x40:0;
        c->busWrite16(c,0x05000000,0x6208);
        for(unsigned i=1;i<=7;i++)c->busWrite16(c,0x05000000+i*2,i*0x421);
        unsigned mode=kind==0||kind==3?0:kind==1?2:4;
        if(mode==0){
            c->busWrite16(c,0x04000008,0x900|mosaic);
            c->busWrite16(c,0x04000010,3);
            for(unsigned t=0;t<13;t++)for(unsigned yy=0;yy<8;yy++)
            for(unsigned xx=0;xx<8;xx+=4){
                unsigned x=t*8+xx;
                c->busWrite16(c,0x06000000+t*32+yy*4+xx/2,
                    indexAt(x)|(indexAt(x+1)<<4)|(indexAt(x+2)<<8)|(indexAt(x+3)<<12));
            }
            for(unsigned i=0;i<1024;i++)c->busWrite16(c,0x06004800+2*i,i%32%13);
        }else{
            c->busWrite16(c,0x0400000c,(mode==2?0x900:0)|mosaic);
            c->busWrite16(c,0x04000020,256);
            c->busWrite16(c,0x04000026,0);
            c->busWrite32(c,0x04000028,3<<8);
            if(mode==2){
                for(unsigned t=0;t<13;t++)for(unsigned yy=0;yy<8;yy++)
                for(unsigned xx=0;xx<8;xx+=2){
                    unsigned x=t*8+xx;
                    c->busWrite16(c,0x06000000+t*64+yy*8+xx,indexAt(x)|(indexAt(x+1)<<8));
                }
                for(unsigned i=0;i<256;i+=2)c->busWrite16(c,0x06004800+i,i%16%13|(((i+1)%16%13)<<8));
            }else for(unsigned x=0;x<240;x+=2)c->busWrite16(c,0x06000000+x,indexAt(x)|(indexAt(x+1)<<8));
        }
        c->busWrite16(c,0x04000000,(mode==0?0x100:0x400)|mode);
        c->busWrite16(c,address,0x300|(old-1));
        newV=0x300|(newV-1);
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
