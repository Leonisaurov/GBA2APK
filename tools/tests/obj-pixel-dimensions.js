"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),{pixelDimensions}=require("../obj-pivot-layout");
const dir=process.argv[2],ROM=0x08000000;
const widths=[[8,16,32,64],[16,32,32,64],[8,8,16,32]],heights=[[8,16,32,64],[8,8,16,32],[16,32,32,64]];
for(const [id,p,table] of [[0,0x240,0x440],[1,0x2ae,0x530]]){
    const b=Buffer.alloc(0x900), h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p),
        seq=(p,x)=>x.forEach((v,i)=>h(p+2*i,v)),pool=(p+152)&~3,secondPool=id?pool+4:pool;
    const l=(q,at)=>0x4a00|((at-((q+4)&~3))/4),shape=[0x0989,0x00c9,0x7868,0x0980,0x0140,0x1809];
    w(0,0xea00007e);b[0xb2]=0x96;w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,ROM+p+1);
    seq(p,[0xb5f0,0x464f,0x4646,0xb4c0,0x1c05,0x1c0e,0x4690,0x78e9,0x0688,0x0ec7,
        0x2080,0x0100,0x4681,0x454e,0xd017,l(p+30,pool),...shape,0x1889,0x6808,0x0204,0x0400]);
    seq(p+78,[0x45c8,0xd019,l(p+82,secondPool),0x78e9,...shape,0x3204,0x1889,0x6808,0x0204,0x0400,0xe7fe]);
    h(p+134,0xe7fe);w(pool,ROM+table);w(secondPool,ROM+table);
    for(let s=0;s<3;s++)for(let z=0;z<4;z++){
        const at=table+8*(s*4+z);w(at,widths[s][z]);w(at+4,heights[s][z]);
    }
    b[table+96]=0xfd;
    assert.deepEqual([...pixelDimensions(b).keys()],[ROM+p+46,ROM+p+102]);
    for(const edit of [x=>x.writeUInt16LE(0x0980,p+32),x=>x.writeUInt16LE(0x3208,p+98),
        x=>x.writeUInt32LE(ROM+table+4,secondPool),x=>x.writeUInt32LE(ROM+p+44,pool),
        x=>x.writeUInt32LE(8,table+88),x=>x.writeUInt32LE(64,table+20)]){
        const m=Buffer.from(b);edit(m);assert.equal(pixelDimensions(m).size,0);
    }
    fs.writeFileSync(dir+'/obj-pixels-'+id+'.gba',b);
    fs.writeFileSync(dir+'/obj-pixels-'+id+'.expect',String(ROM+table)+'\n');
}
console.log("PASS relocated OAM width and height readers with shared or separate pool literals");
