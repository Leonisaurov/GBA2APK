// Include staged actual Player Direct code; no experimental symbols in product.
#include "direct.c"
#include <assert.h>
#include <mgba/core/log.h>

#include "scan-witness.inc"

static void quiet(struct mLogger* l,int c,enum mLogLevel v,const char* f,va_list a) {
    (void)l;(void)c;(void)v;(void)f;(void)a;
}
static struct mLogger logger={.log=quiet};

static struct Direct* fixtureOpen(const char* path) {
    const char* err=NULL;
    struct Direct* d=direct_open(path,&err);
    if(!d) fprintf(stderr,"direct_open: %s\n",err?err:"unknown");
    assert(d);
    return d;
}
int main(int argc,char** argv) {
    assert(argc==3);
    mLogSetDefaultLogger(&logger);
    uint8_t strip[1872]={2};
    struct Direct* ordinary=fixtureOpen(argv[2]);
    assert(!reader_device(ordinary) && !reader_queue(ordinary,strip,sizeof strip));
    direct_close(ordinary);
    struct Direct* d=fixtureOpen(argv[1]);
    exerciseScanner(d);
    direct_close(d);
    puts("PASS actual Direct backend refuses overlap with a queued e-Reader strip; only the guest A-triggered SCAN consumes it, with SRAM intact");
    return 0;
}
