// Include staged actual Player Direct code; no experimental symbols in product.
#include "direct.c"
#include <assert.h>
#include <mgba/core/log.h>

static uint8_t strip[1872]={2};
static uint32_t pixels[DIRECT_PIXELS];

static void quiet(struct mLogger* l,int c,enum mLogLevel v,const char* f,va_list a) {
    (void)l;(void)c;(void)v;(void)f;(void)a;
}
static struct mLogger logger={.log=quiet};

static void* foreign(void* ctx) {
    struct Direct* d=ctx;
    assert(!reader_queue(d,strip,sizeof strip));
    assert(direct_link_begin_game(d,1,0)==DIRECT_LINK_BEGIN_FAILED);
    return NULL;
}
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
    struct Direct* ordinary=fixtureOpen(argv[2]);
    assert(!reader_device(ordinary) && !reader_queue(ordinary,strip,sizeof strip));
    direct_close(ordinary);
    struct Direct* d=fixtureOpen(argv[1]);
    struct GBA* gba=d->core->board;
    struct GBACartEReader* r=reader_device(d);
    assert(r && !r->dots && !reader_pending(d));
    static uint8_t before[131072];
    assert(GBASavedataSize(&gba->memory.savedata)==sizeof before);
    memcpy(before,gba->memory.savedata.data,sizeof before);
    pthread_t other;
    assert(!pthread_create(&other,NULL,foreign,d) && !pthread_join(other,NULL));
    assert(!reader_pending(d));
    assert(direct_link_begin_game(d,1,0)==DIRECT_LINK_BEGIN_OK);
    assert(!reader_queue(d,strip,sizeof strip) && !reader_pending(d));
    direct_link_end_game(d);

    uint8_t flat[1872]={0};
    const uint32_t beforeQueue=d->core->frameCounter(d->core);
    assert(!reader_queue(d,strip,sizeof strip-1) && !reader_queue(d,flat,sizeof flat));
    assert(reader_queue(d,strip,sizeof strip) && reader_pending(d));
    assert(d->core->frameCounter(d->core)==beforeQueue);
    assert(!r->dots && !reader_queue(d,strip,sizeof strip));
    assert(direct_link_begin_game(d,2,0)==DIRECT_LINK_BEGIN_FAILED);
    assert(direct_frame(d,0,pixels)!=UINT32_MAX);
    // No A. The authored guest must not scan, and Link is still refused.
    assert(reader_pending(d) && !r->dots);
    assert(direct_link_begin_game(d,3,0)==DIRECT_LINK_BEGIN_FAILED);
    assert(direct_frame(d,2,pixels)!=UINT32_MAX);
    assert(reader_pending(d) && !r->dots);
    assert(direct_frame(d,1,pixels)!=UINT32_MAX);
    // The guest, not the host reader route, issued the scan.
    const size_t dot=4*EREADER_DOTCODE_STRIDE+207+8;
    assert(!reader_pending(d) && r->dots && r->dots[dot-1]==0 &&
           r->dots[dot]==1 && r->dots[dot+1]==0);
    assert(!memcmp(before,gba->memory.savedata.data,sizeof before));
    // The queue is empty but the guest has not deasserted SCAN. Both
    // observations must be true: dots alone persist and are not a release.
    assert(reader_scanning(d));
    struct GBACartEReader beforeRefusals;
    memcpy(&beforeRefusals,r,sizeof beforeRefusals);
    const uint32_t frame=d->core->frameCounter(d->core);
    assert(!reader_queue(d,strip,sizeof strip) && !reader_pending(d));
#ifdef EREADER_PENDING_ONLY_BASELINE
    // The previously tested guard let Link attach in this exact state.
    assert(direct_link_begin_game(d,4,0)==DIRECT_LINK_BEGIN_OK);
    direct_link_end_game(d);
    puts("PASS control reproduced: old pending-only fence admits Link during native SCAN");
#else
    assert(direct_link_begin_game(d,4,0)==DIRECT_LINK_BEGIN_FAILED);
    assert(!memcmp(&beforeRefusals,r,sizeof beforeRefusals) &&
           d->core->frameCounter(d->core)==frame);
    assert(!memcmp(before,gba->memory.savedata.data,sizeof before));
    assert(direct_frame(d,0,pixels)!=UINT32_MAX && reader_scanning(d));
    assert(direct_link_begin_game(d,5,0)==DIRECT_LINK_BEGIN_FAILED);
    assert(direct_frame(d,2,pixels)!=UINT32_MAX && !reader_scanning(d));
    assert(r->dots && r->dots[dot]==1 && !reader_pending(d));
    assert(!memcmp(before,gba->memory.savedata.data,sizeof before));
    // Explicit falling edge cleared activity; cached rendered dots do not
    // matter. This is admission only, not a cable transfer.
    assert(direct_link_begin_game(d,6,0)==DIRECT_LINK_BEGIN_OK);
    direct_link_end_game(d);
    puts("PASS active native SCAN refuses Link without writes, guest deassertion readmits with SRAM intact");
#endif
    direct_close(d);
    puts("PASS actual Direct backend refuses overlap with a queued e-Reader strip; only the guest A-triggered SCAN consumes it, with SRAM intact");
    return 0;
}
