#include "../direct.c"
#include <assert.h>
static uint32_t pixels[DIRECT_PIXELS];
static const unsigned W=0x0203f000;
static uint32_t readw(struct Direct *d){return d->core->busRead16(d->core,W);}
static void writew(struct Direct *d,unsigned value){d->core->busWrite16(d->core,W,value);}
int main(void) {
    const char *error=NULL;
    struct Direct *d=direct_open("test.gba",&error);
    assert(d && !error);
    direct_frame(d,0,pixels);
    writew(d,0);
    // Same canonical EWRAM subset exercised by the offline MiSTer model:
    // physical changed/inactive lanes must match a masked 32-bit read/modify/write.
    {
        const uint32_t old=0x12345678u;
        const char *const codes[]={"0203F000:A1","0203F001:B2","0203F002:C3","0203F003:D4",
            "0203F000:B2A1","0203F002:D4C3","0203F000:D4C3B2A1"};
        const uint32_t outcomes[]={0x123456a1u,0x1234b278u,0x12c35678u,0xd4345678u,
            0x1234b2a1u,0xd4c35678u,0xd4c3b2a1u};
        for(unsigned i=0;i<7;i++){
            d->core->busWrite32(d->core,W,old);
            d->core->busWrite32(d->core,W-4,0xabcdef01u);
            d->core->busWrite32(d->core,W+4,0x98765432u);
            assert(!direct_cheat_set(d,-1,5,codes[i],false));
            assert(!direct_cheat_set(d,0,5,codes[i],true));
            direct_frame(d,0,pixels);
            assert(d->core->busRead32(d->core,W)==outcomes[i]);
            assert(d->core->busRead32(d->core,W-4)==0xabcdef01u);
            assert(d->core->busRead32(d->core,W+4)==0x98765432u);
            assert(!direct_cheat_set(d,0,5,NULL,false));
        }
        writew(d,0);
    }
    // Catalogue entries: validating/saving must not activate either write.
    d->core->busWrite8(d->core,0x020375d4,11);
    d->core->busWrite16(d->core,0x0203a04e,22);
    assert(!direct_cheat_set(d,3,0,"320375D4 0000",false));
    assert(!direct_cheat_set(d,4,0,"8203A04E 0258",false));
    direct_frame(d,0,pixels);
    assert(d->core->busRead8(d->core,0x020375d4)==11);
    assert(d->core->busRead16(d->core,0x0203a04e)==22);
    assert(!direct_cheat_set(d,3,0,"320375D4 0000",true));
    assert(!direct_cheat_set(d,4,0,"8203A04E 0258",true));
    direct_frame(d,0,pixels);
    assert(d->core->busRead8(d->core,0x020375d4)==0);
    assert(d->core->busRead16(d->core,0x0203a04e)==600);
    assert(!direct_cheat_set(d,3,0,NULL,false));
    assert(!direct_cheat_set(d,4,0,NULL,false));

    // Pinned CodeBreaker KEYINPUT predicate: activation is still separate.
    {
        const char *code="D0000020 0005\n8203F000 BEEF"; // Select + A, active low.
        const unsigned masks[]={0,1,4,5,0,5};
        const unsigned values[]={0,0,0,0xbeef,0,0xbeef};
        assert(!direct_cheat_set(d,-1,0,code,false));
        assert(!direct_cheat_set(d,0,0,code,false));
        writew(d,0);direct_frame(d,5,pixels);assert(readw(d)==0);
        assert(!direct_cheat_set(d,0,0,code,true));
        for(unsigned i=0;i<sizeof masks/sizeof masks[0];++i){
            writew(d,0);direct_frame(d,masks[i],pixels);assert(readw(d)==values[i]);
        }
        assert(!direct_cheat_set(d,0,0,NULL,false));writew(d,0);
        assert(!direct_cheat_set(d,0,0,"74000130 03FA\n8203F000 CAFE",true));
        direct_frame(d,5,pixels);assert(readw(d)==0xcafe);
        writew(d,0);direct_frame(d,7,pixels);assert(readw(d)==0); // Exact key pattern.
        assert(!direct_cheat_set(d,0,0,NULL,false));
        assert(direct_cheat_set(d,-1,0,"74000132 03FA\n8203F000 CAFE",false)==DIRECT_CHEAT_OUTSIDE_RAM);
        assert(direct_cheat_set(d,-1,0,"D0000020 0000\n8203F000 BEEF",false)==DIRECT_CHEAT_OUTSIDE_RAM);
        assert(direct_cheat_set(d,-1,0,"D0000020 0400\n8203F000 BEEF",false)==DIRECT_CHEAT_OUTSIDE_RAM);
        assert(direct_cheat_set(d,-1,0,"D0000020 0005\n84000130 BEEF",false)==DIRECT_CHEAT_OUTSIDE_RAM);
        assert(direct_cheat_set(d,-1,0,"D0000020 0005",false)==DIRECT_CHEAT_CONDITIONAL);
        assert(direct_cheat_set(d,-1,0,"D0000021 0005\n8203F000 BEEF",false)==DIRECT_CHEAT_SYNTAX);
        assert(direct_cheat_set(d,-1,0,"100005E6 0007\n8203F000 BEEF",false)==DIRECT_CHEAT_PATCH);
        assert(direct_cheat_set(d,-1,0,"4203F000 1234\n00010001 0002",false)==DIRECT_CHEAT_OPERATION);
    }

    // Network preview validates only, preserving all stored groups and guest RAM.
    assert(!direct_cheat_set(d,0,5,"0203F000:CAFE",true));
    assert(!direct_cheat_set(d,-1,5,"0203F000:BEEF",false));
    assert(direct_cheat_set(d,-1,5,"04000000:ABCD",false)==DIRECT_CHEAT_OUTSIDE_RAM);
    assert(direct_cheat_set(d,-1,5,"0203F000:BEEF",true)==-1);
    assert(direct_cheat_set(d,-1,5,NULL,false)==-1);
    assert(readw(d)==0);
    direct_frame(d,0,pixels);
    assert(readw(d)==0xcafe);
    assert(!direct_cheat_set(d,0,5,NULL,false));
    writew(d,0);
    assert(!direct_cheat_set(d,0,5,"0203F000:CAFE",false));
    direct_frame(d,0,pixels);assert(readw(d)==0);
    assert(!direct_cheat_set(d,0,5,"0203F000:CAFE",true));
    direct_frame(d,0,pixels);assert(readw(d)==0xcafe);
    assert(direct_cheat_set(d,0,0,"8203F000 1234\nINVALID",true)<0);
    writew(d,0);
    direct_frame(d,0,pixels);assert(readw(d)==0xcafe);
    assert(!direct_cheat_set(d,0,0,"8203F000 1234",true));
    direct_frame(d,0,pixels);assert(readw(d)==0x1234);
    assert(!direct_cheat_set(d,0,1,"945BBDFF CD403219",true));
    direct_frame(d,0,pixels);assert(readw(d)==0xabcd);
    assert(!direct_cheat_set(d,0,2,"1203F000 00001122",true));
    direct_frame(d,0,pixels);assert(readw(d)==0x1122);
    assert(!direct_cheat_set(d,0,3,"2464041A 3BD330A1",true));
    direct_frame(d,0,pixels);assert(readw(d)==0xcdef);
    assert(!direct_cheat_set(d,0,4,"0223F000 00003344",true));
    direct_frame(d,0,pixels);assert(readw(d)==0x3344);
    assert(!direct_cheat_set(d,0,0,"8203F000 1234",false));
    writew(d,0);
    direct_frame(d,0,pixels);assert(readw(d)==0);
    assert(direct_cheat_set(d,1,5,"08000000:00",true)<0);
    assert(direct_cheat_set(d,1,5,"0203FFFF:1234",true)<0);
    assert(direct_cheat_set(d,1,5,"04000000:01",true)<0);
    assert(direct_cheat_set(d,1,0,"4203F000 1234",true)<0);
    assert(direct_cheat_set(d,1,0,"12000000 0000\n8203F000 1234",true)<0);
    assert(!direct_cheat_set(d,1,5,"0203F000:04",true));
    direct_frame(d,0,pixels);assert(readw(d)==4);
    direct_cheat_lock(d,true);
    assert(direct_cheat_set(d,1,5,"0203F000:FE",true)==-2);
    writew(d,0);
    direct_frame(d,0,pixels);assert(readw(d)==0);
    direct_cheat_lock(d,false);
    direct_frame(d,0,pixels);assert(readw(d)==0);
    assert(!direct_cheat_set(d,1,5,"0203F000:FE",true));
    direct_frame(d,0,pixels);assert(readw(d)==0xfe);
    direct_close(d);
    d=direct_open("test.gba",&error);assert(d);
    direct_frame(d,0,pixels);assert(readw(d)==0);
    direct_close(d);
    puts("PASS mGBA cheat application/removal/lock, transactional rejection and default off");
}
