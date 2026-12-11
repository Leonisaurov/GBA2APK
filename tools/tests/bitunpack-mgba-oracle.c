// Compile and link against an independently built stock mGBA core.
#include <mgba/flags.h>
#include <mgba/gba/core.h>
#include <mgba/core/core.h>
#include <mgba/core/log.h>
#include <mgba-util/vfs.h>
#include <fcntl.h>
#include <stdio.h>

static void quiet(struct mLogger *l,int category,enum mLogLevel level,const char *fmt,va_list args) {
    (void)l;(void)category;(void)level;(void)fmt;(void)args;
}

int main(int argc,char **argv) {
    if(argc!=2)return 2;
    struct mLogger logger={.log=quiet};
    mLogSetDefaultLogger(&logger);
    struct mCore *c=GBACoreCreate();
    if(!c||!c->init(c))return 3;
    mCoreInitConfig(c,NULL);
    struct VFile *file=VFileOpen(argv[1],O_RDONLY);
    if(!file||!c->loadROM(c,file))return 4;
    color_t pixels[240*160];
    c->setVideoBuffer(c,pixels,240);
    c->reset(c);
    c->runFrame(c);
    static const unsigned offsets[]={0,4,8,12,16,20,0x3c,0x40,0x44,0x48};
    for(unsigned i=0;i<sizeof offsets/sizeof *offsets;i++)
        printf("%08x%c",c->busRead32(c,0x02000400+offsets[i]),i==9?'\n':' ');
    c->unloadROM(c);
    c->deinit(c);
    return 0;
}
