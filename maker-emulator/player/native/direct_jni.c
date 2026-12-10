#include "direct.h"
#include <android/log.h>
#include <jni.h>
#include <stdint.h>

#define TAG "MakerDirectProof"
#define CLS(Name) Java_com_gitsnup_mgbaandroid_DirectActivity_##Name
JNIEXPORT jlong JNICALL CLS(nativeOpen)(JNIEnv *env, jclass type, jstring path) {
    (void)type;
    const char *raw=(*env)->GetStringUTFChars(env,path,NULL);
    if(!raw)return 0;
    const char *error=NULL;
    struct Direct *d=direct_open(raw,&error);
    (*env)->ReleaseStringUTFChars(env,path,raw);
    if(!d)__android_log_print(ANDROID_LOG_ERROR,TAG,"Core open failed: %s",error);
    else __android_log_print(ANDROID_LOG_INFO,TAG,"Core reset, no SDL");
    return (jlong)(uintptr_t)d;
}
JNIEXPORT jint JNICALL CLS(nativeFrame)(JNIEnv *env,jclass type,jlong ptr,jint keys,jintArray pixels) {
    (void)type;
    if(!ptr || !pixels || (*env)->GetArrayLength(env,pixels)!=DIRECT_PIXELS)return -1;
    jint *buf=(*env)->GetIntArrayElements(env,pixels,NULL);
    if(!buf)return -1;
    uint32_t count=direct_frame((struct Direct*)(uintptr_t)ptr,keys,(uint32_t*)buf);
    (*env)->ReleaseIntArrayElements(env,pixels,buf,0);
    return count;
}
JNIEXPORT void JNICALL CLS(nativeClose)(JNIEnv *env,jclass type,jlong ptr) {
    (void)env;(void)type;
    direct_close((struct Direct*)(uintptr_t)ptr);
}
JNIEXPORT jint JNICALL CLS(nativeSave)(JNIEnv *env,jclass type,jlong ptr,jint slot) {
    (void)env;(void)type;
    return direct_save((struct Direct*)(uintptr_t)ptr,slot);
}
JNIEXPORT jint JNICALL CLS(nativeLoad)(JNIEnv *env,jclass type,jlong ptr,jint slot) {
    (void)env;(void)type;
    return direct_load((struct Direct*)(uintptr_t)ptr,slot);
}

JNIEXPORT jint JNICALL CLS(nativeCheat)(JNIEnv *env,jclass type,jlong ptr,jint index,jint format,jstring lines,jboolean enabled) {
    (void)type;
    if(lines && (*env)->GetStringUTFLength(env,lines)>8192)return -1;
    const char *raw=lines?(*env)->GetStringUTFChars(env,lines,NULL):NULL;
    if(lines&&!raw)return -1;
    int result=direct_cheat_set((struct Direct*)(uintptr_t)ptr,index,format,raw,enabled);
    if(raw)(*env)->ReleaseStringUTFChars(env,lines,raw);
    return result;
}

JNIEXPORT jint JNICALL CLS(nativeEmeraldItem)(JNIEnv *env,jclass type,jlong ptr,jint item) {
    (void)env;(void)type;
    return direct_emerald_item((struct Direct*)(uintptr_t)ptr,item);
}

JNIEXPORT jint JNICALL Java_com_gitsnup_mgbaandroid_DirectMotion_kind(
        JNIEnv *e,jclass c,jlong ptr){
    (void)e;(void)c;
    return direct_motion_kind((struct Direct *)(uintptr_t)ptr);
}
JNIEXPORT jint JNICALL Java_com_gitsnup_mgbaandroid_DirectMotion_submit(
        JNIEnv *e,jclass c,jlong ptr,jint x,jint y,jint z){
    (void)e;(void)c;
    return direct_motion_submit((struct Direct *)(uintptr_t)ptr,x,y,z);
}
