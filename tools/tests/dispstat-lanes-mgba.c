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
int main(int argc,char **argv) {
    if(argc!=4)return 2;
    struct mLogger logger={.log=quiet};
    mLogSetDefaultLogger(&logger);
    struct mCore *c=GBACoreCreate();
    if(!c||!c->init(c))return 3;
    mCoreInitConfig(c,NULL);
    struct VFile *f=VFileOpen(argv[1],O_RDONLY);
    if(!f||!c->loadROM(c,f))return 4;
    FILE *rows=fopen(argv[3],"r");
    if(!rows)return 5;
    unsigned thumb,phase,y,kind,poison;
    uint32_t base=(uint32_t)strtoul(argv[2],NULL,16);
    while(fscanf(rows,"%u %u %u %u %u",&thumb,&phase,&y,&kind,&poison)==5){
        c->reset(c);
        const uint32_t addr=0x04000004;
        c->busWrite16(c,addr,((y+1)<<8)|0x10);
        // Let the initial unequal comparator be sampled on a real row;
        // then probe the effect of writing inside the selected row.
        if(!row(c,160,0)||!row(c,0,0)||!row(c,y,phase))return 6;
        uint32_t status=0xdf|(thumb<<5),pc=base+kind*0x40+thumb*0x20,result[3];
        if(!c->writeRegister(c,"cpsr",&status)||!c->writeRegister(c,"pc",&pc)||
           !c->writeRegister(c,"r0",&addr)||!c->writeRegister(c,"r1",&poison))return 7;
        for(unsigned i=0;i<4;i++)c->step(c);
        if(!c->readRegister(c,"r2",&result[0])||!c->readRegister(c,"r3",&result[1])||
           !c->readRegister(c,"r4",&result[2]))return 8;
        if(c->busRead16(c,0x04000006)!=y||!!(c->busRead16(c,0x04000004)&2)!=phase)return 9;
        printf("%u %u %u\n",result[0],result[1],result[2]);
    }
    fclose(rows);c->unloadROM(c);c->deinit(c);
    return 0;
}
