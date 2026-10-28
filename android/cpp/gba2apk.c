#include <jni.h>
#include <stdlib.h>
#include <string.h>
#include <android/log.h>
#include "gba_runtime.h"

#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, "gba2apk", __VA_ARGS__)

/* Función principal recompilada estáticamente desde el ROM */
extern void gba_run_recompiled(void);
extern uint32_t gba_blocks_run, gba_undef_blocks, gba_running, gba_cycles, gba_last_key;

static uint8_t* rom_data = NULL;
static uint32_t frame_no = 0;

JNIEXPORT void JNICALL
Java_com_gba2apk_MainActivity_nativeInit(JNIEnv* env, jobject thiz, jbyteArray romBytes, jstring savePath) {
    jsize len = (*env)->GetArrayLength(env, romBytes);
    jbyte* data = (*env)->GetByteArrayElements(env, romBytes, NULL);
    if (rom_data) free(rom_data);
    rom_data = malloc(len);
    memcpy(rom_data, data, len);
    (*env)->ReleaseByteArrayElements(env, romBytes, data, JNI_ABORT);
    const char* sp = (*env)->GetStringUTFChars(env, savePath, NULL);
    gba_set_save_path(sp);
    (*env)->ReleaseStringUTFChars(env, savePath, sp);
    gba_runtime_init(rom_data, (uint32_t)len);
    gba_recomp_start();
    gba_cpu_banks_init();
}

JNIEXPORT void JNICALL
Java_com_gba2apk_MainActivity_nativeFrame(JNIEnv* env, jobject thiz) {
    /* Ejecuta el código del juego RECOMPILADO a ARM64 (no emulado) */
    gba_run_recompiled();
    gba_runtime_frame();
    if ((frame_no++ % 128) == 0) {
        uint32_t ie = gba_rh(0x04000200), iff = gba_rh(0x04000206);
        uint32_t ime = gba_rw(0x04000208) & 1u;
        uint32_t intrt = gba_rw(0x03007FFC);
        LOGI("f=%u PC=%08x T=%d I=%d F=%d mode=%02x blk=%u undef=%u run=%u last=%08x ie=%04x if=%04x ime=%u intrt=%08x DISPCNT=%04x",
             frame_no, R[15], (CPSR >> 5) & 1, (CPSR >> 7) & 1, (CPSR >> 6) & 1, CPSR & 0x1F,
             gba_blocks_run, gba_undef_blocks, gba_running, gba_last_key,
             ie, iff, ime, intrt, gba_rh(0x04000000));
    }
}

JNIEXPORT void JNICALL
Java_com_gba2apk_MainActivity_nativeSetInput(JNIEnv* env, jobject thiz, jint keys) {
    /* mapear teclas a IO register */
    gba_wh(0x04000130, (uint16_t)(~keys));
}

JNIEXPORT jobject JNICALL
Java_com_gba2apk_MainActivity_nativeGetFrameBuffer(JNIEnv* env, jobject thiz) {
    extern uint16_t* gba_get_fb_ptr(void);
    return (*env)->NewDirectByteBuffer(env, (void*)gba_get_fb_ptr(), GBA_W*GBA_H*2);
}

/* audio: drena muestras int16 mono al buffer Java; devuelve nº de bytes */
JNIEXPORT jint JNICALL
Java_com_gba2apk_MainActivity_nativeDrainAudio(JNIEnv* env, jobject thiz, jbyteArray out) {
    jsize max = (*env)->GetArrayLength(env, out);
    jbyte* p = (*env)->GetByteArrayElements(env, out, NULL);
    int n = gba_audio_drain((uint8_t*)p, (int)max);
    (*env)->ReleaseByteArrayElements(env, out, p, 0);
    return n;
}

JNIEXPORT jint JNICALL
Java_com_gba2apk_MainActivity_nativeAudioRate(JNIEnv* env, jobject thiz) {
    return (jint)gba_audio_rate();
}

JNIEXPORT void JNICALL
Java_com_gba2apk_MainActivity_nativeSave(JNIEnv* env, jobject thiz, jstring path) {
    const char* sp = (*env)->GetStringUTFChars(env, path, NULL);
    gba_set_save_path(sp);
    (*env)->ReleaseStringUTFChars(env, path, sp);
    gba_save_flush();
}

JNIEXPORT void JNICALL
Java_com_gba2apk_MainActivity_nativeLoadSave(JNIEnv* env, jobject thiz, jstring path) {
    const char* sp = (*env)->GetStringUTFChars(env, path, NULL);
    gba_set_save_path(sp);
    (*env)->ReleaseStringUTFChars(env, path, sp);
}

JNIEXPORT jstring JNICALL
Java_com_gba2apk_MainActivity_stringFromJNI(JNIEnv* env, jobject thiz) {
    return (*env)->NewStringUTF(env, "GBA2APK static recompiler running");
}
