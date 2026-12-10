"use strict";

// Extract one unconditional ARM BIOS CpuSet copy from a caller-attested
// single-entry block. This authenticates the transfer, not the owning data,
// CFG, BIOS implementation or executable use of the destination.
const ROM=0x08000000,MAX_BYTES=256;
const int=Number.isSafeInteger;
const overlap=(a,n,b,m)=>a<b+m&&b<a+n;
function extract(rom,start,owner){
    const fail=reason=>({status:"indeterminate",reason,admission:false});
    if(!Buffer.isBuffer(rom)||!int(start)||(start&3))return fail("input");
    const end=ROM+Math.min(rom.length,0x02000000);
    const fit=(p,n)=>int(p)&&int(n)&&n>0&&p>=ROM+0xc0&&p<=end-n;
    if(!fit(start,16))return fail("producer-range");
    const word=p=>rom.readUInt32LE(p-ROM);
    const args=[],pools=[];
    for(let i=0;i<3;i++){
        const pc=start+4*i,op=word(pc),reg=op>>>12&15;
        // AL LDR Rd,[PC,±#imm12], pre-indexed word, no writeback.
        if(((op&0xff7f0000)>>>0)!==0xe51f0000||reg>2||args[reg]!==undefined)return fail("argument-producer");
        const p=pc+8+((op&0x00800000)?1:-1)*(op&4095);
        if(!fit(p,4)||(p&3)||overlap(p,4,start,16)||pools.includes(p))return fail("argument-pool");
        pools.push(p);args[reg]=word(p);
    }
    const site=start+12;
    if(word(site)!==0xef0b0000)return fail("not-arm-cpuset");
    const [source,destination,control]=args;
    // Bits 0..20: count, bit 26: width; reject the fixed-source fill bit
    // and all reserved bits rather than modeling them as ordinary copies.
    if(control&0xfbe00000)return fail("copy-control");
    const unit=control&0x04000000?4:2, bytes=(control&0x1fffff)*unit;
    if(!bytes||bytes>MAX_BYTES||(source&(unit-1))||(destination&(unit-1))||!fit(source,bytes))
        return fail("transfer-range");
    if(destination<0x02000000||destination>=0x04000000)return fail("destination-wram");
    const iwram=destination>=0x03000000,lane=destination&(iwram?0x7fff:0x3ffff);
    if(lane+bytes>(iwram?0x7ffc:0x40000))return fail("destination-boundary");
    if(owner?.provenance!=="attested-immutable-rom-owner"||typeof owner.id!=="string"||
       !owner.id||owner.id.length>64||!fit(owner.source,owner.bytes)||
       source<owner.source||source+bytes>owner.source+owner.bytes||
       overlap(owner.source,owner.bytes,start,16)||pools.some(p=>overlap(owner.source,owner.bytes,p,4)))
        return fail("source-owner");
    return {status:"extracted-arm-cpuset-copy",admission:false,start,end:start+16,unit,pools,
        effect:{site,kind:"copy",source,destination,bytes,owner:owner.id,provenance:"attested-rom-to-wram-transfer"}};
}
module.exports={extract};
