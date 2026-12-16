#include "direct.h"
#include "direct_motion.h"
#ifdef MAKER_COOP
#include <pthread.h>
#endif
#ifdef MAKER_LINK
#include "direct_link_bridge.h"
#endif
#include <mgba/core/config.h>
#include <mgba/internal/gba/cheats.h>
#include <mgba/core/core.h>
#include <mgba/core/serialize.h>
#include <mgba/gba/interface.h>
#include <mgba/internal/gba/gba.h>
#include <mgba-util/crc32.h>
#include <mgba-util/image.h>
#include <mgba-util/vfs.h>
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>
#include <stdlib.h>

struct Direct {
    struct mCore *core;
#ifdef MAKER_COOP
    pthread_t coop_thread;
    const void *coop_rom;
    uint8_t *coop_mailbox;
    uint32_t coop_heartbeat, coop_epoch, coop_commit, coop_ready, coop_write_heartbeat;
    bool coop_retired,coop_granted;
    uint32_t coop_menu_written;
    uint32_t coop_magic;
    uint16_t coop_ticket; /* Lifetime-scoped, never reused across healthy TLS sessions. */
#endif

#ifdef MAKER_LINK
    struct DirectLink *link;
    bool link_lock;
#endif
    char *path;
    struct DirectMotion motion;
    struct mCheatSet *cheats[DIRECT_CHEAT_SLOTS];
    bool cheat_locked;
    unsigned char romSha1[20];
    mColor pixels[DIRECT_PIXELS];
    struct mRumble cart_rumble;
    uint32_t rumble_elapsed, rumble_on;
    int rumble_strength;
    bool rumble_state, rumble_attached;
    struct GBALuminanceSource solar_source;
    int solar_level;
    struct mAVStream pcm_stream;
    bool pcm_enabled;
    unsigned pcm_divisor, pcm_group;
    int32_t pcm_left, pcm_right;
    size_t pcm_frames;
    int16_t pcm[DIRECT_PCM_FRAMES * DIRECT_PCM_CHANNELS];
};
/* GBA samples the photodiode when the guest resets the GPIO counter.
 * Use the curve and inverted threshold from pinned mGBA's Qt frontend. */
