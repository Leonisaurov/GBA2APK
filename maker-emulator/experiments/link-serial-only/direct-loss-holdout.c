/* Original synthetic test: real mGBA SIO, no commercial carts or network. */
#include "../../player/native/direct_link.h"
#include <mgba/core/core.h>
#include <mgba/gba/core.h>
#include <mgba/internal/gba/gba.h>
#include <mgba/internal/gba/io.h>
#include <assert.h>
#include <inttypes.h>
#include <stdio.h>

enum { IO = 0x04000000, IRQ = 0x80, SENT_HOST = 0xa541, SENT_GUEST = 0x62d7 };
static const uint64_t ID = 41;

struct Endpoint {
    struct mCore *core;
    struct DirectLink *link;
    struct GBA *gba;
};

static void wr(struct Endpoint *e, unsigned offset, uint16_t value) {
    e->core->busWrite16(e->core, IO+offset, value);
}
static uint16_t rd(struct Endpoint *e, unsigned offset) {
    return e->core->busRead16(e->core, IO+offset);
}
static struct Endpoint make(unsigned side, unsigned baud, bool guard) {
    struct mCore *c=GBACoreCreate();
    assert(c && c->init(c));
    mCoreInitConfig(c,NULL);
    c->reset(c);
    struct Endpoint e={c,direct_link_create(c),(struct GBA *)c->board};
    wr(&e,GBA_REG_RCNT,0);
    wr(&e,GBA_REG_SIOCNT,0x6000U|baud);
    wr(&e,GBA_REG_SIOMLT_SEND,side ? SENT_GUEST : SENT_HOST);
    assert(direct_link_guard_receiver(e.link,guard));
    assert(direct_link_attach(e.link,ID,side));
    assert(direct_link_peer_multi(e.link,ID,true));
    assert(direct_link_is_multi(e.link));
    return e;
}
static void dispose(struct Endpoint *e) {
    direct_link_destroy(e->link);
    mCoreConfigDeinit(&e->core->config);
    e->core->deinit(e->core);
}
static void empty(struct Endpoint *e){
    struct DirectLinkEvent p;
    assert(!direct_link_take(e->link,&p));
}
static struct DirectLinkEvent take(struct Endpoint *e,unsigned kind,unsigned word,unsigned baud) {
    struct DirectLinkEvent p;
    assert(direct_link_take(e->link,&p));
    assert(p.generation==ID && p.round==1 && p.kind==kind && p.word==word && p.baud==baud);
    empty(e);
    return p;
}
static struct DirectLinkEvent offer(struct Endpoint *h,unsigned baud) {
    wr(h,GBA_REG_SIOCNT,0x6080U|baud);
    return take(h,DIRECT_LINK_OFFER,SENT_HOST,baud);
}
static void currentNoIrq(struct Endpoint *e) {
    assert(!(rd(e,GBA_REG_IF)&IRQ));
}
static void hostRemainsParked(struct Endpoint *h) {
    assert(direct_link_transfer(h->link)==1);
    int32_t cycles=mTimingCurrentTime(&h->gba->timing);uint32_t frames=h->core->frameCounter(h->core);
    uint16_t old=rd(h,GBA_REG_SIOMULTI0);
    for(unsigned attempt=0;attempt<256;attempt++)
        assert(direct_link_slice(h->link,attempt&0x3ff,DIRECT_LINK_STEP_CAP)==DIRECT_LINK_WAIT);
    assert(mTimingCurrentTime(&h->gba->timing)==cycles && h->core->frameCounter(h->core)==frames);
    assert(rd(h,GBA_REG_SIOMULTI0)==old);
    assert(rd(h,GBA_REG_SIOCNT)&0x80);
    currentNoIrq(h);
}
static void verifyDone(struct Endpoint *e) {
    assert(rd(e,GBA_REG_IF)&IRQ);
    assert(!(rd(e,GBA_REG_SIOCNT)&0x80));
    assert(rd(e,GBA_REG_SIOMULTI0)==SENT_HOST && rd(e,GBA_REG_SIOMULTI1)==SENT_GUEST);
    assert(rd(e,GBA_REG_SIOMULTI2)==0xffff && rd(e,GBA_REG_SIOMULTI3)==0xffff);
    assert(direct_link_transfer(e->link)==0);
}
static void tick(struct Endpoint *e,unsigned n) {
    // Drain scheduled device events in clock order, not one massive jump.
    // mGBA may temporarily reroot the event list during an IRQ.
    for(unsigned i=0;i<n;i++){
        mTimingTick(&e->gba->timing,1);
        mTimingTick(&e->gba->timing,0);
    }
}
static void control(unsigned baud) {
    struct Endpoint h=make(0,baud,false), g=make(1,baud,false);
    const struct DirectLinkEvent pending=offer(&h,baud);
    hostRemainsParked(&h); // A dropped OFFER does not advance the parent.
    assert(direct_link_transfer(g.link)==0);
    currentNoIrq(&g);
    assert(direct_link_receive(g.link,&pending)==DIRECT_LINK_APPLIED);  // retransmit exactly
    const struct DirectLinkEvent dropped=take(&g,DIRECT_LINK_ANSWER,SENT_GUEST,baud);
    assert(direct_link_receive(g.link,&pending)==DIRECT_LINK_REFUSED);
    empty(&g); // Native rejection cannot reconstruct the lost response.
    currentNoIrq(&g);
    tick(&g,GBASIOTransferCycles(GBA_SIO_MULTI,baud,1)); // no receiver-side owner hold
    verifyDone(&g); // Receiver has completed even though the parent saw no ANSWER.
    assert(dropped.word==SENT_GUEST);
    hostRemainsParked(&h);
    assert(direct_link_receive(g.link,&pending)==DIRECT_LINK_REFUSED);
    wr(&g,GBA_REG_IF,IRQ);tick(&g,GBASIOTransferCycles(GBA_SIO_MULTI,baud,1));
    currentNoIrq(&g);
    dispose(&h);dispose(&g);
}
static void diagnosticHold(unsigned baud) {
    struct Endpoint h=make(0,baud,false),g=make(1,baud,false);
    const struct DirectLinkEvent pending=offer(&h,baud);
    assert(direct_link_receive(g.link,&pending)==DIRECT_LINK_APPLIED);
    const struct DirectLinkEvent cache=take(&g,DIRECT_LINK_ANSWER,SENT_GUEST,baud);
    const unsigned cycles=GBASIOTransferCycles(GBA_SIO_MULTI,baud,1);
    int32_t gtime=mTimingCurrentTime(&g.gba->timing);
    // Simulated owner barrier: no guest work/tick while the cached reply is
    // missing. Native state is already busy, but words/IRQ remain unpublished.
    assert(direct_link_transfer(g.link)==2);
    assert(rd(&g,GBA_REG_SIOCNT)&0x80);
    assert(rd(&g,GBA_REG_SIOMULTI0)==0xffff && rd(&g,GBA_REG_SIOMULTI1)==0xffff);
    hostRemainsParked(&h);
    assert(direct_link_receive(g.link,&pending)==DIRECT_LINK_REFUSED);
    empty(&g);
    // A changed guest SEND must NOT replace the already captured ANSWER.
    wr(&g,GBA_REG_SIOMLT_SEND,0xb3f0);
    currentNoIrq(&g);
    assert(mTimingCurrentTime(&g.gba->timing)==gtime);
    struct DirectLinkEvent wrong=cache;
    wrong.round++;
    assert(direct_link_receive(h.link,&wrong)==DIRECT_LINK_REFUSED);
    wrong=cache;wrong.baud^=1;
    assert(direct_link_receive(h.link,&wrong)==DIRECT_LINK_REFUSED);
    assert(direct_link_receive(h.link,&cache)==DIRECT_LINK_APPLIED);
    assert(direct_link_receive(h.link,&cache)==DIRECT_LINK_REFUSED);
    assert(direct_link_transfer(h.link)==2);
    // Represents local delivery known at both ends; NOT a network protocol.
    tick(&g,cycles-1);tick(&h,cycles-1);
    currentNoIrq(&g);currentNoIrq(&h);
    tick(&g,1);tick(&h,1);
    verifyDone(&g);verifyDone(&h);
    wr(&g,GBA_REG_IF,IRQ);wr(&h,GBA_REG_IF,IRQ);
    assert(direct_link_receive(h.link,&cache)==DIRECT_LINK_REFUSED);
    assert(direct_link_receive(g.link,&pending)==DIRECT_LINK_REFUSED);
    tick(&g,cycles);tick(&h,cycles);
    currentNoIrq(&g);currentNoIrq(&h);
    empty(&g);empty(&h);
    dispose(&h);dispose(&g);
}

