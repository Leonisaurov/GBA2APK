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
    unsigned thumb,mode,enable,cut,old,new_size;
    while(fscanf(rows,"%u %u %u %u %u %u",&thumb,&mode,&enable,&cut,&old,&new_size)==6){
        c->reset(c);
        const uint32_t io=0x04000000,vram=0x06000000,pal=0x05000000;
        const uint32_t status=0xa00000df|(thumb?32:0),pc=p+8*thumb;
        const unsigned bg=mode==0?0:mode==6?3:2,affine=mode==2||mode==6;
        const uint32_t addr=io+8+2*bg,cfg=mode==0?0x1080:affine?0x3200:0,
            value=cfg|new_size*64;
        c->busWrite16(c,io+0x4c,0x32);
        c->busWrite16(c,addr,cfg|old*64);
        for(unsigned i=0;i<64;i++)c->busWrite16(c,pal+2*i,color((i*7+5)&63));
        if(mode==0) {
            c->busWrite16(c,io,0x100);
            for(unsigned i=0;i<1024;i++)c->busWrite16(c,vram+0x8000+2*i,1);
            for(unsigned j=0;j<8;j++){
                for(unsigned i=0;i<8;i+=2) c->busWrite16(c,vram+64+8*j+i,((i+j*7)&63)|(((i+1+j*7)&63)<<8));
            }
        }else if(affine){
            const uint32_t mat=io+0x20+(bg-2)*0x10;
            for(unsigned i=0;i<128;i++)c->busWrite16(c,vram+0x9000+2*i,0x0101);
            for(unsigned y=0;y<8;y++)for(unsigned x=0;x<8;x+=2)
                c->busWrite16(c,vram+64+y*8+x,((x+y*7)&63)|(((x+1+y*7)&63)<<8));
            c->busWrite16(c,mat,0x100);c->busWrite16(c,mat+6,0x100);
            c->busWrite16(c,io,2|(1u<<(8+bg)));
        }else{
            c->busWrite16(c,io,0x400|mode);
            c->busWrite16(c,io+0x20,0x100);c->busWrite16(c,io+0x26,0x100);
            unsigned wide=mode==5?160:240,high=mode==5?128:160;
            if(mode==4)for(unsigned j=0;j<high;j++)for(unsigned i=0;i<wide;i+=2) {
                unsigned q=(i+j*7)&63;
                c->busWrite16(c,vram+wide*j+i,q|(((q+1)&63)<<8));
            } else for(unsigned j=0;j<high;j++)for(unsigned i=0;i<wide;i++)
                c->busWrite16(c,vram+2*(wide*j+i),color((i+j*7)&63));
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
