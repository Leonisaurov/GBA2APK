"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),dir=process.argv[2],
    prove=require("../direct-sound-tables").pairedFifoOffsets,ROM=0x08000000;
for(const [id,start,table,profile,mode,ix,tab,ctl,out,src,fifo,sReg,dReg,cnt,object,disp,diff] of [
    [0,0x248,0x6ac,[176,304,560],2,0,2,1,0,3,0,2,2,4,5,36,34],
    [1,0x2b2,0x7d0,[128,320,768],6,5,2,3,5,4,0,1,1,7,3,84,38]
]){
    // The byte producer runs before the DMA register address in the
    // fixture, so use a separate object register in the second layout.
    const obj=id?0:object,b=Buffer.alloc(0xa00),
        w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p),
        ops=(p,v)=>v.forEach((n,i)=>h(p+2*i,n)),pool=0x524,ram=0x02003300,source=0x02005000,
        p=start+20,control=id?0xf640:0xb640;
    const lit=(p,r,q)=>h(p,0x4800|r<<8|(q-((p+4)&~3))/4);
    w(0,0xea00007e);b[0xb2]=0x96;w(0x200,0xe59fc000);w(0x204,0xe12fff1c);w(0x208,ROM+start+1);
    const zero=id?2:0;
    lit(start,obj,pool);w(pool,ram);
    ops(start+2,[0x2000|zero<<8,0x2000|mode<<8|disp,0x5c00|mode<<6|obj<<3|mode]);
    lit(start+8,ctl,pool+4);w(pool+4,0x040000c6);h(start+10,0x8000|ctl<<3|zero);
    lit(start+12,cnt,pool+8);w(pool+8,control);h(start+14,0x8000|ctl<<3|cnt);
    lit(start+16,src,pool+12);w(pool+12,source);h(start+18,0x46c0);
    h(p,0x0080|mode<<3|ix);lit(p+2,tab,pool+16);w(pool+16,ROM+table);
    ops(p+4,[0x5800|ix<<6|tab<<3|out,0x1800|out<<6|src<<3|out,
        0x2002|sReg<<8,0x5000|sReg<<6|ctl<<3|out,ctl<<3|fifo,0x3800|fifo<<8|diff,
        0x2006|dReg<<8,0x5000|dReg<<6|ctl<<3|fifo,0x8180|ctl<<3|cnt,0xe7fe]);
    for(let i=0;i<3;i++){w(table-12+4*i,profile[i]);w(table+4*i,profile[i]);}
    w(table+12,32);
    const r=prove(b);assert.equal(r.count,1);assert.deepEqual([...r.sites.keys()],[ROM+p+4]);
    for(const edit of [
        x=>x.writeUInt32LE(profile[1]+16,table-8),
        x=>x.writeUInt16LE(0x46c0,start+6),
        x=>x.writeUInt32LE(0x040000d2,pool+4),
        x=>x.writeUInt16LE(0x3804|fifo<<8,p+14),
        x=>x.writeUInt16LE(0x46c0,p+20)
    ]){
        const bad=Buffer.from(b);edit(bad);assert.equal(prove(bad).count,0);
    }
    fs.writeFileSync(dir+"/fifo-offset-"+id+".gba",b);
    fs.writeFileSync(dir+"/fifo-offset-"+id+".expected",
        [ram+disp,source,ROM+table,0x040000c6-diff,control,...profile].join(" ")+"\n");
}
console.log("PASS two independent FIFO offset profiles and 10 incompatible consumer variants rejected");
