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
    const speed=0x500+id*0x5c,table=0x600+id*0x20,configPtr=0x03002400+id*8,slot=speed+0x3c;
    const lit=(p,r,a)=>h(p,0x4800|(r<<8)|((a-((p+4)&~3))/4));
    seq(speed,[0xb500,0,0x681a,0x7d11,0x0748,0x0f40,0x2802,0xd905,0x2008,0x4240,0x4008,0x2101,0x4308,0x7510,0,
        0x6818,0x7d00,0x0740,0x0f40,0x1840,0x7800,0xbc02,0x4708]);
    lit(speed+2,3,slot);w(slot,configPtr);lit(speed+28,1,slot+4);w(slot+4,ROM+table);
    b.set([8,4,1],table);w(0xdfc,ROM+speed+1);
    assert.match(prepareTemplates(b).sites.get(ROM+speed+40),/textSpeedIndex/);
    const bad=Buffer.from(b);bad[table+1]=7;
    assert.equal(prepareTemplates(bad).sites.has(ROM+speed+40),false);
    const fonts=0x660+id*0x20,rows=0x8e0+id*0x50,fc=3+id;
    seq(fonts,[0xb510,0x0600,0x0e04,0x2300,0x4803,0x1d02,0x1c01,0x6808,0x4284,0xd103,0x6810,0xe007,0,0,
        0x3208,0x3108,0x3301,0x2b00|fc-1,0xd9f3,0x2000,0xbc10,0xbc02,0x4708]);
    w(fonts+24,ROM+rows);w(0xde0,ROM+fonts+1);
    const f=[];
    for(let i=0;i<fc;i++){
        const dst=0xc90+8*i,id=2*i+1;
        seq(dst,[0xb500,0xbc01,0x4700]);w(rows+8*i,id);w(rows+8*i+4,ROM+dst+1);f.push(id,ROM+dst+1);
    }
    const fontProof=require("../window-layout").prepareFonts;
    assert.equal(fontProof(b).plans[0].length,fc);
    const same=Buffer.from(b);same.writeUInt32LE(1,rows+8);
    assert.equal(fontProof(same).sites.size,0);
    fs.writeFileSync(`${dir}/window-template-${id}.gba`,b);
    fs.writeFileSync(`${dir}/window-template-${id}.expect`,[id,ROM+tab,n,...expected,ROM+speed,configPtr,ROM+table,ROM+fonts,ROM+rows,fc,...f].join(" ")+"\n");
}
console.log("PASS two scoped menu configuration copy arms and ten rejecting mutations");
