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
    unsigned thumb,blank,cut,mode,bg,size,bank,selected;
    while(fscanf(rows,"%u %u %u %u %u %u %u %u",&thumb,&blank,&cut,&mode,&bg,&size,&bank,&selected)==8){
        c->reset(c);
        uint32_t address=0x04000008+2*(selected?bg:5-bg),status=0xa00000df|(thumb?32:0),pc=p+8*thumb;
        uint32_t newV=(size<<14)|(bank<<8)|4,ref=0x04000020+(bg-2)*0x10;
        unsigned startY=(0x10000-(bank<<11))*8/(16<<size)-64;
        c->busWrite16(c,0x04000008+2*bg,(size<<14)|0x1004);
        c->busWrite16(c,ref,0x100);
        c->busWrite16(c,ref+6,0x100);
        c->busWrite32(c,ref+12,startY<<8);
        c->busWrite16(c,0x04000000,mode|(0x100<<bg));
        for(unsigned j=0;j<0x3000;j+=2)c->busWrite16(c,0x06000000+j,0x0b05);
        for(unsigned j=0x8000;j<(bank<<11);j+=2)c->busWrite16(c,0x06000000+j,0x0802);
        for(unsigned j=bank<<11;j<0x10000;j+=2)c->busWrite16(c,0x06000000+j,0x0903);
        for(unsigned j=0x10000;j<0x15000;j+=2)c->busWrite16(c,0x06000000+j,0x0a04);
        const unsigned colors[]={0,0,0x1084,0x2108,0x318c,0x4210,0,0,0x5294,0x6318,0x739c,0x7fff};
        for(unsigned n=0;n<sizeof(colors)/sizeof(*colors);n++)if(colors[n]){
            c->busWrite16(c,0x05000000+2*n,colors[n]);
            for(unsigned j=0;j<64;j+=2)c->busWrite16(c,0x06004000+64*n+j,n*257);
        }
        if(!row(c,0,0)||!row(c,cut,blank))return 6;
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
