/* White-box access only for addressing the guest bus without a test JNI API. */
#include "../direct.c"
#include <assert.h>

enum { GPIO_DATA=0x080000C4, GPIO_DIRECTION=0x080000C6, GPIO_ENABLE=0x080000C8 };
static const int thresholds[]={233,228,222,215,206,191,171,149,124,94,50};

static void tag(const char *path, const char *id) {
    FILE *f=fopen(path,"r+b");
    assert(f);
    assert(fseek(f,0xAC,SEEK_SET)==0 && fwrite(id,1,4,f)==4);
    unsigned sum=0;
    assert(!fseek(f,0xA0,SEEK_SET));
    for(int i=0;i<0x1D;i++){int b=fgetc(f);assert(b!=EOF);sum+=(unsigned)b;}
    assert(fputc((unsigned char)(0u-0x19u-sum),f)!=EOF);
    assert(!fclose(f));
}

static struct Direct *open_cart(const char *path) {
    const char *error=NULL;
    struct Direct *d=direct_open(path,&error);
    assert(d && !error);
    return d;
}

static void reset_sensor(struct mCore *core) {
    core->busWrite16(core,GPIO_ENABLE,1);
    core->busWrite16(core,GPIO_DIRECTION,7);
    core->busWrite16(core,GPIO_DATA,2);
    core->busWrite16(core,GPIO_DATA,0);
}
static unsigned crossings(struct mCore *core,int from) {
    for(unsigned i=from+1;i<=255;i++) {
        core->busWrite16(core,GPIO_DATA,1);
        const int high=core->busRead16(core,GPIO_DATA)&8;
        core->busWrite16(core,GPIO_DATA,0);
        if(high)return i;
    }
    assert(0 && "Light sensor never crossed");
    return 0;
}

int main(void) {
    assert(direct_solar_level(NULL)==-1 && direct_solar_set(NULL,1)==-1);
    tag("solar.gba","U3IE");
    tag("solar2.gba","U32J");
    tag("plain.gba","ZZZZ");
    struct Direct *a=open_cart("solar.gba"),*b=open_cart("solar2.gba"),*c=open_cart("plain.gba");
    assert(direct_solar_level(a)==0 && direct_solar_level(b)==0);
    assert(direct_solar_level(c)==-1 && direct_solar_set(c,10)==-1);
    assert(!c->core->getPeripheral(c->core,mPERIPH_GBA_LUMINANCE));
    assert(direct_solar_set(a,-1)==-1 && direct_solar_set(a,11)==-1);
    assert(direct_solar_level(a)==0);
    for(int level=0;level<=10;level++){
        assert(direct_solar_set(a,level)==level && direct_solar_level(a)==level);
        reset_sensor(a->core);
        assert(crossings(a->core,0)==(unsigned)thresholds[level]);
    }
    /* A menu change must be sampled on the guest's next reset, not retroactively. */
    assert(direct_solar_set(a,9)==9);
    reset_sensor(a->core);
    assert(direct_solar_set(a,0)==0);
    assert(crossings(a->core,0)==(unsigned)thresholds[9]);
    reset_sensor(a->core);
    assert(crossings(a->core,0)==(unsigned)thresholds[0]);
    assert(direct_solar_level(b)==0);
    reset_sensor(b->core);
    assert(crossings(b->core,0)==(unsigned)thresholds[0]);
    assert(direct_solar_set(b,4)==4);
    reset_sensor(b->core);
    assert(crossings(b->core,0)==(unsigned)thresholds[4]);
    direct_close(a); direct_close(b); direct_close(c);
    b=open_cart("solar2.gba");
    assert(direct_solar_level(b)==0);
    reset_sensor(b->core);
    assert(crossings(b->core,0)==(unsigned)thresholds[0]);
    direct_close(b);
    puts("PASS mGBA solar GPIO: 11 exact thresholds, reset latch, exceptions, partial coverage by game, isolation and reopen");
}
