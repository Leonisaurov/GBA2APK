/* Run only on the lab's own minimal in-memory test cartridge. No ROM/save I/O. */
#define main reader_core_standalone
#include "../tests/ereader-core-test.c"
#undef main
#include <jni.h>
#include <mgba/core/log.h>

struct Session {
    jlong number;
    pthread_t owner;
    struct mCore* core;
    bool reader;
    uint8_t save[131072];
    unsigned completed;
};
static struct Session slots[4];
static jlong nextNumber;
static pthread_mutex_t guard = PTHREAD_MUTEX_INITIALIZER;
static void quiet(struct mLogger* log,int category,enum mLogLevel level,const char* msg,va_list args) {
    (void)log;(void)category;(void)level;(void)msg;(void)args;
}
static struct mLogger logger={.log=quiet};

static struct Session* current(jlong number) {
    if (number <= 0) return NULL;
    for (unsigned i=0;i<sizeof slots/sizeof slots[0];i++)
        if (slots[i].number==number && slots[i].core && pthread_equal(slots[i].owner,pthread_self()))
            return &slots[i];
    return NULL;
}
static bool unchanged(const struct Session* s) {
    if (!s->reader) return true;
    struct GBA* gba=s->core->board;
    return GBASavedataSize(&gba->memory.savedata)==sizeof s->save &&
        !memcmp(s->save,gba->memory.savedata.data,sizeof s->save);
}
JNIEXPORT jlong JNICALL Java_com_gitsnup_mgbaandroid_NativeReaderLab_open
    (JNIEnv* env,jclass cls,jboolean hasReader) {
    (void)env;(void)cls;
    pthread_mutex_lock(&guard);
    struct Session* s=NULL;
    for (unsigned i=0;i<sizeof slots/sizeof slots[0];i++) {
        if (!slots[i].number) { s=&slots[i];break; }
    }
    if (!s || nextNumber==INT64_MAX) {
        pthread_mutex_unlock(&guard);return 0;
    }
    if (!nextNumber) mLogSetDefaultLogger(&logger);
    s->number=++nextNumber;
    s->owner=pthread_self();
    s->core=openCore(hasReader?"PSAE":"TST0");
    struct GBA* gba=s->core->board;
    s->reader=!!(gba->memory.hw.devices&HW_EREADER);
    assert(s->reader==!!hasReader);
    if (s->reader) {
        assert(GBASavedataSize(&gba->memory.savedata)==sizeof s->save);
        memcpy(s->save,gba->memory.savedata.data,sizeof s->save);
        s->core->busWrite8(s->core,CONTROL0,3);
        s->core->busWrite8(s->core,CONTROL0,2);
        s->core->busWrite8(s->core,CONTROL0,0);
        serialByte(s->core,0x22);serialByte(s->core,0x14);serialByte(s->core,0);serialByte(s->core,2);
    }
    jlong number=s->number;
    pthread_mutex_unlock(&guard);
    return number;
}
static bool readFixture(JNIEnv* env,jbyteArray array,uint8_t raw[1872]) {
    if (!array || (*env)->GetArrayLength(env,array)!=1872) return false;
    (*env)->GetByteArrayRegion(env,array,0,1872,(jbyte*)raw);
    if ((*env)->ExceptionCheck(env)) return false;
    // Exact, authored scanner fixture only (arbitrary raw remains out of scope).
    if (raw[0]!=2) return false;
    for(unsigned i=1;i<1872;i++) if(raw[i]) return false;
    return true;
}
static struct GBACartEReader* scanner(struct Session* s) {
    if (!s || !s->reader || s->completed || !unchanged(s)) return NULL;
    struct GBA* gba=s->core->board;
    return &gba->memory.ereader;
}
static bool stageLocked(struct Session* s,const uint8_t raw[1872]) {
    struct GBACartEReader* r=scanner(s);
    if (!r || r->dots || !EReaderLabOwnerOffer(s->owner,s->core,raw,1872)) return false;
    assert(r->cards[0].data && !r->dots);
    s->core->busWrite8(s->core,CONTROL1,0);
    assert(r->cards[0].data && !r->dots);
    return true;
}
static bool awaitingScan(struct Session* s) {
    struct GBACartEReader* r=scanner(s);
    return r && !r->dots && r->cards[0].data && r->cards[0].size==1872;
}
static bool scanLocked(struct Session* s) {
    if (!awaitingScan(s)) return false;
    struct GBACartEReader* r=scanner(s);
    s->core->busWrite8(s->core,CONTROL0,0x10);
    assert(r->cards[0].data && !r->dots);
    s->core->busWrite8(s->core,CONTROL1,0);
    const size_t dot=4*EREADER_DOTCODE_STRIDE+207+8;
    const bool accept=r->dots && !r->cards[0].data && r->cards[0].size==0 &&
        (s->core->busRead8(s->core,CONTROL1)&2)==2 &&
        r->dots[dot-1]==0 && r->dots[dot]==1 && r->dots[dot+1]==0 &&
        unchanged(s);
    if (accept) s->completed++;
    return accept;
}

