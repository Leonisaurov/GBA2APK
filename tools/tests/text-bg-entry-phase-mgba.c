/* Stock mGBA runner for an original synthetic VRAM-store-only cartridge. */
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
    const int colors[]={0x6208,0x2010,0x4108,0x812,0x5042};
    for(unsigned i=0;i<sizeof(colors)/sizeof(colors[0]);i++)if(colors[i]==px)return 'a'+(int)i;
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
    unsigned thumb,blank,cut,size,depth,base,old,newV;
    while(fscanf(rows,"%u %u %u %u %u %u %u %u",&thumb,&blank,&cut,&size,&depth,&base,&old,&newV)==8){
        c->reset(c);
        /* At scroll 251, (5,5) enters the next 256px region on both axes.
         * A short axis wraps to zero; two long axes select screenblock 3. */
        uint32_t address=0x06004000+(size==3?0x1800:0x800),
                 status=0xa00000df|(thumb?32:0),pc=p+8*thumb;
        c->busWrite16(c,0x04000000,0x100);
        c->busWrite16(c,0x04000008,0x0800|(base<<2)|(depth<<7)|(size<<14));
        c->busWrite16(c,0x04000010,251);
        c->busWrite16(c,0x04000012,251);
        c->busWrite16(c,0x05000000,0x6208);
        c->busWrite16(c,0x05000002,0x2010); c->busWrite16(c,0x05000004,0x4108);
        c->busWrite16(c,0x05000020,0x7fff); c->busWrite16(c,0x05000022,0x2010);
        c->busWrite16(c,0x05000024,0x4108); c->busWrite16(c,0x05000040,0x7fff);
        c->busWrite16(c,0x05000042,0x812); c->busWrite16(c,0x05000044,0x5042);
        for(unsigned i=0;i<(size==3?4096:2048);i++)c->busWrite16(c,0x06004000+i*2,0);
        /* reset() retains VRAM: the second half of 8bpp tile 0 can
         * otherwise inherit the preceding case's 4bpp tile 1. */
        for(unsigned i=0;i<32;i++)c->busWrite16(c,0x06000000+(base<<14)+i*2,0);
        for(unsigned y=0;y<8;y++)for(unsigned x=0;x<8;x+=(depth?2:4)){
            unsigned word=0;
            for(unsigned n=0;n<(depth?2:4);n++)
                word|=((x+n+2*y)%3)<<(n*(depth?8:4));
            c->busWrite16(c,0x06000000+(base<<14)+(depth?64:32)+y*(depth?8:4)+(depth?x:x/2),word);
        }
        c->busWrite16(c,address,old);
        if(!row(c,0,0)||!row(c,cut,blank))return 6;
        if(!c->writeRegister(c,"cpsr",&status)||!c->writeRegister(c,"r0",&address)||
           !c->writeRegister(c,"r1",&newV)||!c->writeRegister(c,"pc",&pc))return 7;
        c->step(c);
        if(c->busRead16(c,address)!=newV||!row(c,160,0))return 8;
        for(unsigned i=0;i<240*160;i++)putchar(code(packed(pixels[i])));
        putchar('\n');
    }
    fclose(rows);
    c->unloadROM(c);
    c->deinit(c);
    return 0;
}