static void guardedReceiverCannotWaitForAckYet(unsigned baud) {
    struct Endpoint h=make(0,baud,false), g=make(1,baud,true);
    const struct DirectLinkEvent pending=offer(&h,baud);
    assert(direct_link_receive(g.link,&pending)==DIRECT_LINK_APPLIED);
    assert(direct_link_transfer(g.link)==1); // Deferred, not yet clocking.
    empty(&g); // No ANSWER has been captured. A naive owner freeze deadlocks.
    assert(direct_link_receive(g.link,&pending)==DIRECT_LINK_REFUSED);
    tick(&g,GBASIOTransferCycles(GBA_SIO_MULTI,baud,1));
    currentNoIrq(&g);empty(&g);
    hostRemainsParked(&h);
    dispose(&h);dispose(&g);
}

int main(void){
    for(unsigned baud=0;baud<4;baud++){
        control(baud);
        diagnosticHold(baud);
        guardedReceiverCannotWaitForAckYet(baud);
    }
    puts("PASS 4 baud settings: lost offer parks parent; lost answer alone lets receiver complete");
    puts("PASS 4 simulated owner holds: exact cached response, duplicate denied, one paired timed completion");
    puts("PASS 4 guarded early offers: deferred is not clocking; no cached answer or IRQ to acknowledge");
    return 0;
}
