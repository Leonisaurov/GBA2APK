// Original generic Link experiment: no wire codec and no Player change.
#define DIRECT_ACK_ENTRY ack_lab_main
#include "direct-ack-lab.c"
#undef DIRECT_ACK_ENTRY

enum Recovery { LEGACY, LIVE_IDLE, RETIRE };
struct Lease {
    uint64_t connection, generation;
    uint32_t next;
    bool idle;
};
// Diagnostic decision only. Matching counters cannot grant a new socket
// permission to resume an old game/transfer.
static enum Recovery recover(bool localOptIn,bool peerOptIn,bool continuity,
                             struct Lease local,struct Lease peer) {
    if(!localOptIn || !peerOptIn)return LEGACY;
    if(!continuity || !local.idle || !peer.idle || !local.next ||
       local.connection!=peer.connection || local.generation!=peer.generation ||
       local.next!=peer.next)return RETIRE;
    return LIVE_IDLE;
}
static void retire(struct Gate *gate,struct Endpoint *owner) {
    // Run on the owner at the next boundary; invalidate before draining input.
    gate->stopped=true;
    direct_link_cancel(owner->link);
}
static void checkLocal(struct Endpoint*e) {
    assert(!(rd(e,GBA_REG_SIOCNT)&0x80));
    assert(direct_link_transfer(e->link)==0);
    empty(e);
    int first=direct_link_slice(e->link,0,1);
    assert(first==DIRECT_LINK_END || first==DIRECT_LINK_LOCAL);
    assert(direct_link_slice(e->link,0,1)==DIRECT_LINK_LOCAL);
}
static void startRound(struct Endpoint*e,struct Gate*a,uint32_t n) {
    struct DirectLinkEvent ev;
    wr(e,GBA_REG_SIOCNT,0x6080);
    assert(direct_link_take(e->link,&ev) && ev.round==n && ev.kind==DIRECT_LINK_OFFER);
    a->offer=(struct Msg){a->session,a->epoch,ev,OFFER};
}
static void transfer(bool loseFinal, bool cutBeforeGuestCommit, bool reportReady) {
    struct Endpoint h=make(0,0,false),g=make(1,0,false);
    struct Gate a={.negotiated=true,.host=true,.session=971,.epoch=3,.next=1},
                b={.negotiated=true,.session=971,.epoch=3,.next=1};
    unsigned cycles=GBASIOTransferCycles(GBA_SIO_MULTI,0,1);
    struct Msg out,receipt,ready;bool reply;
    startRound(&h,&a,1);
    assert(consume(&b,&g,a.offer,&out,&reply)&&!reply&&capture(&b,&g));
    assert(consume(&a,&h,b.answer,&receipt,&reply)&&reply);
    assert(consume(&b,&g,receipt,&ready,&reply)&&reply);
    b.released=true; // local write succeeded; peer receipt is still unknown
    if(!loseFinal) {
        assert(consume(&a,&h,ready,&out,&reply)&&!reply&&a.released);
        work(&a,&h,cycles);verifyDone(&h);
        work(&b,&g,cycles);verifyDone(&g);
        // The application may see a fresh serial START before EOF notification.
        // Native queues this as round 2 but it never receives a peer word.
        a=(struct Gate){.negotiated=true,.host=true,.session=971,.epoch=3,.next=2};
        wr(&h,GBA_REG_IF,IRQ);
        startRound(&h,&a,2);
        assert(direct_link_transfer(h.link)==1);
        reject(&a,&h,ready);
        hostRemainsParked(&h);
    } else if(cutBeforeGuestCommit) {
        work(&b,&g,cycles-1);
        assert(direct_link_transfer(g.link)==2);
        currentNoIrq(&g);
    } else {
        work(&b,&g,cycles);
        verifyDone(&g);
    }
    if(loseFinal) {
        // A second offer on an owner that has not agreed to advance its
        // live round cannot resolve a missing READY, even if it is idle.
        struct Msg ahead=a.offer;
        ++ahead.event.round;
        reject(&b,&g,ahead);
        assert(!b.stopped && !a.released);
    }
    if(reportReady && loseFinal){
        assert(ready.kind==READY && b.released && !a.released);
        // Raw observations, not a Java admission decision. Report the
        // owner barriers and real SIO/interrupt witnesses before teardown.
        printf("NATIVE_READY_CUT %s %u %u %d %d %u %u\n",
               cutBeforeGuestCommit?"before":"after",(unsigned)a.released,(unsigned)b.released,
               direct_link_transfer(h.link),direct_link_transfer(g.link),
               (unsigned)!!(rd(&h,GBA_REG_IF)&IRQ),(unsigned)!!(rd(&g,GBA_REG_IF)&IRQ));
    }
    uint16_t host0=rd(&h,GBA_REG_SIOMULTI0),host1=rd(&h,GBA_REG_SIOMULTI1);
    struct Lease x={.connection=4,.generation=ID,.next=a.next,.idle=false};
    struct Lease y=x;y.next=2;y.idle=!cutBeforeGuestCommit;
    assert(recover(true,true,false,x,y)==RETIRE);
    int32_t hostTime=mTimingCurrentTime(&h.gba->timing), guestTime=mTimingCurrentTime(&g.gba->timing);
    retire(&a,&h);retire(&b,&g);
    reject(&a,&h,ready);
    reject(&b,&g,receipt);
    retire(&a,&h);retire(&b,&g);
    assert(mTimingCurrentTime(&h.gba->timing)==hostTime && mTimingCurrentTime(&g.gba->timing)==guestTime);
    checkLocal(&h);checkLocal(&g);
    tick(&h,cycles);tick(&g,cycles);
    currentNoIrq(&h);
    assert(rd(&h,GBA_REG_SIOMULTI0)==host0 && rd(&h,GBA_REG_SIOMULTI1)==host1);
    // A previously published IRQ/state is not rolled back. An unpublished
    // transfer never gets a fake completion when solo timing resumes.
    if(cutBeforeGuestCommit)currentNoIrq(&g);
    else assert(rd(&g,GBA_REG_IF)&IRQ && rd(&g,GBA_REG_SIOMULTI0)==SENT_HOST &&
                rd(&g,GBA_REG_SIOMULTI1)==SENT_GUEST);
    assert(!direct_link_attach(h.link,ID,0));
    assert(direct_link_attach(h.link,ID+1,0));
    assert(direct_link_peer_multi(h.link,ID+1,true));
    assert(direct_link_receive(h.link,&ready.event)==DIRECT_LINK_REFUSED);
    assert(direct_link_transfer(h.link)==0);
    dispose(&h);dispose(&g);
}

int main(int argc,char**argv){
    bool reportReady=argc==2 && !strcmp(argv[1],"--report-ready");
    if(argc!=1&&!reportReady)return 2;
    struct Lease a={4,ID,2,true},b=a;
    assert(recover(true,true,true,a,b)==LIVE_IDLE);
    assert(recover(true,false,true,a,b)==LEGACY && recover(false,true,true,a,b)==LEGACY
           && recover(false,false,true,a,b)==LEGACY);
    assert(recover(true,true,false,a,b)==RETIRE); // same counters, new socket
    b=a;++b.next;assert(recover(true,true,true,a,b)==RETIRE);
    b=a;++b.generation;assert(recover(true,true,true,a,b)==RETIRE);
    b=a;++b.connection;assert(recover(true,true,true,a,b)==RETIRE);
    b=a;b.idle=false;assert(recover(true,true,true,a,b)==RETIRE);
    transfer(true,true,reportReady);
    transfer(true,false,reportReady);
    transfer(false,false,reportReady);
    puts("PASS 3 cut boundaries: before/after guest commit, plus actual round 2 with inactive peer");
    puts("PASS legacy opt-out, equal counters on new socket denied, fresh generation excludes old round");
    return 0;
}
