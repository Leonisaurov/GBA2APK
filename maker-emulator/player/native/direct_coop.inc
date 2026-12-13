/* Included in direct.c to keep the co-op mailbox constrained to its core owner. */
#include <jni.h>
enum { COOP_BASE=0x3ff00, COOP_ROM_SIZE=0x1000000, COOP_MAGIC=0x34422046, COOP_CHAT_MAGIC=0x37422046 };
#define COOP(Name) Java_com_gitsnup_mgbaandroid_DirectCoopNative_##Name
static uint32_t coop_u32(const uint8_t *p) {
    return (uint32_t)p[0]|(uint32_t)p[1]<<8|(uint32_t)p[2]<<16|(uint32_t)p[3]<<24;
}
static unsigned coop_u16(const uint8_t *p) {return (unsigned)p[0]|(unsigned)p[1]<<8;}
static void coop_put(uint8_t *dst,uint32_t n) {
    for(unsigned i=0;i<4;i++)dst[i]=(uint8_t)(n>>(8*i));
}
static struct GBA *coop_board(struct Direct *d){
    if(!d||d->coop_retired||!pthread_equal(pthread_self(),d->coop_thread)
        ||d->core->platform(d->core)!=mPLATFORM_GBA)return NULL;
#ifdef MAKER_LINK
    if(d->link_lock)return NULL;
#endif
    for(unsigned i=0;i<DIRECT_CHEAT_SLOTS;i++)if(d->cheats[i])return NULL;
    struct GBA *g=(struct GBA*)d->core->board;
    if(!g||!g->memory.wram||!g->memory.rom||g->memory.romSize!=COOP_ROM_SIZE)return NULL;
    return g;
}
static bool coop_chat_header(const uint8_t *p){
    return coop_u32(p+52)==COOP_CHAT_MAGIC&&coop_u32(p+92)==~(uint32_t)COOP_CHAT_MAGIC;
}
static uint8_t *coop_area(struct Direct *d){
    struct GBA *g=coop_board(d);
    if(!g||d->coop_rom!=g->memory.rom||d->coop_mailbox!=(uint8_t*)g->memory.wram+COOP_BASE)return NULL;
    return d->coop_magic!=COOP_CHAT_MAGIC||coop_chat_header(d->coop_mailbox)?d->coop_mailbox:NULL;
}
static bool coop_clean(const uint8_t *p){
    for(unsigned i=0;i<32;i++)if(p[i])return false;
    return true;
}
/* SHA-256 over the actual native core ROM. No BIOs, SRAM, guest addresses or pointers leave native. */
static bool coop_hash(JNIEnv *e,struct GBA *g,jbyteArray proof){
    if(!proof||(*e)->GetArrayLength(e,proof)!=32)return false;
    jbyte expected[32];
    (*e)->GetByteArrayRegion(e,proof,0,32,expected);
    if((*e)->ExceptionCheck(e))return false;
    jclass md=(*e)->FindClass(e,"java/security/MessageDigest");
    if(!md||(*e)->ExceptionCheck(e))return false;
    jmethodID instance=(*e)->GetStaticMethodID(e,md,"getInstance","(Ljava/lang/String;)Ljava/security/MessageDigest;");
    if(!instance)return false;
    jmethodID update=(*e)->GetMethodID(e,md,"update","(Ljava/nio/ByteBuffer;)V");
    if(!update)return false;
    jmethodID digest=(*e)->GetMethodID(e,md,"digest","()[B");
    if(!digest)return false;
    jstring name=(*e)->NewStringUTF(e,"SHA-256");
    if(!name)return false;
    jobject hasher=(*e)->CallStaticObjectMethod(e,md,instance,name);
    if(!hasher||(*e)->ExceptionCheck(e))return false;
    jobject view=(*e)->NewDirectByteBuffer(e,g->memory.rom,COOP_ROM_SIZE);
    if(!view)return false;
    (*e)->CallVoidMethod(e,hasher,update,view);
    if((*e)->ExceptionCheck(e))return false;
    jbyteArray bytes=(*e)->CallObjectMethod(e,hasher,digest);
    if(!bytes||(*e)->ExceptionCheck(e)||(*e)->GetArrayLength(e,bytes)!=32)return false;
    jbyte raw[32];
    (*e)->GetByteArrayRegion(e,bytes,0,32,raw);
    if((*e)->ExceptionCheck(e))return false;
    unsigned different=0;
    for(unsigned i=0;i<32;i++)different|=(uint8_t)raw[i]^(uint8_t)expected[i];
    return !different;
}
JNIEXPORT jboolean JNICALL COOP(enabled)(JNIEnv *e,jclass cls){
    (void)e;(void)cls;return JNI_TRUE;
}
/* Java has already verified its local signed profile and the authenticated peer. */
static jboolean coop_arm(JNIEnv *e,jlong ptr,jbyteArray expectedRomSha,jint expectedSize,uint32_t magic){
    struct Direct *d=(struct Direct*)(uintptr_t)ptr;
    struct GBA *g=coop_board(d);
    if(expectedSize!=COOP_ROM_SIZE||!g||d->coop_mailbox||!coop_hash(e,g,expectedRomSha))return JNI_FALSE;
    uint8_t *p=(uint8_t*)g->memory.wram+COOP_BASE;
    if(!coop_clean(p)||p[105]||!coop_u32(p+32)||coop_u32(p+36)||coop_u32(p+48)||(coop_u16(p+46)&9)!=1)
        return JNI_FALSE;
    if(magic==COOP_CHAT_MAGIC){
        if(!coop_chat_header(p)||coop_u32(p+232)||coop_u32(p+236))return JNI_FALSE;
    }else if(coop_chat_header(p))return JNI_FALSE;
    d->coop_rom=g->memory.rom;
    d->coop_mailbox=p;
    d->coop_magic=magic;
    return JNI_TRUE;
}
JNIEXPORT jboolean JNICALL COOP(arm)(JNIEnv *e,jclass cls,jlong ptr,jbyteArray proof,jint size){
    (void)cls;return coop_arm(e,ptr,proof,size,COOP_MAGIC);
}
JNIEXPORT jboolean JNICALL COOP(armChat)(JNIEnv *e,jclass cls,jlong ptr,jbyteArray proof,jint size){
    (void)cls;return coop_arm(e,ptr,proof,size,COOP_CHAT_MAGIC);
}
static bool coop_fresh(struct Direct *d,const uint8_t *p,uint32_t was){
    return p && d->coop_ready>=2 && d->coop_heartbeat>was &&
        coop_u32(p+32)==d->coop_heartbeat;
}
JNIEXPORT jlongArray JNICALL COOP(menuPoll)(JNIEnv *e,jclass cls,jlong ptr){
    (void)cls;
    struct Direct *d=(struct Direct*)(uintptr_t)ptr;
    uint8_t *p=coop_area(d);
    if(!p)return NULL;
    jlong vals[]={coop_u32(p+32),coop_u16(p+46)&1,coop_u16(p+248),p[250]};
    if(vals[0]<d->coop_heartbeat||vals[3]>4){d->coop_retired=true;return NULL;}
    if(vals[0]>d->coop_heartbeat){
        d->coop_heartbeat=(uint32_t)vals[0];
        if(d->coop_ready<2)d->coop_ready++;
    }
    jlongArray result=(*e)->NewLongArray(e,4);
    if(result)(*e)->SetLongArrayRegion(e,result,0,4,vals);
    return result;
}
JNIEXPORT jint JNICALL COOP(nextTicket)(JNIEnv *e,jclass cls,jlong ptr){
    (void)e;(void)cls;
    struct Direct *d=(struct Direct*)(uintptr_t)ptr;
    uint8_t *p=coop_area(d);
    if(!p||!coop_fresh(d,p,d->coop_menu_written)||d->coop_granted||!coop_clean(p))return 0;
    const unsigned prior=coop_u16(p+248);
    if(d->coop_ticket<prior)d->coop_ticket=(uint16_t)prior;
    if(d->coop_ticket==UINT16_MAX)return 0;
    return ++d->coop_ticket;
}
JNIEXPORT jboolean JNICALL COOP(menuWrite)(JNIEnv *e,jclass cls,jlong ptr,jint kind,jint ticket,jint frames){
    (void)e;(void)cls;
    struct Direct *d=(struct Direct*)(uintptr_t)ptr;
    uint8_t *p=coop_area(d);
    if(!p||!coop_fresh(d,p,d->coop_menu_written)||d->coop_granted||!coop_clean(p)||
        kind<0||kind>2||ticket<0||ticket>65535||frames<0||frames>1800
        ||(kind==0?(ticket!=0||frames!=0):(ticket==0||frames==0||d->coop_ticket!=(unsigned)ticket||coop_u16(p+248)==(unsigned)ticket)))return JNI_FALSE;
    if(kind==0){memset(p+105,0,7);}
    else{
        p[106]=(uint8_t)ticket;p[107]=(uint8_t)((unsigned)ticket>>8);
        coop_put(p+108,d->coop_heartbeat+(uint32_t)frames);
        p[105]=(uint8_t)kind; /* commit last */
    }
    d->coop_menu_written=d->coop_heartbeat;
    return JNI_TRUE;
}
/* Local game action is checked against owner-local UI ticket. Network never selects a ticket. */
static bool coop_choice(const uint8_t *p,jint ticket,jint choice){
    return p&&ticket>0&&ticket<=65535&&(choice==1||choice==4)&&coop_u16(p+248)==(unsigned)ticket&&p[250]==choice;
}
JNIEXPORT jbyteArray JNICALL COOP(localName)(JNIEnv *e,jclass cls,jlong ptr,jint ticket,jint choice){
    (void)cls;
    struct Direct *d=(struct Direct*)(uintptr_t)ptr;
    uint8_t *p=coop_area(d);
    if(!p||d->coop_granted||ticket!=d->coop_ticket||!coop_choice(p,ticket,choice)||!coop_fresh(d,p,0)||p[80]>1)return NULL;
    /* v4, fixed guest-owned fields. Reached only with this local decision. */
    jbyte identity[9];
    memcpy(identity,p+240,8); identity[8]=(jbyte)p[80];
    jbyteArray n=(*e)->NewByteArray(e,9);
    if(n)(*e)->SetByteArrayRegion(e,n,0,9,identity);
    return n;
}
JNIEXPORT jboolean JNICALL COOP(profile)(JNIEnv *e,jclass cls,jlong ptr,jint ticket,jint choice,jbyteArray name,jint look){
    (void)cls;
    struct Direct *d=(struct Direct*)(uintptr_t)ptr;
    uint8_t *p=coop_area(d);
    if(!p||d->coop_granted||ticket!=d->coop_ticket||!coop_choice(p,ticket,choice)||!coop_fresh(d,p,0)||!coop_clean(p)
        ||!name||(*e)->GetArrayLength(e,name)!=8||look<0||look>1)return JNI_FALSE;
    jbyte n[8];(*e)->GetByteArrayRegion(e,name,0,8,n);
    if((*e)->ExceptionCheck(e)||n[7]!=0)return JNI_FALSE;
    unsigned length=0;
    for(;length<7&&n[length];length++){
        const jbyte c=n[length];
        const bool alnum=(c>='0'&&c<='9')||(c>='A'&&c<='Z')||(c>='a'&&c<='z');
        if(!alnum&&(!length||(c!=' '&&c!='.'&&c!='_'&&c!=39&&c!='-')))return JNI_FALSE;
    }
    if(!length||n[length-1]==' ')return JNI_FALSE;
    for(unsigned i=length;i<8;i++)if(n[i])return JNI_FALSE;
    memset(p+105,0,7);
    memcpy(p+96,n,8);p[104]=(uint8_t)look;
    d->coop_granted=true;return JNI_TRUE;
}
JNIEXPORT jlongArray JNICALL COOP(sample)(JNIEnv *e,jclass cls,jlong ptr){
    (void)cls;
    struct Direct *d=(struct Direct*)(uintptr_t)ptr;
    uint8_t *p=coop_area(d);
    if(!p||!d->coop_granted)return NULL;
    jlong vals[]={coop_u32(p+32),coop_u32(p+36),coop_u32(p+48),coop_u16(p+46),
                  coop_u16(p+40),coop_u16(p+42),coop_u16(p+44),coop_clean(p)};
    if(vals[0]<=0||vals[0]<d->coop_heartbeat
        ||(vals[1]&&vals[1]!=d->coop_epoch)
        ||(d->coop_commit>1&&vals[1]!=d->coop_epoch)){d->coop_retired=true;return NULL;}
    if(vals[0]>d->coop_heartbeat){
        d->coop_heartbeat=(uint32_t)vals[0];
        if(d->coop_ready<2)d->coop_ready++;
    }
    jlongArray result=(*e)->NewLongArray(e,8);
    if(result)(*e)->SetLongArrayRegion(e,result,0,8,vals);
    return result;
}
/* ABI 7 is explicit; never infer capability from live guest memory alone. */
static uint8_t *coop_chat_area(struct Direct *d){
    uint8_t *p=coop_area(d);
    if(!p||d->coop_magic!=COOP_CHAT_MAGIC||!d->coop_granted||!coop_fresh(d,p,0)||
       !d->coop_epoch||d->coop_commit<2||coop_u32(p+36)!=d->coop_epoch||
       p[82]>8||p[83]>1)return NULL;
    return p;
}
JNIEXPORT jlongArray JNICALL COOP(chatContact)(JNIEnv *e,jclass cls,jlong ptr){
    (void)cls;
    uint8_t *p=coop_chat_area((struct Direct*)(uintptr_t)ptr);
    if(!p)return NULL;
    jlong vals[]={p[82],coop_u32(p+84)};
    jlongArray result=(*e)->NewLongArray(e,2);
    if(result)(*e)->SetLongArrayRegion(e,result,0,2,vals);
    return result;
}
static unsigned coop_chat_outbox(struct Direct *d,uint8_t **out){
    uint8_t *p=coop_chat_area(d);
    if(!p||coop_u32(p)!=COOP_CHAT_MAGIC||(coop_u16(p+46)&9)!=9||p[83]!=1||
       p[82]>3||coop_u32(p+4)!=d->coop_epoch||coop_u32(p+208)!=d->coop_epoch||
       !coop_u32(p+84)||coop_u32(p+232)||coop_u32(p+236))return 0;
    uint32_t ahead=coop_u32(p+212)-coop_u32(p+32);
    if(!ahead||ahead>120)return 0;
    unsigned n=0,nonblank=0;
    for(;n<16&&p[216+n]!=255;n++){
        unsigned c=p[216+n];
        bool valid=(c>='0'&&c<='9')||(c>='A'&&c<='Z')||(c>='a'&&c<='z')||
            c==' '||c=='!'||c=='?'||c=='.'||c==',';
        if(!valid||n>=12)return 0;
        if(c!=' ')nonblank++;
    }
    if(!n||!nonblank)return 0;
    for(unsigned i=n;i<16;i++)if(p[216+i]!=255)return 0;
    *out=p;
    return n;
}
JNIEXPORT jbyteArray JNICALL COOP(confirmedText)(JNIEnv *e,jclass cls,jlong ptr){
    (void)cls;
    uint8_t *p=NULL,row[8+12];
    unsigned n=coop_chat_outbox((struct Direct*)(uintptr_t)ptr,&p);
    if(!n)return NULL;
    coop_put(row,coop_u32(p+208));coop_put(row+4,coop_u32(p+84));
    memcpy(row+8,p+216,n);
    jbyteArray result=(*e)->NewByteArray(e,8+n);
    if(result)(*e)->SetByteArrayRegion(e,result,0,8+n,(const jbyte*)row);
    return result;
}
JNIEXPORT jboolean JNICALL COOP(ackText)(JNIEnv *e,jclass cls,jlong ptr,jlong epoch,jlong ticket){
    (void)e;(void)cls;
    uint8_t *p=NULL;
    if(!coop_chat_outbox((struct Direct*)(uintptr_t)ptr,&p)||
       epoch!=coop_u32(p+208)||ticket!=coop_u32(p+84))return JNI_FALSE;
    coop_put(p+232,(uint32_t)epoch);coop_put(p+236,(uint32_t)ticket);
    return JNI_TRUE;
}
JNIEXPORT jboolean JNICALL COOP(publish)(JNIEnv *e,jclass cls,jlong ptr,jlong epoch,jlong sender,
    jint commit,jint seq,jint map,jint x,jint y,jint flags){
    (void)e;(void)cls;
    struct Direct *d=(struct Direct*)(uintptr_t)ptr;
    uint8_t *p=coop_area(d);
    if(!p||!d->coop_granted||d->coop_ready<2||d->coop_heartbeat<=d->coop_write_heartbeat||coop_u32(p+32)!=d->coop_heartbeat||
        !(coop_u16(p+46)&1)||epoch<=0||epoch>UINT32_MAX||sender<=0||sender>UINT32_MAX||sender==epoch||
        commit<1||commit>65536||(uint32_t)commit!=d->coop_commit+1||
        seq!=commit-1||map<0||map>65535||x<0||x>4095||y<0||y>4095||flags<0||flags>7) return JNI_FALSE;
    if(!d->coop_commit){
        if(seq||map!=1||x||y||flags||!coop_clean(p)||coop_u32(p+36)||coop_u32(p+48)||(coop_u16(p+46)&8))return JNI_FALSE;
    }else if((uint32_t)epoch!=d->coop_epoch||coop_u32(p+36)!=d->coop_epoch
        ||coop_u32(p+48)!=d->coop_commit||!(coop_u16(p+46)&8))return JNI_FALSE;
    uint16_t words[10]={0x4652,seq?0x0102:0x0101,(uint16_t)sender,(uint16_t)((uint64_t)sender>>16),
        (uint16_t)seq,(uint16_t)map,(uint16_t)x,(uint16_t)y,(uint16_t)flags,0};
    uint16_t crc=0xffff;
    for(unsigned i=0;i<9;i++)for(unsigned byte=0;byte<2;byte++){
        crc^=((words[i]>>(byte*8))&255)<<8;
        for(unsigned bit=0;bit<8;bit++)crc=(uint16_t)((crc<<1)^((crc&0x8000)?0x1021:0));
    }
    words[9]=crc;
    coop_put(p,d->coop_magic);
    coop_put(p+4,(uint32_t)epoch);
    for(unsigned i=0;i<10;i++){p[12+2*i]=(uint8_t)words[i];p[13+2*i]=(uint8_t)(words[i]>>8);}
    coop_put(p+8,(uint32_t)commit); /* only owner executes guest frames; publish last */
    d->coop_epoch=(uint32_t)epoch;
    d->coop_commit=(uint32_t)commit;
    d->coop_write_heartbeat=d->coop_heartbeat;
    return JNI_TRUE;
}
/* Release owner bookkeeping without changing guest RAM. Keep monotonically
 * allocated tickets and the guest's historical reply across a new connection. */
