#include "direct_link.h"
#include <mgba/core/core.h>
#include <mgba/internal/gba/gba.h>
#include <mgba/internal/gba/io.h>
#include <stdlib.h>
#include <string.h>

struct DirectLink {
    struct GBASIODriver driver; // first member: callbacks share the same owner
    struct mCore *core;
    struct GBA *gba;
    struct mTimingEvent complete;
    struct DirectLinkEvent queue[DIRECT_LINK_QUEUE];
    unsigned read, count, role;
    uint32_t round, frame;
    uint64_t generation;
    unsigned baud;
    uint16_t words[4],lastPeerWord;
    struct DirectLinkEvent deferredOffer;
    uint32_t deferredFrame;
    bool guardReceiver,deferred,guestArmed,multiEntry,internalWrite;
    bool attached, ended, peer, local, wasReady, starts, pending, waiting, frameBegun;
};

static struct DirectLink *owner(struct GBASIODriver *driver) {
    return (struct DirectLink *)driver;
}
static bool ready(const struct DirectLink *d) {
    return d->attached && d->peer && d->local && !d->ended && d->gba->sio.driver==&d->driver;
}
static void wipeQueue(struct DirectLink *d) {
    d->read=d->count=0;
    memset(d->queue,0,sizeof d->queue);
}
static void stop(struct DirectLink *d) {
    mTimingDeschedule(&d->gba->timing,&d->complete);
    d->ended=true;
    d->peer=d->starts=d->pending=d->waiting=d->frameBegun=false;
    d->deferred=d->guestArmed=d->multiEntry=d->internalWrite=false;
    memset(&d->deferredOffer,0,sizeof d->deferredOffer);
    wipeQueue(d);
    memset(d->words,0,sizeof d->words);
}
static void restore(struct DirectLink *d) {
    if (!d->attached) return;
    if (d->gba->sio.driver==&d->driver) {
        if (d->gba->sio.mode==GBA_SIO_MULTI) {
            // A failed cable transaction is not completion: no register
            // payload, no ready bit and no fresh IRQ. Prior real IRQs stay.
            d->gba->sio.siocnt=(d->gba->sio.siocnt&~0xbcU)|0x40U;
            // Entering driverless MULTI in stock mGBA uses device id 0.
            // Retiring a guest in the same mode must also clear its old SI.
            const uint16_t rcnt=GBASIORegisterRCNTFillSc(d->gba->sio.rcnt);
            d->gba->sio.rcnt=GBASIORegisterRCNTClearSd(GBASIORegisterRCNTClearSi(rcnt));
        }
        GBASIOSetDriver(&d->gba->sio,NULL);
    }
    d->attached=false;
}
static bool queue(struct DirectLink *d,uint8_t kind,uint16_t word) {
    if (d->count==DIRECT_LINK_QUEUE) { stop(d); return false; }
    unsigned tail=(d->read+d->count)%DIRECT_LINK_QUEUE;
    d->queue[tail]=(struct DirectLinkEvent){
        .generation=d->generation,.round=d->round,.word=word,.kind=kind,.baud=(uint8_t)d->baud
    };
    ++d->count;
    return true;
}
static void finish(struct mTiming *t,void *context,uint32_t late) {
    (void)t;
    struct DirectLink *d=context;
    if (!ready(d) || !d->pending || d->waiting || d->gba->sio.driver!=&d->driver ||
            d->gba->sio.mode!=GBA_SIO_MULTI) return;
    GBASIOMultiplayerFinishTransfer(&d->gba->sio,d->words,late);
    d->pending=d->guestArmed=false;
    if (d->round==UINT32_MAX) stop(d);
    else ++d->round;
}

static void setMode(struct GBASIODriver *driver,enum GBASIOMode mode) {
    struct DirectLink *d=owner(driver);
    d->local=mode==GBA_SIO_MULTI;
    d->multiEntry=d->local;
    d->lastPeerWord=d->gba->memory.io[GBA_REG(SIOMLT_SEND)];
    d->guestArmed=false;
    if (!d->local && d->wasReady) stop(d);
    if (ready(d)) d->wasReady=true;
}
static void reset(struct GBASIODriver *driver) { stop(owner(driver)); }
static bool handles(struct GBASIODriver *driver,enum GBASIOMode mode) {
    (void)driver;
    return mode==GBA_SIO_MULTI;
}
static int role(struct GBASIODriver *driver) { return (int)owner(driver)->role; }
static int count(struct GBASIODriver *driver) { return ready(owner(driver))?1:0; }
static bool start(struct GBASIODriver *driver) {
    struct DirectLink *d=owner(driver);
    d->starts=ready(d) && d->role==0 && !d->pending;
    // Our timed completion, never mGBA's dummy completion.
    return false;
}
static uint16_t writeSio(struct GBASIODriver *driver,uint16_t val) {
    struct DirectLink *d=owner(driver);
    if (d->starts) {
        d->starts=false;
        d->pending=d->waiting=true;
        d->baud=val&3;
        d->words[0]=d->gba->memory.io[GBA_REG(SIOMLT_SEND)];
        queue(d,DIRECT_LINK_OFFER,d->words[0]);
    }
    if(d->role==1 && d->guardReceiver && !d->internalWrite) {
        // A real subsequent guest SIOCNT write can stage the same send word
        // twice. The first mode-select write alone is not a transaction.
        if(!d->multiEntry && !d->pending) d->guestArmed=true;
        d->multiEntry=false;
    }
    const bool readyNow=ready(d);
    // The pinned local Link driver mirrors multiplayer READY on RCNT.SD.
    // A cartridge polling the pin must see the same result as SIOCNT.
    d->gba->sio.rcnt=GBASIORegisterRCNTSetSd(d->gba->sio.rcnt,readyNow);
    if (!readyNow) return (val&~0xfcU)|0x44U;
    return (val&~0xfcU)|(d->role?0x14U:0)|(d->pending?0x88U:0x08U);
}

