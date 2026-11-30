"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),{prepareTemplates}=require("../window-layout");
const dir=process.argv[2],ROM=0x08000000;
for(const [id,code,tab,bp] of [[0,0x240,0x720,0xa80],[1,0x310,0x810,0xb40]]){
    const b=Buffer.alloc(0xe00),h=(a,x)=>b.writeUInt16LE(x,a),w=(a,x)=>b.writeUInt32LE(x>>>0,a),
        seq=(p,ops)=>ops.forEach((x,i)=>h(p+i*2,x)),entry=code+2,pool=code+0x60,l=entry+6,n=3+id;
    w(0,0xea00007e);b[0xb2]=0x96;w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,ROM+(id?code:entry)+1);
    if(!id)seq(entry,[0x0048,0x1840,0x00c0,0,0x6921,0x1880,0xc8a4,0xc1a4,0xc8a8,0xc1a8,0x6920,0x4682,0x6967,0x7861,0x428e,0xe7fe]);
    else{
        h(code,0x6921);
        seq(entry,[0x006b,0x1958,0x00c0,0,0x1841,0x1880,0xc8c4,0xc1c4,0xc8c4,0xc1c4,0x2600,0x7862,0x6920,0x4682,0x4698,0x6967,0xe7fe]);
    }
    h(l,0x4a00|((pool-((l+4)&~3))/4));w(pool,ROM+tab);
    const expected=[];
    for(let i=0;i<n;i++){
        const opt=bp+i*16,style=bp+0x70+(i&1)*8,label=bp+0x90+(i&1)*8,cb=bp+0xb0+i*8;
        w(opt,0x02004120+i*0x100);w(label,ROM+label+24);seq(cb,[0x4770,0x46c0,0x46c0]);
        const row=[65535,ROM+style,0,ROM+opt,ROM+label,ROM+cb+1];
        row.forEach((v,j)=>w(tab+i*24+j*4,v));expected.push(...row);
    }
    const r=prepareTemplates(b);
    assert.equal(r.plans[0].length,n);assert.equal(r.sites.size,2);assert.equal(r.targets.size,1);
    for(const m of [x=>x.writeUInt16LE(0xc8a0,entry+12),x=>x.writeUInt32LE(0,tab+24),x=>x.writeUInt32LE(1,tab+32),
        x=>x.writeUInt32LE(ROM+bp+1,tab+16),x=>x.writeUInt32LE(0x04000000,bp+16)]){
        const x=Buffer.from(b);m(x);assert.equal(prepareTemplates(x).sites.size,0);
    }
    fs.writeFileSync(`${dir}/window-template-${id}.gba`,b);
    fs.writeFileSync(`${dir}/window-template-${id}.expect`,[id,ROM+tab,n,...expected].join(" ")+"\n");
}
console.log("PASS two scoped menu configuration copy arms and ten rejecting mutations");
