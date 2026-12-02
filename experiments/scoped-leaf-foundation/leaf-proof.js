"use strict";

// BUILD-TIME experiment. No generated runtime decoder. This restricted subset
// is deliberately separate from the production Thumb instruction classifier.
const u32=x=>Number.isInteger(x)&&x>=0&&x<=0xffffffff;
const range=(span,lo,hi)=>Number.isInteger(lo)&&Number.isInteger(hi)&&lo>=0&&hi>lo&&hi<=span;
const within=(regions,lo,hi)=>regions.some(([l,h])=>lo>=l&&hi<=h);
const overlaps=(a,b,c,d)=>a<d&&c<b;

function proveLeafThumb(code, spec){
    if(!Buffer.isBuffer(code)||!spec||!u32(spec.start)||!u32(spec.entry)||!(spec.entry&1)||
       (spec.start&1)||(spec.entry&~1)!==spec.start||!u32(spec.schedulerEdge)||
       spec.start>0x7fff0000||spec.schedulerEdge>0x7fffffff||
       !Number.isInteger(spec.objectSize)||spec.objectSize<1||spec.objectSize>256||
       code.length<2||code.length>128||(code.length&1)||
       !Array.isArray(spec.reads)||!Array.isArray(spec.writes)||!Array.isArray(spec.conflicts)||
       !Array.isArray(spec.publicKeys))return null;
    const alias=x=>!Array.isArray(x)||x.length!==2||!range(spec.objectSize,...x);
    if(spec.reads.some(alias)||spec.writes.some(alias))return null;
    const end=spec.start+code.length;
    if((spec.schedulerEdge&~1)>=spec.start&&(spec.schedulerEdge&~1)<end)return null;
    if(spec.publicKeys.some(k=>!u32(k)||((k&~1)>=spec.start&&(k&~1)<end)))return null;
    if(spec.conflicts.some(r=>!Array.isArray(r)||r.length!==2||!u32(r[0])||!u32(r[1])||
        r[0]>=r[1]||overlaps(r[0],r[1],spec.start,end)))return null;

    const seen=new Map();
    let invalid=false;
    function visit(pc) {
        if(invalid||seen.has(pc))return;
        if(pc<spec.start||pc+2>end||(pc&1)){invalid=true;return;}
        const x=code.readUInt16LE(pc-spec.start),op=x>>>11;
        let edges=[],mem=null,kind=null;
        const advance=()=>edges.push(pc+2);
        const branch=to=>{
            if(to<=pc){invalid=true;return;}
            edges.push(to);
        };
        const reg=rd=>rd>=1&&rd<=3;
        if(x===0x4770){kind="return-lr";}
        else if(op===4||op===5||op===6||op===7){ // MOV/CMP/ADD/SUB imm
            if(!reg((x>>>8)&7)){invalid=true;return;}
            kind="scalar";advance();
        }else if(op>=12&&op<=17){ // STR/LDR word, byte, or halfword immediate
            const rd=x&7,base=(x>>>3)&7,width=op<=13?4:op<=15?1:2;
            const at=((x>>>6)&31)*width;
            if(base!==0||!reg(rd)||!within(op&1?spec.reads:spec.writes,at,at+width)){invalid=true;return;}
            kind=(op&1)?"read":"write";mem=Object.freeze({at,width});advance();
        }else if((x>>>12)===13&&((x>>>8)&15)<14){
            kind="conditional";advance();
            branch(pc+4+((x<<24>>24)*2));
        }else if(op===28){
            kind="branch";branch(pc+4+((x<<21>>21)*2));
        }else{invalid=true;return;} // calls, IRQ/control, pools/data, and unknowns
        seen.set(pc,Object.freeze({pc,kind,edges:Object.freeze(edges),mem}));
        for(const edge of edges)visit(edge);
    }
    visit(spec.start);
    // Every byte must be explained. In particular padding/literals after a return
    // cannot be promoted to callable code by a broad entry range.
    if(invalid||2*seen.size!==code.length||![...seen.values()].some(x=>x.kind==="return-lr"))return null;
    return Object.freeze({entry:spec.entry,edge:spec.schedulerEdge,objectSize:spec.objectSize,
        sites:Object.freeze([...seen.values()].sort((a,b)=>a.pc-b.pc))});
}
module.exports={proveLeafThumb};
