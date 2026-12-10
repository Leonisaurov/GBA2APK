#include "../direct.c"
#include <assert.h>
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

static void tilt_read(struct mCore *c,int x,int y) {
    c->busWrite8(c,0x0E008000,0x55);
    c->busWrite8(c,0x0E008100,0xAA);
    int xlo=c->busRead8(c,0x0E008200), xhi=c->busRead8(c,0x0E008300);
    int ylo=c->busRead8(c,0x0E008400), yhi=c->busRead8(c,0x0E008500);
    assert((xhi&0x80)==0x80 && ((xhi&15)*256+xlo)==x && ((yhi&15)*256+ylo)==y);
}
static void gyro_read(struct mCore *c,unsigned expected) {
    c->busWrite16(c,0x080000C8,1);
    c->busWrite16(c,0x080000C6,3);
    c->busWrite16(c,0x080000C4,1);
    unsigned sample=(c->busRead16(c,0x080000C4)&4)!=0;
    for(int i=1;i<16;i++){
        c->busWrite16(c,0x080000C4,2);
        c->busWrite16(c,0x080000C4,0);
        sample=(sample<<1)|((c->busRead16(c,0x080000C4)&4)!=0);
    }
    assert(expected==sample);
}
int main(void) {
    tag("tilt.gba","KYGE");
    tag("gyro.gba","RZWE");
    tag("gyro2.gba","RZWP");
    tag("plain.gba","ZZZZ");
    struct Direct *t=open_cart("tilt.gba"),*g=open_cart("gyro.gba"),*h=open_cart("gyro2.gba"),*p=open_cart("plain.gba");
    assert(direct_motion_kind(t)==DIRECT_MOTION_TILT);
    assert(direct_motion_kind(g)==DIRECT_MOTION_GYRO&&direct_motion_kind(h)==DIRECT_MOTION_GYRO);
    assert(direct_motion_kind(p)==0&&direct_motion_kind(NULL)==0);
    assert(!p->core->getPeripheral(p->core,mPERIPH_ROTATION));
    assert(direct_motion_submit(p,0,0,0)==-1&&direct_motion_submit(NULL,0,0,0)==-1);
    tilt_read(t->core,928,928);
    gyro_read(g->core,1792);
    for (int i=-384;i<=384;i+=32){
        assert(direct_motion_submit(t,i,-i,9)==DIRECT_MOTION_TILT);
        tilt_read(t->core,928-i,928+i);
        assert(direct_motion_submit(g,-7,3,i)==DIRECT_MOTION_GYRO);
        gyro_read(g->core,1792+i);
        gyro_read(h->core,1792);
    }
    assert(direct_motion_submit(g,0,0,385)==-1);
    gyro_read(g->core,2176);
    assert(direct_motion_submit(t,385,0,0)==-1);
    tilt_read(t->core,544,1312);
    assert(direct_motion_submit(g,0,0,0)==DIRECT_MOTION_GYRO);
    gyro_read(g->core,1792);
    direct_close(t);direct_close(g);direct_close(h);direct_close(p);
    h=open_cart("gyro2.gba");gyro_read(h->core,1792);direct_close(h);
    puts("PASS GBA guest-bus tilt, gyro serial GPIO, bounds, unsupported ROM, independent sessions and reopen");
}
