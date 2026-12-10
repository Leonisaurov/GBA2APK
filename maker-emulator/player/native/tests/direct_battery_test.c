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
    const char *why=NULL;
    struct Direct *d=direct_open(path,&why);
    assert(d&&!why);
    return d;
}
static void check_file(const char *path,const uint8_t *want,size_t n){
    FILE *f=fopen(path,"rb");
    assert(f);
    for(size_t i=0;i<n;i++)assert(fgetc(f)==want[i]);
    assert(fgetc(f)==EOF && !fclose(f));
}
static void file_size(const char *path,size_t n){
    struct stat st;
    assert(!stat(path,&st) && st.st_size==(off_t)n);
}
static void flash_cmd(struct mCore *c,unsigned val){
    c->busWrite8(c,0x0E005555,0xAA);
    c->busWrite8(c,0x0E002AAA,0x55);
    c->busWrite8(c,0x0E005555,val);
}
int main(void){
    uint8_t *bytes=NULL;
    size_t n=0;
    assert(direct_battery_snapshot(NULL,&bytes,&n)==DIRECT_BATTERY_ERROR && !bytes && !n);
    tag("sram.gba","V49E");
    tag("flashrtc.gba","BPEE");
    struct Direct *s=cart("sram.gba");
    assert(direct_battery_snapshot(s,&bytes,&n)==DIRECT_BATTERY_EMPTY);
    s->core->busWrite8(s->core,0x0E000175,0x39);
    s->core->busWrite8(s->core,0x0E000196,0x8C);
    assert(direct_battery_snapshot(s,&bytes,&n)==DIRECT_BATTERY_OK && n==32768);
    assert(bytes[0x175]==0x39 && bytes[0x196]==0x8c && bytes[0]==0xff);
    s->core->busWrite8(s->core,0x0E000175,0xAB);
    assert(bytes[0x175]==0x39); // private snapshot cannot alias a later guest write
    free(bytes); bytes=NULL;
    assert(direct_battery_snapshot(s,&bytes,&n)==DIRECT_BATTERY_OK && bytes[0x175]==0xAB);
    check_file("sram.sav",bytes,n);
    direct_close(s); free(bytes);bytes=NULL;

    struct Direct *a=cart("flashrtc.gba");
    struct mCore *c=a->core;
    struct GBA *gba=c->board;
    assert(direct_battery_snapshot(a,&bytes,&n)==DIRECT_BATTERY_EMPTY && !bytes && !n);
    file_size("flashrtc.sav",131072);
    flash_cmd(c,0xA0);
    assert(direct_battery_snapshot(a,&bytes,&n)==DIRECT_BATTERY_BUSY && !bytes && !n);
    c->busWrite8(c,0x0E000123,0x71);
    assert(direct_battery_snapshot(a,&bytes,&n)==DIRECT_BATTERY_BUSY && !bytes && !n);
    direct_frame(a,0,image);
    flash_cmd(c,0xB0);
    c->busWrite8(c,0x0E000000,1);
    flash_cmd(c,0xA0);
    c->busWrite8(c,0x0E000123,0xA2);
    direct_frame(a,0,image);
    const uint8_t time[7]={0x26,0x12,0x9,0x3,0x21,0x14,0x31};
    memcpy(gba->memory.hw.rtc.time,time,7);
    gba->memory.hw.rtc.control=0x40;
    gba->memory.hw.rtc.lastLatch=0x12345678;
    int dirty=gba->memory.savedata.dirty;
    assert(direct_battery_snapshot(a,&bytes,&n)==DIRECT_BATTERY_OK && n==131088);
    assert(bytes[0x123]==0x71 && bytes[0x10123]==0xA2);
    assert(!memcmp(bytes+131072,time,7) && bytes[131079]==0x40);
    assert(bytes[131080]==0x78 && bytes[131083]==0x12 && bytes[131087]==0);
    assert(gba->memory.savedata.dirty==dirty); // exporter does not flush/mutate source
    file_size("flashrtc.sav",131072);
    /* Use mGBA's real persistent writer after the read-only snapshot as a format oracle. */
    GBASavedataRTCWrite(&gba->memory.savedata);
    check_file("flashrtc.sav",bytes,n);
    direct_close(a);free(bytes);
    puts("PASS native battery backup: current SRAM + two Flash banks, real mGBA RTC file parity, blank and busy refusal, no live-save side effects");
}
