"use strict";

// Observe one exact local ordered store -> load -> guarded BX corridor, in
// a CFG which has independently reached the first literal load. This does
// not nominate arbitrary ROM roots or assert that RAM cannot be modified
// asynchronously. It only produces a candidate structural transfer.
const BASE=0x08000000,HEADER=0xc0;
const overlaps=(a,n,b,m)=>a<b+m&&b<a+n;
const signed=(v,n)=>v<<(32-n)>>(32-n);

function observe(rom,start,decoded){
    const end=BASE+Math.min(rom.length,0x02000000);
    const fits=(p,n)=>Number.isSafeInteger(p)&&!(p&1)&&p>=BASE+HEADER&&p+n<=end;
    const h=p=>rom.readUInt16LE(p-BASE);
    const sequence=(p,n)=>fits(p,2*n)&&Array.from({length:n},(_,i)=>decoded(p+i*2)).every(Boolean);
    const literal=p=>{
        const op=h(p);
        if((op&0xf800)!==0x4800)return null;
        const pool=((p+4)&~3)+4*(op&255);
        return fits(pool,4)?{reg:op>>>8&7,pool,value:rom.readUInt32LE(pool-BASE)}:null;
    };
    if(!sequence(start,4))return null;
    const a=literal(start),b=literal(start+2),
        publish=start+4,store=h(publish),branch=h(start+6);
    if(!a||!b||a.reg===b.reg||(store&0xf800)!==0x6000||(branch&0xf800)!==0xe000)return null;
    const rn=store>>>3&7,rd=store&7,disp=(store>>>6&31)*4,
        ptr=a.reg===rn&&b.reg===rd?a:b.reg===rn&&a.reg===rd?b:null;
    if(!ptr)return null;
    const callback=ptr===a?b:a,slot=ptr.value+disp;
    if((ptr.value&3)||!((slot>=0x02000000&&slot+4<=0x02040000)||
                        (slot>=0x03000000&&slot+4<=0x03007ff8)))return null;
    const consumer=start+10+2*signed(branch&2047,11),key=callback.value,target=key&~1;
    if(!sequence(consumer,5)||!(key&1)||!fits(target,2))return null;
    const readPtr=literal(consumer),load=h(consumer+2),cmp=h(consumer+4),
        guard=h(consumer+6),transfer=consumer+8,reg=load&7;
    if(!readPtr||(readPtr.value&3)||(load&0xf800)!==0x6800||
        readPtr.reg!==(load>>>3&7)||readPtr.value+4*(load>>>6&31)!==slot||
        cmp!==(0x2800|reg<<8)||(guard&0xff00)!==0xd000||
        h(transfer)!==(0x4700|reg<<3))return null;
    const skip=consumer+10+2*signed(guard&255,8);
    if(!fits(skip,2)||skip===transfer)return null;
    if((h(target)&0xf800)===0xf800||
        (h(target)&0xf800)===0xf000&&(!fits(target,4)||(h(target+2)&0xf800)!==0xf800))return null;
    const spans=[[start,8],[consumer,10],[target,2],[a.pool,4],[b.pool,4],[readPtr.pool,4]];
    for(let i=0;i<spans.length;i++)for(let j=i+1;j<spans.length;j++){
        const [x,n]=spans[i],[y,m]=spans[j];
        // Both base loads may use the same immutable word. The pointer
        // to code itself never aliases code or either RAM-base literal.
        if(x===y&&(i===3&&j===5&&ptr===a||i===4&&j===5&&ptr===b))continue;
        if(overlaps(x,n,y,m))return null;
    }
    return {start:start|1,publish:publish|1,read:(consumer+2)|1,from:transfer|1,
        key,slot,kind:"ordered-thumb-slot-publication",admission:false};
}
exports.observe=observe;
