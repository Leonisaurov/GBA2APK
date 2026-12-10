"use strict";
const ROM=0x08000000, HEADER=0xc0, hex=n=>"0x"+n.toString(16);

// Optional adjunct to an independently proved mode-2 button-wait callback.
// Only nominate the current script cursor read. The conditional stack-cursor
// read is a different operation and has no authority from this proof.
function prove(rom,{tag,width,contextSlot}){
    if(!Number.isInteger(tag)||!(tag&1)||width!==164||!Number.isInteger(contextSlot))return null;
    const p=tag-ROM-1;
    const fit=(a,n)=>a>=HEADER&&a<=rom.length-n;
    const h=a=>rom.readUInt16LE(a);
    const eq=(a,...v)=>fit(a,v.length*2)&&v.every((x,i)=>h(a+2*i)===x);
    const ram=(a,n)=>(a>=0x02000000&&a<=0x02040000-n)||(a>=0x03000000&&a<=0x03008000-n);
    const lit=(a,r)=>{
        if(!fit(a,2)||(h(a)&0xff00)!==(0x4800|(r<<8)))return null;
        const at=((a+4)&~3)+4*(h(a)&255);
        return fit(at,4)?{at,value:rom.readUInt32LE(at)}:null;
    };
    const bl=a=>fit(a,4)&&(h(a)&0xf800)===0xf000&&(h(a+2)&0xf800)===0xf800?
        a+4+((h(a)<<21)>>9)+2*(h(a+2)&2047):-1;
    if(!fit(p,width)||!eq(p,0xb510)||!eq(p+4,0x8dc1,0x2001,0x4008,0x2800,0xd13d,
        0x2002,0x4008,0x2800,0xd139)||!eq(p+24,0x6820)||
        !eq(p+30,0x0600,0x0e00,0x2801,0xd123,0x6820))return null;
    const keys=lit(p+2,0),slot=lit(p+22,4),q=bl(p+26);
    if(!keys||!slot||(keys.value&1)||(contextSlot&3)||!ram(keys.value,48)||
        !ram(contextSlot,4)||slot.value!==contextSlot||q<p+width&&p<q+48||
        !eq(q,0xb500,0x1c02,0x6890,0x7800,0x2803,0xd107,0x7811,0x3901,0x0089,
            0x1c10,0x300c,0x1840,0x6800,0x7800,0x386b,0x0600,0x0e00,0x2801,
            0xd801,0x2001,0xe000,0x2000,0xbc02,0x4708))return null;
    return {site:ROM+q+6,returnLink:(ROM+p+30)|1};
}

// Bind to a generated command-start accessor that has ordinary rb fallback.
// Never pass the broader byte reader: it also owns immediate operand lanes.
function emit(proof,index){
    if(!proof||!Number.isInteger(index)||index<0||index>127)return null;
    const link=hex(proof.returnLink);
    return "{int ctx=R[2];if(R[14]=="+link+"&&g.copyStackWord(0)=="+link+
        "&&(ctx&3)==0&&((ctx>=0x02000000&&ctx<=0x0203fff4)||(ctx>=0x03000000&&ctx<=0x03007ff4)))"+
        "R[0]=NativeScriptRecords.command"+index+"(g,R[0]);else R[0]=g.rb(R[0]);}";
}

// Optional second read of the LOOKAHEAD helper, scoped to one compact
// standard call and its independently admitted post-return command.
function proveParent(rom,{compact,wait}={}){
    if(!compact||!wait)return null;
    const {base,end,parent,continuation,child,cart,buttonReturnCursor,records}=compact;
    const button=records?.find(x=>x.kind==="button-wait"),ret=records?.find(x=>x.kind==="return"),
        standard=records?.find(x=>x.kind==="standard");
    const y=button?.nativeYield,proof=y&&prove(rom,y);
    const fit=(a,n)=>Number.isInteger(a)&&a>=ROM+HEADER&&a<=ROM+rom.length-n;
    const b=a=>rom.readUInt8(a-ROM),w=a=>rom.readUInt32LE(a-ROM);
    const installed=r=>r&&fit(r.offset,1)&&Number.isInteger(r.opcode)&&r.opcode===b(r.offset)&&
        base+4*r.opcode<end&&r.target===w(base+4*r.opcode)&&(r.target&1);
    if(!proof||!fit(base,end-base)||end<=base||(base&3)||(end&3)||
        !fit(parent,9)||!fit(child,8)||!fit(cart,4)||(cart&3)||w(cart)!==child||
        standard?.offset!==parent+6||button?.offset!==child+6||!installed(standard)||!installed(button)||
        ret?.offset!==child+7||ret.offset!==buttonReturnCursor||ret.opcode!==3||!installed(ret)||
        continuation!==parent+8||continuation!==wait.offset||!installed(wait)||
        parent<child+8&&child<parent+9)return null;
    return {...proof,parentSite:proof.site+20,contextSlot:y.contextSlot,
        child:ret.offset,childOpcode:ret.opcode,parent:wait.offset,parentOpcode:wait.opcode};
}

