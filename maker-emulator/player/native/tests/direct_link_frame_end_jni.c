/* Test wrapper around the production Direct bridge, never built into Maker. */
#include "../direct.c"
#include <jni.h>
#include <mgba/gba/core.h>
#define CLS(name) Java_com_gitsnup_mgbaandroid_DirectLinkExactFrameEndTest_##name
#define PLAYER(id) ((struct Direct *)(uintptr_t)(id))

JNIEXPORT jlong JNICALL CLS(open)(JNIEnv *env,jclass type,jstring path) {
    (void)type;
    const char *value=(*env)->GetStringUTFChars(env,path,NULL);
    if(!value)return 0;
    // Match the raw exact-pin control's boot phase. Production Link and
    // pixel copying still run through the actual Direct/JNI functions.
    struct Direct *d=calloc(1,sizeof *d);
    struct mCore *core=GBACoreCreate();
    if(!d||!core||!core->init(core))abort();
    d->core=core;
    mCoreInitConfig(core,NULL);
    bool loaded=mCoreLoadFile(core,value);
    (*env)->ReleaseStringUTFChars(env,path,value);
    if(!loaded)abort();
    core->setVideoBuffer(core,d->pixels,240);
    core->reset(core);
    d->link=direct_link_create(core);
    if(!d->link || !direct_link_guard_receiver(d->link,true))abort();
    return (jlong)(uintptr_t)d;
}
JNIEXPORT void JNICALL CLS(close)(JNIEnv *env,jclass type,jlong handle) {
    (void)env;(void)type;
    struct Direct *d=PLAYER(handle);
    direct_link_destroy(d->link);
    d->core->unloadROM(d->core);
    mCoreConfigDeinit(&d->core->config);
    d->core->deinit(d->core);
    free(d);
}
JNIEXPORT void JNICALL CLS(stepSolo)(JNIEnv *env,jclass type,jlong handle) {
    (void)env;(void)type;
    struct mCore *core=PLAYER(handle)->core;
    core->step(core);
}
JNIEXPORT jint JNICALL CLS(frame)(JNIEnv *env,jclass type,jlong handle) {
    (void)env;(void)type;
    struct mCore *core=PLAYER(handle)->core;
    return (jint)core->frameCounter(core);
}
JNIEXPORT void JNICALL CLS(copy)(JNIEnv *env,jclass type,jlong handle,jintArray pixels) {
    (void)type;
    jint *out=(*env)->GetIntArrayElements(env,pixels,NULL);
    if(!out)return;
    direct_link_game_pixels(PLAYER(handle),(uint32_t *)out);
    (*env)->ReleaseIntArrayElements(env,pixels,out,0);
}
