/* Stock mGBA runner for an original synthetic WINOUT-store cartridge. */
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
    unsigned thumb,blank,cut,kind,targets,old,newV;
    while(fscanf(rows,"%u %u %u %u %u %u %u",&thumb,&blank,&cut,&kind,&targets,&old,&newV)==7){
        c->reset(c);
        uint32_t address=0x0400004a,status=0xa00000df|(thumb?32:0),pc=p+8*thumb;
        c->busWrite16(c,0x05000000,0x6208);
        c->busWrite16(c,0x05000002,0x2010);c->busWrite16(c,0x05000004,0x4108);
        c->busWrite16(c,0x05000202,0x5bc4); // color of ordinary OBJ
        if(kind==0){
            c->busWrite16(c,0x04000000,0xF100);
            c->busWrite16(c,0x04000008,0x0800);
            for(unsigned i=0;i<16;i++)c->busWrite16(c,0x06000000+2*i,0x2121);
            for(unsigned i=0;i<1024;i++)c->busWrite16(c,0x06004000+2*i,0);
        }else{
            c->busWrite16(c,0x04000000,0xF404);
            c->busWrite16(c,0x04000020,0x0100);c->busWrite16(c,0x04000026,0x0100);
            for(unsigned i=0;i<19200;i++)
                c->busWrite16(c,0x06000000+2*i,(i%4==0)?0x0200:0x0201);
        }
        c->busWrite16(c,0x04000040,0x686a); // WIN0 X=[104,106)
        c->busWrite16(c,0x04000044,0x2848); // WIN0 Y=[40,72)
        c->busWrite16(c,0x04000042,0x6970); // WIN1 X=[105,112)
        c->busWrite16(c,0x04000046,0x2848);
        c->busWrite16(c,0x04000048,0x0030|(kind==0?0x0101:0x0404));
        c->busWrite16(c,0x04000050,(kind==0?0x0100:0x0400)|(targets?0x2000:0)); // BG second target, with optional backdrop
        c->busWrite16(c,0x04000052,0x0808);
        for(unsigned i=0;i<128;i++)c->busWrite16(c,0x07000000+i*8,0x0200);
        c->busWrite16(c,0x07000000,0x0828); // window OBJ at (88,40)
        c->busWrite16(c,0x07000002,0x8058); // 32x32
        c->busWrite16(c,0x07000004,512);
        for(unsigned i=0;i<16;i++)for(unsigned j=0;j<16;j++)
            c->busWrite16(c,0x06014000+(i/4*32+i%4)*32+j*2,0x0101);
        c->busWrite16(c,0x07000008,0x0428);c->busWrite16(c,0x0700000a,0x8064);
        c->busWrite16(c,0x0700000c,640); // semi-transparent OBJ at (100,40), above BG
        for(unsigned i=0;i<16;i++)for(unsigned j=0;j<16;j++)
            c->busWrite16(c,0x06015000+(i/4*32+i%4)*32+j*2,0x1111);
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