static uint8_t solar_read(struct GBALuminanceSource *source) {
    const struct Direct *d=(const struct Direct *)((const char *)source -
        offsetof(struct Direct,solar_source));
    const int level=d->solar_level;
    return (uint8_t)(0xFF-(0x16+(level?GBA_LUX_LEVELS[level-1]:0)));
}
int direct_solar_level(struct Direct *d) {
    if(!d || d->core->platform(d->core)!=mPLATFORM_GBA)return -1;
    const struct GBA *gba=(const struct GBA *)d->core->board;
    return (gba->memory.hw.devices & HW_LIGHT_SENSOR)?d->solar_level:-1;
}
int direct_solar_set(struct Direct *d, int level) {
    if(level<0 || level>10 || direct_solar_level(d)<0)return -1;
    d->solar_level=level;
    return level;
}
static struct Direct *rumble_owner(struct mRumble *adapter) {
    return (struct Direct *)((char *)adapter - offsetof(struct Direct,cart_rumble));
}
static void rumble_reset(struct mRumble *adapter, bool on) {
    struct Direct *d=rumble_owner(adapter);
    d->rumble_elapsed=d->rumble_on=0;
    d->rumble_strength=0;
    d->rumble_state=on;
}
static void rumble_edge(struct mRumble *adapter, bool on, uint32_t delta) {
    struct Direct *d=rumble_owner(adapter);
    /* Clamp after clock discontinuities (e.g. loading a game state). */
    const uint32_t room=VIDEO_TOTAL_LENGTH-d->rumble_elapsed;
    if(delta>room)delta=room;
    d->rumble_elapsed+=delta;
    if(d->rumble_state)d->rumble_on+=delta;
    d->rumble_state=on;
}
static void rumble_integrate(struct mRumble *adapter, uint32_t period) {
    struct Direct *d=rumble_owner(adapter);
    if(!period){rumble_reset(adapter,false);return;}
    uint32_t on=d->rumble_on;
    if(d->rumble_state && period>d->rumble_elapsed)on+=period-d->rumble_elapsed;
    if(on>period)on=period;
    d->rumble_strength=(int)(((uint64_t)on*255+period/2)/period);
    d->rumble_elapsed=d->rumble_on=0;
}
bool direct_rumble_supported(struct Direct *d) {
    if(!d || d->core->platform(d->core)!=mPLATFORM_GBA)return false;
    const struct GBA *gba=(const struct GBA *)d->core->board;
    return (gba->memory.hw.devices & HW_RUMBLE)!=0;
}
void direct_rumble_enable(struct Direct *d, bool enabled) {
    if(!d)return;
    enabled=enabled && direct_rumble_supported(d);
    if(enabled==d->rumble_attached)return;
    d->rumble_attached=enabled;
    rumble_reset(&d->cart_rumble,false);
    if(!enabled){d->core->setPeripheral(d->core,mPERIPH_RUMBLE,NULL);return;}
    d->cart_rumble.reset=rumble_reset;
    d->cart_rumble.setRumble=rumble_edge;
    d->cart_rumble.integrate=rumble_integrate;
    struct GBA *gba=(struct GBA *)d->core->board;
    gba->lastRumble=mTimingCurrentTime(&gba->timing);
    d->core->setPeripheral(d->core,mPERIPH_RUMBLE,&d->cart_rumble);
}
int direct_rumble_strength(struct Direct *d) {
    return d && d->rumble_attached ? d->rumble_strength : 0;
}
static struct Direct *pcm_owner(struct mAVStream *s) {
    return (struct Direct *)((char *)s - offsetof(struct Direct,pcm_stream));
}
static void pcm_rate(struct mAVStream *s, unsigned hz) {
    struct Direct *d=pcm_owner(s);
    const unsigned ratio=hz / DIRECT_PCM_RATE;
    /* Pinned GBA SOUNDBIAS selects 32/64/128/256 KiHz. Fail silent on any
     * unforeseen format; never pass a wrong clock to Android. */
    d->pcm_divisor=hz% DIRECT_PCM_RATE==0 &&
        (ratio==1 || ratio==2 || ratio==4 || ratio==8) ? ratio : 0;
    d->pcm_group=0;
    d->pcm_left=d->pcm_right=0;
}
static void pcm_post(struct mAVStream *s, int16_t left, int16_t right) {
    struct Direct *d=pcm_owner(s);
    if(!d->pcm_divisor)return;
    d->pcm_left+=left;
    d->pcm_right+=right;
    if(++d->pcm_group==d->pcm_divisor) {
        if(d->pcm_frames<DIRECT_PCM_FRAMES) {
            size_t i=d->pcm_frames++ * DIRECT_PCM_CHANNELS;
            d->pcm[i]=(int16_t)(d->pcm_left/(int32_t)d->pcm_divisor);
            d->pcm[i+1]=(int16_t)(d->pcm_right/(int32_t)d->pcm_divisor);
        }
        d->pcm_group=0;
        d->pcm_left=d->pcm_right=0;
    }
}
void direct_audio_enable(struct Direct *d, bool enabled) {
    if(!d || enabled==d->pcm_enabled)return;
    d->pcm_frames=0;
    d->pcm_enabled=enabled;
    if(enabled) {
        d->pcm_stream.audioRateChanged=pcm_rate;
        d->pcm_stream.postAudioFrame=pcm_post;
        d->core->setAVStream(d->core,&d->pcm_stream);
    } else {
        d->core->setAVStream(d->core,NULL);
    }
}
size_t direct_audio_take(struct Direct *d, int16_t *samples, size_t capacity) {
    if(!d)return 0;
    if(!samples)capacity=0;
    const size_t n=capacity<d->pcm_frames ? capacity : d->pcm_frames;
    if(n)memcpy(samples,d->pcm,n*DIRECT_PCM_CHANNELS*sizeof *samples);
    d->pcm_frames=0; /* Always discard overflow: do not carry a late backlog. */
    return n;
}

