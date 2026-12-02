"use strict";
// Audit only. A stack-built unsigned halfword ramp feeding BGxX's low
// halfword is not a ROM asset. Preserve ARM instructions and DMA timing.
const ROM=0x08000000;
const imm=op=>{const r=((op>>>8)&15)*2,v=op&255;return ((v>>>r)|(v<<(32-r)))>>>0;};
function inspect(b,p,banks){
    const fit=(o,n)=>o>=0xc0&&o+n<=b.length, w=o=>b.readUInt32LE(o),
        match=(o,opcode,mask=0xffffffff)=>((w(o)&mask)>>>0)===(opcode>>>0),
        eq=(o,ops)=>fit(o,ops.length*4)&&ops.every((v,i)=>v===null||w(o+4*i)===v),
        literal=(o,reg)=>{if(!match(o,0xe59f0000|(reg<<12),0xfffff000))return null;
            const pool=o+8+(w(o)&4095);return fit(pool,4)&&!(pool>=p-56&&pool<p+88)?{pool,word:w(pool)}:null;};
    if((p&3)||!fit(p-56,144)||
       !eq(p,[0xe24d2002,0xe28cc002,0xe1e230b2,null,0xe1a03803,0xe152000c,0xe1a03823,0x1afffff9,
              0xe3a02301,null,null,0xe1d230b6,0xe1510003,0x0afffffc,0xe1d210b6,0xe582d0b0,0xe582c0b4,
              0xe58200b8,0xe59230b8,0xe3530000,0xaafffff5,0xeafffffb])||
       !eq(p-24,[0xe3a03000,null,0xe1d110b6,null,0xe1c45dbe,0xe1ce00b0])||
       !match(p-56,0xe24dd000,0xfffff000)||
       !match(p-12,0xe28dc000,0xfffff000)||!match(p+12,0xe2833000,0xfffff000))return null;
    const frame=imm(w(p-56)),top=imm(w(p-12))+2,step=imm(w(p+12)),
        dst=literal(p+36,12),ctl=literal(p+40,0);
    if(!dst||!ctl||dst.pool===ctl.pool||![0x04000028,0x04000038].includes(dst.word)||
       (ctl.word>>>16)!==0xa040||step===0||step>=65536||
       (frame&3)||(top&1)||top>=frame||top+2<frame-16)return null;
    const count=1+(top>>>1);
    if(count!== (ctl.word&65535)||count<16||count>512)return null;
    // Use only a previously proved contiguous copy; a RAM-shaped literal
    // or this byte pattern by itself does not install any executable data.
    const owners=banks.filter(x=>
        x.dst>=0x03000000&&x.end<=0x03008000&&x.dst<x.end&&
        [p-56,p+84,dst.pool,ctl.pool].every(o=>ROM+o>=x.src&&ROM+o+4<=x.src+(x.end-x.dst)));
    if(owners.length!==1)return null;
    const x=owners[0];
    return {source:ROM+p,installed:x.dst+ROM+p-x.src,count,step,destination:dst.word,dmaControl:ctl.word};
}
module.exports={inspect};
