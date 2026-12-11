// Original bounded synthetic Huffman guests on the pinned native mGBA.
#include <mgba/flags.h>
#include <mgba/gba/core.h>
#include <mgba/core/core.h>
#include <mgba/core/log.h>
#include <mgba-util/vfs.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <fcntl.h>

static void quiet(struct mLogger *l,int c,enum mLogLevel v,const char *f,va_list a) {
    (void)l;(void)c;(void)v;(void)f;(void)a;
}

int main(int argc,char **argv) {
    if(argc!=2)return 2;
    struct mLogger log={.log=quiet};mLogSetDefaultLogger(&log);
    struct mCore *c=GBACoreCreate();if(!c||!c->init(c))return 3;
    mCoreInitConfig(c,NULL);
    struct VFile *rom=VFileOpen(argv[1],O_RDONLY);
    if(!rom||!c->loadROM(c,rom))return 4;
    color_t pixels[240*160];c->setVideoBuffer(c,pixels,240);
    const int offsets[]={-64,8,12,16,28,96};
    const uint32_t start[]={0x02007400,0x03002400};
    for(unsigned mirror=0;mirror<4;mirror++)
    for(unsigned thumb=0;thumb<2;thumb++)for(unsigned bank=0;bank<2;bank++)
    for(unsigned bits=4;bits<=8;bits+=4)for(unsigned depth=1;depth<=3;depth+=2)for(unsigned i=0;i<6;i++){
        if(depth==3&&offsets[i]==8)continue;
        c->reset(c);
        uint32_t canonical=start[bank],stride=bank?0x8000:0x40000,src=canonical+(mirror&1?stride:0),
            dst=canonical+offsets[i]+(mirror&2?2*stride:0),pc=thumb?0x08000200:0x080000c0;
        uint32_t cpsr=0xdf|(thumb?32:0);
        for(int j=-68;j<148;j+=4)c->busWrite32(c,src+j,0xb2acf63a^(uint32_t)(j*31));
        c->busWrite32(c,src,(48<<8)|0x20|bits);
        uint32_t stream=src+8;
        if(depth==1)c->busWrite32(c,src+4,bits==4?0x0906c001:0xe137c001);
        else{
            c->busWrite32(c,src+4,bits==4?0x80068003:0x80378003);
            c->busWrite32(c,src+8,bits==4?0x0b03c009:0xabe3c0e1);
            stream=src+12;
        }
        for(unsigned j=0;j<16;j++)c->busWrite32(c,stream+j*4,0xd3429a80^(0x10204081*j));
        if(!c->writeRegister(c,"cpsr",&cpsr)||!c->writeRegister(c,"pc",&pc)||
           !c->writeRegister(c,"r0",&src)||!c->writeRegister(c,"r1",&dst))return 5;
        c->step(c);
        uint32_t r0,r1;
        if(!c->readRegister(c,"r0",&r0)||!c->readRegister(c,"r1",&r1))return 6;
        printf("%08x %08x",r0,r1);
        for(int j=-68;j<148;j+=4)printf(" %08x",c->busRead32(c,src+j));
        puts("");
    }
    c->unloadROM(c);mCoreConfigDeinit(&c->config);c->deinit(c);return 0;
}
