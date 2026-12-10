#include "direct.h"
#include <jni.h>
#include <stdlib.h>

JNIEXPORT jbyteArray JNICALL Java_com_gitsnup_mgbaandroid_DirectBatteryExport_snapshot(
        JNIEnv *env,jclass type,jlong ptr) {
    (void)type;
    uint8_t *bytes=NULL;
    size_t count=0;
    const int result=direct_battery_snapshot((struct Direct *)(uintptr_t)ptr,&bytes,&count);
    if(result==DIRECT_BATTERY_EMPTY)return NULL;
    if(result!=DIRECT_BATTERY_OK){
        jclass error=(*env)->FindClass(env,"java/lang/IllegalStateException");
        if(error)(*env)->ThrowNew(env,error,result==DIRECT_BATTERY_BUSY?
              "El juego todavía está guardando. Vuelve a intentarlo.":"No pude leer el guardado de cartucho.");
        return NULL;
    }
    jbyteArray out=(*env)->NewByteArray(env,(jsize)count);
    if(out)(*env)->SetByteArrayRegion(env,out,0,(jsize)count,(const jbyte *)bytes);
    free(bytes);
    return out;
}
