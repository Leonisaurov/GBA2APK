#include "direct.h"
#include <jni.h>

#define CLS(Name) Java_com_gitsnup_mgbaandroid_DirectRumble_##Name
JNIEXPORT jboolean JNICALL CLS(supported)(JNIEnv *env,jclass type,jlong ptr) {
    (void)env;
    (void)type;
    return direct_rumble_supported((struct Direct *)(uintptr_t)ptr);
}
JNIEXPORT void JNICALL CLS(enable)(JNIEnv *env,jclass type,jlong ptr,jboolean enabled) {
    (void)env;
    (void)type;
    direct_rumble_enable((struct Direct *)(uintptr_t)ptr,enabled!=JNI_FALSE);
}
JNIEXPORT jint JNICALL CLS(strength)(JNIEnv *env,jclass type,jlong ptr) {
    (void)env;
    (void)type;
    return direct_rumble_strength((struct Direct *)(uintptr_t)ptr);
}
