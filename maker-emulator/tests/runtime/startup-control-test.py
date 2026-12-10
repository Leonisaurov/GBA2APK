#!/usr/bin/env python3
"""Unit contract for the real Android startup control flow; no SDL or Android runtime claim."""
from pathlib import Path
import sys, subprocess, tempfile
src=Path(sys.argv[1]).read_text()
entry=src.index('int mSDLRun(struct mSDLRenderer* renderer, struct mArguments* args) {')
body=src[entry:]
assert body.rstrip().endswith('}')
stub=r'''
#include <assert.h>
#include <stdbool.h>
#include <stdio.h>
#include <string.h>
struct opts { int audioBuffers; bool suspendScreensaver; };
struct core { struct opts opts; void (*unloadROM)(struct core*); };
struct sync { bool audioWait; };
struct impl { struct sync sync; };
struct mCoreThread { struct core* core; const char* userData; struct impl* impl; struct { void* logger; } logger; };
struct mArguments { const char* fname; };
struct audio { int samples, sampleRate; };
struct mSDLRenderer {
    struct core* core;
    struct audio audio;
    int events;
    void (*runloop)(struct mSDLRenderer*, void*);
};
static struct { int d; } _logger;
static bool _renderFailed,_audioReady,prepareOK,threadOK,audioOK,active,locked,crashed,drawFails;
static int unloads,joins,renders,audioPaused,ends;
static struct impl state;
#define both(a,b) ((void)(a),(void)(b))
#define _reportPlayerStartup(a,b) both(a,b)
#define __android_log_print(a,b,c) both(b,c)
#define mCoreAutoloadSave(a) ((void)(a))
#define mArgumentsApplyFileLoads(a,b) both(a,b)
#define mSDLSetScreensaverSuspendable(a,b) both(a,b)
#define mSDLSuspendScreensaver(a) ((void)(a))
#define mSDLResumeScreensaver(a) ((void)(a))
static bool mCoreLoadFile(struct core* c,const char* p){both(c,p);return prepareOK;}
static bool mCoreThreadStart(struct mCoreThread* t){if(!threadOK)return false;t->impl=&state;active=true;state.sync.audioWait=true;return true;}
static bool mSDLInitAudio(struct audio* a,struct mCoreThread* t){both(a,t);return audioOK;}
static void mCoreSyncLockAudio(struct sync* s){assert(s==&state.sync&&!locked);locked=true;}
static void mCoreSyncConsumeAudio(struct sync* s){assert(s==&state.sync&&locked&&!s->audioWait);locked=false;}
static void mSDLPauseAudio(struct audio* a){(void)a;assert(audioOK);audioPaused++;}
static bool mCoreThreadHasCrashed(struct mCoreThread* t){(void)t;return crashed;}
static bool mCoreThreadIsActive(struct mCoreThread* t){(void)t;return active;}
static void mCoreThreadEnd(struct mCoreThread* t){(void)t;active=false;ends++;}
static void mCoreThreadJoin(struct mCoreThread* t){(void)t;assert(!active&&!locked);joins++;}
static void unload(struct core* c){(void)c;unloads++;}
static void runloop(struct mSDLRenderer* r,void* t){both(r,t);renders++;assert(active&&!locked);assert(state.sync.audioWait==audioOK);if(drawFails){_renderFailed=true;}}
'''
main=r'''
int main(void){
    struct core c={.unloadROM=unload};
    struct mSDLRenderer r={.core=&c,.runloop=runloop};
    struct mArguments a={"fixture.gba"};
    for(int i=0;i<6;i++){
        active=locked=crashed=drawFails=false;
        unloads=joins=renders=audioPaused=ends=0;
        prepareOK=i!=4;threadOK=i!=3;audioOK=i==0||i==2;
        if(i==2)crashed=true;
        if(i==5)drawFails=true;
        int result=mSDLRun(&r,&a);
        assert(result==(i>=2));
        if(i<3||i==5){
            assert(renders==1&&joins==1&&ends==1&&unloads==1);
            assert(audioPaused==(audioOK?1:0));
        }else{
            assert(renders==0&&joins==0&&ends==0&&audioPaused==0);
            assert(unloads==(prepareOK?1:0));
        }
    }
    puts("PASS: six native startup flow contracts; audio failure still renders and join only after end");
}
'''
with tempfile.TemporaryDirectory(prefix='maker-startup-contract-') as d:
    p=Path(d)/'probe.c'
    binary=Path(d)/'probe'
    p.write_text(stub+body+main)
    subprocess.run(['cc','-std=c11','-Wall','-Wextra','-Werror',str(p),'-o',str(binary)],check=True)
    subprocess.run([str(binary)],check=True)
