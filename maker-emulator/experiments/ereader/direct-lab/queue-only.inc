/* Included only in a disposable copy of the actual Direct backend. */
static struct GBACartEReader* reader_device(struct Direct* d) {
    if (!d || !d->core || !pthread_equal(d->ereader_owner,pthread_self()) ||
        d->core->platform(d->core)!=mPLATFORM_GBA) return NULL;
    struct GBA* gba=d->core->board;
    return gba && (gba->memory.hw.devices&HW_EREADER) ? &gba->memory.ereader : NULL;
}
static bool reader_pending(struct Direct* d) {
    struct GBACartEReader* r=reader_device(d);
    if (!r) return false;
    for (size_t i=0;i<EREADER_CARDS_MAX;i++) if (r->cards[i].data) return true;
    return false;
}
// Pinned scanner Control0 bit 4 is the guest-controlled SCAN line.
static bool reader_scanning(struct Direct* d) {
    struct GBACartEReader* r=reader_device(d);
    return r && (r->registerControl0&0x10);
}
static bool reader_blocks_link(struct Direct* d) {
#ifdef EREADER_PENDING_ONLY_BASELINE
    return reader_pending(d);
#else
    return reader_pending(d) || reader_scanning(d);
#endif
}
static bool reader_queue(struct Direct* d,const uint8_t* raw,size_t count) {
    if (!reader_device(d) || reader_scanning(d)) return false;
#ifdef MAKER_LINK
    if (d->link_lock) return false;
#endif
#ifdef MAKER_COOP
    if (d->coop_mailbox && !d->coop_retired) return false;
#endif
    // Deliberately no writes to guest SCAN, no frame, and no native trigger.
    return EReaderLabOwnerOffer(d->ereader_owner,d->core,raw,count);
}

// The pinned snapshot omits the reader's queue, registers and scan data.
// Even a low SCAN line is not proof that those fields match a snapshot.
// Preserve ordinary battery handling and all stock (unstaged) behavior.
enum { EREADER_LAB_STATE_UNCAPTURED=6 };
static bool reader_snapshot_unavailable(struct Direct* d) {
    return d && (!pthread_equal(d->ereader_owner,pthread_self()) || reader_device(d));
}
