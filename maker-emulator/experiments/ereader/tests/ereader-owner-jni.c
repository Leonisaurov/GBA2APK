/* Private process-local JNI fixture around the real pinned native scanner. */
#define main reader_core_standalone
#include "ereader-core-test.c"
#undef main
#include <jni.h>
#include <mgba/core/log.h>

static struct mCore* session;
static pthread_t own;
static uint8_t saved[131072];
static void quiet(struct mLogger* log,int category,enum mLogLevel level,const char* msg,va_list args) {
    (void)log;(void)category;(void)level;(void)msg;(void)args;
}
static struct mLogger logger={.log=quiet};

JNIEXPORT void JNICALL Java_com_gitsnup_mgbaandroid_EReaderOwnerJniTest_open
    (JNIEnv* env, jclass cls, jboolean has_reader) {
    (void)env;(void)cls;
    assert(!session);
    mLogSetDefaultLogger(&logger);
    own=pthread_self();
    session=openCore(has_reader ? "PSAE" : "TST0");
    if (!has_reader) return;
    struct GBA* gba=session->board;
    assert(GBASavedataSize(&gba->memory.savedata)==sizeof saved);
    memcpy(saved,gba->memory.savedata.data,sizeof saved);
    session->busWrite8(session,CONTROL0,3);
    session->busWrite8(session,CONTROL0,2);
    session->busWrite8(session,CONTROL0,0);
    serialByte(session,0x22);serialByte(session,0x14);serialByte(session,0);serialByte(session,2);
}

JNIEXPORT jboolean JNICALL Java_com_gitsnup_mgbaandroid_EReaderOwnerJniTest_offer
    (JNIEnv* env, jclass cls, jbyteArray array) {
    (void)cls;
    if(!array||!session||!pthread_equal(own,pthread_self()))return JNI_FALSE;
    jsize size=(*env)->GetArrayLength(env,array);
    if(size!=1872&&size!=2912)return JNI_FALSE;
    uint8_t raw[2912];
    (*env)->GetByteArrayRegion(env,array,0,size,(jbyte*)raw);
    if((*env)->ExceptionCheck(env))return JNI_FALSE;
    return EReaderLabOwnerOffer(own,session,raw,(size_t)size);
}

JNIEXPORT void JNICALL Java_com_gitsnup_mgbaandroid_EReaderOwnerJniTest_expectBus
    (JNIEnv* env, jclass cls, jint phase) {
    (void)env;(void)cls;
    assert(session && pthread_equal(own,pthread_self()));
    struct GBA* gba=session->board;
    struct GBACartEReader* r=&gba->memory.ereader;
    const size_t dot=4*EREADER_DOTCODE_STRIDE+207+8;
    switch(phase){
        case 0:assert(!r->cards[0].data&&!r->dots);break;
        case 1:
            assert(r->cards[0].data&&r->cards[0].size==1872&&!r->dots);
            session->busWrite8(session,CONTROL1,0);
            assert(r->cards[0].data&&!r->dots);
            session->busWrite8(session,CONTROL0,0x10);
            session->busWrite8(session,CONTROL1,0);
            assert(!r->cards[0].data&&r->dots&&r->dots[dot]==1&&r->dots[dot-1]==0);
            break;
        case 2:
            assert(r->cards[0].data&&r->cards[0].size==2912&&r->dots[dot]==1);
            session->busWrite8(session,CONTROL0,0);
            session->busWrite8(session,CONTROL0,0x10);
            assert(r->scanX==0&&r->cards[0].data);
            session->busWrite8(session,CONTROL1,0);
            assert(r->cards[0].data);
            session->busWrite8(session,CONTROL1,0);
            assert(r->scanX>0&&r->cards[0].data);
            session->busWrite8(session,CONTROL0,0);
            session->busWrite8(session,CONTROL0,0x10);
            assert(!r->cards[0].data&&r->dots[dot]==0&&r->dots[dot-1]==1);
            assert((session->busRead8(session,CONTROL1)&2)==2);
            break;
        default:assert(0);
    }
    if(gba->memory.hw.devices&HW_EREADER)assert(!memcmp(saved,gba->memory.savedata.data,sizeof saved));
}

JNIEXPORT void JNICALL Java_com_gitsnup_mgbaandroid_EReaderOwnerJniTest_close
    (JNIEnv* env, jclass cls) {
    (void)env;(void)cls;
    assert(session&&pthread_equal(own,pthread_self()));
    closeCore(session);session=NULL;
}
