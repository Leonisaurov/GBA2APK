/* Host-only proof of the Maker mGBA SIO driver seam. No Android listener,
 * peer authentication, or game certification. Test traffic is synthetic. */
#include <mgba/core/core.h>
#include <mgba/gba/core.h>
#include <mgba/internal/gba/gba.h>
#include <mgba/internal/gba/io.h>
#include <mgba/internal/gba/savedata.h>
#include <assert.h>
#include <errno.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <sys/socket.h>
#include <unistd.h>

enum { WIRE=8, REQUEST=1, ANSWER=2 };
enum { IO=0x04000000, SRAM=0x0e000000 };
struct Seal {
    struct GBASIODriver driver;
    struct mTimingEvent done;
    bool ready, pending, starts;
    unsigned role, round, sent, got, rejected;
    int fd;
    uint16_t words[4];
    unsigned baud;
};

static struct Seal* own(struct GBASIODriver* d) {
    return (struct Seal*) d; // first member
}
static void finish(struct mTiming* timer,void* user,uint32_t late) {
    (void) timer;
    struct Seal* d=user;
    if (!d->ready || !d->pending || d->driver.p->mode!=GBA_SIO_MULTI) return;
    GBASIOMultiplayerFinishTransfer(d->driver.p,d->words,late);
    d->pending=false;
    ++d->round;
}
static void detach(struct Seal* d) {
    mTimingDeschedule(&d->driver.p->p->timing,&d->done);
    d->ready=d->pending=d->starts=false;
    d->driver.p->siocnt=(d->driver.p->siocnt&~0x88)|0x40; // READY/BUSY off, error/no IRQ
}
static void mode(struct GBASIODriver* driver,enum GBASIOMode new_mode) {
    if (new_mode!=GBA_SIO_MULTI) detach(own(driver));
}
static bool handles(struct GBASIODriver* driver,enum GBASIOMode m) {
    (void) driver;
    return m==GBA_SIO_MULTI;
}
static int role(struct GBASIODriver* driver) { return own(driver)->role; }
static int count(struct GBASIODriver* driver) { return own(driver)->ready?1:0; }
static bool start(struct GBASIODriver* driver) {
    struct Seal* d=own(driver);
    d->starts=d->ready && !d->pending && d->role==0 && d->round<65535;
    // Use our private completion event (after a matching response), not a
    // dummy transfer completing immediately over uninitialized words.
    return false;
}
static void encode(unsigned char* m,unsigned type,unsigned seq,unsigned baud,uint16_t word) {
    assert(seq<=65535 && baud<=3);
    m[0]='S'; m[1]=1; m[2]=type; m[3]=baud;
    m[4]=seq>>8; m[5]=seq&255;
    m[6]=word>>8; m[7]=word&255;
}
static void send_word(struct Seal* d,unsigned type,uint16_t word) {
    unsigned char packet[WIRE];
    encode(packet,type,d->round,d->baud,word);
    assert(send(d->fd,packet,sizeof packet,MSG_NOSIGNAL|MSG_DONTWAIT)==(ssize_t)sizeof packet);
    ++d->sent;
}
static uint16_t write_siocnt(struct GBASIODriver* driver,uint16_t val) {
    struct Seal* d=own(driver);
    if (!d->ready) return (val&~0x88)|0x40;
    if (d->starts) {
        d->starts=false;
        d->pending=true;
        d->baud=val&3;
        d->words[0]=driver->p->p->memory.io[GBA_REG(SIOMLT_SEND)];
        send_word(d,REQUEST,d->words[0]);
    }
    // Disallow guest from starting and leave hardware ID/IRQ to mGBA.
    return (val & ~0xfc) | (d->role?0x14:0) | (d->pending?0x88:0x08);
}
static void pump(struct Seal* d) {
    unsigned char p[WIRE];
    ssize_t n=recv(d->fd,p,sizeof p,MSG_DONTWAIT|MSG_TRUNC);
    if (n<0 && (errno==EAGAIN || errno==EWOULDBLOCK)) return;
    assert(n>=0);
    if (n!=WIRE || p[0]!='S' || p[1]!=1 || p[3]>3 || (unsigned)(p[4]*256+p[5])!=d->round ||
            !d->ready || d->driver.p->mode!=GBA_SIO_MULTI ||
            (d->role==0 && (p[2]!=ANSWER || !d->pending || p[3]!=d->baud ||
                     mTimingIsScheduled(&d->driver.p->p->timing,&d->done))) ||
            (d->role==1 && (p[2]!=REQUEST || d->pending))) {
        ++d->rejected;
        return;
    }
    ++d->got;
    uint16_t w=(uint16_t)(p[6]*256+p[7]);
    if (d->role==1) {
        d->baud=p[3];
        d->pending=true;
        d->driver.p->siocnt|=0x80;
        d->words[0]=w;
        d->words[1]=d->driver.p->p->memory.io[GBA_REG(SIOMLT_SEND)];
        send_word(d,ANSWER,d->words[1]);
    } else d->words[1]=w;
    d->words[2]=d->words[3]=UINT16_MAX;
    mTimingSchedule(&d->driver.p->p->timing,&d->done,GBASIOTransferCycles(GBA_SIO_MULTI,d->baud,1));
}
static struct mCore* create(struct Seal* d,unsigned r,int fd) {
    struct mCore* c=GBACoreCreate();
    assert(c&&c->init(c));
    mCoreInitConfig(c,NULL);
    c->reset(c);
    struct GBA* g=c->board;
    *d=(struct Seal){.role=r,.fd=fd,.ready=true,.round=1,
        .driver={.setMode=mode,.handlesMode=handles,.connectedDevices=count,.deviceId=role,.start=start,.writeSIOCNT=write_siocnt},
        .done={.context=d,.name="Serial-only link lab",.callback=finish,.priority=0x80}};
    GBASIOSetDriver(&g->sio,&d->driver);
    c->busWrite16(c,IO+GBA_REG_RCNT,0);
    c->busWrite16(c,IO+GBA_REG_SIOCNT,0x2000);
    d->ready=true; // synthetic admission: both local handles are controlled by this harness
    return c;
}
static uint16_t rd(struct mCore* c,uint16_t reg) { return c->busRead16(c,IO+reg); }
static void wr(struct mCore* c,uint16_t reg,uint16_t value) { c->busWrite16(c,IO+reg,value); }

