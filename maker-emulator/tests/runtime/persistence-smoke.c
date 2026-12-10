#include <mgba/core/core.h>
#include <mgba-util/image.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>

static void check(int ok, const char* why) {
    if (!ok) {
        fprintf(stderr, "FAIL %s\n", why);
        exit(2);
    }
}

static void run(const char* rom, uint16_t rgb, const char* phase) {
    struct mCore* core = mCoreFind(rom);
    check(core != NULL, "mCoreFind");
    check(core->init(core), "core init");
    mCoreInitConfig(core, "maker-host-smoke");
    struct mCoreOptions options = { .useBios = true };
    mCoreConfigLoadDefaults(&core->config, &options);
    mCoreLoadConfig(core);
    mColor* frame = calloc(240 * 160, sizeof(*frame));
    check(frame != NULL, "frame buffer");
    core->setVideoBuffer(core, frame, 240);
    check(mCoreLoadFile(core, rom), "mCoreLoadFile");
    check(mCoreAutoloadSave(core), "mCoreAutoloadSave");
    core->reset(core);
    for (int i = 0; i < 120; ++i) {
        core->runFrame(core);
        if (i >= 5) {
            if ((frame[0] & 0x00ffffffU) != mColorFrom555(rgb)) {
                fprintf(stderr, "%s frame %d actual %08x expected %08x\n", phase, i, (unsigned) frame[0], (unsigned) mColorFrom555(rgb));
                exit(2);
            }
            for (int p = 1; p < 240 * 160; ++p) {
                check((frame[p] & 0x00ffffffU) == mColorFrom555(0), "non-marker pixels remain black");
            }
        }
    }
    void* data = NULL;
    size_t size = core->savedataClone(core, &data);
    check(size >= 32768 && data != NULL && ((uint8_t*) data)[0] == 0x13, "guest wrote/read SRAM");
    free(data);
    core->unloadROM(core);
    mCoreConfigDeinit(&core->config);
    core->deinit(core);
    free(frame);
    printf("PASS %s: 115 deterministic rendered frames, SRAM 0x13\n", phase);
}

int main(int argc, char** argv) {
    if (argc != 3) return 1;
    if (argv[1][0] == 'f') run(argv[2], 0x03e0, "fresh: guest writes save, green");
    else if (argv[1][0] == 'r') run(argv[2], 0x001f, "reopened: guest sees save, red");
    else return 1;
    return 0;
}
