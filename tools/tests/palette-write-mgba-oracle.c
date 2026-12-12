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
static uint32_t color(unsigned p) {
    return (p&3)*10+((p>>2&3)*10<<5)+((p>>4&3)*10<<10);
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
    unsigned thumb,mode,word,cut,index,a,b;
    while(fscanf(rows,"%u %u %u %u %u %u %u",&thumb,&mode,&word,&cut,&index,&a,&b)==7){
        c->reset(c);
        const uint32_t io=0x04000000,vram=0x06000000,pal=0x05000000;
        const uint32_t status=0xa00000df|(thumb?32:0),pc=p+16*thumb+8*word;
        const uint32_t addr=pal+2*index,value=(color(a)|0x8000)|((color(b)|0x8000)<<16);
        for(unsigned i=0;i<64;i++)c->busWrite16(c,pal+2*i,color((i*7+5)&63));
        if(mode==0) {
            c->busWrite16(c,io,0x100);c->busWrite16(c,io+8,0x1000);
            for(unsigned i=0;i<1024;i++)c->busWrite16(c,vram+0x8000+2*i,1);
            for(unsigned j=0;j<8;j++){
                c->busWrite16(c,vram+32+4*j,0x3210);c->busWrite16(c,vram+34+4*j,0x7654);
            }
        }else{
            c->busWrite16(c,io,0x404);
            c->busWrite16(c,io+0x20,0x100);c->busWrite16(c,io+0x26,0x100);
            for(unsigned j=0;j<160;j++)for(unsigned i=0;i<240;i+=2) {
                unsigned q=(i+(j>>3))&31;
                c->busWrite16(c,vram+240*j+i,q|(((q+1)&31)<<8));
            }
        }
        if(!row(c,0)||!row(c,cut))return 6;
        if(!c->writeRegister(c,"cpsr",&status)||!c->writeRegister(c,"r0",&addr)||
           !c->writeRegister(c,"r1",&value)||!c->writeRegister(c,"pc",&pc))return 7;
        c->step(c);
        if(!row(c,160))return 8;
        for(unsigned i=0;i<240*160;i++){
            unsigned p=pixels[i],r=p>>3&31,g=p>>11&31,b=p>>19&31;
            if(r%10||g%10||b%10)return 9;
            r/=10;g/=10;b/=10;
            putchar((int)(33+r+4*g+16*b));
        }
        putchar('\n');
    }
    fclose(rows);
    c->unloadROM(c);
    c->deinit(c);
    return 0;
}
