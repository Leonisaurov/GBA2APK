"use strict";
// Diagnostic for a caller-supplied closed Thumb slice. Verifies physical
// opcode/edge integrity, not that the caller found every possible external
// entry, that the table is typed data, or that the effective index is bounded.
const ROM=0x08000000, sign=(x,n)=>x<<(32-n)>>(32-n);
function inspect(rom,cfg,loadPc){
    const fail=reason=>({ok:false,reason,admitted:false});
    const fit=(pc,n)=>Number.isSafeInteger(pc)&&!(pc&1)&&pc>=ROM+0xc0&&
        pc<=ROM+Math.min(rom.length,0x02000000)-n;
    if(!Buffer.isBuffer(rom)||cfg?.complete!==true||!Array.isArray(cfg.blocks)||
        !cfg.blocks.length||cfg.blocks.length>256||!Array.isArray(cfg.roots)||
        !cfg.roots.length||cfg.roots.length>cfg.blocks.length||!fit(loadPc,2))return fail("incomplete-input");
    const h=pc=>rom.readUInt16LE(pc-ROM), instr=h(loadPc);
    if((instr&0xfe00)!==0x5a00)return fail("not-register-ldrh");
    const base=instr>>>3&7, index=instr>>>6&7, dest=instr&7;
    if(base===index)return fail("ambiguous-base-register");
    const map=new Map(), owners=new Set(), pools=new Set();
    for(const b of cfg.blocks){
        if(!b||!Array.isArray(b.sites)||!b.sites.length||b.sites.length>64||
            b.provenance!=="emitted-decoder-sites"||!Array.isArray(b.edges)||b.edges.length>2||
            b.start!==b.sites[0]||map.has(b.start))return fail("block-shape");
        let cursor=b.start;
        const steps=[], edges=[];
        for(let i=0;i<b.sites.length;i++,cursor+=2){
            const pc=b.sites[i], terminal=i===b.sites.length-1;
            if(pc!==cursor||!fit(pc,2)||owners.has(pc))return fail("instruction-owner");
            owners.add(pc);
            const op=h(pc), rd=op>>>8&7;
            if((op&0xf800)===0x4800){
                const pool=((pc+4)&~3)+4*(op&255);
                if(!fit(pool,4))return fail("literal-pool-bounds");
                const value=rom.readUInt32LE(pool-ROM);
                // Keep literal identity (not just numeric equality) at merges.
                pools.add(pool);steps.push({pc,rd,fact:fit(value,2)?{pc,pool,value}:null});
            }else if((op&0xf800)===0x2000){steps.push({pc,rd,fact:null});}
            else if((op&0xffc0)===0){ // LSL immediate zero (MOV plus flags)
                steps.push({pc,rd:op&7,copy:op>>>3&7});
            }else if((op&0xe000)===0){ // immediate shifts and ADD/SUB write Rd[2:0]
                steps.push({pc,rd:op&7,fact:null});
            }else if(op===0x46c0)steps.push({pc}); // official Thumb NOP
            else if(pc===loadPc)steps.push({pc,rd:dest,fact:null});
            else if(terminal&&(op&0xf800)===0xe000)
                edges.push({site:pc,to:pc+4+2*sign(op&2047,11),kind:"encoded"});
            else if(terminal&&(op&0xf000)===0xd000&&(op>>>8&15)<14){
                edges.push({site:pc,to:pc+4+2*sign(op&255,8),kind:"encoded"},
                    {site:pc,to:pc+2,kind:"fallthrough"});
            }else if(!(terminal&&op===0x4770))return fail("unsupported-opcode");
            if(terminal&&steps.at(-1)?.pc===pc)edges.push({site:pc,to:pc+2,kind:"split"});
        }
        if(edges.length!==b.edges.length||edges.some(e=>b.edges.filter(a=>a?.to===e.to&&a?.kind===e.kind&&
            a?.site===e.site&&a?.provenance==="authenticated-native-edge").length!==1))return fail("native-edge-mismatch");
        map.set(b.start,{steps,edges});
    }
    if(!owners.has(loadPc)||new Set(cfg.roots).size!==cfg.roots.length||cfg.roots.some(k=>!map.has(k))||
        [...map.values()].some(b=>b.edges.some(e=>!map.has(e.to))))return fail("incomplete-edges");
    if([...pools].some(p=>owners.has(p)||owners.has(p+2)))return fail("literal-overlaps-emitted-code");
    // Meet over incoming paths: a register remains known only when every
    // received predecessor carries the same original literal definition.
    const incoming=new Map(), todo=[];
    const merge=(key,next)=>{
        const old=incoming.get(key);
        const joined=old?old.map((x,r)=>next[r]?.pc===x?.pc?x:null):next.slice();
        if(!old||old.some((x,r)=>x!==joined[r])){incoming.set(key,joined);todo.push(key);}
    };
    for(const key of cfg.roots)merge(key,Array(8).fill(null));
    let witness, visited=false;
    for(let i=0;i<todo.length;i++){
        if(todo.length>9*map.size)return fail("analysis-budget");
        const key=todo[i], b=map.get(key), state=incoming.get(key).slice();
        for(const s of b.steps){
            if(s.pc===loadPc){visited=true;witness=state[base];}
            if(s.rd!==undefined)state[s.rd]=s.copy===undefined?s.fact:state[s.copy];
        }
        for(const e of b.edges)merge(e.to,state);
    }
    if(!visited||!witness)return fail(visited?"base-not-dominated":"load-unreachable");
    return {ok:true,admitted:false,scope:"literal base within caller-asserted closed Thumb slice only",
        loadPc,base,index,...witness};
}
module.exports={inspect};
