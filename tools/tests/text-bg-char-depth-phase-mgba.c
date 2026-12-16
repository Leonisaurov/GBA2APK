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
static void code(int px) {
    /* The Java witness emits one UTF-8 codepoint per palette ID. */
    unsigned ch=33+(px>=0x200&&px<=0x2ff?px-0x200:256);
    if(ch<128)putchar(ch);
    else {putchar(0xc0|(ch>>6));putchar(0x80|(ch&63));}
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
    unsigned thumb,blank,cut,old,next;
    while(fscanf(rows,"%u %u %u %u %u",&thumb,&blank,&cut,&old,&next)==5){
        c->reset(c);
        uint32_t address=0x04000008,newV=next,status=0xa00000df|(thumb?32:0),pc=p+8*thumb;
        c->busWrite16(c,0x04000000,0x100);c->busWrite16(c,address,old);
        for(unsigned i=0;i<256;i++)c->busWrite16(c,0x05000000+i*2,0x200+i);
        for(unsigned bank=0;bank<4;bank++)for(unsigned i=0;i<64;i+=2){
            unsigned b=(bank+1)<<4,lo=b|((i+i/8)%8),hi=b|((i+1+i/8)%8);
            c->busWrite16(c,0x06000000+bank*0x4000+i,lo|(hi<<8));
        }
        for(unsigned y=0;y<32;y++)for(unsigned x=0;x<32;x++){
            unsigned entry=((x+2*y)%4)<<12;
            if(x&1)entry|=1024;
            if(y&1)entry|=2048;
            c->busWrite16(c,0x0600f800+(y*32+x)*2,entry);
        }
        if(!row(c,0,0)||!row(c,cut,blank))return 6;
        if(!c->writeRegister(c,"cpsr",&status)||!c->writeRegister(c,"r0",&address)||
           !c->writeRegister(c,"r1",&newV)||!c->writeRegister(c,"pc",&pc))return 7;
        c->step(c);
        if(!row(c,160,0))return 8;
        for(unsigned i=0;i<240*160;i++)code(packed(pixels[i]));
        putchar('\n');
    }
    fclose(rows);
    c->unloadROM(c);
    c->deinit(c);
    return 0;
}
