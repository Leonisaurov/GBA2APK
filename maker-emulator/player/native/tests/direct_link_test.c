#include "../direct_link.h"
#include <mgba/core/core.h>
#include <mgba/gba/core.h>
#include <mgba/internal/gba/gba.h>
#include <mgba/internal/gba/io.h>
#include <assert.h>
#include <inttypes.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

enum { PIXELS=240*160, IO=0x04000000, SRAM=0x0e000000 };
struct Capture {
    struct mAVStream stream; // first member
    int16_t samplesData[2*8192];
    unsigned samples, nonzero;
};
static mColor pixels[2][PIXELS];
static struct mCore *make(const char *path) {
    struct mCore *c=GBACoreCreate();
    assert(c && c->init(c));
    mCoreInitConfig(c,NULL);
    if (path) assert(mCoreLoadFile(c,path));
    c->reset(c);
    return c;
}
static void dispose(struct mCore *c,bool hasCart) {
    c->setAVStream(c,NULL);
    if (hasCart) c->unloadROM(c);
    mCoreConfigDeinit(&c->config);
    c->deinit(c);
}
static void pcm(struct mAVStream *self,int16_t left,int16_t right) {
    struct Capture *c=(struct Capture*)self;
    assert(c->samples<8192);
    c->samplesData[c->samples*2]=left;
    c->samplesData[c->samples*2+1]=right;
    c->samples++;
    c->nonzero+=(left!=0 || right!=0);
}
static void sameSoloAV(const char *path) {
    struct mCore *c[2]={make(path),make(path)};
    struct DirectLink *link=direct_link_create(c[0]);
    assert(link);
    struct Capture audio[2]={{.stream={.postAudioFrame=pcm}},{.stream={.postAudioFrame=pcm}}};
    for (unsigned i=0;i<2;++i) {
        c[i]->setVideoBuffer(c[i],pixels[i],240);
        c[i]->reset(c[i]);
        c[i]->setAVStream(c[i],&audio[i].stream);
    }
    unsigned changed=0;
    mColor last=0;
    for (unsigned f=0;f<12;++f) {
        uint32_t keys=(f/3)%2;
        if (f==4 || f==7) {
            uint64_t generation=f;
            assert(direct_link_attach(link,generation,0));
            assert(!direct_link_is_multi(link));
            direct_link_cancel(link); // never executed guest while attached
            assert(direct_link_slice(link,0,1)==DIRECT_LINK_END);
            assert(!direct_link_attach(link,generation,0));
        }
        assert(direct_link_slice(link,keys,1)==DIRECT_LINK_LOCAL);
        for (unsigned i=0;i<2;++i) {
            c[i]->setKeys(c[i],keys);
            c[i]->runFrame(c[i]); // untouched solo path
        }
        assert(c[0]->frameCounter(c[0])==c[1]->frameCounter(c[1]));
        assert(!memcmp(pixels[0],pixels[1],sizeof pixels[0]));
        changed+=(pixels[0][10]!=last); last=pixels[0][10];
        assert(c[0]->busRead8(c[0],SRAM+8)==c[1]->busRead8(c[1],SRAM+8));
        assert(audio[0].samples==audio[1].samples);
        assert(!memcmp(audio[0].samplesData,audio[1].samplesData,audio[0].samples*2*sizeof(int16_t)));
    }
    assert(audio[0].nonzero && changed>=3);
    direct_link_destroy(link);
    for (unsigned i=0;i<2;++i) dispose(c[i],true);
    printf("PASS LOCAL: 12 exact pixel, PCM and SRAM frames; active audio samples=%u; two arm/cancel sequences untouched\n",audio[0].nonzero);
}
static uint32_t clockOf(struct mCore *c) {
    const struct GBA *g=c->board;
    return (uint32_t)mTimingCurrentTime(&g->timing);
}
static void linkGuests(const char *a,const char *b) {
    struct mCore *c[2]={make(a),make(b)};
    struct DirectLink *link[2]={direct_link_create(c[0]),direct_link_create(c[1])};
    assert(link[0] && link[1]);
    const uint32_t init[2]={clockOf(c[0]),clockOf(c[1])};
    uint64_t generation=41;
    bool armed=false,done=false,late=false,waited=false;
    unsigned starts=0,ended=0,frameCount[2]={0},sent[2]={0};
    struct DirectLinkEvent old={0};
    for (unsigned it=0;it<12000000 && !done;++it) {
        bool multi=direct_link_is_multi(link[0]) && direct_link_is_multi(link[1]);
        if (armed && !multi) {
            for (unsigned i=0;i<2;++i) {
                direct_link_cancel(link[i]);
                enum DirectLinkSlice rc=direct_link_slice(link[i],0,1);
                assert(rc==DIRECT_LINK_END || rc==DIRECT_LINK_LOCAL);
                assert(((struct GBA*)c[i]->board)->sio.driver==NULL);
            }
            armed=false;
            ++ended;
            ++generation;
        }
        if (multi && !armed) {
            assert(starts<2);
            for (unsigned i=0;i<2;++i) {
                assert(direct_link_attach(link[i],generation,i));
                assert(!direct_link_peer_multi(link[i],generation-1,true));
                assert(direct_link_peer_multi(link[i],generation,true));
            }
            ++starts;
            armed=true;
        }
        unsigned earlier=clockOf(c[0])-init[0]<=clockOf(c[1])-init[1]?0:1;
        uint32_t oldFrame=c[earlier]->frameCounter(c[earlier]);
        enum DirectLinkSlice r=direct_link_slice(link[earlier],0,1);
        if (r==DIRECT_LINK_LOCAL) c[earlier]->step(c[earlier]); // solo, keep cycle comparison exact
        else if (r==DIRECT_LINK_FRAME || r==DIRECT_LINK_FRAME_END) {
            assert(c[earlier]->frameCounter(c[earlier])==oldFrame+1);
            ++frameCount[earlier];
        } else if (r==DIRECT_LINK_YIELD) assert(c[earlier]->frameCounter(c[earlier])==oldFrame);
        else assert(r==DIRECT_LINK_WAIT || r==DIRECT_LINK_END);
        if (r==DIRECT_LINK_WAIT && !waited) {
            uint32_t paused=clockOf(c[earlier]);
            for (unsigned n=0;n<32;++n) assert(direct_link_slice(link[earlier],0x3ff,4096)==DIRECT_LINK_WAIT);
            assert(clockOf(c[earlier])==paused);
            assert(c[earlier]->frameCounter(c[earlier])==oldFrame);
            waited=true;
        }
        if (armed) {
            for (unsigned i=0;i<2;++i) {
                struct DirectLinkEvent e;
                while (direct_link_take(link[i],&e)) {
                    ++sent[i];
                    assert(e.generation==generation && e.baud<=3 && e.kind==(i?DIRECT_LINK_ANSWER:DIRECT_LINK_OFFER));
                    if (i==1 && starts==1) old=e;
                    if (i==0 && starts==2 && !late) {
                        assert(old.generation!=generation && old.kind==DIRECT_LINK_ANSWER);
                        assert(direct_link_receive(link[0],&old)==DIRECT_LINK_REFUSED);
                        old.generation=generation;
                        old.round=e.round+1;
                        assert(direct_link_receive(link[0],&old)==DIRECT_LINK_REFUSED);
                        late=true;
                    }
                    assert(direct_link_receive(link[i^1],&e)==DIRECT_LINK_APPLIED);
                    assert(direct_link_receive(link[i^1],&e)==DIRECT_LINK_REFUSED); // duplicate
                }
            }
        }
        if (it%256==0) {
            done=true;
            for (unsigned i=0;i<2;++i) {
                unsigned error=c[i]->busRead32(c[i],0x02000010);
                if (error)
                    fprintf(stderr,"guest %u err=%u phase=%x transfers=%u sent=%u frame=%u\n",i,error,
                            c[i]->busRead32(c[i],0x0200000c),c[i]->busRead32(c[i],0x02000008),sent[i],c[i]->frameCounter(c[i]));
                assert(!error);
                if (!c[i]->busRead32(c[i],0x0200001c)) done=false;
            }
        }
    }
    assert(done && waited && late && starts==2 && ended==2);
    for (unsigned i=0;i<2;++i) {
        assert(sent[i]==8 && frameCount[i]>0);
        assert(c[i]->busRead32(c[i],0x02000004)==1);
        assert(c[i]->busRead32(c[i],0x02000008)==8);
        assert(c[i]->busRead32(c[i],0x02000018)==0xff);
        assert(c[i]->busRead8(c[i],SRAM+8)==(i?0xae:0x62));
        assert(c[i]->busRead8(c[i],SRAM+12)==0x13);
        assert(direct_link_slice(link[i],0,1)==DIRECT_LINK_LOCAL);
        direct_link_destroy(link[i]);
        dispose(c[i],true);
    }
    printf("PASS SLICES: 2 distinct guests, 8/8 words, exit/reentry, %u/%u Link frames, zero cycles while parked and stale/duplicate denial\n",frameCount[0],frameCount[1]);
}


