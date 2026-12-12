/* Exact authored ROM only; the Activity invokes this on its Direct owner.
 * All paths observe mGBA and staged Direct, never a model or production build.
 */
#include <assert.h>
static void *foreign(void *ctx) {
    struct Direct* d=ctx;
    uint8_t strip[1872]={2};
    assert(!reader_queue(d,strip,sizeof strip));
    assert(direct_link_begin_game(d,1,0)==DIRECT_LINK_BEGIN_FAILED);
    return NULL;
}
static void exerciseScanner(struct Direct* d) {
    uint8_t strip[1872]={2};
    uint32_t pixels[DIRECT_PIXELS];
    struct GBA* gba=d->core->board;
    struct GBACartEReader* r=reader_device(d);
    assert(r && !r->dots && !reader_pending(d));
    static uint8_t before[131072];
    assert(GBASavedataSize(&gba->memory.savedata)==sizeof before);
    memcpy(before,gba->memory.savedata.data,sizeof before);
    pthread_t other;
    assert(!pthread_create(&other,NULL,foreign,d) && !pthread_join(other,NULL));
    assert(!reader_pending(d));
    assert(direct_link_begin_game(d,1,0)==DIRECT_LINK_BEGIN_OK);
    assert(!reader_queue(d,strip,sizeof strip) && !reader_pending(d));
    direct_link_end_game(d);

    uint8_t flat[1872]={0};
    const uint32_t beforeQueue=d->core->frameCounter(d->core);
    assert(!reader_queue(d,strip,sizeof strip-1) && !reader_queue(d,flat,sizeof flat));
    assert(reader_queue(d,strip,sizeof strip) && reader_pending(d));
    assert(d->core->frameCounter(d->core)==beforeQueue);
    assert(!r->dots && !reader_queue(d,strip,sizeof strip));
    assert(direct_link_begin_game(d,2,0)==DIRECT_LINK_BEGIN_FAILED);
    assert(direct_frame(d,0,pixels)!=UINT32_MAX);
    // No A. The authored guest must not scan, and Link is still refused.
    assert(reader_pending(d) && !r->dots);
    assert(direct_link_begin_game(d,3,0)==DIRECT_LINK_BEGIN_FAILED);
    assert(direct_frame(d,2,pixels)!=UINT32_MAX);
    assert(reader_pending(d) && !r->dots);
    assert(direct_frame(d,1,pixels)!=UINT32_MAX);
    // The guest, not the host reader route, issued the scan.
    const size_t dot=4*EREADER_DOTCODE_STRIDE+207+8;
    assert(!reader_pending(d) && r->dots && r->dots[dot-1]==0 &&
           r->dots[dot]==1 && r->dots[dot+1]==0);
    assert(!memcmp(before,gba->memory.savedata.data,sizeof before));
    // The queue is empty but the guest has not deasserted SCAN. Both
    // observations must be true: dots alone persist and are not a release.
    assert(reader_scanning(d));
    struct GBACartEReader beforeRefusals;
    memcpy(&beforeRefusals,r,sizeof beforeRefusals);
    const uint32_t frame=d->core->frameCounter(d->core);
    assert(!reader_queue(d,strip,sizeof strip) && !reader_pending(d));
#ifdef EREADER_PENDING_ONLY_BASELINE
    // The previously tested guard let Link attach in this exact state.
    assert(direct_link_begin_game(d,4,0)==DIRECT_LINK_BEGIN_OK);
    direct_link_end_game(d);
    puts("PASS control reproduced: old pending-only fence admits Link during native SCAN");
#else
    assert(direct_link_begin_game(d,4,0)==DIRECT_LINK_BEGIN_FAILED);
    assert(!memcmp(&beforeRefusals,r,sizeof beforeRefusals) &&
           d->core->frameCounter(d->core)==frame);
    assert(!memcmp(before,gba->memory.savedata.data,sizeof before));
    assert(direct_frame(d,0,pixels)!=UINT32_MAX && reader_scanning(d));
    assert(direct_link_begin_game(d,5,0)==DIRECT_LINK_BEGIN_FAILED);
    assert(direct_frame(d,2,pixels)!=UINT32_MAX && !reader_scanning(d));
    assert(r->dots && r->dots[dot]==1 && !reader_pending(d));
    assert(!memcmp(before,gba->memory.savedata.data,sizeof before));
    // Explicit falling edge cleared activity; cached rendered dots do not
    // matter. This is admission only, not a cable transfer.
    assert(direct_link_begin_game(d,6,0)==DIRECT_LINK_BEGIN_OK);
    direct_link_end_game(d);
    puts("PASS active native SCAN refuses Link without writes, guest deassertion readmits with SRAM intact");
#endif
}

#ifdef EREADER_ACTIVITY_LAB
#include <jni.h>
JNIEXPORT jboolean JNICALL Java_com_gitsnup_mgbaandroid_DirectActivity_labNativeScan
    (JNIEnv* env,jclass type,jlong core) {
    (void)env;(void)type;
    struct Direct *d=(struct Direct*)(uintptr_t)core;
    if(!reader_device(d)) return JNI_FALSE;
    exerciseScanner(d);
    return JNI_TRUE;
}
JNIEXPORT jboolean JNICALL Java_com_gitsnup_mgbaandroid_DirectActivity_labNativeOffer
    (JNIEnv* env,jclass type,jlong core,jbyteArray array) {
    (void)type;
    uint8_t raw[1872];
    if(!array || (*env)->GetArrayLength(env,array)!=sizeof raw) return JNI_FALSE;
    (*env)->GetByteArrayRegion(env,array,0,sizeof raw,(jbyte*)raw);
    if((*env)->ExceptionCheck(env) || raw[0]!=2) return JNI_FALSE;
    for(size_t i=1;i<sizeof raw;i++) if(raw[i]) return JNI_FALSE;
    struct Direct* d=(struct Direct*)(uintptr_t)core;
    // This is the exact staging fixture, never a generic import route.
    return reader_queue(d,raw,sizeof raw) && reader_pending(d) ? JNI_TRUE : JNI_FALSE;
}
#endif
