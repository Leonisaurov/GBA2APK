#include "direct.h"
#include <jni.h>

JNIEXPORT jint JNICALL Java_com_gitsnup_mgbaandroid_DirectSolar_level(
        JNIEnv *env,jclass type,jlong ptr) {
    (void)env;
    (void)type;
    return direct_solar_level((struct Direct *)(uintptr_t)ptr);
}

JNIEXPORT jint JNICALL Java_com_gitsnup_mgbaandroid_DirectSolar_set(
        JNIEnv *env,jclass type,jlong ptr,jint level) {
    (void)env;
    (void)type;
    return direct_solar_set((struct Direct *)(uintptr_t)ptr,level);
}
