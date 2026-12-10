"use strict";
const find=require("./halfword-candidates");
const BASE=0x08000000,HEADER=0xc0,IWRAM=0x03000000;

function prepare(rom){
    const sites=new Map(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const available=(p,n)=>p>=HEADER&&p+n<=rom.length;
    if(!available(HEADER,62))return sites;
    const setup=[0xb500,0x1c02,0x4900,0x1c50,0x6008,0x4b00,0x2001,0x4043,0x4800,0x4900,0x1a40,0x03c0,0xe00c];
    const loop=[0x8818,0x8010,0x3302,0x3202,0x1e48,0x0400,0x0c01,0x2900,0xd1f6,0xbc01,0x4700];
    for(const site of find(rom,0xffff,0x8818,HEADER+40,rom.length-21)){
        const start=site-40;
        if(!available(start,62)||!setup.every((op,i)=>
            ((op&0xf800)===0x4800?h(start+2*i)&0xff00:h(start+2*i))===op)||
            !loop.every((op,i)=>h(site+2*i)===op))continue;
        const refs=[4,10,16,18].map(off=>{
            const p=start+off;
            return ((p+4)&~3)+(h(p)&255)*4;
        });
        if(refs.some(p=>!available(p,4)||p>=start&&p<start+26||p>=site&&p<site+22))continue;
        const [descriptor,from,to,again]=refs.map(w),raw=from-BASE-1;
        if(descriptor<IWRAM||descriptor>=0x03007ffc||(descriptor&3)||!(from&1)||again!==from||to-from!==4||
            !available(raw,4)||h(raw)!==0x7800||h(raw+2)!==0x4770||
            raw<site+22&&raw+4>start||refs.includes(raw))continue;
        const hx=n=>"0x"+n.toString(16);
        sites.set(BASE+site,{resume:BASE+site+18,body:`if(R[1]==2&&R[3]==${hx(from-1)}&&g.installStackFlashReader(R[2],${hx(descriptor)})){
            R[2]+=4; R[3]+=4; R[0]=R[1]=0; g.alu(10,1,0,0,true,false,false);
            R[15]=${hx(BASE+site+18)}; return;
        }`});
        if(sites.size>=32)break;
    }
    return sites;
}
module.exports={prepare};
