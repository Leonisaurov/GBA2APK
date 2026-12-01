"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),api=require("../crt-resource-audit");
const dir=process.argv[2],ROM=0x08000000;
for(let i=0;i<6;i++){
    const b=Buffer.alloc(0x900),w=(p,...v)=>v.forEach((x,k)=>b.writeUInt32LE(x>>>0,p+4*k));
    const h=(p,...v)=>v.forEach((x,k)=>b.writeUInt16LE(x,p+2*k));
    const entry=0x180+i*48,table=entry+56,installer=0x440+i*24,src=0x640+i*64,dst=0x03000180+i*128,
        callback=0x600+(i&1)*16,target=ROM+callback+(i&1),bytes=i>=4?44:40;
    w(0,0xea000000|((entry-8)>>2));b[0xb2]=0x96;
    if(i<2){
        w(entry,0xe28f4030,0xe8b40007,0xe3500000,0x1f0b0000,0x1afffffb,
            0xe59f2010,0xe1a0e00f,0xe12fff12,0xeafffffe,0,0,ROM+installer+1);
        w(table,ROM+src,dst,0x8400000a,0,0,0);
    }else{
        const t=entry+16,copy=0x350+i*32;
        const bl=(p,q)=>{const delta=q-p-4;h(p,0xf000|(delta>>12&2047),0xf800|(delta>>1&2047));};
        w(entry,0xe59f0000,0xe12fff10,ROM+t+1);
        h(t,0x4907,0x4a08,0x4c08);
        w(t+32,ROM+src,dst,dst+bytes);
        bl(t+6,copy);bl(t+10,installer);h(t+14,0xe7fe);
        h(copy,0x1aa3,0x2003,0x181b,0x4383,0xd003,0xc901,0xc201,0x3b04,0xd1fb,0x4770);
    }
    h(installer,0x4b01,0x4902,i&1?0x6019:0x600b,0x4770);
    w(installer+8,i&1?0x03007ffc:dst,i&1?dst:0x03007ffc);
    if(i<4){
        w(src,0xe59f0018,0xe3a01a01,0xe1c010b2,0xe59f0010,0xe5901000,0xe2811001,
            0xe5801000,0xe12fff1e,0x04000200,0x02000030);
    }else{
        w(src,0xe59f001c,0xe3a01a01,0xe1c010b2,0xe59f2014,0xe52de004,0xe28fe000,
            0xe12fff12,0xe49de004,0xe12fff1e,0x04000200,target);
        if(i&1){h(callback,0x4802,0x6801,0x3101,0x6001,0x4770,0x46c0);w(callback+12,0x02000030);}
        else w(callback,0xe59f000c,0xe5901000,0xe2811001,0xe5801000,0xe12fff1e,0x02000030);
    }
    const plan=x=>i<2?api.closedPlans(x).map(p=>p.rows[0].bank):api.proveArmStartupBanks(x);
    const p=plan(b);
    assert.equal(p.length,1);assert.deepEqual(p[0].entryPoints,[dst]);
    if(i>=4){
        assert.deepEqual(p[0].externalTargets,[target]);
        assert.deepEqual(p[0].guardedCalls,[{offset:24,reg:2,target}]);
        for(const [at,v] of [[src+20,0xe28fe004],[src+28,0xe49de008],[src+40,0x04000000]]){
            const m=Buffer.from(b);m.writeUInt32LE(v,at);assert.equal(plan(m).length,0);
        }
    }
    for(const [at,value,width] of [[installer+(i&1?8:12),0x03007ff8,4],
        [installer+(i&1?12:8),dst|1,4],[installer+4,0x601b,2],[installer+6,0x4700,2]]){
        const m=Buffer.from(b);
        if(width===4)m.writeUInt32LE(value,at);else m.writeUInt16LE(value,at);
        assert.equal(plan(m).length,0);
    }
    if(dir){
        fs.writeFileSync(`${dir}/crt-irq-${i}.gba`,b);
        fs.writeFileSync(`${dir}/crt-irq-${i}.expect`,`${dst} ${i>=4?dst+40:0}\n`);
    }
}
console.log("PASS Thumb IRQ installers prove ARM RAM roots through typed tables and word-copy loops; including bounded ARM/Thumb callback targets; altered forms rejected");
