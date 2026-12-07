"use strict";

// Pure compiler adapter. It authenticates one stock load and materializes
// explicitly attested data cells, not control-flow roots or resource owners.
const {translateARM,translateThumb}=require("./arm.js");
const {buildLedger}=require("./typed-immutable-rom-ledger.js");
const BASE=0x08000000, END=0x0a000000, CAP=32;
const int=Number.isSafeInteger;
const hex=n=>"0x"+(n>>>0).toString(16);
const READ={1:"readProvedCartByte",2:"readProvedCartHalf",4:"readProvedCartWord"};

function read(raw,proof,width,ea){
    const canonical=raw===proof.address;
    return canonical?`g.${READ[width]}(${ea},${hex(proof.value)})`:
        `g.readProvedCartMirror(${ea},${hex(proof.address)},${width},${hex(proof.value)})`;
}

function lower(rom,{key,original,claims,protectedSpans=[],options}={}){
    const no=(reason,denied=0)=>({status:"unchanged",reason,code:original,denied,admission:false});
    if(!Buffer.isBuffer(rom)||rom.length>END-BASE||!int(key)||key<BASE+0xc0||key>=END||
        typeof original!=="string"||!Array.isArray(options)||!options.length||options.length>CAP||
        !Array.isArray(protectedSpans)||protectedSpans.length>=1024)return no("input");
    const thumb=!!(key&1), pc=key-Number(thumb),step=thumb?2:4,off=pc-BASE;
    if(pc%step||off+step>rom.length)return no("site");
    const opcode=thumb?rom.readUInt16LE(off):rom.readUInt32LE(off);
    let width, dst, base, delta,multiple;
    if(thumb){
        width={0x6800:4,0x7800:1,0x8800:2}[opcode&0xf800];
        if((opcode&0xf800)===0xc800&&(opcode&255)){
            width=4;base=(opcode>>>8)&7;delta=0;
            multiple=Array.from({length:8},(_,r)=>r).filter(r=>opcode&(1<<r));
        }else{
            if(!width)return no("encoding");
            dst=opcode&7;base=(opcode>>>3)&7;delta=((opcode>>>6)&31)*width;
        }
    }else{
        // AL, pre-indexed, no writeback, immediate offset only. The
        // halfword mask additionally rejects signed and register forms.
        const single=(opcode&0xff700000)>>>0,half=(opcode&0xff7000f0)>>>0;
        width=single===0xe5100000?4:single===0xe5500000?1:half===0xe15000b0?2:0;
        if(!width)return no("encoding");
        dst=(opcode>>>12)&15;base=(opcode>>>16)&15;
        if(dst>12||base>12)return no("register");
        delta=(opcode&0x00800000?1:-1)*(width===2?((opcode>>>8)&15)*16+(opcode&15):opcode&4095);
    }
    // Never substitute a modified emission, surround a different operation,
    // or introduce an extra pipeline assignment in the ARM block.
    const stock=thumb?translateThumb(opcode,pc,null):translateARM(opcode,pc);
    if(!stock||original!==stock)return no("stock-effect");
    let ledger;
    try{ledger=buildLedger(rom,{claims,protectedSpans:[...protectedSpans,{start:pc,bytes:step}]});}
    catch{return no("ledger");}
    const accepted=new Map();
    let denied=0;
    for(const row of options){
        if(!row||typeof row.id!=="string"||!int(row.address))return no("option");
        const count=multiple?.length??1;
        // An option is for one complete transfer with a single owner and
        // one wait-state window, never an independent guess per register.
        const first=ledger.inspect(row.id,row.address,width);
        if(first.status!=="consistent"){denied++;continue;}
        const proofs=[first];
        for(let i=1;i<count;i++){
            const p=ledger.inspect(row.id,row.address+4*i,width);
            if(p.status!=="consistent"||p.address!==first.address+4*i)break;
            proofs.push(p);
        }
        if(proofs.length!==count){denied++;continue;}
        accepted.set(row.address,multiple?proofs:first);
    }
    if(!accepted.size)return no("no-proved-cell",denied);
    if(multiple){
        const writeback=!multiple.includes(base);
        const cases=[...accepted].sort(([a],[b])=>a-b).map(([raw,proofs])=>{
            const loads=multiple.map((r,i)=>{
                const ea=i?`(_typedEa + ${4*i})`:"_typedEa";
                return `R[${r}]=${read(raw+4*i,proofs[i],width,ea)};`;
            }).join(" ");
            // Preserve ascending, incremental assignment. A bus observer
            // can see earlier destination updates before subsequent reads.
            return `case ${hex(raw)}: ${loads} ${writeback?`R[${base}]=_typedBase + ${4*multiple.length}; `:""}break;`;
        });
        // Cartridge LDM bus addresses are aligned, but the non-loaded
        // base writes back from its original (possibly unaligned) value.
        // Unmatched inputs execute the exact stock IR, including SRAM.
        return {status:"guarded-typed-cart-load-multiple",reason:null,
            code:`{ int _typedBase=R[${base}], _typedEa=_typedBase & ~3; switch(_typedEa){ ${cases.join(" ")} default: { ${original} } } }`,
            width,registers:multiple,base,writeback,accepted:accepted.size,denied,admission:false};
    }
    const ea=`R[${base}]`+(delta===0?"":delta>0?` + ${delta}`:` - ${-delta}`);
    // Read the effective address exactly once, before any write to Rd
    // (including Rd==Rn). The fallback is byte-identical original IR.
    const cases=[...accepted].sort(([a],[b])=>a-b).map(([raw,proof])=>{
        return `case ${hex(raw)}: R[${dst}]=${read(raw,proof,width,"_typedEa")}; break;`;
    });
    return {status:"guarded-typed-cart-load",reason:null,code:`{ int _typedEa=${ea}; switch(_typedEa){ ${cases.join(" ")} default: { ${original} } } }`,
        width, dst, base, delta, accepted:accepted.size,denied,admission:false};
}
module.exports={lower};
