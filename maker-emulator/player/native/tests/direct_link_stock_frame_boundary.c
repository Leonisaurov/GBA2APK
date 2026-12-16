#include <mgba/core/core.h>
#include <mgba/gba/core.h>
#include <mgba/internal/gba/gba.h>
#include <assert.h>
#include <stdio.h>

static color_t pixels[240 * 160];

int main(int argc, char **argv) {
    assert(argc == 2);
    struct mCore *c = GBACoreCreate();
    assert(c && c->init(c));
    mCoreInitConfig(c, NULL);
    assert(mCoreLoadFile(c, argv[1]));
    c->setVideoBuffer(c, pixels, 240);
    c->reset(c);

    struct GBA *gba = c->board;
    unsigned exits = 0, hits = 0, frames = 0, controls = 0;
    for (unsigned i = 0; i < 20000000 && frames < 85; ++i) {
        unsigned pre = c->frameCounter(c), before = gba->sio.mode;
        unsigned op = ((struct ARMCore *)c->cpu)->prefetch[0];
        c->step(c);
        unsigned post = c->frameCounter(c), after = gba->sio.mode;
        bool left = before == SIO_MULTI && after == SIO_GPIO;
        if (left) ++exits;
        if (post == pre) continue;
        assert(post == pre + 1);
        ++frames;
        if (!left) {
            ++controls;
            continue;
        }
        assert(op == 0xe1c010bc); // STRH r1,[r0,#12]: guest RCNT write
        assert(gba->video.vcount == 160);
        if (!hits)
            printf("FIRST step=%u frame=%u->%u mode=%u->%u insn=%08x VCOUNT=%u\n",
                   i, pre, post, before, after, op, gba->video.vcount);
        ++hits;
    }
    printf("RESULT frames=%u exits=%u coincident=%u frame_only=%u\n",
           frames, exits, hits, controls);
    c->unloadROM(c);
    mCoreConfigDeinit(&c->config);
    c->deinit(c);
    return frames != 85 || !hits || !controls;
}
