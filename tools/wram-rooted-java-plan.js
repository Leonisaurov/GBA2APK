"use strict";

// Same-input, closed-corridor prototype. This is not a decoder at runtime,
// a Factory feature, or a license to accept externally fabricated plans.
const {inspect}=require("./arm-rooted-wram-dma-paths");
const {plan}=require("./wram-donor-thumb-plan");
const {lower}=require("./java_backend");
const ROM=0x08000000, REGISTRATION="FragmentedThumbCodeRegistration.java";
const number=Number.isSafeInteger;
const hex=n=>"0x"+n.toString(16);

function stage(rom,stock){
    const deny=reason=>Object.freeze({status:"indeterminate",reason,admission:false,blocks:stock});
    if(!Array.isArray(stock)||!stock.length)return deny("stock-inventory");
    const proof=inspect(rom);
    if(proof.status!=="proved-rooted-wram-dma-paths")return deny(proof.reason);
    const candidate=plan(rom,proof);
    if(candidate.status!=="candidate-strh-donor-thumb-plan")return deny(candidate.reason);
    const {image,heads,imageId}=candidate,{physicalBase,virtualStart,bytes,returnAddress}=image;
    const region=physicalBase>>>24, mask=region===2?0x3ffff:0x7fff, offset=physicalBase&mask;
    const keys=new Map(), code=new Set();
    for(const b of stock){
        if(!number(b?.key)||b.key<0||b.key>0xffffffff||keys.has(b.key)||
           !Array.isArray(b.lines)||!number(b.ninstr)||b.ninstr<1)return deny("stock-inventory");
        keys.set(b.key,b);
        if(b.key>>>24===region){
            const addr=(b.key&~1)&mask;
            if(addr+4*b.ninstr>mask+1||addr<offset+bytes&&offset<addr+4*b.ninstr)
                return deny("physical-dispatch-conflict");
        }
        if((b.key&1)||b.aliasOf!==undefined)continue;
        for(const line of b.lines){
            const m=/^\s*\/\* (0x[0-9a-f]+):/i.exec(line);
            if(m)code.add(Number(m[1]));
        }
    }
    if(!keys.has(returnAddress)||keys.get(returnAddress).aliasOf!==undefined)
        return deny("outer-not-emitted");
    for(const part of proof.roles.code){
        for(let a=part.start;a<part.start+part.bytes;a+=4)
            if(a!==ROM&&!code.has(a))return deny("required-arm-instruction-not-emitted");
    }
    if(heads.some(h=>keys.has(h.key)))return deny("stock-dispatch-conflict");
    const additions=heads.map(h=>{
        const lines=[`g.requireFragmentedThumbCode("${imageId}", ${hex(h.address)}, ${h.width});`,
            `/* ${hex(h.address)}: instrucción Thumb fragmentada */`];
        if(h.bind)lines.push(`if(R[${h.bind.register}] != ${hex(h.bind.value)}) { g.unsupported("retorno Thumb fragmentado no comprobado"); return; }`);
        lines.push(h.emit.replace(/goto gba_dispatch;/g,"return;"));
        return Object.freeze({key:h.key,lines:Object.freeze(lines),ninstr:1,
            succs:Object.freeze([Object.freeze({addr:h.edge.address,thumb:h.edge.thumb})])});
    });
    try{for(const b of additions)for(const line of b.lines)lower(line,b.key);}catch{return deny("java-lowering");}

    const entries=[...heads].sort((a,b)=>a.address-b.address).flatMap(h=>[hex(h.address),String(h.width)]);
    const signatures=candidate.signatures;
    const byDestination=new Map();
    for(const signature of signatures){
        const dest=(signature.destination&mask)|((region&255)<<24);
        const first=byDestination.get(dest);
        // The runtime accepts alternative destination aliases, but the
        // donor's raw source and beat identity must be the same.
        if(first&&(first.source!==signature.source||first.count!==signature.count||
            first.beatSha256!==signature.beatSha256))return deny("competing-logical-donor");
        byDestination.set(dest,signature);
    }
    const rows=signatures.map(s=>
        `            new FragmentedThumbCode.Signature(${hex(s.site)}, ${hex(s.source)}, ${hex(s.destination)}, ${s.count}, "${s.beatSha256}")`);
    const source=`package com.gba2apk.game;

// Generated proof descriptor. No transfer data or guest instructions.
final class FragmentedThumbCodeRegistration {
    private FragmentedThumbCodeRegistration() {}
    static FragmentedThumbCode create() {
        return new FragmentedThumbCode("${imageId}", ${hex(physicalBase)}, ${bytes},
            ${hex(virtualStart)}, new int[]{${entries.join(", ")}},
${rows.join(",\n")});
    }
}
`;
    return Object.freeze({status:"candidate-rooted-fragmented-java-plan",reason:null,admission:false,
        imageId,physicalBase,virtualStart,bytes,returnAddress,signatures:signatures.length,
        additions:Object.freeze(additions),blocks:Object.freeze(stock.concat(additions)),
        registration:Object.freeze({file:REGISTRATION,source})});
}
module.exports={stage};
