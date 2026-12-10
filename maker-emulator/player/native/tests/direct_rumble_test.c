#include "../direct.c"
#include <assert.h>
static uint32_t image[DIRECT_PIXELS];
static void tag(const char *path,const char *id){
    FILE *f=fopen(path,"r+b");
    assert(f && !fseek(f,0xAC,SEEK_SET) && fwrite(id,1,4,f)==4);
    unsigned sum=0;
    assert(!fseek(f,0xA0,SEEK_SET));
    for(int i=0;i<0x1D;i++){int b=fgetc(f);assert(b!=EOF);sum+=(unsigned)b;}
    assert(fputc((unsigned char)(0u-0x19u-sum),f)!=EOF && !fclose(f));
}
static struct Direct *cart(const char *path){
    const char *error=NULL;
    struct Direct *d=direct_open(path,&error);
    assert(d && !error);
    return d;
}
static void gpio(struct Direct *d,bool on){
    d->core->busWrite16(d->core,0x080000C8,1);
    d->core->busWrite16(d->core,0x080000C6,8);
    d->core->busWrite16(d->core,0x080000C4,on?8:0);
}
static int frame_strength(struct Direct *d){
    direct_frame(d,0,image);
    return direct_rumble_strength(d);
}
int main(void){
    assert(!direct_rumble_supported(NULL) && !direct_rumble_strength(NULL));
    direct_rumble_enable(NULL,true);
    tag("drill.gba","V49E");tag("gyro.gba","RZWJ");tag("plain.gba","ZZZZ");
    struct Direct *a=cart("drill.gba"),*b=cart("gyro.gba"),*c=cart("plain.gba");
    assert(direct_rumble_supported(a) && direct_rumble_supported(b) && !direct_rumble_supported(c));
    direct_rumble_enable(c,true);
    assert(!c->core->getPeripheral(c->core,mPERIPH_RUMBLE));
    assert(frame_strength(c)==0);
    gpio(a,true);
    assert(frame_strength(a)==0); // default off
    direct_rumble_enable(a,true);
    direct_rumble_enable(b,true);
    assert(frame_strength(a)==0 && frame_strength(b)==0); // no stale output
    gpio(a,true);
    (void)frame_strength(a);
    assert(frame_strength(a)==255);
    assert(frame_strength(b)==0);
    gpio(a,false);
    assert(frame_strength(a)==0);
    gpio(b,true);
    (void)frame_strength(b);
    assert(frame_strength(a)==0 && frame_strength(b)==255);
    direct_rumble_enable(b,false);
    assert(!b->core->getPeripheral(b->core,mPERIPH_RUMBLE) && frame_strength(b)==0);
    direct_rumble_enable(b,true);
    assert(frame_strength(b)==0); // release/pause cannot replay the last pulse

    struct mRumble *p=a->core->getPeripheral(a->core,mPERIPH_RUMBLE);
    assert(p && p->reset && p->setRumble && p->integrate);
    p->reset(p,false);p->setRumble(p,true,VIDEO_TOTAL_LENGTH/4);
    p->setRumble(p,false,VIDEO_TOTAL_LENGTH/2);p->integrate(p,VIDEO_TOTAL_LENGTH);
    assert(direct_rumble_strength(a)==128);
    p->reset(p,true);p->setRumble(p,false,UINT32_MAX);p->setRumble(p,true,UINT32_MAX);
    p->integrate(p,VIDEO_TOTAL_LENGTH);assert(direct_rumble_strength(a)==255);
    p->reset(p,false);p->setRumble(p,true,UINT32_MAX);
    p->integrate(p,VIDEO_TOTAL_LENGTH);assert(direct_rumble_strength(a)==0);
    direct_close(a);direct_close(b);direct_close(c);
    puts("PASS mGBA cartridge rumble: real GPIO, duty cycle, unsupported cart, independent owners, cut/reopen, and bounded clock discontinuity");
}
