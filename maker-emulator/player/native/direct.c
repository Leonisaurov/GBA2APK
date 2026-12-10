#include "direct.h"
#include <mgba/core/config.h>
#include <mgba/core/core.h>
#include <mgba/core/serialize.h>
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
    char *path;
    unsigned char romSha1[20];
    mColor pixels[DIRECT_PIXELS];
    struct mAVStream pcm_stream;
    bool pcm_enabled;
    unsigned pcm_divisor, pcm_group;
    int32_t pcm_left, pcm_right;
    size_t pcm_frames;
    int16_t pcm[DIRECT_PCM_FRAMES * DIRECT_PCM_CHANNELS];
};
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
void direct_close(struct Direct *d) {
    if(!d)return;
    direct_audio_enable(d,false);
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
    *error=NULL;
    return d;
}
uint32_t direct_frame(struct Direct *d, uint32_t keys, uint32_t *argb) {
    d->core->setKeys(d->core,keys & 1023);
    d->core->runFrame(d->core);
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
    return d->core->frameCounter(d->core);
}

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
                if (mCoreLoadStateNamed(d->core,vf,SAVESTATE_RTC)) result=DIRECT_STATE_OK;
                vf->close(vf);
            }
        }
    }
    free(body);
    return result;
}
