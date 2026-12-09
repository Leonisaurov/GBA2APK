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
    return Object.freeze({status:"candidate-closed-arm-table",admission:false,proof,
        additions:Object.freeze(additions),blocks:Object.freeze(stock.concat(additions))});
}
module.exports={stage};
