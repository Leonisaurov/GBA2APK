"use strict";
const {createGuardedMemory}=require("./guarded-memory");
const B=0x08000000;
const overlap=(a,b)=>a.start<b.start+b.bytes&&b.start<a.start+a.bytes;

// An exact Thumb-1 leaf: two literal operands, one to four distinct 4-byte
// chunks, each copied by LDRB/STRB in lane order 3,2,1,0, then BX LR.
// Independent ownership is supplied, not inferred from the copy pattern.
function inspect(rom,entry,{claims,protectedRanges}={}){
    const refuse=reason=>({status:"indeterminate",reason,admission:false});
    if(!Buffer.isBuffer(rom)||rom.length>0x2000000||!Number.isSafeInteger(entry)||!(entry&1))
        return refuse("image-or-entry");
    const p=entry-1,fit=(a,n)=>Number.isSafeInteger(a)&&Number.isSafeInteger(n)&&
        n>0&&a>=B+0xc0&&a<=B+rom.length-n;
    const h=a=>rom.readUInt16LE(a-B),w=a=>rom.readUInt32LE(a-B);
    if(!fit(p,22))return refuse("producer-bounds");
    const literals=[p,p+2].map(a=>{
        const op=h(a),at=((a+4)&~3)+4*(op&255);
        return (op&0xf800)===0x4800&&fit(at,4)?{at,r:op>>>8&7,value:w(at)}:null;
    });
    if(literals.some(x=>!x)||literals[0].r===literals[1].r||literals[0].at===literals[1].at)
        return refuse("literal-producers");
    const first=h(p+4),store=h(p+6),sr=first>>>3&7,dr=store>>>3&7,temp=first&7;
    if(new Set([sr,dr,temp]).size!==3)return refuse("register-alias");
    const src=literals.find(x=>x.r===sr)?.value,dst=literals.find(x=>x.r===dr)?.value;
    if(src===undefined||dst===undefined)return refuse("literal-registers");
    let cursor=p+4,chunks=0;
    const loads=[];
    while(fit(cursor,2)&&h(cursor)!==0x4770){
        if(chunks===4||!fit(cursor,16))return refuse("copy-bound");
        for(let lane=3;lane>=0;lane--,cursor+=4){
            const offset=4*chunks+lane;
            if(h(cursor)!==(0x7800|(offset<<6)|(sr<<3)|temp)||
                h(cursor+2)!==(0x7000|(offset<<6)|(dr<<3)|temp))
                return refuse("lane-order-or-width");
            loads.push({key:cursor+1,offset});
        }
        chunks++;
    }
    if(!chunks||!fit(cursor,2)||h(cursor)!==0x4770)return refuse("return");
    const bytes=chunks*4,source={start:src,bytes};
    const limit=dst>=0x02000000&&dst<0x02040000?0x02040000:
        dst>=0x03000000&&dst<0x03008000?0x03007ffc:0;
    if(!fit(src,bytes)||!limit||dst+bytes>limit)return refuse("copy-span");
    const code={start:p,bytes:cursor+2-p};
    const pools=literals.map(x=>({start:x.at,bytes:4}));
    if(pools.some(x=>overlap(code,x))||[code,...pools].some(x=>overlap(source,x)))
        return refuse("code-or-pool-overlap");
    const valid=r=>r&&fit(r.start,r.bytes);
    if(!Array.isArray(claims)||claims.length>128||
        !Array.isArray(protectedRanges)||protectedRanges.length>128||
        ![...claims,...protectedRanges].every(valid))return refuse("inventory");
    const owners=claims.filter(x=>overlap(x,source)),owner=owners[0];
    if(owners.length!==1||owner.start!==src||owner.bytes!==bytes||
        owner.type!=="immutable-copy-source"||typeof owner.owner!=="string"||!owner.owner.trim())
        return refuse("exact-source-owner");
    if(protectedRanges.some(x=>overlap(source,x)))return refuse("protected-overlap");
    const guard=createGuardedMemory();
    const rows=loads.map(({key,offset})=>{
        const addr=src+offset,site={width:1,dst:temp,base:sr,offset,romLength:rom.length};
        const expr=`R[${sr}]+${offset}`;
        return {key,offset,lower(original,loadKey){
            if(loadKey!==key||typeof original!=="string")return original;
            const compact=original.replace(/\s+/g,"");
            const target=`R[${temp}]`;
            const output=`${target}=g.rb((${expr}));`;
            if(compact!==`${target}=(int)g.rb((${expr}));`&&
                compact!==output&&compact!==`${target}=(uint32_t)gba_rb((${expr}));`)return original;
            const replacement=guard.lower(output,[[owner.owner,{
                cell:{address:addr,width:1,backing:rom[addr-B]}}]],key,site);
            return replacement===output?original:replacement;
        }};
    });
    return {status:"guarded-backward-byte-copy",admission:false,entry,source:src,destination:dst,
        bytes,returnPC:cursor,rows};
}
// Bridge the free-standing byte-copy proof to independently emitted BIOS
// source owners. The reset corridor is bounded: the ARM entry calls one
// original Thumb leaf and its fallthrough prepares a separate BIOS asset.
// No address, profile seed, pointer scan, or copy shape grants a data claim.
function lower(rom,blocks,entry,assets,ownerSites,installedBanks){
    const fail=reason=>({status:"indeterminate",reason,admission:false});
    const fit=(p,n)=>p>=B+0xc0&&p+n<=B+rom.length;
    const w=p=>rom.readUInt32LE(p-B),h=p=>rom.readUInt16LE(p-B);
    const span=(start,bytes)=>({start,bytes}),out=(a,n,x)=>overlap(span(a,n),x);
    const stamp=/^\s*\/\* 0x([0-9a-f]+):/i;
    const {translateThumb}=require("./arm.js");
    if(blocks.length>32768||!fit(entry,32)||w(B)>>>24!==0xea||
        B+8+4*((w(B)&0xffffff)<<8>>8)!==entry||w(entry+4)!==0xe1a0e00f)
        return fail("reset-call");
    const call=entry+8,op=w(entry),rd=(op>>>12)&15;
    const pool=p=>p+8+((w(p)&0x00800000)?1:-1)*(w(p)&4095);
    const callPool=pool(entry);
    const literal=(p,r)=>((w(p)&0xff7ff000)>>>0)===((0xe51f0000|(r<<12))>>>0);
    if(rd>=13||!literal(entry,rd)||w(call)!==(0xe12fff10|rd)>>>0||
        (callPool&3)||!fit(callPool,4)||out(callPool,4,span(entry,32)))return fail("reset-veneer");
    const leaf=w(callPool),svc=[entry+20,entry+24].find(p=>(w(p)>>>24)===0xef);
    if(!svc)return fail("continuation-owner");
    const owners=[...ownerSites].filter(([,p])=>p===svc);
    if(owners.length!==1)return fail("continuation-owner");
    const id=owners[0][0],asset=assets[id],service=w(svc)&0xffffff;
    const fast=svc===entry+24&&service===0x0c0000;
    const rle=svc===entry+20&&service===0x140000;
    if(!asset||asset.direct||asset.info||
        !(fast&&asset.fast&&!asset.data.length&&(asset.control&0xfff00000)===0x01000000||
          rle&&asset.rle&&!asset.halfword&&asset.data.length))
        return fail("owner-type");
    const source=span(asset.source,asset.sourceEnd-asset.source);
    if(![4,8,12,16].includes(source.bytes)||!fit(source.start,source.bytes)||
        fast&&(source.bytes!==4||w(source.start)!==asset.fill))return fail("owner-size");
    if(assets.some((a,i)=>i!==id&&out(a.source,a.sourceEnd-a.source,source)||
            a.info&&out(a.info,8,source))||
        installedBanks.some(b=>Number.isSafeInteger(b.source)&&Number.isSafeInteger(b.bytes)&&out(b.source,b.bytes,source)))
        return fail("other-owner");
    const protectedRanges=[span(entry,svc+4-entry),span(callPool,4)],registers=new Set();
    const args=[asset.source,asset.dest,asset.control];
    for(let p=entry+12;p<svc;p+=4){
        const reg=(w(p)>>>12)&15,at=pool(p);
        if(reg>=(fast?3:2)||registers.has(reg)||!literal(p,reg)||!fit(at,4)||(at&3)||
            protectedRanges.some(r=>out(at,4,r))||w(at)!==args[reg])return fail("owner-arguments");
        protectedRanges.push(span(at,4));registers.add(reg);
    }
    const plan=inspect(rom,leaf,{claims:[{...source,owner:"rooted-emitted-bios-asset",type:"immutable-copy-source"}],protectedRanges});
    if(plan.status!=="guarded-backward-byte-copy")return fail(plan.reason);
    const leafSpan=span(leaf-1,plan.returnPC+2-(leaf-1));
    const continuation=span(entry+12,svc+4-(entry+12));
    if(protectedRanges.some(r=>overlap(r,leafSpan)))return fail("leaf-owner-overlap");
    const edits=new Map(),byKey=new Map(plan.rows.map(row=>[row.key,row]));
    const hex=v=>`0x${v.toString(16)}u`;
    let ownerCopies=0,callEdges=0;
    for(const b of blocks){
        const pc=b.key&~1,thumb=!!(b.key&1);
        if(b.aliasOf!==undefined){
            const target=b.aliasOf&~1,width=b.aliasOf&1?2:4;
            if([leafSpan,continuation,source].some(r=>out(pc,thumb?2:4,r)||out(target,width,r)))
                return fail("alias");
            continue;
        }
        if((out(pc,thumb?2:4,leafSpan)&&(b.auditRoot||!thumb||pc!==leaf-1&&!byKey.has(b.key)))||
            (out(pc,thumb?2:4,continuation)&&(b.auditRoot||thumb||pc!==entry+12)))
            return fail("alternate-entry");
        for(const edge of b.succs){
            const p=edge.addr;
            // An existing isolated pointer-scan decode wholly inside the
            // owned bytes does not add ingress. No such guess is promoted.
            if(out(p,edge.thumb?2:4,source)&&!(
                b.auditRoot==="pointer-scan"&&edge.local&&edge.thumb===thumb&&pc>=source.start&&
                p>pc&&p+(edge.thumb?2:4)<=source.start+source.bytes))
                return fail("encoded-source-ingress");
            if(out(p,edge.thumb?2:4,leafSpan)){
                const from=edge.auditDirect?.site;
                if(p===leaf-1&&edge.thumb&&from===call&&b.key===entry)callEdges++;
                else if(!(edge.local&&edge.thumb&&byKey.has(p+1)&&pc>=leaf-1&&pc<p))
                    return fail("alternate-leaf-ingress");
            }
            if(out(p,edge.thumb?2:4,continuation)&&!(b.key===entry&&!edge.thumb&&p===entry+12))
                return fail("alternate-continuation-ingress");
        }
        if(b.auditLiteralReads?.some(a=>out(a,4,source)))return fail("literal-overlap");
        for(let i=0;i<b.lines.length;i++){
            const m=stamp.exec(b.lines[i]);if(!m)continue;
            const p=parseInt(m[1],16),width=thumb?2:4;
            if(!fit(p,width))continue;
            const raw=thumb?h(p):w(p),size=thumb&&(raw&0xf800)===0xf000?4:width;
            if((!thumb&&out(p,size,leafSpan))||(thumb&&out(p,size,continuation)))
                return fail("cross-mode-overlap");
            if(out(p,size,source)&&!(b.auditRoot==="pointer-scan"&&pc>=source.start&&
                pc<source.start+source.bytes&&p>=source.start&&p+size<=source.start+source.bytes))
                return fail("decoded-overlap");
            if(p===svc&&!thumb)for(let j=i+1;j<b.lines.length&&!stamp.test(b.lines[j]);j++)
                if(b.lines[j].trim()===`NativeBiosVisual.apply${id}(g);`)ownerCopies++;
            const row=thumb?byKey.get(p+1):null;
            if(!row)continue;
            if(edits.has(row.key))return fail("duplicate-reader");
            const expected=translateThumb(raw,p,null);
            const command=b.lines[i+1]?.trim(),base=(raw>>>3)&7,dst=raw&7;
            const first=`if ((R[${base}]==${hex(source.start)})) { R[${dst}]=${hex(rom[source.start-B+row.offset])}; } else { ${expected} }`;
            const stockFast=`if (R[${base}] == ${hex(source.start)}) { R[${dst}] = ${hex(rom[source.start-B+row.offset])}; } else { R[${dst}] = gba_rb(R[${base}]+${row.offset}); }`;
            if(command!==expected&&command!==first&&command!==stockFast)return fail("load-not-stock");
            const code=row.lower(expected,row.key);
            if(code===expected)return fail("load-not-exact");
            edits.set(row.key,[b,i+1,code]);
        }
    }
    if(ownerCopies!==1||callEdges!==1||edits.size!==plan.rows.length)return fail("missing-emitted-proof");
    for(const [b,i,code] of edits.values())b.lines[i]=`  ${code}`;
    return {status:plan.status,entry:plan.entry,source:plan.source,destination:plan.destination,
        bytes:plan.bytes,sites:edits.size,owner:svc,admission:false};
}
module.exports={inspect,lower};
