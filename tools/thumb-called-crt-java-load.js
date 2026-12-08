"use strict";

// Isolated effect adapter. The caller must separately prove original rooted
// ingress, emitted ownership, and the authority of every supplied data claim.
const {translateThumb}=require("./arm");
const {makeGuard}=require("./thumb-called-crt-guard");
const {buildLedger}=require("./typed-immutable-rom-ledger");
const B=0x08000000, WINDOW=0x02000000, LIMIT=32768;
const hex=n=>"0x"+n.toString(16);
// The backend rewrites certain tokens even inside literals. Use the same
// transformer-safe alphabet as the compact interval adapter.
const CHARS=Array.from({length:64},(_,n)=>String.fromCharCode(0x3f+n))
    .join("").replace("C","!").replace(String.fromCharCode(0x5c),"&");

function lower(rom,{proof,registers,original,sourceOwners,claims,protectedSpans=[]}={}){
    const no=reason=>({status:"unchanged",code:original,reason,admission:false});
    if(!Buffer.isBuffer(rom)||rom.length>WINDOW||!registers||!makeGuard(proof)||
       !(sourceOwners instanceof Map)||!Array.isArray(claims)||!Array.isArray(protectedSpans)||
       protectedSpans.length>=1024)return no("input");
    const {source,destination,end,remaining,lane}=registers;
    const regs=[source,destination,end,remaining,lane];
    if(regs.some(r=>!Number.isInteger(r)||r<0||r>7)||new Set(regs).size!==5)return no("registers");
    const expected=[0x1a00|(destination<<6)|(end<<3)|remaining,0x2003|(lane<<8),
        0x1800|(lane<<6)|(remaining<<3)|remaining,0x4380|(lane<<3)|remaining,0xd003,
        0xc800|(source<<8)|(1<<lane),0xc000|(destination<<8)|(1<<lane),0x3804|(remaining<<8),0xd1fb,0x4770];
    if(proof.loop+20>B+rom.length||
       expected.some((op,i)=>rom.readUInt16LE(proof.loop-B+2*i)!==op))return no("loop-original-bytes");
    if(original!==translateThumb(expected[5],proof.load,null))return no("stock-effect");
    const rows=proof.rows.filter(r=>r.bytes);
    if(!rows.length||sourceOwners.size!==rows.length)return no("source-owner-map");
    let ledger;
    try{ledger=buildLedger(rom,{claims,protectedSpans:[...protectedSpans,{start:proof.loop,bytes:20}]});}
    catch{return no("ledger");}
    let packed="";
    const offsets=new Map(),cases=[];
    for(const {link,source:src,destination:dst,bytes} of rows){
        const id=sourceOwners.get(link),owner=claims.find(c=>c?.id===id);
        if(!owner||owner.type!=="immutable-copy-source"||owner.start!==src||owner.bytes!==bytes||
           (owner.aliases??[]).length!==0)return no("exact-owner");
        // Reuse the same words when multiple independently proved callers use
        // one owner. A single bounded literal backs every row and emitted site.
        if(!offsets.has(id)){
            if(packed.length/6+bytes/4>LIMIT/4)return no("backing-budget");
            offsets.set(id,packed.length);
            for(let i=0;i<bytes;i+=4){
                const p=ledger.inspect(id,src+i,4);
                if(p.status!=="consistent"||p.address!==src+i)return no("incomplete-or-conflicted");
                for(let shift=0;shift<36;shift+=6)packed+=CHARS[p.value>>>shift&63];
            }
        }
        const r=`_ccRemain`,delta=`(${bytes}-${r})`;
        cases.push(`case ${hex(link)}: if (${r}>0 && ${r}<=${bytes} && (${r}&3)==0 && `+
            `_ccSrc==${hex(src)}+${delta} && R[${destination}]==${hex(dst)}+${delta} && `+
            `R[${end}]==${hex(dst+bytes)}) _ccAt=${offsets.get(id)}+${delta}/4*6; break;`);
    }
    // The PC is bound by the separately proven emitted site: live R[15]
    // need not hold the interior instruction address in the stock emitter.
    // A failed tuple runs the byte-exact original effect, including alignment,
    // save-bus quirks, and no writeback if that read throws.
    return {status:"candidate-called-crt-load",reason:null,admission:false,words:packed.length/6,
        code:'{ int _ccAt=-1, _ccSrc=R['+source+'], _ccRemain=R['+remaining+']; '+
            'if ((CPSR & 32)!=0) { switch(R[14]) { '+cases.join(" ")+' } } '+
            'if (_ccAt>=0) { String _ccData="'+packed+'"; int _ccWord=0; '+
            'for (int _ccJ=0; _ccJ<6; _ccJ++) _ccWord |= "'+CHARS+'".indexOf(_ccData.charAt(_ccAt++)) << (_ccJ*6); '+
            'R['+lane+']=g.readProvedCartWord(_ccSrc, _ccWord); R['+source+']=_ccSrc + 4; '+
            '} else { '+original+' } }'};
}
module.exports={lower};
