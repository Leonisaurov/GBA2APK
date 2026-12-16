/* Stock mGBA runner for an original synthetic MMIO-store-only cartridge. */
#include <mgba/flags.h>
#include <mgba/core/core.h>
#include <mgba/core/log.h>
#include <mgba/gba/core.h>
#include <mgba-util/vfs.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <fcntl.h>
_Static_assert(sizeof(color_t)==4, "requires stock 32-bit renderer");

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
static int code(int px) {
    if(px==0x6208)return 'a';
    for(int bank=0;bank<4;bank++)for(int i=1;i<=3;i++)
        if(px==0x202+bank*0x403+i*0x401)return 'b'+bank*3+i-1;
    return '!';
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
    unsigned thumb,blank,cut,size,oldH,oldV,h,v;
    while(fscanf(rows,"%u %u %u %u %u %u %u %u",&thumb,&blank,&cut,&size,&oldH,&oldV,&h,&v)==8){
        c->reset(c);
        uint32_t address=0x04000010,newV=h|(v<<16),
                 status=0xa00000df|(thumb?32:0),pc=p+8*thumb;
        c->busWrite16(c,0x04000000,0x100);
        c->busWrite16(c,0x04000008,0x0800|(size<<14));
        c->busWrite16(c,0x04000010,oldH);
        c->busWrite16(c,0x04000012,oldV);
        c->busWrite16(c,0x05000000,0x6208);
        for(unsigned bank=0;bank<4;bank++)for(unsigned i=1;i<=3;i++)
            c->busWrite16(c,0x05000000+(bank*16+i)*2,0x202+bank*0x403+i*0x401);
        for(unsigned y=0;y<8;y++)for(unsigned x=0;x<8;x+=4){
            unsigned word=0;
            for(unsigned n=0;n<4;n++)word|=((x+n+2*y)&3)<<(n*4);
            c->busWrite16(c,0x06000020+y*4+x/2,word);
        }
        unsigned width=(size&1)?64:32,height=(size&2)?64:32;
        for(unsigned y=0;y<height;y++)for(unsigned x=0;x<width;x++){
            unsigned block=x/32+(y/32)*(width/32);
            unsigned entry=1|((x/32+2*(y/32))<<12)|(((x+3*y)&1)?1024:0)|(((x/2+y/2)&1)?2048:0);
            c->busWrite16(c,0x06004000+block*2048+((y%32)*32+x%32)*2,entry);
        }
        if(!row(c,0,0)||!row(c,cut,blank))return 6;
        if(!c->writeRegister(c,"cpsr",&status)||!c->writeRegister(c,"r0",&address)||
           !c->writeRegister(c,"r1",&newV)||!c->writeRegister(c,"pc",&pc))return 7;
        c->step(c);
        if(!row(c,160,0))return 8;
        for(unsigned i=0;i<240*160;i++)putchar(code(packed(pixels[i])));
        putchar('\n');
    }
    fclose(rows);
    c->unloadROM(c);
    c->deinit(c);
    return 0;
}