static void queueCapAndCancellation(void) {
    struct mCore *c=make(NULL);
    struct GBA *g=c->board;
    struct DirectLink *link=direct_link_create(c);
    c->busWrite16(c,IO+GBA_REG_RCNT,0);
    c->busWrite16(c,IO+GBA_REG_SIOCNT,0x6000);
    c->busWrite16(c,IO+GBA_REG_SIOMLT_SEND,0x5566);
    assert(direct_link_attach(link,4,1));
    assert(direct_link_peer_multi(link,4,true));
    assert(direct_link_slice(link,0,0)==DIRECT_LINK_INVALID);
    assert(direct_link_slice(link,0,DIRECT_LINK_STEP_CAP+1)==DIRECT_LINK_INVALID);
    for (unsigned r=1;r<=DIRECT_LINK_QUEUE+1;++r) {
        struct DirectLinkEvent offer={.generation=4,.round=r,.word=(uint16_t)(0x77+r),.kind=DIRECT_LINK_OFFER,.baud=3};
        c->busWrite16(c,IO+GBA_REG_IF,0x80);
        int applied=direct_link_receive(link,&offer);
        if (r<=DIRECT_LINK_QUEUE) {
            assert(applied==DIRECT_LINK_APPLIED);
            int cycles=GBASIOTransferCycles(GBA_SIO_MULTI,3,1);
            mTimingTick(&g->timing,cycles); mTimingTick(&g->timing,0);
            assert(!(g->sio.siocnt&0x80));
        } else {
            struct DirectLinkEvent unused;
            assert(applied==DIRECT_LINK_REFUSED && !direct_link_take(link,&unused));
            assert(!(c->busRead16(c,IO+GBA_REG_IF)&0x80));
            assert(direct_link_slice(link,0,1)==DIRECT_LINK_END && g->sio.driver==NULL);
        }
    }
    assert(!direct_link_attach(link,4,1));
    assert(direct_link_attach(link,5,1) && direct_link_peer_multi(link,5,true));
    struct DirectLinkEvent offer={.generation=5,.round=1,.word=1,.kind=DIRECT_LINK_OFFER,.baud=0};
    assert(direct_link_receive(link,&offer)==DIRECT_LINK_APPLIED);
    assert(g->sio.siocnt&0x80);
    direct_link_cancel(link); // queued completion must be removed
    assert(!(g->sio.siocnt&0x88));
    mTimingTick(&g->timing,64000); mTimingTick(&g->timing,0);
    assert(!(c->busRead16(c,IO+GBA_REG_IF)&0x80));
    assert(direct_link_slice(link,0,1)==DIRECT_LINK_END);
    assert(direct_link_slice(link,0,1)==DIRECT_LINK_LOCAL);
    direct_link_destroy(link);
    dispose(c,false);
    puts("PASS CANCEL: queue cap ends session, no stale packet/completion/IRQ after detach, fresh generation required");
}
int main(int argc,char** argv) {
    assert(argc==4);
    sameSoloAV(argv[1]);
    linkGuests(argv[2],argv[3]);
    queueCapAndCancellation();
    return 0;
}
