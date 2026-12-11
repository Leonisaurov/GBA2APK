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
JNIEXPORT jboolean JNICALL Java_com_gitsnup_mgbaandroid_NativeReaderLab_queueAndScan
    (JNIEnv* env,jclass cls,jlong number,jbyteArray array) {
    (void)cls;
    if (!array || (*env)->GetArrayLength(env,array)!=1872) return JNI_FALSE;
    uint8_t raw[1872];
    (*env)->GetByteArrayRegion(env,array,0,sizeof raw,(jbyte*)raw);
    if ((*env)->ExceptionCheck(env)) return JNI_FALSE;
    // Exact, authored scanner fixture only (arbitrary raw remains out of scope).
    if (raw[0]!=2) return JNI_FALSE;
    for(unsigned i=1;i<sizeof raw;i++) if(raw[i]) return JNI_FALSE;
    pthread_mutex_lock(&guard);
    struct Session* s=current(number);
    bool accept=false;
    if (s && s->reader && !s->completed && unchanged(s)) {
        struct GBA* gba=s->core->board;
        struct GBACartEReader* r=&gba->memory.ereader;
        if (!r->dots && EReaderLabOwnerOffer(s->owner,s->core,raw,sizeof raw)) {
            assert(r->cards[0].data && !r->dots);
            s->core->busWrite8(s->core,CONTROL1,0);
            assert(r->cards[0].data && !r->dots);
            s->core->busWrite8(s->core,CONTROL0,0x10);
            assert(r->cards[0].data && !r->dots);
            s->core->busWrite8(s->core,CONTROL1,0);
            const size_t dot=4*EREADER_DOTCODE_STRIDE+207+8;
            accept=r->dots && !r->cards[0].data && r->cards[0].size==0 &&
                (s->core->busRead8(s->core,CONTROL1)&2)==2 &&
                r->dots[dot-1]==0 && r->dots[dot]==1 && r->dots[dot+1]==0 &&
                unchanged(s);
            if (accept) s->completed++;
        }
    }
    pthread_mutex_unlock(&guard);
    return accept;
}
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