// Disabled entries never attach to mGBA. Only bounded direct WRAM assignments
// and comparisons are accepted; no executable ROM patches, hooks or pointers.
static void cheat_remove(struct Direct *d,int index) {
    struct mCheatSet *old=d->cheats[index];
    if(old) {
        mCheatRemoveSet(d->core->cheatDevice(d->core),old);
        mCheatSetDeinit(old);
        d->cheats[index]=NULL;
    }
}
void direct_cheat_lock(struct Direct *d,bool locked) {
    if(!d)return;
    d->cheat_locked=locked;
    if(locked)for(int i=0;i<DIRECT_CHEAT_SLOTS;++i)cheat_remove(d,i);
}
static bool cheat_wram(int64_t addr,int width) {
    if(width!=1 && width!=2 && width!=4)return false;
    return addr%width==0 && ((addr>=0x02000000 && addr+width<=0x02040000) ||
                            (addr>=0x03000000 && addr+width<=0x03008000));
}
static bool cheat_key_condition(const struct mCheat *op,int format) {
    // The pinned CodeBreaker D0000020 and 74000130 encodings test active-low
    // keypad bits. No other I/O reads or any I/O writes are permitted.
    return format==0 && (op->type==CHEAT_IF_EQ || (op->type==CHEAT_IF_NAND && op->operand>0)) &&
        op->address==0x04000130 && op->width==2 && op->repeat==1 && !op->negativeRepeat &&
        (uint32_t)op->operand<=0x03ff && !op->addressOffset && !op->operandOffset;
}
static int cheat_validation(struct mCheatSet *set,int format) {
    const struct GBACheatSet *gba=(struct GBACheatSet*)set;
    size_t n=mCheatListSize(&set->list);
    if(gba->hook || gba->cbMaster || gba->incompletePatch || mCheatPatchListSize(&set->romPatches))
        return DIRECT_CHEAT_PATCH;
    if(gba->incompleteCheat!=COMPLETE || gba->currentBlock!=COMPLETE)
        return DIRECT_CHEAT_INCOMPLETE;
    if(!n)return DIRECT_CHEAT_NO_WRITES;
    if(n>256)return DIRECT_CHEAT_LIMIT;
    unsigned remaining=256;
    bool writes=false;
    for(size_t i=0;i<n;++i) {
        const struct mCheat *op=mCheatListGetConstPointer(&set->list,i);
        if(!op->repeat)return DIRECT_CHEAT_INCOMPLETE;
        switch(op->type) {
        case CHEAT_ASSIGN: {
            const int64_t end=(int64_t)op->address+(int64_t)(op->repeat-1)*op->addressOffset;
            if(op->repeat>remaining)return DIRECT_CHEAT_LIMIT;
            if(op->operandOffset)return DIRECT_CHEAT_OPERATION;
            if(!cheat_wram(op->address,op->width) || (end>>24)!=(op->address>>24) ||
               !cheat_wram(end,op->width) || op->addressOffset%op->width)
                return DIRECT_CHEAT_OUTSIDE_RAM;
            remaining-=op->repeat;
            writes=true;
            break;
        }
        case CHEAT_IF_EQ: case CHEAT_IF_NE: case CHEAT_IF_LT: case CHEAT_IF_GT:
        case CHEAT_IF_LE: case CHEAT_IF_GE: case CHEAT_IF_ULT: case CHEAT_IF_UGT:
        case CHEAT_IF_AND: case CHEAT_IF_LAND: case CHEAT_IF_NAND:
            if(!cheat_wram(op->address,op->width) && !cheat_key_condition(op,format))
                return DIRECT_CHEAT_OUTSIDE_RAM;
            if((uint64_t)op->repeat+op->negativeRepeat>=n-i)return DIRECT_CHEAT_CONDITIONAL;
            break;
        default:
            return DIRECT_CHEAT_OPERATION;
        }
    }
    return writes?0:DIRECT_CHEAT_NO_WRITES;
}
static bool cheat_hex(const char *s,size_t n) {
    for(size_t i=0;i<n;i++)if(!((s[i]>='0'&&s[i]<='9') ||
        (s[i]>='A'&&s[i]<='F') || (s[i]>='a'&&s[i]<='f'))) return false;
    return true;
}
int direct_cheat_set(struct Direct *d,int index,int format,const char *lines,bool enable) {
    const bool preview=index==-1 && !enable && lines;
    if(!d || (!preview && index<0) || index>=DIRECT_CHEAT_SLOTS)return -1;
    if(!lines) { cheat_remove(d,index); return 0; }
    if(d->cheat_locked && enable)return -2;
#ifdef MAKER_COOP
    if(d->coop_mailbox&&!d->coop_retired&&enable)return -2;
#endif
#ifdef MAKER_LINK
    if(d->link_lock && enable)return -2;
#endif
    if(format<0 || format>5 || !*lines || strlen(lines)>8192)return preview?DIRECT_CHEAT_SYNTAX:-1;
    struct mCheatDevice *dev=d->core->cheatDevice(d->core);
    struct mCheatSet *set=dev->createSet(dev,NULL);
    set->enabled=false;
    int type=format==0 ? GBA_CHEAT_CODEBREAKER : format<=2 ? GBA_CHEAT_GAMESHARK :
             format<=4 ? GBA_CHEAT_PRO_ACTION_REPLAY : GBA_CHEAT_VBA;
    if(format==2 || format==4) {
        struct StringList dirs;
        StringListInit(&dirs,1);
        *StringListAppend(&dirs)=format==2?"GSAv1 raw":"PARv3 raw";
        set->parseDirectives(set,&dirs);
        StringListDeinit(&dirs);
    }
    size_t count=0;
    int result=DIRECT_CHEAT_SYNTAX;
    do {
        char line[18];
        size_t n=strcspn(lines,"\n");
        size_t tail=n>8?n-9:0;
        if(++count>64 || n>=sizeof line || !cheat_hex(lines,n>=8?8:0) ||
           (format==5 ? (tail!=2 && tail!=4 && tail!=8) || lines[8]!=':' :
                        tail!=(format==0?4:8) || lines[8]!=' ') ||
           !cheat_hex(lines+9,tail))goto invalid;
        memcpy(line,lines,n);
        line[n]=0;
        if(!mCheatAddLine(set,line,type))goto invalid;
        lines+=n;
    } while(*lines++=='\n');
    result=cheat_validation(set,format);
    if(result)goto invalid;
    if(preview){mCheatSetDeinit(set);return 0;}
    cheat_remove(d,index);
    if(enable) {
        set->enabled=true;
        mCheatAddSet(dev,set);
        d->cheats[index]=set;
    } else mCheatSetDeinit(set);
    return 0;
invalid:
    mCheatSetDeinit(set);
    return preview?result:-1;
}

