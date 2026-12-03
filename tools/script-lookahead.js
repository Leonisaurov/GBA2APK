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
module.exports={prove,emit};
