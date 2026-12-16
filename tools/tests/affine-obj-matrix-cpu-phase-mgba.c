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
    unsigned thumb,blank,cut,kind,index,newV;
    while(fscanf(rows,"%u %u %u %u %u %u",&thumb,&blank,&cut,&kind,&index,&newV)==6){
        c->reset(c);
        uint32_t address=0x07000086+8*index,status=0xa00000df|(thumb?32:0),pc=p+8*thumb;
        const int matrix[3][4]={{0,256,-256,0},{128,96,-64,192},{-256,0,0,128}};
        const int pos[3][2]={{-5,-8},{87,41},{220,140}};
        unsigned deep=kind&1,one=kind&2,variant=kind>>2;
        c->busWrite16(c,0x05000000,0x6208);
        for(unsigned i=1;i<=13;i++)c->busWrite16(c,0x05000200+2*i,i*0x421);
        for(unsigned i=0;i<128;i++)c->busWrite16(c,0x07000000+i*8,0x0200);
        c->busWrite16(c,0x07000000,(pos[variant][1]&255)|0x0300|(deep<<13));
        c->busWrite16(c,0x07000002,(pos[variant][0]&511)|0x4800); // 16x16, double bounds, matrix 4
        c->busWrite16(c,0x07000004,16);
        c->busWrite16(c,0x07000008,(pos[variant][1]&255)|0x0300|(deep<<13));
        c->busWrite16(c,0x0700000a,150|0x4a00); // matrix 5, same shape and tile
        c->busWrite16(c,0x0700000c,16);
        for(unsigned i=0;i<4;i++){
            c->busWrite16(c,0x07000086+8*i,matrix[variant][i]);
            c->busWrite16(c,0x070000a6+8*i,matrix[variant][i]);
        }
        for(unsigned y=0;y<16;y++)for(unsigned x=0;x<16;x+=deep?2:4){
            unsigned block=16+(x/8)*(1+deep)+(y/8)*(one?2*(1+deep):32);
            unsigned shift=deep?8:4,count=16/shift,packed=0;
            for(unsigned j=0;j<count;j++)packed|=(1+((x+j)*3+y*5)%13)<<(j*shift);
            c->busWrite16(c,0x06010000+block*32+(y%8)*(deep?8:4)+x%8/(deep?1:2),packed);
        }
        c->busWrite16(c,0x04000000,0x1000|(one?64:0));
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
