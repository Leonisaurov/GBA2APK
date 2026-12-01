"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),api=require("../crt-resource-audit");
const dir=process.argv[2],ROM=0x08000000;
for(let i=0;i<2;i++){
    const b=Buffer.alloc(0x900),w=(p,...v)=>v.forEach((x,k)=>b.writeUInt32LE(x>>>0,p+4*k));
    const h=(p,...v)=>v.forEach((x,k)=>b.writeUInt16LE(x,p+2*k));
    const entry=0x180+i*48,table=entry+56,installer=0x420+i*24,src=0x660+i*64,dst=0x03000180+i*128;
    w(0,0xea000000|((entry-8)>>2));b[0xb2]=0x96;
    w(entry,0xe28f4030,0xe8b40007,0xe3500000,0x1f0b0000,0x1afffffb,
        0xe59f2010,0xe1a0e00f,0xe12fff12,0xeafffffe,0,0,ROM+installer+1);
    w(table,ROM+src,dst,0x8400000a,0,0,0);
    h(installer,0x4b01,0x4902,i?0x6019:0x600b,0x4770);
    w(installer+8,i?0x03007ffc:dst,i?dst:0x03007ffc);
    w(src,0xe59f0018,0xe3a01a01,0xe1c010b2,0xe59f0010,0xe5901000,0xe2811001,
        0xe5801000,0xe12fff1e,0x04000200,0x02000030);
    const p=api.closedPlans(b);
    assert.equal(p.length,1);assert.deepEqual(p[0].rows[0].bank.entryPoints,[dst]);
    for(const [at,value,width] of [[installer+(i?8:12),0x03007ff8,4],
        [installer+(i?12:8),dst|1,4],[installer+4,0x601b,2],[installer+6,0x4700,2]]){
        const m=Buffer.from(b);
        if(width===4)m.writeUInt32LE(value,at);else m.writeUInt16LE(value,at);
        assert.equal(api.closedPlans(m).length,0);
    }
    if(dir){
        fs.writeFileSync(`${dir}/crt-irq-${i}.gba`,b);
        fs.writeFileSync(`${dir}/crt-irq-${i}.expect`,`${dst}\n`);
    }
}
console.log("PASS two Thumb IRQ vector installers prove ARM RAM roots and reject eight altered forms");
