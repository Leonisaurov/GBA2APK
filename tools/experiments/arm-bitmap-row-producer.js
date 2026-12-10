"use strict";
// Audit-only: a dense Mode 3 scanline initialized as repeated BGR555 plus
// a distinct last pixel. This is a runtime producer, not a cartridge bitmap.
const ROM=0x08000000;
function inspect(b,p,banks){
    const w=i=>b.readUInt32LE(i),fit=(i,n)=>i>=0xc0&&i+n<=b.length,
        op=(i,x,mask=0xffffffff)=>((w(i)&mask)>>>0)===(x>>>0),
        eq=(i,s)=>fit(i,4*s.length)&&s.every((x,j)=>x===null||w(i+4*j)===x),
        lit=(i,r)=>{if(!op(i,0xe59f0000|(r<<12),0xfffff000))return null;
            const a=i+8+(w(i)&4095);return fit(a,4)?{a,v:w(a)}:null;},
        imm=x=>{const rot=((x>>>8)&15)*2,v=x&255;return ((v>>>rot)|(v<<(32-rot)))>>>0;};
    if((p&3)||!eq(p,[0xe3a01301,0xe3a0c000,0xe3a03c01,0xe92d4030,0xe3a02406,0xe1c132b0,0xe1a0300c,null,null,
        0xe1c1e0b0,0xe1c1c2b2,0xe1c1c2b4,0xe1c1c2b6,null,0xe2833001,null,0xe0c200b2,0x1afffffb,
        0xe3a01301,null,0xe3a0e405,0xe3a03000,null,0xe1d110b6,null,0xe1c45dbe,0xe1ce00b0])||
        !op(p+52,0xe24dd000,0xfffff000)||!op(p+60,0xe3530000,0xfffff000)||
        !op(p+76,0xe3e05000,0xfffff000))return null;
    const mode=lit(p+28,14),color=lit(p+32,0),edge=lit(p+88,4),run=imm(w(p+60)),last=(~imm(w(p+76)))&65535;
    if(!mode||!color||!edge||mode.v!==0x403||color.v>0x7fff||last>0x7fff||last===color.v||
        run!==239||edge.v+222!==0x06000000+2*run)return null;
    const refs=[mode.a,color.a,edge.a];
    if(new Set(refs).size!==refs.length||refs.some(a=>a>=p&&a<p+108))return null;
    const owners=banks.filter(x=>x.dst>=0x03000000&&x.end<=0x03008000&&x.dst<x.end&&
        [p,p+104,...refs].every(i=>ROM+i>=x.src&&ROM+i+4<=x.src+(x.end-x.dst)));
    if(owners.length!==1)return null;
    return {source:ROM+p,installed:owners[0].dst+ROM+p-owners[0].src,
        layout:"mode3-row",width:run+1,runs:[{count:run,bgr555:color.v},{count:1,bgr555:last}],backdrop:color.v};
}
module.exports={inspect};
