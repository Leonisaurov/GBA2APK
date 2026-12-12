#include <mgba/flags.h>
#include <mgba/core/core.h>
#include <mgba/core/log.h>
#include <mgba/gba/core.h>
#include <mgba-util/vfs.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <fcntl.h>

static void quiet(struct mLogger *l,int c,enum mLogLevel v,const char *f,va_list a) {
    (void)l;(void)c;(void)v;(void)f;(void)a;
}
static int row(struct mCore *c,unsigned y) {
    for(unsigned i=0;i<300000;i++){
        if(c->busRead16(c,0x04000006)==y&&!(c->busRead16(c,0x04000004)&2))return 1;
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
    color_t pixels[240*160];c->setVideoBuffer(c,pixels,240);
    const uint32_t p=(uint32_t)strtoul(argv[2],NULL,16);
    FILE *rows=fopen(argv[3],"r");
    if(!rows)return 5;
    unsigned thumb,display,cut,old,newV;
    while(fscanf(rows,"%u %u %u %x %x",&thumb,&display,&cut,&old,&newV)==5){
        c->reset(c);
        uint32_t dispcnt=0x04000000,status=0xa00000df|(thumb?32:0),pc=p+8*thumb;
        unsigned mode=0x400|display;
        c->busWrite16(c,0x05000000,0x7fff);
        c->busWrite16(c,0x05000002,0x001f);
        c->busWrite16(c,0x05000004,0x7c00);
        c->busWrite16(c,dispcnt,mode|old);
        c->busWrite16(c,0x04000020,0x0100);
        c->busWrite16(c,0x04000026,0x0100);
        if(display==4){
            for(unsigned i=0;i<240*160;i+=2){
                c->busWrite16(c,0x06000000+i,i%240<8?0:0x0101);
                c->busWrite16(c,0x0600a000+i,i%240>=232?0:0x0202);
            }
        }else{
            unsigned w=display==3?240:160,h=display==3?160:128;
            for(unsigned i=0;i<w*h;i++){
                c->busWrite16(c,0x06000000+2*i,i%w<8?0:0x001f);
                if(display==5)c->busWrite16(c,0x0600a000+2*i,i%w>=152?0:0x7c00);
            }
        }
        newV|=mode;
        if(!row(c,0)||!row(c,cut))return 6;
        if(!c->writeRegister(c,"cpsr",&status)||!c->writeRegister(c,"r0",&dispcnt)||
           !c->writeRegister(c,"r1",&newV)||!c->writeRegister(c,"pc",&pc))return 7;
        c->step(c);
        if(!row(c,160))return 8;
        for(unsigned i=0;i<240*160;i++){
            switch(pixels[i]&0xffffff){
            case 0x0000ff:putchar('R');break;
            case 0xff0000:putchar('B');break;
            case 0x000000:putchar('K');break;
            case 0xffffff:putchar('W');break;
            default:return 9;
            }
        }
        putchar('\n');
    }
    fclose(rows);
    c->unloadROM(c);
    c->deinit(c);
    return 0;
}
