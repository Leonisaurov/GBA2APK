"use strict";

const {inspect}=require("./arm-closed-relative-table");
const {translateARM,disasmARM}=require("./arm");
const {lower}=require("./java_backend");
const B=0x08000000;
function stage(rom,stock,budget){
    const deny=reason=>Object.freeze({status:"indeterminate",reason,admission:false,blocks:stock});
    const proof=inspect(rom);
    if(!proof)return deny("closed-rom-proof");
    if(!Array.isArray(stock)||!Number.isSafeInteger(budget)||budget<1)
        return deny("inventory");
    const keys=new Map(),armSites=new Set(),dispatch=new Set();
    const w=a=>rom.readUInt32LE(a-B);
    const effect=(pc)=>translateARM(w(pc),pc)?.replace(/goto gba_dispatch;/g,"return;");
    for(const b of stock){
        if(!Number.isSafeInteger(b?.key)||keys.has(b.key)||!Array.isArray(b.lines))
            return deny("inventory");
        keys.set(b.key,b);
        if(b.key&1||b.aliasOf!==undefined)continue;
        for(let i=0;i<b.lines.length;i++){
            const m=/^\s*\/\* (0x[0-9a-f]+):/i.exec(b.lines[i]);
            if(m){
                const pc=Number(m[1]);
                armSites.add(pc);
                if((pc===proof.site-4||pc===proof.site)&&
                   b.lines[i+1]?.trim()===`R[15] = 0x${(pc+8).toString(16)}u;`&&
                   b.lines[i+2]?.trim()===effect(pc))dispatch.add(pc);
            }
        }
    }
    for(let pc=proof.begin;pc<=proof.site;pc+=4)
        if(!armSites.has(pc))return deny("stock-corridor");
    if(dispatch.size!==2)return deny("stock-dispatch-effects");
    const moves=proof.edges.filter(({from})=>from!==B&&
        (from<proof.begin||from>proof.site));
    const tail=new Map(moves.map(row=>[row.from,row.to]));
    const pending=[...proof.targets,proof.fallback],seen=new Set(), additions=[];
    while(pending.length){
        const pc=pending.pop();
        if(seen.has(pc))continue;
        seen.add(pc);
        if(!tail.has(pc))return deny("tail");
        if(keys.has(pc)){
            const old=keys.get(pc);
            if(old.aliasOf!==undefined||!armSites.has(pc))return deny("existing-head");
            // Preserve the original pre-emission graph as well as all
            // emitted lines. Follow all exits of a reused stock block.
            if(!Array.isArray(old.succs)||!old.succs.length||
               old.succs.some(e=>e.thumb||!tail.has(e.addr)))
                return deny("existing-exits");
            pending.push(...old.succs.map(e=>e.addr));
            continue;
        }
        let cursor=pc, n=0, exits=[];
        const lines=[];
        for(;;){
            if(!tail.has(cursor)||++n>64)return deny("tail");
            const op=w(cursor), body=effect(cursor);
            if(!body)return deny("arm-translation");
            lines.push(`  /* 0x${cursor.toString(16)}: ${disasmARM(op,cursor)} */`,
                `  R[15] = 0x${(cursor+8).toString(16)}u;`,`  ${body}`);
            exits=tail.get(cursor);
            if((op&0x0f000000)===0x0a000000){
                if((op>>>28)!==14)return deny("predicated-tail-needs-stock-grouping");
                // Match stock accounting, which breaks before incrementing
                // the loop count for an unconditional terminal instruction.
                n=Math.max(1,n-1);
                break;
            }
            cursor+=4;
            if(keys.has(cursor)||proof.targets.includes(cursor)||cursor===proof.fallback){
                lines.push(`  R[15] = 0x${cursor.toString(16)}u;`,"  return;");
                break;
            }
        }
        try{for(const line of lines)lower(line,pc);}catch{return deny("java-lowering");}
        additions.push(Object.freeze({key:pc,lines:Object.freeze(lines),ninstr:n,
            succs:Object.freeze(exits.map(addr=>Object.freeze({addr,thumb:false})))}));
        pending.push(...exits);
    }
    if(!additions.length)return deny("no-new-heads");
    if(stock.length+additions.length>budget)return deny("budget");
    const projected=stock.concat(additions),all=new Map(projected.map(b=>[b.key,b]));
    const origin=keys.get(proof.begin), metadata=[];
    const immutable=(x)=>Object.freeze(x);
    const pcLine=pc=>`R[15] = 0x${(pc+8).toString(16)}u;`;
    const instructionPrefix=(raw,pcs,expected)=>{
        if(!Array.isArray(raw)||raw.length<pcs.length*3)return null;
        return pcs.every((pc,i)=>pc>=B&&pc+4<=B+rom.length&&raw[i*3]?.trim()===`/* 0x${pc.toString(16)}: ${disasmARM(w(pc),pc)} */`&&
            raw[i*3+1]?.trim()===pcLine(pc)&&raw[i*3+2]?.trim()===expected(pc))
            ?immutable(pcs.slice()):null;
    };
    const corridor=Array.from({length:(proof.site-proof.begin)/4+1},(_,i)=>proof.begin+i*4);
    const cells=immutable(proof.entries.map((e,i)=>immutable({
        slot:i,address:proof.table+i*4,physicalOffset:(proof.table+i*4)&(proof.table>>>24===2?0x3ffff:0x7fff),
        bank:proof.table>>>24,offset:e.offset,literal:e.literal,nextKey:e.target
    })));
    const inline=new Map(proof.entries.map((e,i)=>[proof.begin+4+i*8,
        `R[${(w(proof.begin+4+i*8)>>>12)&15}] = 0x${(e.offset>>>0).toString(16)}u;`]));
    const prefix=origin?.lines.length===corridor.length*3&&instructionPrefix(origin.lines,
        corridor,pc=>inline.get(pc)??effect(pc));
    if(!prefix)return deny("exact-corridor-effects");
    const edge=(sourceKey,ins,nextKey,kind,instructions,extra={})=>
        immutable({sourceKey,instruction:ins,nextKey,kind,instructions,...extra});
    const guard=proof.site-8;
    const common={indexRegister:proof.index,tableAddress:proof.table,cells};
    metadata.push(edge(proof.begin,guard,proof.fallback,"unsigned-outside",
        immutable(prefix.slice(0,-2)),common));
    for(const cell of cells)metadata.push(edge(proof.begin,proof.site,cell.nextKey,"relative-case",
        prefix,{...common,cell}));
    for(const key of seen){
        const b=all.get(key), pcs=[];
        for(let off=0;off<b.lines.length&&/^\s*\/\*/.test(b.lines[off]);off+=3)
            pcs.push(key+off/3*4);
        const exact=instructionPrefix(b.lines,pcs,effect);
        if(!exact?.length)return deny("exact-tail-effects");
        const last=exact[exact.length-1],op=w(last),isBranch=(op&0x0f000000)===0x0a000000;
        if(!exact.every(pc=>tail.has(pc))||
           exact.slice(0,-1).some(pc=>tail.get(pc).length!==1||tail.get(pc)[0]!==pc+4))
            return deny("nonlinear-tail-prefix");
        const rest=b.lines.slice(exact.length*3).map(x=>x.trim());
        if(isBranch?(op>>>28)!==14||rest.length:
            rest.length!==2||rest[0]!==`R[15] = 0x${(last+4).toString(16)}u;`||rest[1]!=="return;")
            return deny("exact-tail-exit");
        const exits=tail.get(last);
        if(exits.length!==1||b.succs?.length!==1||b.succs[0].thumb||b.succs[0].addr!==exits[0]||!all.has(exits[0]))
            return deny("tail-edge-disagreement");
        metadata.push(edge(key,last,exits[0],isBranch?"arm-branch":"arm-fallthrough",exact));
    }
    return Object.freeze({status:"candidate-closed-arm-table",admission:false,proof,
        transitionMetadata:immutable(metadata),additions:Object.freeze(additions),blocks:Object.freeze(projected)});
}
module.exports={stage};
