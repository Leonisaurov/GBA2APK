// Pinned stock mGBA HLE, only complete packets and valid VRAM destinations.
#include <mgba/flags.h>
#include <mgba/core/core.h>
#include <mgba/core/log.h>
#include <mgba/gba/core.h>
#include <mgba-util/vfs.h>
#include <stdio.h>
#include <string.h>
#include <fcntl.h>
typedef struct {unsigned count,length;uint8_t encoded[7];} Packet;
static const Packet packets[]={
    {1,2,{0,0xa3}}, {2,3,{1,0xa3,0x5c}}, {3,2,{0x80,0xb9}},
    {4,4,{0x80,0xb9,0,0x53}}, {5,5,{1,0xa3,0x5c,0x80,0xb9}}, {6,2,{0x83,0x93}},
    {7,7,{0x80,0xb9,3,0x13,0x24,0x35,0x46}}
};
static void quiet(struct mLogger *l,int c,enum mLogLevel v,const char *f,va_list a){
    (void)l;(void)c;(void)v;(void)f;(void)a;
}
int main(int argc,char **argv){
    if(argc!=3||(strcmp(argv[2],"arm")&&strcmp(argv[2],"thumb")))return 2;
    const unsigned thumb=!strcmp(argv[2],"thumb");
    struct mLogger logger={.log=quiet};mLogSetDefaultLogger(&logger);
    struct mCore *c=GBACoreCreate();
    if(!c||!c->init(c))return 3;
    mCoreInitConfig(c,NULL);
    struct VFile *f=VFileOpen(argv[1],O_RDONLY);
    if(!f||!c->loadROM(c,f))return 4;
    color_t pixels[240*160];c->setVideoBuffer(c,pixels,240);
    const uint32_t sources[]={0x020003c0,0x03001960,0x03001960};
    const uint32_t destinations[]={0x06001922,0x060003c2,0x06017ffc};
    for(unsigned i=0;i<sizeof packets/sizeof *packets;i++)for(unsigned site=0;site<3;site++){
        if(site==2&&i>=4)continue;
        c->reset(c);
        const Packet *p=&packets[i];
        uint32_t src=sources[site],dst=destinations[site],pc=thumb?0x08000162:0x080000c0,status=0xdf|(thumb?32:0);
        uint32_t n=(p->count+3)&~3u;
        c->busWrite32(c,src,(p->count<<8)|0x30);
        for(unsigned j=0;j<p->length;j++)c->busWrite8(c,src+4+j,p->encoded[j]);
        for(uint32_t j=dst-2;j<dst+n;j+=2){
            uint32_t a=j-0x06000000;
            c->busWrite16(c,j,((0x31+13*a)&255)|(((0x31+13*(a+1))&255)<<8));
        }
        if(!c->writeRegister(c,"cpsr",&status)||!c->writeRegister(c,"r0",&src)||
           !c->writeRegister(c,"r1",&dst)||!c->writeRegister(c,"pc",&pc))return 5;
        c->step(c);
        uint32_t r0,r1;
        if(!c->readRegister(c,"r0",&r0)||!c->readRegister(c,"r1",&r1))return 6;
        printf("%08x %08x %08x %08x",src,dst,r0,r1);
        for(uint32_t j=dst-2;j<dst+n;j+=2)printf(" %04x",c->busRead16(c,j));
        puts("");
    }
    c->unloadROM(c);mCoreConfigDeinit(&c->config);c->deinit(c);return 0;
}
