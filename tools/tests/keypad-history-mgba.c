/* Cold stock mGBA witness; real ARM/Thumb guest writes and host inputs. */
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
int main(int argc,char **argv) {
    if(argc!=4)return 2;
    struct mLogger logger={.log=quiet};mLogSetDefaultLogger(&logger);
    struct mCore *c=GBACoreCreate();
    if(!c||!c->init(c))return 3;
    mCoreInitConfig(c,NULL);
    struct VFile *rom=VFileOpen(argv[1],O_RDONLY);
    if(!rom||!c->loadROM(c,rom))return 4;
    const int thumb=atoi(argv[2])!=0;
    const uint32_t base=0x08000000u+(thumb?0x242u:0x13cu);
    const uint32_t step=thumb?4u:8u;
    FILE *rows=fopen(argv[3],"r");if(!rows)return 5;
    unsigned w,off,val;
    while(fscanf(rows,"%u %x %x",&w,&off,&val)==3){
        if(w==5){c->reset(c);c->setKeys(c,0);}
        else if(!w)c->setKeys(c,val);
        else {
            uint32_t psr=thumb?0xff:0xdf,pc=base+step*(w==1?0:w==2?1:2),addr=0x04000000u+off;
            if(!c->writeRegister(c,"cpsr",&psr)||!c->writeRegister(c,"pc",&pc)||
               !c->writeRegister(c,thumb?"r4":"r2",&val)||!c->writeRegister(c,thumb?"r5":"r3",&addr))
                return 6;
            c->step(c);
        }
        printf("%04x %04x %04x\n",c->busRead16(c,0x04000130),c->busRead16(c,0x04000132),
               c->busRead16(c,0x04000202));
    }
    if(!feof(rows))return 7;
    fclose(rows);c->unloadROM(c);c->deinit(c);return 0;
}
