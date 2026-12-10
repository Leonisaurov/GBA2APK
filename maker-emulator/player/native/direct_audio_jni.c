#include "direct.h"
#include <jni.h>
#define CLS(Name) Java_com_gitsnup_mgbaandroid_DirectActivity_##Name
JNIEXPORT void JNICALL CLS(nativeAudioEnable)(JNIEnv *env,jclass c,jlong handle,jboolean on) {
    (void)env;(void)c;
    direct_audio_enable((struct Direct *)(uintptr_t)handle,on!=JNI_FALSE);
}
JNIEXPORT jint JNICALL CLS(nativeAudioTake)(JNIEnv *env,jclass c,jlong handle,jshortArray output) {
    (void)c;
    struct Direct *d=(struct Direct *)(uintptr_t)handle;
    if(!d)return 0;
    if(!output || (*env)->GetArrayLength(env,output)<DIRECT_PCM_FRAMES*DIRECT_PCM_CHANNELS){
        direct_audio_take(d,NULL,0);
        return 0;
    }
    int16_t staging[DIRECT_PCM_FRAMES*DIRECT_PCM_CHANNELS];
    size_t n=direct_audio_take(d,staging,DIRECT_PCM_FRAMES);
    if(n)(*env)->SetShortArrayRegion(env,output,0,(jsize)(n*DIRECT_PCM_CHANNELS),staging);
    return (jint)n;
}