function peekGuard(proof,width){
    const link=hex(proof.returnLink),ctx=hex(proof.contextSlot);
    return "R[14]=="+link+"&&g.copyStackWord(0)=="+link+"&&(scopedCtx&3)==0&&"+
        "((scopedCtx>=0x02000000&&scopedCtx<=0x02040000-"+width+")||(scopedCtx>=0x03000000&&scopedCtx<=0x03008000-"+width+"))&&"+
        "g.copyStackWord("+ctx+"-R[13])==scopedCtx";
}

function emitChild(proof,index){
    if(!proof||!Number.isInteger(proof.child))return null;
    const fallback=index===undefined?"R[0]=g.rb(R[0]);":emit(proof,index);
    if(!fallback)return null;
    const child=hex(proof.child);
    return "{int scopedCtx=R[2];if("+peekGuard(proof,12)+"&&R[0]=="+child+
        "&&g.copyStackWord(scopedCtx+8-R[13])=="+child+")"+
        "R[0]=g.readProvedCartByte(R[0],"+hex(proof.childOpcode)+");else "+fallback+"}";
}

function ownerCheck(owner){
    if(owner===undefined)return "";
    return owner&&[owner.plan,owner.index].every(x=>Number.isInteger(x)&&x>=0&&x<=16384)?
        `&&NativeScriptRecords.ownerMatches${owner.plan}(g,${owner.index})`:null;
}
function emitParent(proof){
    if(!proof||!Number.isInteger(proof.parentSite)||ownerCheck(proof.owner)===null)return null;
    const child=hex(proof.child),parent=hex(proof.parent);
    return "{int scopedCtx=R[2],depth=0;if("+peekGuard(proof,88)+"&&R[0]=="+parent+
        "&&g.copyStackWord(scopedCtx+8-R[13])=="+child+"&&g.copyStackWordAvailable(scopedCtx-R[13])"+
        "&&(depth=(g.copyStackWord(scopedCtx-R[13])&255))>=1&&depth<=19&&R[1]==4*(depth-1)"+
        "&&g.copyStackWord(scopedCtx+12+R[1]-R[13])=="+parent+ownerCheck(proof.owner)+")"+
        "R[0]=g.readProvedCartByte(R[0],"+hex(proof.parentOpcode)+");else R[0]=g.rb(R[0]);}";
}
// The two native loads are shared across all standard compact messages
// in this engine. A late install must stage the whole unique receipt set
// together, never let a later parent replace an earlier guard.
function provedPairs(rows){
    if(!Array.isArray(rows)||rows.length<1||rows.length>32)return null;
    const first=rows[0];
    if(!first)return null;
    const canonical=new Map();
    for(const x of rows){
        if(!x||!["site","parentSite","returnLink","contextSlot","child","childOpcode","parent","parentOpcode"]
            .every(k=>Number.isInteger(x[k])&&x[k]>=0)||
            x.site!==first.site||x.parentSite!==first.parentSite||x.parentSite!==x.site+20||
            x.returnLink!==first.returnLink||!(x.returnLink&1)||x.contextSlot!==first.contextSlot||
            (x.contextSlot&3)||x.childOpcode!==3||x.parentOpcode>255||ownerCheck(x.owner)===null)return null;
        const old=canonical.get(x.parent);
        if(old&&(old.child!==x.child||old.parentOpcode!==x.parentOpcode||ownerCheck(old.owner)!==ownerCheck(x.owner)))return null;
        if(!old)canonical.set(x.parent,x);
    }
    return [...canonical.values()].sort((a,b)=>a.parent-b.parent);
}

function emitParents(rows){
    const ps=provedPairs(rows);
    if(!ps)return null;
    if(ps.length===1)return emitParent(ps[0]);
    const routes=ps.map(p=>{
        const parent=hex(p.parent);
        return "case "+parent+":if(g.copyStackWord(scopedCtx+8-R[13])=="+hex(p.child)+
            "&&g.copyStackWord(scopedCtx+12+R[1]-R[13])=="+parent+ownerCheck(p.owner)+")"+
            "R[0]=g.readProvedCartByte(R[0],"+hex(p.parentOpcode)+");else R[0]=g.rb(R[0]);break;";
    }).join("");
    return "{int scopedCtx=R[2],depth=0;if("+peekGuard(ps[0],88)+
        "&&g.copyStackWordAvailable(scopedCtx-R[13])&&(depth=(g.copyStackWord(scopedCtx-R[13])&255))>=1"+
        "&&depth<=19&&R[1]==4*(depth-1)){switch(R[0]){"+routes+"default:R[0]=g.rb(R[0]);break;}}else R[0]=g.rb(R[0]);}";
}

function emitChildren(rows,index){
    const ps=provedPairs(rows);
    if(!ps)return null;
    const children=[...new Map(ps.map(p=>[p.child,p])).values()].sort((a,b)=>a.child-b.child);
    if(children.length===1)return emitChild(children[0],index);
    const fallback=index===undefined?"R[0]=g.rb(R[0]);":emit(ps[0],index);
    if(!fallback)return null;
    return "{int scopedCtx=R[2],active=0;if("+peekGuard(ps[0],12)+
        "&&(active=g.copyStackWord(scopedCtx+8-R[13]))==R[0]&&("+
        children.map(p=>"active=="+hex(p.child)).join("||")+
        "))R[0]=g.readProvedCartByte(R[0],3);else "+fallback+"}";
}
module.exports={prove,emit,proveParent,emitParent,emitChild,emitParents,emitChildren};