int main(void) {
    int pair[2];
    assert(socketpair(AF_UNIX,SOCK_SEQPACKET,0,pair)==0);
    struct Seal sides[2];
    struct mCore* c[2]={create(&sides[0],0,pair[0]),create(&sides[1],1,pair[1])};
    struct GBA* g[2]={c[0]->board,c[1]->board};
    for (unsigned i=0;i<2;++i) {
        c[i]->busWrite8(c[i],SRAM+7,i?0x94:0x5c);
        assert(c[i]->busRead8(c[i],SRAM+7)==(i?0x94:0x5c));
    }
    for (unsigned t=0;t<8;++t) {
        uint16_t word[2]={(uint16_t)(t?0x8000+t:0xffff),(uint16_t)(0x100+t)};
        for (unsigned i=0;i<2;++i) {
            wr(c[i],GBA_REG_IF,0x80);
            wr(c[i],GBA_REG_SIOMLT_SEND,word[i]);
            wr(c[i],GBA_REG_SIOCNT,0x2000|(t&3)|((t&4)?0x4000:0));
            assert((rd(c[i],GBA_REG_SIOCNT)&0x1c)==(i?0x1c:0x08));
        }
        wr(c[1],GBA_REG_SIOCNT,rd(c[1],GBA_REG_SIOCNT)|0x80);
        assert(sides[1].sent==t);
        assert(!(rd(c[1],GBA_REG_SIOCNT)&0x80));
        wr(c[0],GBA_REG_SIOCNT,rd(c[0],GBA_REG_SIOCNT)|0x80);
        assert(rd(c[0],GBA_REG_SIOCNT)&0x80);
        unsigned char stale[WIRE];
        encode(stale,ANSWER,t,t&3,0xabcd);
        assert(send(pair[1],stale,sizeof stale,0)==sizeof stale);
        pump(&sides[0]);
        assert(!mTimingIsScheduled(&g[0]->timing,&sides[0].done));
        pump(&sides[1]);
        pump(&sides[0]);
        int delay=GBASIOTransferCycles(GBA_SIO_MULTI,t&3,1);
        for (unsigned i=0;i<2;++i) {
            assert(rd(c[i],GBA_REG_SIOCNT)&0x80);
            assert(!(rd(c[i],GBA_REG_IF)&0x80));
            assert(mTimingUntil(&g[i]->timing,&sides[i].done)==delay);
            int until=delay-1;
            while (until>0) {
                int x=mTimingNextEvent(&g[i]->timing);
                if (x>until) x=until;
                mTimingTick(&g[i]->timing,x);
                until-=x;
            }
            assert(rd(c[i],GBA_REG_SIOCNT)&0x80);
            mTimingTick(&g[i]->timing,1);
            mTimingTick(&g[i]->timing,0); // re-root scheduler after IRQ-sensitive events
            assert(!(rd(c[i],GBA_REG_SIOCNT)&0x80));
            assert(rd(c[i],GBA_REG_SIOMULTI0)==word[0] && rd(c[i],GBA_REG_SIOMULTI1)==word[1]);
            assert(rd(c[i],GBA_REG_SIOMULTI2)==UINT16_MAX && rd(c[i],GBA_REG_SIOMULTI3)==UINT16_MAX);
            assert((rd(c[i],GBA_REG_IF)&0x80)==((t&4)?0x80:0));
            assert(c[i]->busRead8(c[i],SRAM+7)==(i?0x94:0x5c));
        }
    }
    assert(sides[0].rejected==8 && sides[1].rejected==0);
    assert(sides[0].sent==8 && sides[1].sent==8 && sides[0].got==8 && sides[1].got==8);
    wr(c[0],GBA_REG_IF,0x80);
    wr(c[0],GBA_REG_SIOCNT,0x6080);
    pump(&sides[1]);
    pump(&sides[0]); // both now have a queued completion
    assert(mTimingIsScheduled(&g[0]->timing,&sides[0].done));
    for (unsigned i=0;i<2;++i) {
        detach(&sides[i]);
        assert(!(rd(c[i],GBA_REG_SIOCNT)&0x88));
        assert(!mTimingIsScheduled(&g[i]->timing,&sides[i].done));
        assert(sides[i].round==9);
        GBASIOSetDriver(&g[i]->sio,NULL);
        mCoreConfigDeinit(&c[i]->config);
        c[i]->deinit(c[i]);
        close(pair[i]);
    }
    puts("PASS stock mGBA serial-only: 8 Multi-Pak rounds, 4 baud clocks, IRQ/BUSY, stale reply refusal, detach, SRAM stayed local");
    return 0;
}
