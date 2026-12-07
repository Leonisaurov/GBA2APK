"use strict";

const {inspect}=require("./arm-typed-block-descriptor");
const ROM=0x08000000,stamp=/^\s*\/\* 0x([0-9a-f]+):/i;
const overlap=(a,n,b,m)=>a<b+m&&b<a+n;

// The descriptor is admitted only when the *same* complete physical span is
// consumed by an independent, original ARM RLE builtin after it. Do not infer
// a type from the pointer, from the LDM width, or from a detached bucket.
function lower(rom,blocks,entry,assets,ownerSites,installedBanks){
    const fail=reason=>({status:"indeterminate",reason,admission:false});
    const fit=(p,n)=>Number.isSafeInteger(p)&&p>=ROM+0xc0&&p+n<=ROM+rom.length;
    const w=p=>rom.readUInt32LE(p-ROM);
    if(blocks.length>32768||!fit(entry,24))return fail("boot-range");
    const svc=entry+16;
    if(w(svc)!==0xef140000||w(svc+4)!==0xeafffffe)return fail("owner-continuation");
    const ids=[...ownerSites].filter(([,s])=>s===svc);
    if(ids.length!==1)return fail("missing-independent-owner");
    const id=ids[0][0],asset=assets[id];
    if(!asset?.rle||asset.halfword||asset.info||asset.direct||!asset.data.length)return fail("owner-type");
    const src=asset.source,len=asset.sourceEnd-src;
    if(!fit(src,len)||(src&3)||len<8||len>32||(len&3))return fail("owner-extent");
    if(assets.some((p,i)=>i!==id&&overlap(src,len,p.source,p.sourceEnd-p.source)||p.info&&overlap(src,len,p.info,8))||
        installedBanks.some(b=>Number.isSafeInteger(b.source)&&Number.isSafeInteger(b.bytes)&&overlap(src,len,b.source,b.bytes)))
        return fail("other-owner");
    const protectedRanges=[{start:entry+8,bytes:16}],got=new Set();
    for(let p=entry+8;p<svc;p+=4){
        const op=w(p),reg=(op>>>12)&15,pool=p+8+((op&0x00800000)?1:-1)*(op&4095);
        if((op&0xff7f0000)>>>0!==0xe51f0000||reg>1||got.has(reg)||!fit(pool,4)||(pool&3)||
            overlap(entry,24,pool,4)||w(pool)!==[src,asset.dest][reg])
            return fail("owner-arguments");
        got.add(reg);protectedRanges.push({start:pool,bytes:4});
    }
    const claim={start:src,bytes:len,owner:"emitted-rooted-arm-rle-source",type:"immutable-resource-descriptor"};
    const plan=inspect(rom,{claims:[claim],protectedRanges,continuationWord:w(entry+8)});
    if(plan.status!=="guarded-arm-ldmia")return fail(plan.reason);
    let edits=[],emittedOwner=0;
    for(const b of blocks){
        if(b.aliasOf!==undefined)continue;
        const thumb=b.key&1,pc=b.key&~1;
        if(pc>entry&&pc<svc+4&&(pc!==svc||b.auditRoot||thumb))return fail("alternate-entry");
        if(b.succs.some(e=>overlap(src,len,e.addr,e.thumb?2:4)||
            (e.addr>entry&&e.addr<svc+4&&(e.addr!==svc||e.thumb||!e.local||b.key!==entry))))
            return fail("alternate-ingress");
        if(b.auditLiteralReads?.some(a=>overlap(src,len,a,4)))return fail("literal-overlap");
        for(let i=0;i<b.lines.length;i++){
            const m=stamp.exec(b.lines[i]);if(!m)continue;
            const at=parseInt(m[1],16),width=thumb?2:4;
            if(!fit(at,width))continue;
            const raw=thumb?rom.readUInt16LE(at-ROM):w(at);
            const instructionWidth=thumb&&(raw&0xf800)===0xf000?4:width;
            if(overlap(src,len,at,instructionWidth)&&
                (b.auditRoot!=="pointer-scan"||pc<src||pc>=src+len||
                 at<src||at+instructionWidth>src+len))
                return fail("decoded-overlap");
            const literal=thumb?(raw&0xf800)===0x4800?((at+4)&~3)+4*(raw&255):null:
                (raw&0x0f3f0000)===0x051f0000?at+8+((raw&0x00800000)?1:-1)*(raw&4095):null;
            if(literal!==null&&overlap(src,len,literal&~3,4))return fail("literal-overlap");
            if(thumb||(at!==plan.site&&at!==svc))continue;
            for(let j=i+1;j<b.lines.length&&!stamp.test(b.lines[j]);j++){
                if(at===svc&&b.lines[j].trim()===`NativeBiosVisual.apply${id}(g);`)emittedOwner++;
                if(at===plan.site){
                    const code=plan.lower(b.lines[j],at);
                    if(code!==b.lines[j])edits.push([b,j,code]);
                }
            }
        }
    }
    if(edits.length!==1||emittedOwner!==1||blocks.some(b=>b.aliasOf===edits[0][0].key))
        return fail("missing-unique-owner-or-load");
    const [[block,index,code]]=edits;
    block.lines[index]=`  ${code}`;
    return {status:plan.status,site:plan.site,bytes:plan.span,owner:svc,admission:false};
}
module.exports={lower};