static void coop_release(struct Direct *d) {
    d->coop_granted=false;
    d->coop_rom=NULL;d->coop_mailbox=NULL;
    d->coop_epoch=d->coop_heartbeat=d->coop_ready=d->coop_commit=d->coop_magic=0;
    d->coop_write_heartbeat=d->coop_menu_written=0;
}
JNIEXPORT void JNICALL COOP(disarm)(JNIEnv *e,jclass cls,jlong ptr,jboolean clear){
    (void)e;(void)cls;
    struct Direct *d=(struct Direct*)(uintptr_t)ptr;
    uint8_t *p=coop_area(d);
    if(!p)return;
    if(clear&&!d->coop_granted&&!d->coop_commit&&!d->coop_menu_written&&!d->coop_write_heartbeat
        &&coop_clean(p)&&!coop_u32(p+105)&&!coop_u32(p+108)
        &&coop_u32(p+32)>0&&coop_u32(p+32)>=d->coop_heartbeat
        &&!coop_u32(p+36)&&!coop_u32(p+48)&&(coop_u16(p+46)&9)==1
        &&(d->coop_magic!=COOP_CHAT_MAGIC||(!coop_u32(p+232)&&!coop_u32(p+236)))){
        // A clean explicit cancellation immediately after arm needs no
        // guest writes, even without two observed heartbeats.
        coop_release(d);
        return;
    }
    if(clear&&coop_fresh(d,p,d->coop_write_heartbeat)
        &&(!d->coop_commit||coop_u32(p+36)==d->coop_epoch)){
        if(d->coop_commit)memset(p,0,32);
        if(d->coop_granted)memset(p+96,0,9);
        memset(p+105,0,7);
        if(d->coop_magic==COOP_CHAT_MAGIC)memset(p+232,0,8);
        /* Healthy owner release may re-arm after the guest observes cleanup.
         * Preserve +248..250 exactly; new owner must skip the old reply ticket.
         * No pointer or capability from the previous TLS connection survives. */
        coop_release(d);
        return;
    }
    d->coop_retired=true;
}
