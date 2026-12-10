#include "../direct_emerald.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

struct Memory { uint8_t ewram[0x40000],iwram[0x8000]; };
struct Fixture { struct Memory mem;unsigned writes,width;uint32_t addr; };
static struct Fixture f;
static struct Memory expected;
static uint8_t *byte(struct Memory *m,uint32_t a){
    if(a>=0x02000000&&a<0x02040000)return &m->ewram[a-0x02000000];
    assert(a>=0x03000000&&a<0x03008000);
    return &m->iwram[a-0x03000000];
}
static void put(struct Memory *m,uint32_t a,uint32_t v,unsigned n){
    for(unsigned i=0;i<n;++i)*byte(m,a+i)=(uint8_t)(v>>(8*i));
}
static uint8_t r8(void *c,uint32_t a){return *byte(&((struct Fixture*)c)->mem,a);}
static uint32_t r32(void *c,uint32_t a){
    uint32_t out=0;for(unsigned i=0;i<4;++i)out|=(uint32_t)r8(c,a+i)<<(8*i);return out;
}
static void write_width(void *c,uint32_t a,uint32_t value,unsigned n){
    struct Fixture *t=c;t->writes++;t->width=n;t->addr=a;put(&t->mem,a,value,n);
}
static void w16(void *c,uint32_t a,uint16_t v){write_width(c,a,v,2);}
static void w32(void *c,uint32_t a,uint32_t v){write_width(c,a,v,4);}
static const struct EmeraldBus bus={&f,r8,r32,w16,w32};
static uint32_t seed(unsigned shift,uint16_t key){
    memset(&f,0,sizeof f);
    const uint32_t s1=0x02025a00+shift,s2=0x02024a54+shift,items=s1+0x560;
    put(&f.mem,0x030022c4,0x08085e5d,4);
    put(&f.mem,0x03005d8c,s1,4);put(&f.mem,0x03005d90,s2,4);
    put(&f.mem,0x03005d94,0x02029808+shift,4);
    put(&f.mem,0x02039dd8,items,4);put(&f.mem,0x02039ddc,30,1);
    put(&f.mem,s2+0xac,0x9f380000|key,4);
    for(unsigned i=0;i<30;++i)put(&f.mem,items+i*4,(uint32_t)key<<16,4);
    put(&f.mem,items,13|((uint32_t)(2^key)<<16),4);
    put(&f.mem,items-1,0x59,1);put(&f.mem,items+120,0x77,1);
    return items;
}
static void unchanged(int status){
    expected=f.mem;
    assert(emerald_item_once(bus,68)==status);assert(!f.writes);
    assert(!memcmp(&f.mem,&expected,sizeof expected));
}
static void exercise_selection(void){
    static const unsigned supported[]={13,14,19,20,21,22,23,24,25,68};
    static const int rejected[]={-1,0,1,12,15,18,26,67,69,377,65549};
    for(unsigned i=0;i<sizeof supported/sizeof supported[0];++i){
        for(unsigned shift=0;shift<=124;shift+=4){
            const unsigned id=supported[i];
            const uint16_t key=(uint16_t)(0xab73u+65u*shift+199u*i);
            uint32_t items=seed(shift,key);
            put(&f.mem,items,26|((uint32_t)(2^key)<<16),4);
            put(&f.mem,items+8,24|((uint32_t)(99^key)<<16),4);
            expected=f.mem;put(&expected,items+4,id|((uint32_t)(1^key)<<16),4);
            assert(emerald_item_once(bus,(int)id)==EMERALD_ITEM_OK&&f.writes==1&&f.width==4&&f.addr==items+4);
            assert(!memcmp(&f.mem,&expected,sizeof expected));

            items=seed(shift,key);
            put(&f.mem,items,26|((uint32_t)(2^key)<<16),4);
            put(&f.mem,items+116,id|((uint32_t)(98^key)<<16),4);
            expected=f.mem;put(&expected,items+118,99^key,2);
            assert(emerald_item_once(bus,(int)id)==EMERALD_ITEM_OK&&f.writes==1&&f.width==2&&f.addr==items+118);
            assert(!memcmp(&f.mem,&expected,sizeof expected));
        }
    }
    for(unsigned i=0;i<sizeof rejected/sizeof rejected[0];++i){
        seed(i*4,0x6178);expected=f.mem;
        assert(emerald_item_once(bus,rejected[i])==EMERALD_ITEM_UNSUPPORTED&&!f.writes);
        assert(!memcmp(&f.mem,&expected,sizeof expected));
    }
}
int main(void){
    exercise_selection();
    uint16_t key=0x9ace;uint32_t items=seed(0,key);
    expected=f.mem;put(&expected,items+4,68|((uint32_t)(1^key)<<16),4);
    assert(emerald_item_once(bus,68)==EMERALD_ITEM_OK&&f.writes==1&&f.width==4&&f.addr==items+4);
    assert(!memcmp(&f.mem,&expected,sizeof expected));

    key=0xf090;items=seed(124,key);
    put(&f.mem,items+44,68|((uint32_t)(8^key)<<16),4);
    expected=f.mem;put(&expected,items+46,(uint16_t)(9^key),2);
    assert(emerald_item_once(bus,68)==EMERALD_ITEM_OK&&f.writes==1&&f.width==2&&f.addr==items+46);
    assert(!memcmp(&f.mem,&expected,sizeof expected));

    items=seed(60,0x1234);
    expected=f.mem;put(&expected,items+2,3^0x1234,2);
    assert(emerald_item_once(bus,13)==EMERALD_ITEM_OK&&f.writes==1&&f.width==2&&f.addr==items+2);
    assert(!memcmp(&f.mem,&expected,sizeof expected));

    items=seed(60,0x1234);expected=f.mem;
    assert(emerald_item_once(bus,1)==EMERALD_ITEM_UNSUPPORTED&&!f.writes);
    assert(!memcmp(&f.mem,&expected,sizeof expected));

    items=seed(4,key);
    for(unsigned i=0;i<30;++i)put(&f.mem,items+i*4,68|((uint32_t)(99^key)<<16),4);
    unchanged(EMERALD_ITEM_FULL);
    seed(4,key);put(&f.mem,0x03005d8c,0x04000000,4);unchanged(EMERALD_ITEM_INVALID_BAG);
    seed(4,key);put(&f.mem,0x03005d90,0x02024a54,4);unchanged(EMERALD_ITEM_INVALID_BAG);
    seed(4,key);put(&f.mem,0x03005d94,0x02029808,4);unchanged(EMERALD_ITEM_INVALID_BAG);
    items=seed(4,key);put(&f.mem,0x02039dd8,items+4,4);unchanged(EMERALD_ITEM_INVALID_BAG);
    seed(4,key);put(&f.mem,0x02039ddc,31,1);unchanged(EMERALD_ITEM_INVALID_BAG);
    items=seed(4,key);put(&f.mem,items+120-2,key^100,2);unchanged(EMERALD_ITEM_INVALID_BAG);
    items=seed(4,key);put(&f.mem,items+116,0xffff,2);unchanged(EMERALD_ITEM_INVALID_BAG);
    seed(4,key);put(&f.mem,0x02024a54+4+0xac,key^0xffff,2);unchanged(EMERALD_ITEM_INVALID_BAG);
    seed(4,key);put(&f.mem,0x030022c4,0,4);unchanged(EMERALD_ITEM_NOT_IN_FIELD);
    seed(4,key);put(&f.mem,0x030026f9,2,1);unchanged(EMERALD_ITEM_NOT_IN_FIELD);
    seed(4,key);put(&f.mem,0x030022b4,1,1);unchanged(EMERALD_ITEM_NOT_IN_FIELD);
    seed(4,key);put(&f.mem,0x03003124,1,1);unchanged(EMERALD_ITEM_NOT_IN_FIELD);
    seed(4,key);put(&f.mem,0x02025a00+4+4,26,1);unchanged(EMERALD_ITEM_NOT_IN_FIELD);
    puts("PASS 640 exact single edits for ten items across all 32 bag relocations; rejections byte-identical");
}
