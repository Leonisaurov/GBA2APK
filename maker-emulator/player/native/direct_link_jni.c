#include "direct_link_bridge.h"
#include <jni.h>
#include <limits.h>
#include <stdint.h>

#define CLS(name) Java_com_gitsnup_mgbaandroid_DirectLinkNative_##name
#define PLAYER(id) ((struct Direct *)(uintptr_t)(id))

JNIEXPORT jint JNICALL CLS(begin)(JNIEnv *e,jclass c,jlong core,jlong generation,jint role) {
    (void)e;(void)c;
    if(generation<=0 || role<0 || role>1)return DIRECT_LINK_BEGIN_FAILED;
    return direct_link_begin_game(PLAYER(core),(uint64_t)generation,(unsigned)role);
}
JNIEXPORT jboolean JNICALL CLS(multi)(JNIEnv *e,jclass c,jlong core) {
    (void)e;(void)c;
    return direct_link_game_multi(PLAYER(core));
}
JNIEXPORT jboolean JNICALL CLS(peer)(JNIEnv *e,jclass c,jlong core,jlong generation,jboolean multi) {
    (void)e;(void)c;
    return generation>0 && direct_link_game_peer(PLAYER(core),(uint64_t)generation,multi!=0);
}
JNIEXPORT void JNICALL CLS(cancel)(JNIEnv *e,jclass c,jlong core) {
    (void)e;(void)c;
    direct_link_end_game(PLAYER(core));
}
JNIEXPORT jint JNICALL CLS(transfer)(JNIEnv *e,jclass c,jlong core) {
    (void)e;(void)c;
    return (jint)direct_link_game_transfer(PLAYER(core));
}
JNIEXPORT jboolean JNICALL CLS(take)(JNIEnv *e,jclass c,jlong core,jlongArray out) {
    (void)c;
    if(!out || (*e)->GetArrayLength(e,out)!=5)return false;
    struct DirectLinkEvent event;
    if(!direct_link_game_take(PLAYER(core),&event))return false;
    const jlong data[]={event.generation,event.round,event.word,event.kind,event.baud};
    (*e)->SetLongArrayRegion(e,out,0,5,data);
    return !(*e)->ExceptionCheck(e);
}
JNIEXPORT jboolean JNICALL CLS(accept)(JNIEnv *e,jclass c,jlong core,jlong generation,
        jlong round,jint word,jint kind,jint baud) {
    (void)e;(void)c;
    if(generation<=0 || round<=0 || (uint64_t)round>UINT32_MAX || word<0 || word>UINT16_MAX ||
            (kind!=DIRECT_LINK_OFFER && kind!=DIRECT_LINK_ANSWER) || baud<0 || baud>3)
        return false;
    const struct DirectLinkEvent event={
        .generation=(uint64_t)generation,.round=(uint32_t)round,.word=(uint16_t)word,
        .kind=(uint8_t)kind,.baud=(uint8_t)baud
    };
    return direct_link_game_accept(PLAYER(core),&event)==DIRECT_LINK_APPLIED;
}
JNIEXPORT jlong JNICALL CLS(work)(JNIEnv *e,jclass c,jlong core,jint keys,jint budget,jintArray pixels) {
    (void)c;
    enum { WORK_LOCAL=-1, WORK_WAIT=-2, WORK_YIELD=-3, WORK_END=-4, WORK_ERROR=-5 };
    if(!core || budget<=0 || !pixels || (*e)->GetArrayLength(e,pixels)!=DIRECT_PIXELS)return WORK_ERROR;
    uint32_t frame=0;
    enum DirectLinkSlice slice=direct_link_game_work(PLAYER(core),(uint32_t)keys,(unsigned)budget,&frame);
    switch(slice) {
    case DIRECT_LINK_LOCAL:return WORK_LOCAL;
    case DIRECT_LINK_WAIT:return WORK_WAIT;
    case DIRECT_LINK_YIELD:return WORK_YIELD;
    case DIRECT_LINK_END:return WORK_END;
    case DIRECT_LINK_FRAME_END:
    case DIRECT_LINK_FRAME:{
        // No Java bitmap-array acquisition in the WAIT/YIELD hot paths.
        jint *out=(*e)->GetIntArrayElements(e,pixels,NULL);
        if(!out)return WORK_ERROR;
        direct_link_game_pixels(PLAYER(core),(uint32_t*)out);
        (*e)->ReleaseIntArrayElements(e,pixels,out,0);
        // Upper word tags a frame that must share the terminal END handling.
        const jlong frameEndTag=INT64_C(0x100000000);
        return (frame&INT_MAX) | (slice==DIRECT_LINK_FRAME_END?frameEndTag:0);
    }
    default:return WORK_ERROR;
    }
}