JNIEXPORT jboolean JNICALL Java_com_gitsnup_mgbaandroid_NativeReaderLab_queueAndScan
    (JNIEnv* env,jclass cls,jlong number,jbyteArray array) {
    (void)cls;
    uint8_t raw[1872];
    if (!readFixture(env,array,raw)) return JNI_FALSE;
    pthread_mutex_lock(&guard);
    struct Session* s=current(number);
    bool accept=stageLocked(s,raw) && scanLocked(s);
    pthread_mutex_unlock(&guard);
    return accept;
}
#ifdef EREADER_HOST_CLOSURE_WITNESS
// Test witnesses only; the real DocumentsUI lab keeps its single atomic
// queue/scan call. These expose precisely the native queued-before-SCAN gap.
JNIEXPORT jboolean JNICALL Java_com_gitsnup_mgbaandroid_NativeReaderLabTest_stage
    (JNIEnv* env,jclass cls,jlong number,jbyteArray array) {
    (void)cls;
    uint8_t raw[1872];
    if (!readFixture(env,array,raw)) return JNI_FALSE;
    pthread_mutex_lock(&guard);
    struct Session* s=current(number);
    bool pending=stageLocked(s,raw) && awaitingScan(s);
    pthread_mutex_unlock(&guard);
    return pending;
}
JNIEXPORT jboolean JNICALL Java_com_gitsnup_mgbaandroid_NativeReaderLabTest_pending
    (JNIEnv* env,jclass cls,jlong number) {
    (void)env;(void)cls;
    pthread_mutex_lock(&guard);
    bool pending=awaitingScan(current(number));
    pthread_mutex_unlock(&guard);
    return pending;
}
JNIEXPORT jboolean JNICALL Java_com_gitsnup_mgbaandroid_NativeReaderLabTest_delayedScan
    (JNIEnv* env,jclass cls,jlong number) {
    (void)env;(void)cls;
    pthread_mutex_lock(&guard);
    bool accept=scanLocked(current(number));
    pthread_mutex_unlock(&guard);
    return accept;
}
#endif
JNIEXPORT jint JNICALL Java_com_gitsnup_mgbaandroid_NativeReaderLab_completed
    (JNIEnv* env,jclass cls,jlong number) {
    (void)env;(void)cls;
    pthread_mutex_lock(&guard);
    struct Session* s=current(number);
    jint n=s ? (jint)s->completed : -1;
    pthread_mutex_unlock(&guard);
    return n;
}
JNIEXPORT jboolean JNICALL Java_com_gitsnup_mgbaandroid_NativeReaderLab_close
    (JNIEnv* env,jclass cls,jlong number) {
    (void)env;(void)cls;
    pthread_mutex_lock(&guard);
    struct Session* s=current(number);
    bool preserved=s && unchanged(s);
    if (s) {
        closeCore(s->core);
        memset(s,0,sizeof *s);
    }
    pthread_mutex_unlock(&guard);
    return preserved;
}
