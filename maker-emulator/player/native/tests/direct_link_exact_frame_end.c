#include <mgba/core/core.h>
#include <mgba/gba/core.h>
#include <mgba/internal/gba/gba.h>
#include "direct_link.h"
#include <assert.h>
#include <stdio.h>
static mColor pixels[240*160];
int main(int argc,char **argv){
    assert(argc==2);
    struct mCore *c=GBACoreCreate(); assert(c&&c->init(c));
    mCoreInitConfig(c,NULL); assert(mCoreLoadFile(c,argv[1]));
    c->setVideoBuffer(c,pixels,240); c->reset(c);
    struct GBA *g=c->board;
    struct DirectLink *d=direct_link_create(c); assert(d);
    uint64_t generation=0;
    bool linked=false;
    unsigned losses=0, actual=0, normal=0, endOnly=0;
    for(unsigned i=0;i<2000000&&actual<4;++i){
        bool preMulti=direct_link_is_multi(d);
        if(preMulti&&!linked){
            assert(direct_link_attach(d,++generation,0));
            assert(direct_link_peer_multi(d,generation,true));
            linked=true;
        }
        unsigned pre=c->frameCounter(c), op=((struct ARMCore*)c->cpu)->prefetch[0];
        enum DirectLinkSlice r=direct_link_slice(d,0,1);
        if(r==DIRECT_LINK_LOCAL){assert(!linked); c->step(c);}
        unsigned post=c->frameCounter(c);
        bool postMulti=direct_link_is_multi(d);
        assert(post==pre||post==pre+1);
        if(r==DIRECT_LINK_END || r==DIRECT_LINK_FRAME_END){
            assert(preMulti&&!postMulti&&linked&&g->sio.driver==NULL);
            linked=false;
            if(post==pre){ assert(r==DIRECT_LINK_END); ++endOnly; }
            else assert(r==DIRECT_LINK_FRAME_END);
            // Reading the detached result next cannot emit a second terminal
            // notice or step the guest; only the owner may start solo.
            int cycles=((struct ARMCore*)c->cpu)->cycles;
            assert(direct_link_slice(d,0,1)==DIRECT_LINK_LOCAL);
            assert(c->frameCounter(c)==post && ((struct ARMCore*)c->cpu)->cycles==cycles);
        }
        if(r==DIRECT_LINK_FRAME){assert(post==pre+1); if(postMulti)++normal;}
        if(preMulti&&!postMulti&&post==pre+1){
            ++actual; losses+=r!=DIRECT_LINK_FRAME_END;
            assert(op==0xe1c010bc);
            printf("COLLISION step=%u frame=%u->%u enum=%d vcount=%u normal=%u end_only=%u\n",i,pre,post,r,g->video.vcount,normal,endOnly);
        }
    }
    printf("RESULT actual=%u missing_frame_result=%u legal_end_only=%u normal_link_frames=%u\n",actual,losses,endOnly,normal);
    direct_link_destroy(d);
    c->unloadROM(c);mCoreConfigDeinit(&c->config);c->deinit(c);
    return !(actual == 4 && endOnly && normal && losses == 0);
}
