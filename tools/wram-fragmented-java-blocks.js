"use strict";

// Build candidate JavaBackend blocks for only the closed Thumb startup
// corridor. Independent rooted installation/ownership must already hold.
// This module neither installs receipt state nor changes the runtime.
const {stage:translateImage}=require("./wram-fragmented-thumb-aot");
const {translateThumb}=require("./arm");
const {lower}=require("./java_backend");
const ROM=0x08000000, LIMIT=256;
const int=Number.isSafeInteger;
const hex=n=>"0x"+n.toString(16);

function stage(rom,image,heads,existingBlocks){
    const no=reason=>Object.freeze({status:"indeterminate",reason,admission:false,blocks:existingBlocks});
    const candidate=translateImage(rom,image,heads);
    if(candidate.status!=="candidate-thumb-aot")return no(candidate.reason);
    const start=image.launchKey-1, end=start+image.bytes, outer=image.returnAddress, site=image.launchSite;
    if(image.virtualStart!==start||image.virtualEnd!==end||!int(outer)||!int(site)||
       site%4||outer!==site+4||site<ROM+0xc8||outer+4>ROM+rom.length||
       rom.readUInt32LE(outer-ROM)!==0xeafffffe||
       !Array.isArray(existingBlocks)||!existingBlocks.length)return no("outer-return");
    const word=a=>rom.readUInt32LE(a-ROM);
    const literal=(a,reg)=>{
        const op=word(a);
        if(((op&0xff7ff000)>>>0)!==(0xe51f0000|(reg<<12))>>>0)return null;
        const slot=a+8+((op&0x800000)?1:-1)*(op&0xfff);
        return slot%4||slot<ROM+0xc0||slot+4>ROM+rom.length?null:word(slot);
    };
    const bx=word(site),r=bx&15;
    if((bx>>>4)!==0x0e12fff1||r===6||r===15||literal(site-8,6)!==outer||
       literal(site-4,r)!==image.launchKey)return no("outer-launch");
    const mask=image.destination>>>24===2?0x3ffff:0x7fff,
        physical=image.destination&mask, region=image.destination>>>24, old=new Map();
    for(const b of existingBlocks){
        if(!int(b?.key)||b.key<0||b.key>0xffffffff||old.has(b.key))return no("stock-inventory");
        old.set(b.key,b);
        if(b.key>>>24===region){
            const p=(b.key&~1)&mask, n=b.ninstr;
            // A prior block may own the preceding halfword of a wide BL;
            // refuse rather than assuming another mode/mirror is unrelated.
            if(!int(n)||n<1||n>LIMIT||p+n*4>mask+1||
               (p<physical+image.bytes&&physical<p+n*4))return no("physical-dispatch-conflict");
        }
    }
    if(!old.has(outer)||old.get(outer).aliasOf!==undefined)return no("outer-not-emitted");

    const byKey=new Map(heads.map(h=>[h.address|1,h]));
    const bl=new Map(candidate.rows.map(b=>[b.key,b]));
    const visited=new Map(), effects=new Map();
    let key=image.launchKey, link=null;
    for(let steps=0;;steps++){
        const pair=`${key}:${link}`;
        if(steps>=LIMIT||visited.has(pair)||!byKey.has(key))return no("open-or-cyclic-thumb-route");
        const h=byKey.get(key), address=h.address;
        visited.set(pair,key);
        let dest, body, bind=null;
        const op=rom.readUInt16LE(h.origins[0].source-ROM);
        if(bl.has(key)){
            const row=bl.get(key);
            body=row.emit;dest=row.targetKey;link=row.continuationKey;
        }else if((op&0xf800)===0x2000){
            // Stock MOVS owns NZ exactly. Keep its normal semantics and
            // continue at the next original logical halfword.
            body=translateThumb(op,address,null)+` R[15] = ${hex(address+2)}u;`;
            dest=(address+2)|1;
        }else if(op===0x4770&&link!==null){
            body=translateThumb(op,address,null);dest=link;bind=[14,link];
        }else if(op===0x4730){
            body=translateThumb(op,address,null);dest=outer;bind=[6,outer];
        }else return no("unsupported-thumb-route");
        const oldEffect=effects.get(key);
        if(oldEffect&&(oldEffect.dest!==dest||oldEffect.body!==body||
            JSON.stringify(oldEffect.bind)!==JSON.stringify(bind)))return no("ambiguous-thumb-route");
        effects.set(key,{address,width:h.width,body,dest,bind});
        if(dest===outer)break;
        key=dest;
    }
    if(effects.size!==byKey.size||[...bl.values()].some(row=>!effects.has(row.targetKey)||!effects.has(row.continuationKey)))
        return no("uncertified-thumb-entries");

    const additions=[];
    for(const [key,e] of [...effects.entries()].sort(([a],[b])=>a-b)){
        if(old.has(key))return no("stock-dispatch-conflict");
        const guard=`g.requireFragmentedThumbCode("${candidate.imageId}", ${hex(e.address)}, ${e.width});`;
        const bound=e.bind?`if(R[${e.bind[0]}] != ${hex(e.bind[1])}) { g.unsupported("retorno Thumb fragmentado no comprobado"); return; }`:null;
        const body=e.body.replace(/goto gba_dispatch;/g,"return;");
        const lines=[guard,`/* ${hex(e.address)}: instrucción Thumb fragmentada */`,...(bound?[bound]:[]),body];
        try{for(const line of lines)lower(line,key);}catch{return no("java-lowering");}
        additions.push(Object.freeze({key,lines:Object.freeze(lines),ninstr:1,
            succs:Object.freeze([Object.freeze({addr:e.dest&~1,thumb:(e.dest&1)!==0})])}));
    }
    return Object.freeze({status:"candidate-fragmented-java-blocks",admission:false,
        imageId:candidate.imageId,receiptModel:candidate.receiptModel,
        additions:Object.freeze(additions),blocks:Object.freeze(existingBlocks.concat(additions))});
}
module.exports={stage};
