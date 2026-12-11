// Independent pinned mGBA HLE runner for original synthetic delta SWI guests.
#include <mgba/flags.h>
#include <mgba/core/core.h>
#include <mgba/core/log.h>
#include <mgba/gba/core.h>
#include <mgba-util/vfs.h>
#include <fcntl.h>
#include <inttypes.h>
#include <stdio.h>

static void quiet(struct mLogger *l,int c,enum mLogLevel v,const char *f,va_list a) {
    (void)l;(void)c;(void)v;(void)f;(void)a;
}

int main(int argc,char **argv) {
    if(argc!=2)return 2;
    struct mLogger logger={.log=quiet};
    mLogSetDefaultLogger(&logger);
    struct mCore *c=GBACoreCreate();
    if(!c||!c->init(c))return 3;
    mCoreInitConfig(c,NULL);
    struct VFile *f=VFileOpen(argv[1],O_RDONLY);
    if(!f||!c->loadROM(c,f))return 4;
    color_t pixels[240*160];
    c->setVideoBuffer(c,pixels,240);
    c->reset(c);
    const uint32_t sink=0x02000400, complete=0x7c592ab1;
    for(unsigned i=0;i<4&&c->busRead32(c,sink+20)!=complete;i++)c->runFrame(c);
    if(c->busRead32(c,sink+20)!=complete)return 5;
    const unsigned words[]={0,4,8,12,16,20,0x3c,0x40,0x44,0x48};
    for(unsigned i=0;i<sizeof words/sizeof *words;i++)
        printf("%s%08" PRIx32,i?" ":"",c->busRead32(c,sink+words[i]));
    puts("");
    c->unloadROM(c);
    mCoreConfigDeinit(&c->config);
    c->deinit(c);
    return 0;
}
