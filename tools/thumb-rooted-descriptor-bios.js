"use strict";
const {inspect}=require("./thumb-typed-descriptor");
const {translateThumb}=require("./arm.js");
const ROM=0x08000000;
const stamp=/^\s*\/\* 0x([0-9a-f]+):/i;
const sign=(x,n)=>x<<(32-n)>>(32-n);
const overlaps=(a,n,b,m)=>a<b+m&&b<a+n;

// Use one independently emitted, immutable CpuFastSet fill word. The same
// word can be read as 1x32 or a bounded 16-bit field. The continuation that
// owns it must follow the original reset veneer and a proved short BX LR
// leaf; a raw pointer or a type label cannot install a new claim.
function lower(rom,blocks,entry,assets,ownerSites,installedBanks){
    const fail=reason=>({status:"indeterminate",reason,admission:false});
    const fit=(p,n)=>p>=ROM+0xc0&&p+n<=ROM+rom.length;
    const word=p=>rom.readUInt32LE(p-ROM);
    if(blocks.length>32768||!fit(entry,32)||word(ROM)>>>24!==0xea||
        ROM+8+4*sign(word(ROM)&0xffffff,24)!==entry||word(entry+4)!==0xe1a0e00f)
        return fail("reset-call");
    const op=word(entry),pool=entry+8+((op&0x00800000)?1:-1)*(op&4095);
    if((pool&3)||!fit(pool,4)||overlaps(entry,28,pool,4))return fail("reset-pool");
    const start=word(pool);
    const svc=entry+24;
    if(word(svc)!==0xef0c0000)return fail("continuation-owner");
    const owners=[...ownerSites].filter(([,site])=>site===svc);
    if(owners.length!==1)return fail("continuation-owner");
    const id=owners[0][0],asset=assets[id];
    if(!asset?.fast||asset.direct||asset.data.length||asset.info||asset.sourceEnd!==asset.source+4||
        (asset.control&0xfff00000)!==0x01000000||!fit(asset.source,4)||(asset.source&3)||
        word(asset.source)!==asset.fill)return fail("fill-source");
    const src=asset.source;
    if(assets.some((p,i)=>i!==id&&(overlaps(src,4,p.source,p.sourceEnd-p.source)||
        p.info&&overlaps(src,4,p.info,8)))||
        installedBanks.some(b=>Number.isSafeInteger(b.source)&&Number.isSafeInteger(b.bytes)&&overlaps(src,4,b.source,b.bytes)))
        return fail("other-owner");
    const protectedRanges=[{start:entry+12,bytes:16}],registers=new Set();
    for(let p=entry+12;p<svc;p+=4){
        const op=word(p),reg=op>>>12&15,pool=p+8+((op&0x00800000)?1:-1)*(op&4095);
        if((op&0xff7ff000)>>>0!==(0xe51f0000|(reg<<12))>>>0||
            reg>2||registers.has(reg)||!fit(pool,4)||(pool&3)||overlaps(entry,28,pool,4))
            return fail("owner-corridor");
        if(word(pool)!==[src,asset.dest,asset.control][reg])return fail("owner-arguments");
        protectedRanges.push({start:pool,bytes:4});registers.add(reg);
    }
    const claim={start:src,bytes:4,owner:"emitted-rooted-cpufastset-fill",type:"immutable-resource-descriptor"};
    const plan=inspect(rom,start,{claims:[claim],protectedRanges});
    if(plan.status!=="guarded-descriptor-cell")return fail(plan.reason);
    const load=plan.key-1,reader=start-1,first=rom.readUInt16LE(reader-ROM);
    const readerPool=(first&0xf800)===0x4800?((reader+4)&~3)+4*(first&255):null;
    if(protectedRanges.some(r=>overlaps(reader,load+4-reader,r.start,r.bytes)||
        readerPool!==null&&overlaps(readerPool,4,r.start,r.bytes)))return fail("reader-owner-overlap");
    const expected=translateThumb(rom.readUInt16LE(load-ROM),load,null),edits=[];
    const editedRanges=[[entry,entry+12],[entry+12,svc+4],[start-1,load+4]];
    const conflict=(a,key,source)=>editedRanges.some(([lo,hi])=>a>lo&&a<hi&&
        // The stock compiler can split at the exact flag-free read.
        !(a===load&&key===plan.key&&!source));
    let ownerCopies=0;
    for(const b of blocks){
        if(b.aliasOf!==undefined)continue;
        const mode=b.key&1,pc=b.key&~1;
        if(conflict(pc,b.key,b.auditRoot))return fail("alternate-entry");
        if(b.succs.some(e=>overlaps(src,4,e.addr,e.thumb?2:4)||
            conflict(e.addr,e.addr+Number(e.thumb),!e.local)||
            (e.addr===start-1&&(b.key!==entry||!e.thumb||e.auditDirect?.site!==entry+8))||
            (e.addr===entry+12&&(b.key!==entry||e.thumb))))return fail("alternate-ingress");
        if(b.auditLiteralReads?.some(a=>overlaps(src,4,a,4)))return fail("literal-overlap");
        for(let i=0;i<b.lines.length;i++){
            const m=stamp.exec(b.lines[i]);if(!m)continue;
            const pc=parseInt(m[1],16);
            if(!fit(pc,mode?2:4))continue;
            const raw=mode?rom.readUInt16LE(pc-ROM):word(pc);
            const width=mode&&(raw&0xf800)===0xf000&&fit(pc,4)?4:mode?2:4;
            if(overlaps(src,4,pc,width)&&
                (b.auditRoot!=="pointer-scan"||pc<src||pc+width>src+4||(b.key&~1)<src||(b.key&~1)>=src+4))
                return fail("decoded-overlap");
            const literal=mode?(raw&0xf800)===0x4800?((pc+4)&~3)+4*(raw&255):null:
                (raw&0x0f3f0000)===0x051f0000?pc+8+((raw&0x00800000)?1:-1)*(raw&4095):null;
            if(literal!==null&&overlaps(src,4,literal&~3,4))return fail("literal-overlap");
            if(pc===svc&&!mode){
                for(let j=i+1;j<b.lines.length&&!stamp.test(b.lines[j]);j++)
                    if(b.lines[j].trim()===`NativeBiosVisual.apply${id}(g);`)ownerCopies++;
            }
            if(pc===load&&mode){
                const command=b.lines[i+1]?.trim();
                const {base,dst,index}=plan.site,hex=v=>`0x${v.toString(16)}u`;
                const offset=index===undefined?plan.site.offset:rom.readUInt16LE(start-1-ROM+2)&255;
                const baseValue=plan.address-offset,indexCheck=index===undefined?"":`&&R[${index}]==${hex(offset)}`;
                // Recognize just the exact constant first-cell counterpart,
                // not other overlapping optimizers. Re-issue the real
                // observed lane read on a hit; native fallback is unchanged.
                const already=`if ((R[${base}]==${hex(baseValue)}${indexCheck})) { R[${dst}]=${hex(plan.backing)}; } else { ${expected} }`;
                if(command!==expected&&command!==already)return fail("load-not-stock");
                const lowered=plan.lower(expected,plan.key);
                if(lowered===expected)return fail("load-not-exact");
                edits.push([b,i+1,lowered]);
            }
        }
    }
    if(ownerCopies!==1||edits.length!==1)return fail("missing-unique-owner-or-load");
    if(blocks.some(b=>b.aliasOf===edits[0][0].key))return fail("reader-alias");
    for(const [block,index,code] of edits)block.lines[index]=`  ${code}`;
    return {status:plan.status,key:plan.key,address:plan.address,width:plan.site.width,owner:svc,admission:false};
}
module.exports={lower};
