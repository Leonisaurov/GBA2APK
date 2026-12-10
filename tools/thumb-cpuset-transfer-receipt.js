"use strict";

// One independently rooted, single-entry Thumb CpuSet producer. Inputs
// describe the physical code start and an independently attested immutable
// ROM owner. No CFG discovery, BIOS simulation or execution admission.
const ROM=0x08000000,MAX_BYTES=256;
const int=Number.isSafeInteger;
const overlaps=(a,n,b,m)=>a<b+m&&b<a+n;
function extract(rom,start,owner){
    const refuse=reason=>({status:"indeterminate",reason,admission:false});
    if(!Buffer.isBuffer(rom)||!int(start)||(start&1))return refuse("input");
    const end=ROM+Math.min(rom.length,0x02000000);
    const fit=(p,n)=>int(p)&&int(n)&&n>0&&p>=ROM+0xc0&&p<=end-n;
    if(!fit(start,8))return refuse("producer-range");
    const half=p=>rom.readUInt16LE(p-ROM);
    const args=[],pools=[];
    for(let i=0;i<3;i++){
        const site=start+i*2,op=half(site),reg=(op>>>8)&7;
        if(reg>2||args[reg]!==undefined)return refuse("argument-producer");
        if((op&0xf800)===0x4800){
            const pool=((site+4)&~3)+4*(op&255);
            if(!fit(pool,4)||overlaps(pool,4,start,8)||pools.includes(pool))
                return refuse("argument-pool");
            pools.push(pool);
            args[reg]=rom.readUInt32LE(pool-ROM);
        }else if(reg===2&&(op&0xf800)===0x2000){
            // MOVS r2,#imm8 supplies small halfword counts only.
            args[2]=op&255;
        }else return refuse("argument-producer");
    }
    const site=start+6;
    if(half(site)!==0xdf0b)return refuse("not-thumb-cpuset");
    const [source,destination,control]=args;
    // Reject fill and reserved bits. Count is in units, not bytes.
    if(control&0xfbe00000)return refuse("copy-control");
    const unit=control&0x04000000?4:2,bytes=(control&0x1fffff)*unit;
    if(!bytes||bytes>MAX_BYTES||(source&(unit-1))||(destination&(unit-1))||!fit(source,bytes))
        return refuse("transfer-range");
    if(destination<0x02000000||destination>=0x04000000)return refuse("destination-wram");
    const iwram=destination>=0x03000000,lane=destination&(iwram?0x7fff:0x3ffff);
    if(lane+bytes>(iwram?0x7ffc:0x40000))return refuse("destination-boundary");
    if(owner?.provenance!=="attested-immutable-rom-owner"||typeof owner.id!=="string"||
       !owner.id||owner.id.length>64||!fit(owner.source,owner.bytes)||
       source<owner.source||source+bytes>owner.source+owner.bytes||
       overlaps(owner.source,owner.bytes,start,8)||pools.some(p=>overlaps(owner.source,owner.bytes,p,4)))
        return refuse("source-owner");
    return {status:"extracted-thumb-cpuset-copy",admission:false,start,end:start+8,unit,pools,
        effect:{site,kind:"copy",source,destination,bytes,owner:owner.id,provenance:"attested-rom-to-wram-transfer"}};
}
module.exports={extract};
