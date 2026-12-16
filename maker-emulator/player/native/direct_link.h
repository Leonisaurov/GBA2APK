#ifndef MAKER_DIRECT_LINK_H
#define MAKER_DIRECT_LINK_H
#include <stdbool.h>
#include <stdint.h>

struct mCore;
struct DirectLink;
enum {
    DIRECT_LINK_QUEUE=8,
    DIRECT_LINK_STEP_CAP=4096
};
enum DirectLinkKind {
    DIRECT_LINK_OFFER=1,
    DIRECT_LINK_ANSWER=2
};
/* Internal typed event, NOT a wire layout. No struct memcpy on a socket.
 * Android must validate framing, authorize the peer/session, and dispatch
 * all calls to the existing mCore owner before giving the core an event. */
struct DirectLinkEvent {
    uint64_t generation;
    uint32_t round;
    uint16_t word;
    uint8_t kind, baud;
};
enum DirectLinkSlice {
    DIRECT_LINK_LOCAL=0,   /* No Link driver; continue normal solo runFrame */
    DIRECT_LINK_FRAME=1,   /* One new frame completed; publish/drain it once */
    DIRECT_LINK_YIELD=2,   /* Bounded CPU work done; no new frame to publish */
    DIRECT_LINK_WAIT=3,    /* Waiting on wire; did not advance beyond barrier */
    DIRECT_LINK_END=4,     /* Detached, no pending completion; inform UI */
    DIRECT_LINK_INVALID=5, /* Wrong arguments/borrowed core; no changes made */
    DIRECT_LINK_FRAME_END=6 /* Completed a frame and detached in one step */
};
enum DirectLinkReceived {
    DIRECT_LINK_APPLIED=1,
    DIRECT_LINK_REFUSED=0
};

/* All calls run on the same owner thread as the given mCore. They never
 * block on I/O. Before unloading/resetting the core, cancel and free Link. */
struct DirectLink *direct_link_create(struct mCore *core);
void direct_link_destroy(struct DirectLink *link);
/* Player receiver cadence guard: give the guest a short chance to arm its
 * own serial latch before delivering an early remote offer. Must be set
 * before attaching; it never substitutes payloads or spins on the transport. */
bool direct_link_guard_receiver(struct DirectLink *link,bool enable);
/* 0 idle, 1 still awaiting peer word, 2 exchange accepted and clocking. */
unsigned direct_link_transfer(const struct DirectLink *link);
/* Generation is a nonzero, increasing local lease chosen by the coordinator
 * for this same authenticated pairing. Unlike guest state, it never rewinds. */
bool direct_link_attach(struct DirectLink *link,uint64_t generation,unsigned role);
bool direct_link_is_multi(const struct DirectLink *link);
/* Confirm peer mode for this generation only, after the chosen peer provides
 * it. False tears the generation down; a fresh one is required for reentry. */
bool direct_link_peer_multi(struct DirectLink *link,uint64_t generation,bool ready);
bool direct_link_take(struct DirectLink *link,struct DirectLinkEvent *event);
enum DirectLinkReceived direct_link_receive(struct DirectLink *link,const struct DirectLinkEvent *event);
enum DirectLinkSlice direct_link_slice(struct DirectLink *link,uint32_t keys,unsigned maxSteps);
void direct_link_cancel(struct DirectLink *link);
#endif
