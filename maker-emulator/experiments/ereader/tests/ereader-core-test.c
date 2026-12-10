/* Synthetic cartridge header and strip; no retail game, BIOS or card data. */
#include <assert.h>
#include <stdio.h>
#include <mgba/core/core.h>
#include <mgba/gba/core.h>
#include <mgba/gba/interface.h>
#include <mgba/internal/gba/gba.h>
#include <mgba-util/vfs.h>

enum { CONTROL0 = 0x0e00ffb0, CONTROL1 = 0x0e00ffb1 };

static struct mCore* openCore(const char* code) {
    uint8_t rom[512] = {0};
    /* ARM B .; stock override key, not retail cartridge contents. */
    rom[0] = 0xfe; rom[1] = 0xff; rom[2] = 0xff; rom[3] = 0xea;
    memcpy(rom + 0xac, code, 4);
    rom[0xb2] = 0x96;
    struct mCore* core = GBACoreCreate();
    assert(core && core->init(core));
    mCoreInitConfig(core, NULL);
    struct mCoreOptions cfg = {.useBios = false};
    mCoreConfigLoadDefaults(&core->config, &cfg);
    mCoreLoadConfig(core);
    struct VFile* file = VFileMemChunk(rom, sizeof(rom));
    assert(file && core->loadROM(core, file));
    core->reset(core);
    return core;
}

static void closeCore(struct mCore* core) {
    core->unloadROM(core);
    mCoreConfigDeinit(&core->config);
    core->deinit(core);
}

static bool queueRaw(struct mCore* core, const uint8_t* bytes, size_t size) {
    struct GBA* gba = core->board;
    struct GBACartEReader* reader = &gba->memory.ereader;
    if (!(gba->memory.hw.devices & HW_EREADER) ||
        (size != 1872 && size != 2912) || reader->dots || reader->cards[0].data) {
        return false;
    }
    GBACartEReaderQueueCard(gba, bytes, size);
    return reader->cards[0].data != NULL;
}

static void exercise(const char* code, bool readerExpected, size_t size) {
    struct mCore* core = openCore(code);
    struct GBA* gba = core->board;
    struct GBACartEReader* reader = &gba->memory.ereader;
    uint8_t raw[2913] = {2};
    assert(!!(gba->memory.hw.devices & HW_EREADER) == readerExpected);
    assert(!reader->dots && !reader->cards[0].data);
    assert(!queueRaw(core, raw, 0));
    assert(!queueRaw(core, raw, 1344));
    assert(!queueRaw(core, raw, 2913));
    if (!readerExpected) {
        assert(!queueRaw(core, raw, size));
        core->busWrite8(core, CONTROL0, 0x10);
        core->busWrite8(core, CONTROL1, 0);
        assert(!reader->dots && !reader->cards[0].data);
        closeCore(core);
        return;
    }
    const size_t n = GBASavedataSize(&gba->memory.savedata);
    assert(n == 128 * 1024);
    uint8_t* before = malloc(n);
    assert(before);
    memcpy(before, gba->memory.savedata.data, n);
    assert(queueRaw(core, raw, size));
    assert(!reader->dots && reader->cards[0].size == size);
    assert(!queueRaw(core, raw, size));
    raw[0] = 0; /* explicit ownership: caller mutation must not affect scan */
    assert(reader->cards[0].data && ((const uint8_t*) reader->cards[0].data)[0] == 2);
    core->busWrite8(core, CONTROL1, 0);
    assert(reader->cards[0].data); /* without SCAN, it remains queued */
    core->busWrite8(core, CONTROL0, 0x10);
    assert(reader->cards[0].data); /* SCAN alone has not requested scanline */
    core->busWrite8(core, CONTROL1, 0);
    assert(reader->dots && !reader->cards[0].data && reader->cards[0].size == 0);
    assert((core->busRead8(core, CONTROL1) & 2) == 2);
    const size_t dot = 4 * EREADER_DOTCODE_STRIDE + 207 + 8;
    assert(reader->dots[dot - 1] == 0 && reader->dots[dot] == 1 && reader->dots[dot + 1] == 0);
    assert(!queueRaw(core, raw, size)); /* don't replace an active strip */
    assert(memcmp(before, gba->memory.savedata.data, n) == 0);
    free(before);
    closeCore(core);
}

int main(void) {
    const char* codes[] = {"PSAE", "PSAJ", "PEAJ", "TST0"};
    for (unsigned i = 0; i < sizeof(codes)/sizeof(codes[0]); i++) {
        exercise(codes[i], i < 3, 1872);
        exercise(codes[i], i < 3, 2912);
    }
    puts("PASS GBA core: six hardware/size pairs, two ordinary cartridge negatives");
}