int direct_battery_snapshot(struct Direct *d,uint8_t **bytes,size_t *count) {
    if(!bytes || !count)return DIRECT_BATTERY_ERROR;
    *bytes=NULL;*count=0;
    if(!d || d->core->platform(d->core)!=mPLATFORM_GBA)return DIRECT_BATTERY_ERROR;
    const struct GBA *gba=(const struct GBA *)d->core->board;
    const struct GBASavedata *save=&gba->memory.savedata;
    if(!save->data || save->type==GBA_SAVEDATA_AUTODETECT || save->type==GBA_SAVEDATA_FORCE_NONE)
        return DIRECT_BATTERY_EMPTY;
    const size_t size=GBASavedataSize(save);
    if(size!=GBA_SIZE_EEPROM512 && size!=GBA_SIZE_EEPROM && size!=GBA_SIZE_SRAM &&
       size!=GBA_SIZE_FLASH512 && size!=GBA_SIZE_FLASH1M)return DIRECT_BATTERY_ERROR;
    const bool flash=save->type==GBA_SAVEDATA_FLASH512 || save->type==GBA_SAVEDATA_FLASH1M;
    const bool eeprom=save->type==GBA_SAVEDATA_EEPROM || save->type==GBA_SAVEDATA_EEPROM512;
    if((flash && (save->flashState!=FLASH_STATE_RAW || mTimingIsScheduled(&gba->timing,&save->dust) ||
                   save->command==FLASH_COMMAND_PROGRAM ||
                   save->command==FLASH_COMMAND_ERASE)) ||
       (eeprom && (save->command==EEPROM_COMMAND_PENDING || save->command==EEPROM_COMMAND_WRITE)))
        return DIRECT_BATTERY_BUSY;
    size_t i=0;
    while(i<size && save->data[i]==0xff)++i;
    if(i==size)return DIRECT_BATTERY_EMPTY;
    const bool has_rtc=(gba->memory.hw.devices&HW_RTC)!=0;
    /* Pinned GBASavedataRTCWrite format: 7 clock bytes, control, LE signed latch.
     * Append the same snapshot to the copied bytes without changing the cartridge. */
    const size_t total=size+(has_rtc?16:0);
    uint8_t *out=malloc(total);
    if(!out)return DIRECT_BATTERY_ERROR;
    memcpy(out,save->data,size);
    if(has_rtc){
        const struct GBARTC *rtc=&gba->memory.hw.rtc;
        memcpy(out+size,rtc->time,7);
        out[size+7]=(uint8_t)rtc->control;
        const uint64_t latch=(uint64_t)rtc->lastLatch;
        for(unsigned j=0;j<8;j++)out[size+8+j]=(uint8_t)(latch>>(j*8));
    }
    *bytes=out;*count=total;
    return DIRECT_BATTERY_OK;
}

