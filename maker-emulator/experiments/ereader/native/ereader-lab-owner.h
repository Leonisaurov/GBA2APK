#ifndef MAKER_EREADER_LAB_OWNER_H
#define MAKER_EREADER_LAB_OWNER_H

#include <mgba/core/core.h>
#include <mgba/gba/interface.h>
#include <mgba/internal/gba/gba.h>
#include <pthread.h>

/* Prototype for the hardened scanner only. Call at a safe guest-bus boundary.
 * Binding is owned by the caller/core session; not a production JNI endpoint. */
static bool EReaderLabOwnerOffer(pthread_t owner, struct mCore* core,
                                const uint8_t* raw, size_t size) {
    if (!pthread_equal(owner, pthread_self()) || !core || !raw ||
        (size != 1872 && size != 2912) || core->platform(core) != mPLATFORM_GBA)
        return false;
    struct GBA* gba = core->board;
    if (!gba || !(gba->memory.hw.devices & HW_EREADER)) return false;
    struct GBACartEReader* reader = &gba->memory.ereader;
    for (size_t i = 0; i < EREADER_CARDS_MAX; i++)
        if (reader->cards[i].data) return false;
    size_t firstDifferent = 1;
    while (firstDifferent < size && raw[firstDifferent] == raw[0]) firstDifferent++;
    if (firstDifferent == size) return false;
    GBACartEReaderQueueCard(gba, raw, size);
    return reader->cards[0].data != NULL && reader->cards[0].size == size;
}
#endif
