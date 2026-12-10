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
    assert(direct_emerald_item(d,68)==EMERALD_ITEM_UNSUPPORTED);
    direct_frame(d,0,pixels);
    writew(d,0);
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

    // Network preview validates only, preserving all stored groups and guest RAM.
    assert(!direct_cheat_set(d,0,5,"0203F000:CAFE",true));
    assert(!direct_cheat_set(d,-1,5,"0203F000:BEEF",false));
    assert(direct_cheat_set(d,-1,5,"04000000:ABCD",false)==-1);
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