void direct_close(struct Direct *d) {
    if(!d)return;
#ifdef MAKER_LINK
    direct_link_destroy(d->link);  // detach before freeing the mCore owner
#endif
    direct_audio_enable(d,false);
    direct_rumble_enable(d,false);
    direct_cheat_lock(d,true);
    d->core->unloadROM(d->core);
    mCoreConfigDeinit(&d->core->config);
    d->core->deinit(d->core);
    free(d->path);
    free(d);
}
struct Direct *direct_open(const char *path, const char **error) {
    struct Direct *d=calloc(1,sizeof *d);
    if(!d){ *error="frame allocation"; return NULL; }
    d->path=strdup(path);
    if(!d->path){ free(d); *error="cartridge path allocation"; return NULL; }
    struct mCore *c=mCoreFind(path);
    if(!c){ free(d->path); free(d); *error="unrecognized cartridge"; return NULL; }
    if(!c->init(c)){c->deinit(c);free(d->path);free(d); *error="core init"; return NULL;}
    d->core=c;
#ifdef MAKER_COOP
    d->coop_thread=pthread_self();
#endif
    mCoreInitConfig(c,"maker-direct-proof");
    struct mCoreOptions cfg={ .useBios=false, .audioSync=false, .videoSync=false, .volume=0x100 };
    mCoreConfigLoadDefaults(&c->config,&cfg);
    mCoreLoadConfig(c);
    unsigned w=0,h=0;
    c->baseVideoSize(c,&w,&h);
    if(w!=DIRECT_W || h!=DIRECT_H){ *error="not a GBA display"; direct_close(d); return NULL; }
    c->setVideoBuffer(c,d->pixels,DIRECT_W);
    if(!mCoreLoadFile(c,path)){ *error="load cartridge"; direct_close(d); return NULL; }
    c->checksum(c,d->romSha1,mCHECKSUM_SHA1);
    (void)mCoreAutoloadSave(c);
    c->reset(c);
    direct_motion_bind(&d->motion,c);
    if(direct_solar_level(d)>=0) {
        d->solar_source.readLuminance=solar_read;
        c->setPeripheral(c,mPERIPH_GBA_LUMINANCE,&d->solar_source);
    }
    *error=NULL;
    return d;
}
static void copy_frame(const struct Direct *d,uint32_t *argb) {
    for(unsigned i=0;i<DIRECT_PIXELS;i++) {
        uint32_t v=d->pixels[i];
#ifdef COLOR_16_BIT
#ifdef COLOR_5_6_5
        unsigned r=(v&31)*255/31,g=((v>>5)&63)*255/63,b=((v>>11)&31)*255/31;
        argb[i]=0xff000000U|(r<<16)|(g<<8)|b;
#else
        argb[i]=0xff000000U|(M_R8(v)<<16)|(M_G8(v)<<8)|M_B8(v);
#endif
#else
        argb[i]=0xff000000U|M_RGB8_TO_NATIVE(v);
#endif
    }
}
uint32_t direct_frame(struct Direct *d, uint32_t keys, uint32_t *argb) {
#ifdef MAKER_LINK
    // With a cable active, only the sliced owner path may advance CPU time.
    if(d->link_lock) return UINT32_MAX;
#endif
    d->core->setKeys(d->core,keys & 1023);
    d->core->runFrame(d->core);
    copy_frame(d,argb);
    return d->core->frameCounter(d->core);
}
#ifdef MAKER_LINK
int direct_link_begin_game(struct Direct *d,uint64_t generation,unsigned role) {
#ifdef MAKER_COOP
    if(d&&d->coop_mailbox&&!d->coop_retired)return DIRECT_LINK_BEGIN_FAILED;
#endif
    if (!d || d->link_lock) return DIRECT_LINK_BEGIN_FAILED;
    for (unsigned i=0;i<DIRECT_CHEAT_SLOTS;++i)
        if (d->cheats[i]) return DIRECT_LINK_BEGIN_CHEATS;  // never silently remove a user's active groups
    if (!d->link) {
        d->link=direct_link_create(d->core);
        if (d->link) direct_link_guard_receiver(d->link,true);
    }
    if (!d->link || !direct_link_attach(d->link,generation,role)) return DIRECT_LINK_BEGIN_FAILED;
    d->link_lock=true;
    return DIRECT_LINK_BEGIN_OK;
}
bool direct_link_game_multi(const struct Direct *d) {
    return d && d->link && direct_link_is_multi(d->link);
}
bool direct_link_game_peer(struct Direct *d,uint64_t generation,bool multi) {
    return d && d->link_lock && direct_link_peer_multi(d->link,generation,multi);
}
enum DirectLinkSlice direct_link_game_work(struct Direct *d,uint32_t keys,unsigned steps,uint32_t *frame) {
    if (!d || !frame) return DIRECT_LINK_INVALID;
    if (!d->link_lock) return DIRECT_LINK_LOCAL;
    enum DirectLinkSlice slice=direct_link_slice(d->link,keys,steps);
    if (slice==DIRECT_LINK_FRAME || slice==DIRECT_LINK_FRAME_END) *frame=d->core->frameCounter(d->core);
    if (slice==DIRECT_LINK_END || slice==DIRECT_LINK_FRAME_END || slice==DIRECT_LINK_LOCAL) d->link_lock=false;
    return slice;
}
void direct_link_game_pixels(const struct Direct *d,uint32_t *argb) { copy_frame(d,argb); }
unsigned direct_link_game_transfer(const struct Direct *d) {
    return d && d->link_lock ? direct_link_transfer(d->link):0;
}
bool direct_link_game_take(struct Direct *d,struct DirectLinkEvent *out) {
    return d && d->link_lock && direct_link_take(d->link,out);
}
enum DirectLinkReceived direct_link_game_accept(struct Direct *d,const struct DirectLinkEvent *event) {
    return d && d->link_lock ? direct_link_receive(d->link,event) : DIRECT_LINK_REFUSED;
}
void direct_link_end_game(struct Direct *d) {
    if (!d || !d->link_lock) return;
    direct_link_cancel(d->link);
    d->link_lock=false;
}
#endif

