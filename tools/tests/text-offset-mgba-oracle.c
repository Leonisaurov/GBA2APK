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
    unsigned thumb,layout,cut,axis,old,newV;
    while(fscanf(rows,"%u %u %u %u %x %x",&thumb,&layout,&cut,&axis,&old,&newV)==6){
        c->reset(c);
        uint32_t io=0x04000000,vram=0x06000000,pal=0x05000000;
        unsigned bg=layout==0?0:3,wide=layout==0?64:32;
        uint32_t pair=io+16+4*bg,offset=pair+2*axis,status=0xa00000df|(thumb?32:0),pc=p+8*thumb;
        c->busWrite16(c,io,0x100<<bg);
        c->busWrite16(c,io+8+2*bg,layout==0?0xd000:0x9080);
        for(unsigned i=0;i<256;i++){
            unsigned q=i==0?63:i&63;
            c->busWrite16(c,pal+i*2,(q&3)*10+((q>>2&3)*10<<5)+((q>>4&3)*10<<10));
        }
        c->busWrite16(c,offset,old);
        c->busWrite16(c,pair+2*(1-axis),251);
        unsigned span=layout==0?4:8;
        for(unsigned t=0;t<64;t++)for(unsigned y=0;y<8;y++)for(unsigned x=0;x<span;x+=2){
            unsigned count=layout==0?4:2,bits=layout==0?4:8,word=0;
            for(unsigned part=0;part<count;part++){
                unsigned px=x*(count/2)+part;
                unsigned q=(t*23+px*5+y*9+(px^y)*3)&(layout==0?15:63);
                word|=q<<(bits*part);
            }
            c->busWrite16(c,vram+t*span*8+y*span+x,word);
        }
        for(unsigned y=0;y<64;y++)for(unsigned x=0;x<wide;x++){
            unsigned sector=(x>>5)+(y>>5)*(wide>>5);
            unsigned tile=(x*13+y*17+sector*23)&63,flip=(x&1)*1024+(y&1)*2048;
            unsigned bank=layout==0?(x+y*3)&15:0;
            c->busWrite16(c,vram+0x8000+2*(sector*1024+(y&31)*32+(x&31)),tile|flip|(bank<<12));
        }
        if(!row(c,0)||!row(c,cut))return 6;
        if(!c->writeRegister(c,"cpsr",&status)||!c->writeRegister(c,"r0",&offset)||
           !c->writeRegister(c,"r1",&newV)||!c->writeRegister(c,"pc",&pc))return 7;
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
