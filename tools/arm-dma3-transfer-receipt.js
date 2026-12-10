"use strict";

// Authenticate one ARM DMA3 programming sequence, not CFG completeness,
// asynchronous state, source ownership, or executable permission. The caller
// must establish entry at start and absence of intervening async MMIO effects.
const ROM=0x08000000,MMIO=0x04000000,SAD=MMIO+0xd4,DAD=SAD+4,CNT=SAD+8;
const int=Number.isSafeInteger,overlap=(a,n,b,m)=>a<b+m&&b<a+n;
function extract(rom,start,owner){
    const fail=reason=>({status:"indeterminate",reason,admission:false});
    if(!Buffer.isBuffer(rom)||!int(start)||(start&3))return fail("input");
    const end=ROM+Math.min(rom.length,0x02000000);
    const fit=(p,n)=>int(p)&&int(n)&&n>0&&p>=ROM+0xc0&&p<=end-n;
    const extent=36;
    if(!fit(start,extent))return fail("producer-range");
    const word=p=>rom.readUInt32LE(p-ROM),known=new Map(),pools=[];
    for(let i=0;i<4;i++){
        const pc=start+4*i,op=word(pc),reg=op>>>12&15;
        if(((op&0xff7f0000)>>>0)!==0xe51f0000||reg>=13||known.has(reg))return fail("argument-producer");
        const pool=pc+8+((op&0x00800000)?1:-1)*(op&4095);
        if(!fit(pool,4)||(pool&3)||overlap(pool,4,start,extent)||pools.includes(pool))return fail("argument-pool");
        pools.push(pool);known.set(reg,word(pool));
    }
    const mov=word(start+16),zero=mov>>>12&15;
    if(((mov&0xffff0fff)>>>0)!==0xe3a00000||zero>=13||known.has(zero))return fail("disable-producer");
    known.set(zero,0);
    const writes=[];
    for(let i=0;i<4;i++){
        const op=word(start+20+4*i),rn=op>>>16&15,rd=op>>>12&15;
        // AL STR Rd,[Rn,±#imm12], word, pre-indexed with no writeback.
        if(((op&0xff700000)>>>0)!==0xe5000000||!known.has(rn)||!known.has(rd))return fail("mmio-store");
        const base=known.get(rn);
        if(base<MMIO||base>=MMIO+0x400)return fail("mmio-address");
        writes.push({address:base+((op&0x00800000)?1:-1)*(op&4095),value:known.get(rd),rd});
    }
    if(writes[0].address!==CNT||writes[0].rd!==zero||writes[3].address!==CNT||
       !((writes[1].address===SAD&&writes[2].address===DAD)||(writes[1].address===DAD&&writes[2].address===SAD)))
        return fail("mmio-order");
    const source=writes.find(w=>w.address===SAD).value,destination=writes.find(w=>w.address===DAD).value;
    const control=writes[3].value,mode=control>>>16,count=control&0xffff,unit=mode===0x8400?4:2,bytes=count*unit;
    // Deliberately excludes timed, repeat, IRQ, address-mode and Game Pak DRQ
    // bits as well as the hardware's special zero-count interpretation.
    if(mode!==0x8000&&mode!==0x8400)return fail("copy-control");
    if(bytes<4||bytes>256||(bytes&3)||((source|destination)&3)||!fit(source,bytes))return fail("transfer-range");
    if(destination<0x02000000||destination>=0x04000000)return fail("destination-wram");
    const iwram=destination>=0x03000000,lane=destination&(iwram?0x7fff:0x3ffff);
    if(lane+bytes>(iwram?0x7ffc:0x40000))return fail("destination-boundary");
    if(owner?.provenance!=="attested-immutable-rom-owner"||typeof owner.id!=="string"||
       !owner.id||owner.id.length>64||!fit(owner.source,owner.bytes)||
       source<owner.source||source+bytes>owner.source+owner.bytes||
       overlap(owner.source,owner.bytes,start,extent)||pools.some(p=>overlap(owner.source,owner.bytes,p,4)))
        return fail("source-owner");
    return {status:"extracted-arm-dma3-copy",admission:false,start,end:start+extent,unit,pools,
        effect:{site:start+32,kind:"copy",source,destination,bytes,owner:owner.id,provenance:"attested-rom-to-wram-transfer"}};
}
module.exports={extract};
