"use strict";
// Static evidence only: this does not establish that a dynamic consumer
// holds this particular node, nor that the allocator guarantees uniqueness.
const BASE=0x08000000;
function prove(rom,start){
    const fits=(p,n)=>Number.isInteger(p)&&p>=0xc0&&!(p&1)&&p+n<=rom.length;
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const eq=(p,...ops)=>fits(p,ops.length*2)&&ops.every((v,i)=>v===h(p+2*i));
    const bl=p=>fits(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800
        ?p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    // Allocate widget; publish an aligned address point before allocating
    // the node. The intervening allocator must preserve r5 by its ABI wrapper.
    if(!eq(start-12,0xb5f8,0x2600,0x0004,0x6086,0x6040,0x6000,0x2008)||!fits(start+6,6)||(h(start+6)&0xff00)!==0x4f00||
        !eq(start+8,0x003b)||(h(start+10)&0xff00)!==0x3300||
        !eq(start+12,0x6046,0x6003,0x0005,0x200c)||
        !eq(start+24,0x0021,0x6085)||!eq(start+32,0x68a3,0x3301,0x60a3))return null;
    const alloc=bl(start+2);
    if(alloc!==bl(start+20)||!eq(alloc,0xb510,0x1e04,0xd100,0x3401,0x0020)||
        !fits(bl(alloc+10),2)||!eq(alloc+14,0x2800,0xd002,0xbc10,0xbc02,0x4708)||
        !eq(bl(start+28),0x684b,0x6001,0x6043,0x6018,0x6048,0x4770))return null;
    const literal=((start+10)&~3)+4*(h(start+6)&255);
    if(!fits(literal,4)||literal<=start+36)return null;
    const base=w(literal)+(h(start+10)&255),off=base-BASE;
    if(!fits(off-8,44)||(off&3)||w(off-8)!==0)return null;
    const type=w(off-4)-BASE;
    if(!fits(type,12)||(type&3)||!fits(w(type+4)-BASE,2))return null;
    const methods=Array.from({length:9},(_,i)=>w(off+4*i));
    if(methods.some(p=>!(p&1)||!fits(p-BASE-1,4)||p-BASE-1>=off-8&&p-BASE-1<off+36)||
        !eq(methods[6]-BASE-1,0x2001,0x4770))return null;
    return {addressPoint:base,slot24:methods[6],nodePayloadOffset:8};
}
module.exports={prove};
