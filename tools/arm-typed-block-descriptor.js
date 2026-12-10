"use strict";

// Separate proof and emission for a short original reset-rooted descriptor
// reader. No discovery of resource ownership or general LDM semantics.
const BASE=0x08000000;
const overlap=(a,b)=>a.start<b.start+b.bytes&&b.start<a.start+a.bytes;
const signed24=v=>(v<<8)>>8;
function inspect(rom,{claims,protectedRanges,continuationWord=0xeafffffe}={}){
    const reject=reason=>({status:"indeterminate",reason,admission:false});
    if(!Buffer.isBuffer(rom)||rom.length<0xd0||rom.length>0x02000000)return reject("image");
    const fits=(p,n)=>Number.isSafeInteger(p)&&Number.isSafeInteger(n)&&n>0&&p>=BASE+0xc0&&p<=BASE+rom.length-n;
    const w=p=>rom.readUInt32LE(p-BASE);
    const header=w(BASE),boot=BASE+8+4*signed24(header),valid=r=>r&&fits(r.start,r.bytes);
    if(header>>>24!==0xea||!fits(boot,12))return reject("reset-root");
    const ldr=w(boot),op=w(boot+4),rn=(ldr>>>12)&15,flags=(op>>>20)&31,list=op&0xffff;
    if(rn>=13||((ldr&0xff7f0000)>>>0)!==0xe51f0000)
        return reject("literal-producer");
    const pool=boot+8+((ldr&0x00800000)?1:-1)*(ldr&0xfff);
    if(!fits(pool,4)||(pool&3)!==0||overlap({start:pool,bytes:4},{start:boot,bytes:12}))
        return reject("literal-pool");
    const regs=Array.from({length:13},(_,r)=>r).filter(r=>Boolean(list&(1<<r)));
    if(((op&0xfe000000)>>>0)!==0xe8000000||((op>>>16)&15)!==rn||(flags!==9&&flags!==11)||
        (list&0xe000)||(list&(1<<rn))||regs.length<2||regs.length>8||w(boot+8)!==continuationWord)
        return reject("bounded-arm-ldmia");
    const src=w(pool),span=regs.length*4;
    if(!fits(src,span)||(src&3))return reject("source-range");
    if(!Array.isArray(claims)||!Array.isArray(protectedRanges)||claims.length>128||
        protectedRanges.length>128||![...claims,...protectedRanges].every(valid))
        return reject("interval-inventory");
    const source={start:src,bytes:span}, owners=claims.filter(r=>overlap(source,r));
    if(owners.length!==1||owners[0].start!==src||owners[0].bytes!==span||
        owners[0].type!=="immutable-resource-descriptor"||typeof owners[0].owner!=="string"||!owners[0].owner.trim())
        return reject("exact-descriptor-owner");
    if([{start:boot,bytes:12},{start:pool,bytes:4},...protectedRanges].some(r=>overlap(source,r)))
        return reject("protected-overlap");
    const words=regs.map((_,i)=>w(src+4*i));
    const one=words.map((value,i)=>` R[${regs[i]}]=g.readProvedCartWord(0x${(src+4*i).toString(16)},0x${value.toString(16)});`).join("");
    const original=`g.jblock(${flags}, ${rn}, ${list});`;
    const body=`if (g.cond(0xe)) { if (R[${rn}]==0x${src.toString(16)}) {${one}${
        flags===11?` R[${rn}]+= ${span};`:""} } else { ${original} } }`;
    return {status:"guarded-arm-ldmia",site:boot+4,span,admission:false,
        lower(line,site){
            if(site!==boot+4||typeof line!=="string")return line;
            const old=line.replace(/\s+/g,""),compact=original.replace(/\s+/g,"");
            if(old===`if(g.cond(0xe)){${compact}}`)return body;
            if(old===`if(gba_cond(0xe,CPSR)){${compact.replace("g.jblock","gba_jblock")}}`)
                return body.replace("g.cond(0xe)","gba_cond(0xe, CPSR)")
                    .replace(original,original.replace("g.jblock","gba_jblock"));
            return line;
        }};
}
module.exports={inspect};
