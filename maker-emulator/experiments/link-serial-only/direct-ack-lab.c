// In-memory owner barrier experiment; no wire encoding or Player integration.
#define main loss_holdout_main
#include "direct-loss-holdout.c"
#undef main

enum Kind { OFFER, ANSWER, RECEIPT, READY };
struct Msg {
    uint64_t session, epoch;
    struct DirectLinkEvent event;
    enum Kind kind;
};
struct Gate {
    bool negotiated, stopped, host, cached, released, applied;
    uint64_t session, epoch, next;
    struct Msg offer, answer;
    unsigned native_deliveries;
};

static bool same(struct Msg a, struct Msg b) {
    return a.kind==b.kind && a.session==b.session && a.epoch==b.epoch &&
        a.event.generation==b.event.generation && a.event.round==b.event.round &&
        a.event.baud==b.event.baud && a.event.kind==b.event.kind && a.event.word==b.event.word;
}
static struct Msg as(struct Msg a, enum Kind k) { a.kind=k; return a; }
static bool consume(struct Gate *g, struct Endpoint *e, struct Msg m,
                    struct Msg *out, bool *reply) {
    *reply=false;
    if (!g->negotiated || g->stopped || !g->next || m.session!=g->session ||
        m.epoch!=g->epoch || m.event.generation!=ID || m.event.round!=g->next ||
        m.event.baud>3) return false;
    if (g->host) {
        if(m.kind==ANSWER && m.event.kind==DIRECT_LINK_ANSWER &&
           m.event.baud==g->offer.event.baud) {
            if (g->applied) {
                if (!same(m,g->answer)) return false;
            } else {
                if (direct_link_receive(e->link,&m.event)!=DIRECT_LINK_APPLIED) return false;
                ++g->native_deliveries;
                g->applied=true;g->answer=m;
            }
            *reply=true;*out=as(g->answer,RECEIPT);
            return true;
        }
        if(m.kind==READY && g->applied && same(m,as(g->answer,READY))) {
            g->released=true;
            return true;
        }
    } else {
        if(m.kind==OFFER && m.event.kind==DIRECT_LINK_OFFER) {
            if(g->applied) {
                if(!same(m,g->offer)) return false;
            } else {
                if(direct_link_receive(e->link,&m.event)!=DIRECT_LINK_APPLIED) return false;
                ++g->native_deliveries;
                g->applied=true;g->offer=m;
            }
            if(g->cached) {*reply=true;*out=g->answer;}
            return true;
        }
        if(m.kind==RECEIPT && g->cached && same(m,as(g->answer,RECEIPT))) {
            *reply=true;*out=as(g->answer,READY);
            // Local owner may release only after the READY write succeeds.
            return true;
        }
    }
    return false;
}
static bool capture(struct Gate *g,struct Endpoint *e){
    struct DirectLinkEvent a;
    if(!g->negotiated || g->stopped || g->host || !g->applied || g->cached ||
       !direct_link_take(e->link,&a)) return false;
    assert(a.kind==DIRECT_LINK_ANSWER && a.generation==ID && a.round==g->next
           && a.baud==g->offer.event.baud);
    g->answer=(struct Msg){g->session,g->epoch,a,ANSWER};g->cached=true;
    return true;
}
static void work(struct Gate *g,struct Endpoint *e,unsigned cycles){
    if(!g->stopped && (g->released || (!g->host && !g->cached))) tick(e,cycles);
}
static void reject(struct Gate*g,struct Endpoint*e,struct Msg m) {
    struct Msg out; bool reply;
    assert(!consume(g,e,m,&out,&reply)&&!reply);
}
static void hold(struct Gate*g,struct Endpoint*e,unsigned cycles){
    int32_t c=mTimingCurrentTime(&e->gba->timing);
    work(g,e,cycles*2);
    assert(mTimingCurrentTime(&e->gba->timing)==c);
    currentNoIrq(e);
    assert(rd(e,GBA_REG_SIOMULTI0)==0xffff && rd(e,GBA_REG_SIOMULTI1)==0xffff);
}
static void exercise(unsigned baud, bool cut) {
    struct Endpoint h=make(0,baud,false),g=make(1,baud,false);
    struct Gate a={.host=true,.session=971,.epoch=3,.next=1},
                b={.session=971,.epoch=3,.next=1};
    a.offer=(struct Msg){a.session,a.epoch,offer(&h,baud),OFFER};
    struct Msg msg,receipt,ready,response,invalid; bool reply;
    unsigned cycles=GBASIOTransferCycles(GBA_SIO_MULTI,baud,1);
    reject(&b,&g,a.offer); // No bilateral opt-in; old v1 never enters this gate.
    assert(!capture(&b,&g));
    a.negotiated=b.negotiated=true; // Test assumes authenticated peer setup.
    invalid=a.offer; ++invalid.epoch;reject(&b,&g,invalid);
    reject(&a,&h,as(a.offer,READY));
    assert(consume(&b,&g,a.offer,&msg,&reply)&&!reply);
    assert(capture(&b,&g));
    response=b.answer; // Drop first ANSWER and mutate guest SEND afterward.
    wr(&g,GBA_REG_SIOMLT_SEND,0x41ff);
    hold(&a,&h,cycles);hold(&b,&g,cycles);
    invalid=a.offer;invalid.event.word^=1;reject(&b,&g,invalid);
    assert(consume(&b,&g,a.offer,&msg,&reply)&&reply&&same(msg,response));
    invalid=msg;++invalid.session;reject(&a,&h,invalid);
    invalid=msg;++invalid.event.round;reject(&a,&h,invalid);
    invalid=msg;invalid.event.baud^=1;reject(&a,&h,invalid);
    assert(consume(&a,&h,msg,&receipt,&reply)&&reply);
    invalid=msg;invalid.event.word^=1;reject(&a,&h,invalid);
    hold(&a,&h,cycles);hold(&b,&g,cycles); // first RECEIPT lost
    assert(consume(&a,&h,msg,&invalid,&reply)&&reply&&same(invalid,receipt));
    invalid=receipt;invalid.event.word^=1;reject(&b,&g,invalid);
    invalid=receipt;++invalid.epoch;reject(&b,&g,invalid);
    assert(consume(&b,&g,receipt,&ready,&reply)&&reply);
    assert(!b.released);
    hold(&a,&h,cycles);hold(&b,&g,cycles);
    assert(consume(&b,&g,receipt,&invalid,&reply)&&reply&&same(invalid,ready));
    // Model local successful READY write, not guaranteed peer receipt.
    b.released=true;
    if(cut) {
        work(&b,&g,cycles);
        verifyDone(&g);
        hold(&a,&h,cycles);
        a.stopped=b.stopped=true;
        reject(&a,&h,ready);reject(&b,&g,a.offer);
    } else {
        invalid=ready;invalid.event.generation++;reject(&a,&h,invalid);
        assert(consume(&a,&h,ready,&msg,&reply)&&!reply&&a.released);
        assert(consume(&a,&h,ready,&msg,&reply)&&!reply&&a.released);
        work(&a,&h,cycles-1);work(&b,&g,cycles-1);
        currentNoIrq(&h);currentNoIrq(&g);
        work(&a,&h,1);work(&b,&g,1);
        verifyDone(&h);verifyDone(&g);
        wr(&h,GBA_REG_IF,IRQ);wr(&g,GBA_REG_IF,IRQ);
        work(&a,&h,cycles);work(&b,&g,cycles);
        currentNoIrq(&h);currentNoIrq(&g);
        // Fence installed when owner moves to a new round.
        a.next++;b.next++;
        reject(&a,&h,ready);reject(&a,&h,response);reject(&b,&g,a.offer);
    }
    assert(a.native_deliveries==1 && b.native_deliveries==1);
    dispose(&h);dispose(&g);
}
#ifndef DIRECT_ACK_ENTRY
#define DIRECT_ACK_ENTRY main
#endif
int DIRECT_ACK_ENTRY(void){
    for(unsigned baud=0;baud<4;baud++){exercise(baud,false);exercise(baud,true);}
    puts("PASS 4 baud settings: bilateral app barrier, exact cached reply/receipt/ready, one native delivery per owner");
    puts("PASS 4 loss controls: final READY loss can leave asymmetric commit; stale epoch/round and stopped sessions reject");
    return 0;
}