// State wrappers are private to this backend. The wrapper binds a snapshot to
// the loaded ROM and catches incomplete/corrupted files before mGBA sees them.
enum { STATE_HEADER=36, STATE_MAX=16*1024*1024 };
static const unsigned char stateMagic[8]={'G','B','A','M','K','S','T',1};

static uint32_t read32(const unsigned char *p) {
    return (uint32_t)p[0]|((uint32_t)p[1]<<8)|((uint32_t)p[2]<<16)|((uint32_t)p[3]<<24);
}

static void write32(unsigned char *p,uint32_t v) {
    for (unsigned i=0;i<4;i++) p[i]=(unsigned char)(v>>(8*i));
}

static bool statePath(const struct Direct *d,int slot,char path[PATH_MAX]) {
    int n;
    if (slot==DIRECT_SAVE_QUICK) n=snprintf(path,PATH_MAX,"%s.quick.state",d->path);
    else if (slot==DIRECT_SAVE_AUTO) n=snprintf(path,PATH_MAX,"%s.auto.state",d->path);
    else if (slot>=1 && slot<=DIRECT_SAVE_SLOT_COUNT) n=snprintf(path,PATH_MAX,"%s.slot%d.state",d->path,slot);
    else return false;
    return n>=0 && n<PATH_MAX;
}

static bool writeAll(int fd,const void *ptr,size_t n) {
    const unsigned char *p=ptr;
    while (n) {
        ssize_t k=write(fd,p,n);
        if (k<0 && errno==EINTR) continue;
        if (k<=0) return false;
        p+=k;
        n-=(size_t)k;
    }
    return true;
}

static bool readAll(int fd,void *ptr,size_t n) {
    unsigned char *p=ptr;
    while (n) {
        ssize_t k=read(fd,p,n);
        if (k<0 && errno==EINTR) continue;
        if (k<=0) return false;
        p+=k;
        n-=(size_t)k;
    }
    return true;
}

