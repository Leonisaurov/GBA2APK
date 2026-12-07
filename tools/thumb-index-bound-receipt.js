"use strict";
const {proveTransferEntry}=require("./aot-transfer-dominance.js");

// Prove an unsigned selector bound up to the first indexed dispatch, in an
// explicitly owned Thumb interval with caller-enumerated entries. This proves
// neither ownership nor table contents/destinations, and grants no emission.
const ROM=0x08000000, sign=(x,n)=>(x<<(32-n))>>(32-n);
function inspect(rom,{start,end,roots,entry,selector,limit}={}){
    const fail=reason=>({ok:false,admitted:false,reason});
    const fits=(p,n)=>Number.isSafeInteger(p)&&!(p&1)&&p>=start&&p<=end-n;
    if(!Buffer.isBuffer(rom)||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||
        (start&1)||(end&1)||start<ROM+0xc0||end>ROM+Math.min(rom.length,0x2000000)||
        end-start<8||end-start>512||!fits(entry,8)||
        !Number.isInteger(selector)||selector<0||selector>7||
        !Number.isInteger(limit)||limit<2||limit>64||
        !Array.isArray(roots)||roots.length<1||roots.length>8||
        new Set(roots).size!==roots.length||roots.some(x=>!fits(x,2)))return fail("shape");
    const h=p=>rom.readUInt16LE(p-ROM);
    const load=h(entry+4), dest=load&7, base=load>>>3&7, ix=load>>>6&7;
    const literal=op=>(op&0xff00)===(0x4800|base<<8),
        shift=op=>op===(0x0080|selector<<3|ix);
    if((load&0xfe00)!==0x5800||new Set([dest,base,ix,selector]).size!==4||
        h(entry+6)!==(0x4687|dest<<3)||
        !(literal(h(entry))&&shift(h(entry+2))||shift(h(entry))&&literal(h(entry+2))))
        return fail("transfer-shape");
    const r="r"+selector, blocks=new Map(), owners=new Map(), todo=[...roots];
    for(let i=0;i<todo.length;i++){
        const p=todo[i];
        if(blocks.has(p))continue;
        if(!fits(p,2))return fail("open-edge");
        let bytes=2, preservesSelector=true, guard;
        let edges=[];
        const edge=(to,outcome)=>edges.push(outcome===undefined?{to}:{to,outcome});
        const op=h(p), cond=op>>>8&15;
        if(p===entry)bytes=8;
        else if(p>entry&&p<entry+8)return fail("interior-entry");
        else if((op&0xff00)===(0x2800|selector<<8)&&
            (op&255)===limit-1&&fits(p,4)&&[0xd800,0xd900].includes(h(p+2)&0xff00)){
            bytes=4;
            const br=h(p+2), hi=(br>>>8&15)===8;
            edge(p+6+2*sign(br&255,8),hi?"fail":"pass");
            edge(p+4,hi?"pass":"fail");
            guard={selector:r,limit,op:"unsigned-lt"};
        }else if((op&0xf800)===0xe000)edge(p+4+2*sign(op&2047,11));
        else if((op&0xf000)===0xd000&&cond<14){
            edge(p+4+2*sign(op&255,8));edge(p+2);
        }else if(op===0x46c0||(op&0xf800)===0x2000||(op&0xf800)===0x2800){
            preservesSelector=(op&0xf800)!==0x2000||(op>>>8&7)!==selector;
            edge(p+2);
        }else return fail("unsupported-opcode");
        for(let q=p;q<p+bytes;q+=2){
            if(owners.has(q))return fail("overlapping-decode");
            owners.set(q,p);
        }
        blocks.set(p,{start:p,end:p+bytes,edges,preservesSelector,...(guard?{guard}:{})});
        todo.push(...edges.map(e=>e.to));
    }
    const result=proveTransferEntry({complete:true,roots,blocks:[...blocks.values()]},
        {entry,end:entry+8,selector:r,limit});
    return {...result,admitted:false};
}
module.exports={inspect};
