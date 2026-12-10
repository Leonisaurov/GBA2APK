/* Synthetic core storage; exercise the real production JNI include unchanged. */
#include <pthread.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

enum { mPLATFORM_GBA=1, DIRECT_CHEAT_SLOTS=2 };
struct mCore { int (*platform)(struct mCore*); void *board; };
struct GBA { struct { void *rom; uint32_t *wram; size_t romSize; } memory; };
struct Direct {
    struct mCore *core;
    pthread_t coop_thread;
    const void *coop_rom;
    uint8_t *coop_mailbox;
    uint32_t coop_heartbeat, coop_epoch, coop_commit, coop_ready, coop_write_heartbeat;
    bool coop_retired,coop_granted;
    uint32_t coop_menu_written,coop_magic;
    uint16_t coop_ticket;
    bool link_lock;
    void *cheats[DIRECT_CHEAT_SLOTS];
};
#define MAKER_LINK
#include "direct_coop.inc"

struct Synthetic {struct Direct d;struct mCore core;struct GBA g;};
static int platform(struct mCore *core){(void)core;return mPLATFORM_GBA;}
static uint8_t *fixture_mailbox(jlong ptr){
    struct Synthetic *s=(struct Synthetic*)(uintptr_t)ptr;
    return (uint8_t*)s->g.memory.wram+COOP_BASE;
}
#define FIXTURE(Name) Java_com_gitsnup_mgbaandroid_NativeCoopChatProbe_##Name
JNIEXPORT jlong JNICALL FIXTURE(create)(JNIEnv *e,jclass cls){
    (void)e;(void)cls;
    struct Synthetic *s=calloc(1,sizeof *s);
    if(!s)return 0;
    s->g.memory.rom=calloc(1,COOP_ROM_SIZE);
    s->g.memory.wram=calloc(1,0x40000);
    if(!s->g.memory.rom||!s->g.memory.wram){
        free(s->g.memory.rom);free(s->g.memory.wram);free(s);return 0;
    }
    s->g.memory.romSize=COOP_ROM_SIZE;
    s->d.coop_thread=pthread_self();s->d.core=&s->core;
    s->core.board=&s->g;s->core.platform=platform;
    return (jlong)(uintptr_t)s;
}
JNIEXPORT void JNICALL FIXTURE(close)(JNIEnv *e,jclass cls,jlong ptr){
    (void)e;(void)cls;struct Synthetic *s=(struct Synthetic*)(uintptr_t)ptr;
    free(s->g.memory.rom);free(s->g.memory.wram);free(s);
}
JNIEXPORT void JNICALL FIXTURE(set)(JNIEnv *e,jclass cls,jlong ptr,jint off,jlong value,jint size){
    (void)e;(void)cls;
    if(off<0||size<1||size>4||off>256-size)abort();
    uint8_t *p=fixture_mailbox(ptr);
    for(int i=0;i<size;i++)p[off+i]=(uint8_t)((uint64_t)value>>(i*8));
}
JNIEXPORT jlong JNICALL FIXTURE(getWord)(JNIEnv *e,jclass cls,jlong ptr,jint off){
    (void)e;(void)cls;if(off<0||off>252)abort();
    return coop_u32(fixture_mailbox(ptr)+off);
}
JNIEXPORT void JNICALL FIXTURE(linkLock)(JNIEnv *e,jclass cls,jlong ptr,jboolean lock){
    (void)e;(void)cls;((struct Direct*)(uintptr_t)ptr)->link_lock=lock;
}