int direct_save(struct Direct *d,int slot) {
#ifdef MAKER_COOP
    if(d&&d->coop_mailbox&&!d->coop_retired)return DIRECT_STATE_LINK_ACTIVE;
#endif
#ifdef MAKER_LINK
    if(d && d->link_lock)return DIRECT_STATE_LINK_ACTIVE;
#endif
    char dest[PATH_MAX],scratch[PATH_MAX];
    if (!d || !statePath(d,slot,dest)) return DIRECT_STATE_INVALID;
    int pathLength=snprintf(scratch,sizeof scratch,"%s.XXXXXX",dest);
    if (pathLength<0 || (size_t)pathLength>=sizeof scratch) return DIRECT_STATE_IO;

    // No SAVESTATE_SAVEDATA: the native battery file stays independent.
    struct VFile *memory=VFileMemChunk(NULL,0);
    if (!memory) return DIRECT_STATE_IO;
    bool stored=mCoreSaveStateNamed(d->core,memory,SAVESTATE_RTC);
    ssize_t size=memory->size(memory);
    void *body=stored && size>0 && size<=STATE_MAX ? memory->map(memory,size,MAP_READ):NULL;
    if (!body) {
        memory->close(memory);
        return DIRECT_STATE_IO;
    }
    unsigned char header[STATE_HEADER];
    memcpy(header,stateMagic,sizeof stateMagic);
    memcpy(header+8,d->romSha1,sizeof d->romSha1);
    write32(header+28,(uint32_t)size);
    write32(header+32,doCrc32(body,size));
    int fd=mkstemp(scratch);
    bool published=false;
    if (fd>=0) {
        bool ready=writeAll(fd,header,sizeof header)&&writeAll(fd,body,size)&&fsync(fd)==0;
        if (close(fd)!=0) ready=false;
        if (ready && rename(scratch,dest)==0) published=true;
        else unlink(scratch);
    }
    memory->unmap(memory,body,size);
    memory->close(memory);
    return published?DIRECT_STATE_OK:DIRECT_STATE_IO;
}

int direct_load(struct Direct *d,int slot) {
#ifdef MAKER_COOP
    if(d&&d->coop_mailbox&&!d->coop_retired)return DIRECT_STATE_LINK_ACTIVE;
#endif
#ifdef MAKER_LINK
    if(d && d->link_lock)return DIRECT_STATE_LINK_ACTIVE;
#endif
    char name[PATH_MAX];
    if (!d || !statePath(d,slot,name)) return DIRECT_STATE_INVALID;
    int fd=open(name,O_RDONLY|O_NONBLOCK);
    if (fd<0) return errno==ENOENT?DIRECT_STATE_MISSING:DIRECT_STATE_IO;
    struct stat meta;
    unsigned char header[STATE_HEADER];
    if (fstat(fd,&meta)!=0 || !S_ISREG(meta.st_mode)) {
        close(fd);
        return DIRECT_STATE_IO;
    }
    if (meta.st_size<=STATE_HEADER || meta.st_size>STATE_HEADER+STATE_MAX) {
        close(fd);
        return DIRECT_STATE_INCOMPATIBLE;
    }
    if (!readAll(fd,header,sizeof header)) {
        close(fd);
        return DIRECT_STATE_IO;
    }
    size_t n=read32(header+28);
    if (n!=(size_t)meta.st_size-STATE_HEADER || memcmp(header,stateMagic,sizeof stateMagic)
            || memcmp(header+8,d->romSha1,sizeof d->romSha1)) {
        close(fd);
        return DIRECT_STATE_INCOMPATIBLE;
    }
    void *body=malloc(n);
    if (!body) {
        close(fd);
        return DIRECT_STATE_IO;
    }
    bool complete=readAll(fd,body,n);
    if (close(fd)!=0) complete=false;
    int result=DIRECT_STATE_IO;
    if (complete) {
        result=DIRECT_STATE_INCOMPATIBLE;
        if (read32(header+32)==doCrc32(body,n)) {
            struct VFile *vf=VFileFromConstMemory(body,n);
            if (!vf) result=DIRECT_STATE_IO;
            else {
                if (mCoreLoadStateNamed(d->core,vf,SAVESTATE_RTC)) {
                    result=DIRECT_STATE_OK;
#ifdef MAKER_COOP
                    /* Restoring a native snapshot could restore a stale guest invitation. */
                    d->coop_retired=true;
#endif
                }
                vf->close(vf);
            }
        }
    }
    free(body);
    return result;
}

int direct_motion_kind(struct Direct *d){return d?d->motion.kind:0;}
int direct_motion_submit(struct Direct *d,int x,int y,int z){
    return d?direct_motion_inputs(&d->motion,x,y,z):-1;
}

#ifdef MAKER_COOP
#include "direct_coop.inc"
#endif
