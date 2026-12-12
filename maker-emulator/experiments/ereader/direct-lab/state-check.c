// Lab only: exercise staged Direct against an authored 512-byte cart.
#include "direct.c"
#include <assert.h>
#include <mgba/core/log.h>

static uint32_t pixels[DIRECT_PIXELS];
static uint8_t strip[1872]={2};

static void quiet(struct mLogger* l,int c,enum mLogLevel v,const char* f,va_list a) {
    (void)l;(void)c;(void)v;(void)f;(void)a;
}
static struct mLogger logger={.log=quiet};
static struct Direct* openCart(const char* path) {
    const char* err=NULL;
    struct Direct* d=direct_open(path,&err);
    if(!d)fprintf(stderr,"direct_open: %s\n",err?err:"unknown");
    assert(d);
    return d;
}
static void compare(const uint8_t *expected,size_t len,struct Direct *d) {
    uint8_t *actual=NULL;
    size_t got=0;
    assert(direct_battery_snapshot(d,&actual,&got)==DIRECT_BATTERY_OK);
    assert(got==len && !memcmp(expected,actual,len));
    free(actual);
}

int main(int argc,char** argv) {
    assert(argc==3);
    mLogSetDefaultLogger(&logger);
    struct Direct* ordinary=openCart(argv[2]);
    assert(!reader_device(ordinary));
    assert(direct_frame(ordinary,0,pixels)!=UINT32_MAX);
    assert(direct_save(ordinary,1)==DIRECT_STATE_OK);
    assert(direct_frame(ordinary,0,pixels)!=UINT32_MAX);
    assert(direct_load(ordinary,1)==DIRECT_STATE_OK);
    direct_close(ordinary);

    struct Direct* d=openCart(argv[1]);
    struct GBACartEReader* r=reader_device(d);
    assert(r&&!reader_pending(d)&&!reader_scanning(d));
    assert(direct_frame(d,0,pixels)!=UINT32_MAX);
    uint8_t *battery=NULL;
    size_t size=0;
    assert(direct_battery_snapshot(d,&battery,&size)==DIRECT_BATTERY_OK);
    assert(size==131072);
#ifdef EREADER_UNFENCED_STATE_BASELINE
    // Produce a real old-generation checkpoint and compare state after load.
    assert(direct_save(d,1)==DIRECT_STATE_OK);
    assert(reader_queue(d,strip,sizeof strip));
    assert(direct_frame(d,0,pixels)!=UINT32_MAX);
    uint32_t before=d->core->frameCounter(d->core);
    assert(direct_load(d,1)==DIRECT_STATE_OK);
    assert(d->core->frameCounter(d->core)<before);
    assert(reader_pending(d)&&!r->dots);
    compare(battery,size,d);
    puts("PASS old Direct rewinds guest frames without rewinding the pending scanner queue");
#else
    // Reuse the genuine old baseline checkpoint from the first process.
    // It exists and is not silently removed by either guarded operation.
    char beforePath[PATH_MAX];
    assert(statePath(d,1,beforePath));
    struct stat beforeMeta, afterMeta;
    assert(stat(beforePath,&beforeMeta)==0);
    assert(direct_save(d,2)==EREADER_LAB_STATE_UNCAPTURED);
    assert(direct_load(d,1)==EREADER_LAB_STATE_UNCAPTURED);
    assert(reader_queue(d,strip,sizeof strip));
    assert(direct_frame(d,0,pixels)!=UINT32_MAX);
    const uint32_t frame=d->core->frameCounter(d->core);
    const uint8_t *pending=r->cards[0].data;
    assert(direct_save(d,1)==EREADER_LAB_STATE_UNCAPTURED);
    assert(direct_load(d,1)==EREADER_LAB_STATE_UNCAPTURED);
    assert(d->core->frameCounter(d->core)==frame && reader_pending(d) && !r->dots &&
           r->cards[0].data==pending && r->cards[0].size==sizeof strip &&
           !memcmp(pending,strip,sizeof strip));
    assert(stat(beforePath,&afterMeta)==0 && beforeMeta.st_ino==afterMeta.st_ino &&
           beforeMeta.st_size==afterMeta.st_size);
    char absent[PATH_MAX];
    assert(statePath(d,2,absent)&&access(absent,F_OK)!=0);
    assert(direct_frame(d,1,pixels)!=UINT32_MAX && reader_scanning(d) && r->dots);
    assert(direct_save(d,1)==EREADER_LAB_STATE_UNCAPTURED);
    assert(direct_load(d,1)==EREADER_LAB_STATE_UNCAPTURED);
    assert(direct_frame(d,2,pixels)!=UINT32_MAX && !reader_scanning(d) && r->dots);
    // Cached dots are observer state too; a release is not a serialization contract.
    assert(direct_save(d,1)==EREADER_LAB_STATE_UNCAPTURED);
    assert(direct_load(d,1)==EREADER_LAB_STATE_UNCAPTURED);
    compare(battery,size,d);
    puts("PASS state fence blocks legacy save/load while reader hardware is present; ordinary state, battery and native scanning continue");
#endif
    free(battery);
    direct_close(d);
}