static void refresh(struct DirectLink *d) {
    d->internalWrite=true;
    GBASIOWriteSIOCNT(&d->gba->sio,d->gba->sio.siocnt&~0x80U);
    d->internalWrite=false;
}
bool direct_link_guard_receiver(struct DirectLink *d,bool enable) {
    if(!d || d->attached)return false;
    d->guardReceiver=enable;
    return true;
}
struct DirectLink *direct_link_create(struct mCore *core) {
    if (!core || !core->platform || core->platform(core)!=mPLATFORM_GBA || !core->board ||
            !core->step || !core->frameCounter || !core->setKeys) return NULL;
    struct DirectLink *d=calloc(1,sizeof *d);
    if (!d) return NULL;
    d->core=core;
    d->gba=core->board;
    d->driver=(struct GBASIODriver){
        .reset=reset,.setMode=setMode,.handlesMode=handles,.connectedDevices=count,
        .deviceId=role,.start=start,.writeSIOCNT=writeSio
    };
    d->complete=(struct mTimingEvent){
        .context=d,.name="Maker serial Link",.callback=finish,.priority=0x80
    };
    return d;
}
bool direct_link_attach(struct DirectLink *d,uint64_t generation,unsigned localRole) {
    if (!d || d->attached || generation<=d->generation || localRole>1 || d->gba->sio.driver ||
            (d->gba->sio.mode==GBA_SIO_MULTI && GBASIOMultiplayerIsBusy(d->gba->sio.siocnt)) ||
            mTimingIsScheduled(&d->gba->timing,&d->gba->sio.completeEvent)) return false;
    d->generation=generation;
    d->role=localRole;
    d->round=1;
    d->ended=d->peer=d->wasReady=d->starts=d->pending=d->waiting=d->frameBegun=false;
    d->deferred=d->guestArmed=d->multiEntry=d->internalWrite=false;
    d->lastPeerWord=d->gba->memory.io[GBA_REG(SIOMLT_SEND)];
    memset(&d->deferredOffer,0,sizeof d->deferredOffer);
    d->local=d->gba->sio.mode==GBA_SIO_MULTI;
    d->attached=true;
    wipeQueue(d);
    GBASIOSetDriver(&d->gba->sio,&d->driver);
    if (d->local) {
        refresh(d);
        d->gba->sio.rcnt=GBASIORegisterRCNTSetSi(d->gba->sio.rcnt,localRole!=0);
    }
    return true;
}
bool direct_link_is_multi(const struct DirectLink *d) {
    return d && d->gba->sio.mode==GBA_SIO_MULTI;
}
bool direct_link_peer_multi(struct DirectLink *d,uint64_t generation,bool remoteReady) {
    if (!d || !d->attached || d->ended || generation!=d->generation || d->gba->sio.driver!=&d->driver) return false;
    if (!remoteReady && d->wasReady) { stop(d); restore(d); return true; }
    d->peer=remoteReady;
    if (ready(d)) {
        d->wasReady=true;
        // Do not manufacture a BUSY rising edge on a repeated ready notice.
        if (!d->pending) refresh(d);
    }
    return true;
}
unsigned direct_link_transfer(const struct DirectLink *d) {
    if(!d || !ready(d))return 0;
    if(d->waiting || d->deferred)return 1;
    return d->pending?2:0;
}
bool direct_link_take(struct DirectLink *d,struct DirectLinkEvent *out) {
    if (!d || !out || !d->count || d->ended || d->gba->sio.driver!=&d->driver) return false;
    *out=d->queue[d->read];
    memset(&d->queue[d->read],0,sizeof *out);
    d->read=(d->read+1)%DIRECT_LINK_QUEUE;
    --d->count;
    return true;
}
static enum DirectLinkReceived apply(struct DirectLink *d,const struct DirectLinkEvent *in) {
    if (!d || !in || !ready(d) || in->generation!=d->generation || in->round!=d->round ||
            in->baud>3 || mTimingIsScheduled(&d->gba->timing,&d->complete))
        return DIRECT_LINK_REFUSED;
    if (d->role==0) {
        if (in->kind!=DIRECT_LINK_ANSWER || !d->waiting || !d->pending || in->baud!=d->baud)
            return DIRECT_LINK_REFUSED;
        d->waiting=false;
        d->words[1]=in->word;
    } else {
        if (in->kind!=DIRECT_LINK_OFFER || d->pending) return DIRECT_LINK_REFUSED;
        d->baud=in->baud;
        d->pending=true;
        d->words[0]=in->word;
        d->words[1]=d->gba->memory.io[GBA_REG(SIOMLT_SEND)];
        d->guestArmed=false;
        if (!queue(d,DIRECT_LINK_ANSWER,d->words[1])) return DIRECT_LINK_REFUSED;
        d->gba->sio.siocnt|=0x80U;
        d->gba->memory.io[GBA_REG(SIOMULTI0)]=0xffff;
        d->gba->memory.io[GBA_REG(SIOMULTI1)]=0xffff;
        d->gba->memory.io[GBA_REG(SIOMULTI2)]=0xffff;
        d->gba->memory.io[GBA_REG(SIOMULTI3)]=0xffff;
    }
    d->words[2]=d->words[3]=0xffff;
    mTimingSchedule(&d->gba->timing,&d->complete,GBASIOTransferCycles(GBA_SIO_MULTI,d->baud,1));
    return DIRECT_LINK_APPLIED;
}
enum DirectLinkReceived direct_link_receive(struct DirectLink *d,const struct DirectLinkEvent *in) {
    if(!d || !in)return DIRECT_LINK_REFUSED;
    if(d->role==1 && d->guardReceiver && !d->guestArmed) {
        if(!ready(d) || d->pending || d->deferred || in->kind!=DIRECT_LINK_OFFER ||
                in->generation!=d->generation || in->round!=d->round || in->baud>3)
            return DIRECT_LINK_REFUSED;
        d->deferredOffer=*in;
        d->deferredFrame=d->core->frameCounter(d->core);
        d->deferred=true;
        return DIRECT_LINK_APPLIED;
    }
    return apply(d,in);
}
static void offerAfterGuestStep(struct DirectLink *d) {
    if(!d->guardReceiver || d->role!=1 || !d->local || d->ended)return;
    const uint16_t sample=d->gba->memory.io[GBA_REG(SIOMLT_SEND)];
    if(sample!=d->lastPeerWord) {
        d->lastPeerWord=sample;
        if(!d->pending)d->guestArmed=true;
    }
    if(!d->deferred || !ready(d))return;
    // A game can legally reuse a latched word without updating SIOCNT/SEND.
    // Two guest frames is the upper grace bound; then use the real latch.
    if(!d->guestArmed && (uint32_t)(d->core->frameCounter(d->core)-d->deferredFrame)<2)return;
    const struct DirectLinkEvent offer=d->deferredOffer;
    d->deferred=false;
    memset(&d->deferredOffer,0,sizeof d->deferredOffer);
    if(apply(d,&offer)!=DIRECT_LINK_APPLIED)stop(d);
}
enum DirectLinkSlice direct_link_slice(struct DirectLink *d,uint32_t keys,unsigned steps) {
    if (!d || !steps || steps>DIRECT_LINK_STEP_CAP) return DIRECT_LINK_INVALID;
    if (d->ended) { restore(d); d->ended=false; return DIRECT_LINK_END; }
    if (!d->attached) return DIRECT_LINK_LOCAL;
    if (d->gba->sio.driver!=&d->driver) {
        stop(d); restore(d); d->ended=false; return DIRECT_LINK_END;
    }
    if (d->waiting) return DIRECT_LINK_WAIT;
    if (d->count) return DIRECT_LINK_YIELD;
    if (!d->frameBegun) {
        d->frame=d->core->frameCounter(d->core);
        d->frameBegun=true;
        d->core->setKeys(d->core,keys&0x3ffU);
    }
    for (unsigned i=0;i<steps;++i) {
        d->core->step(d->core);
        offerAfterGuestStep(d);
        bool frameDone=d->core->frameCounter(d->core)!=d->frame;
        if (d->ended) {
            restore(d); d->ended=false;
            return frameDone?DIRECT_LINK_FRAME_END:DIRECT_LINK_END;
        }
        if (frameDone) {
            d->frameBegun=false;
            return DIRECT_LINK_FRAME;
        }
        if (d->waiting) return DIRECT_LINK_WAIT;
        // A guest ACK from a latched word must get a chance to leave the
        // owner before the CPU reaches its next mode exit and clears the queue.
        if (d->count) return DIRECT_LINK_YIELD;
    }
    return DIRECT_LINK_YIELD;
}
void direct_link_cancel(struct DirectLink *d) {
    if (!d || !d->attached) return;
    stop(d);
    restore(d);
}
void direct_link_destroy(struct DirectLink *d) {
    if (!d) return;
    direct_link_cancel(d);
    free(d);
}
