#ifndef MAKER_DIRECT_EMERALD_H
#define MAKER_DIRECT_EMERALD_H
#include <stdbool.h>
#include <stdint.h>

enum EmeraldItemResult { EMERALD_ITEM_OK=0,EMERALD_ITEM_UNSUPPORTED=1,EMERALD_ITEM_NOT_IN_FIELD=2,EMERALD_ITEM_INVALID_BAG=3,EMERALD_ITEM_FULL=4,EMERALD_ITEM_LOCKED=5 };
struct EmeraldBus {
    void *ctx;
    uint8_t (*read8)(void*,uint32_t);
    uint32_t (*read32)(void*,uint32_t);
    void (*write16)(void*,uint32_t,uint16_t);
    void (*write32)(void*,uint32_t,uint32_t);
};

/* Retail BPEE rev 0 only. Facts from pret/pokeemerald's symbols branch and
 * global.h, load_save.c, item.c and main.h; no ROM code is copied or patched. */
static inline int emerald_item_once(struct EmeraldBus b,int requested){
    enum {
        MAIN_CALLBACK=0x030022c4,CB2_OVERWORLD=0x08085e5d,MAIN_FLAGS=0x030026f9,
        GUEST_LINK_ACTIVE=0x030022b4,GUEST_PEERS=0x03003124,
        SAVE1_PTR=0x03005d8c,SAVE2_PTR=0x03005d90,STORAGE_PTR=0x03005d94,
        SAVE1_BASE=0x02025a00,SAVE2_BASE=0x02024a54,STORAGE_BASE=0x02029808,
        POCKETS=0x02039dd8,ITEM_POCKET_OFFSET=0x560,KEY_OFFSET=0xac,
        RELOC_MAX=124,ITEM_CAPACITY=30,STACK_MAX=99
    };
    /* Exact retail IDs from pret/pokeemerald include/constants/items.h;
     * each is POCKET_ITEMS in src/data/items.h. No balls, berries or key items. */
    switch(requested){
        case 13: /* Potion */
        case 14: /* Antidote */
        case 19: /* Full Restore */
        case 20: /* Max Potion */
        case 21: /* Hyper Potion */
        case 22: /* Super Potion */
        case 23: /* Full Heal */
        case 24: /* Revive */
        case 25: /* Max Revive */
        case 68: /* Rare Candy */
            break;
        default: return EMERALD_ITEM_UNSUPPORTED;
    }
    if(b.read32(b.ctx,MAIN_CALLBACK)!=CB2_OVERWORLD || (b.read8(b.ctx,MAIN_FLAGS)&2) ||
       b.read8(b.ctx,GUEST_LINK_ACTIVE) || b.read8(b.ctx,GUEST_PEERS))
        return EMERALD_ITEM_NOT_IN_FIELD;

    uint32_t s1=b.read32(b.ctx,SAVE1_PTR),s2=b.read32(b.ctx,SAVE2_PTR),storage=b.read32(b.ctx,STORAGE_PTR);
    if(s1<SAVE1_BASE||s1>SAVE1_BASE+RELOC_MAX || ((s1-SAVE1_BASE)&3))
        return EMERALD_ITEM_INVALID_BAG;
    const uint32_t shift=s1-SAVE1_BASE;
    if(s2!=SAVE2_BASE+shift || storage!=STORAGE_BASE+shift)
        return EMERALD_ITEM_INVALID_BAG;
    // Limit to the towns/routes map group; no menus, scripted interiors, or Pyramid maps.
    if(b.read8(b.ctx,s1+4)!=0)return EMERALD_ITEM_NOT_IN_FIELD;
    const uint32_t items=s1+ITEM_POCKET_OFFSET;
    if(b.read32(b.ctx,POCKETS)!=items || b.read8(b.ctx,POCKETS+4)!=ITEM_CAPACITY)
        return EMERALD_ITEM_INVALID_BAG;
    const uint16_t key=(uint16_t)b.read32(b.ctx,s2+KEY_OFFSET);
    uint32_t empty=0,stack=0;
    uint16_t stack_new=0;
    // Validate every slot before the one write; don't change spare bytes or other items.
    for(unsigned i=0;i<ITEM_CAPACITY;++i){
        const uint32_t address=items+4*i,raw=b.read32(b.ctx,address);
        const uint16_t item=(uint16_t)raw,quantity=(uint16_t)((raw>>16)^key);
        if(item>=377||(item==0?quantity!=0:quantity==0||quantity>STACK_MAX))
            return EMERALD_ITEM_INVALID_BAG;
        if(!item&&!empty)empty=address;
        if(item==requested&&quantity<STACK_MAX&&!stack){
            stack=address;stack_new=(uint16_t)(quantity+1);
        }
    }
    if(stack){b.write16(b.ctx,stack+2,(uint16_t)(stack_new^key));return EMERALD_ITEM_OK;}
    if(empty){b.write32(b.ctx,empty,(uint32_t)requested|((uint32_t)(1^key)<<16));return EMERALD_ITEM_OK;}
    return EMERALD_ITEM_FULL;
}
#endif
