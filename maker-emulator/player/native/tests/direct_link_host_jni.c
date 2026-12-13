/* This test-only JNI facade is never compiled into the Player APK. */
#include "../direct.c"
#include <jni.h>

#define CLS(name) Java_com_gitsnup_mgbaandroid_DirectLinkHostTest_##name
#define PLAYER(id) ((struct Direct*)(uintptr_t)(id))

JNIEXPORT jlong JNICALL CLS(open)(JNIEnv *e,jclass c,jstring path) {
    (void)c;
    const char *value=(*e)->GetStringUTFChars(e,path,NULL);
    if(!value)return 0;
    const char *error=NULL;
    struct Direct *d=direct_open(value,&error);
    (*e)->ReleaseStringUTFChars(e,path,value);
    if(error)fprintf(stderr,"%s\n",error);
    return (jlong)(uintptr_t)d;
}
JNIEXPORT void JNICALL CLS(close)(JNIEnv *e,jclass c,jlong core) {
    (void)e;(void)c; direct_close(PLAYER(core));
}
JNIEXPORT jint JNICALL CLS(read)(JNIEnv *e,jclass c,jlong core,jint address,jint width) {
    (void)e;(void)c;
    struct mCore *m=PLAYER(core)->core;
    return width==1?m->busRead8(m,address):width==2?m->busRead16(m,address):m->busRead32(m,address);
}
JNIEXPORT jint JNICALL CLS(frameSolo)(JNIEnv *e,jclass c,jlong core,jint keys,jintArray pixels) {
    (void)c;
    jint *out=(*e)->GetIntArrayElements(e,pixels,NULL);
    if(!out)return -2;
    uint32_t frame=direct_frame(PLAYER(core),keys,(uint32_t*)out);
    (*e)->ReleaseIntArrayElements(e,pixels,out,0);
    return frame==UINT32_MAX?-1:(jint)(frame&INT32_MAX);
}
JNIEXPORT jint JNICALL CLS(stateSave)(JNIEnv *e,jclass c,jlong core) {
    (void)e;(void)c; return direct_save(PLAYER(core),DIRECT_SAVE_AUTO);
}
JNIEXPORT jint JNICALL CLS(stateLoad)(JNIEnv *e,jclass c,jlong core) {
    (void)e;(void)c; return direct_load(PLAYER(core),DIRECT_SAVE_AUTO);
}
JNIEXPORT jint JNICALL CLS(saveSlot)(JNIEnv *e,jclass c,jlong core,jint slot) {
    (void)e;(void)c; return direct_save(PLAYER(core),slot);
}
JNIEXPORT jint JNICALL CLS(loadSlot)(JNIEnv *e,jclass c,jlong core,jint slot) {
    (void)e;(void)c; return direct_load(PLAYER(core),slot);
}
JNIEXPORT jint JNICALL CLS(cheat)(JNIEnv *e,jclass c,jlong core,jboolean on) {
    (void)e;(void)c; return direct_cheat_set(PLAYER(core),0,5,on?"0203FE00:57":NULL,on!=0);
}
JNIEXPORT jlong JNICALL CLS(cycles)(JNIEnv *e,jclass c,jlong core) {
    (void)e;(void)c;
    const struct GBA *g=PLAYER(core)->core->board;
    return (jlong)(uint32_t)mTimingCurrentTime(&g->timing);
}
