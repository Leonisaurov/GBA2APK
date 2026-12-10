"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),{writeSetter}=require("./irq-registrations"),
    api=require("../crt-resource-audit"),ROM=0x08000000,dir=process.argv[2];
for(let variant=0;variant<4;variant++){
    const rom=Buffer.alloc(0x1300),h=(p,...v)=>v.forEach((n,i)=>rom.writeUInt16LE(n,p+2*i)),
        w=(p,...v)=>v.forEach((n,i)=>rom.writeUInt32LE(n>>>0,p+4*i));
    const t=0x1c0+64*variant,copy=0x350,installer=0x400,veneer=0x470,boot=0x4a0,
        thunk=0x510,setter=0x600,cb0=0x790,cb1=0x7e0,src=0xa00+128*variant,
        dst=0x03000400+256*variant,table=0x03001000+256*variant,
        prefix=variant<2?0:4*variant+4,code=src+prefix;
    const bl=(p,q)=>{const d=q-p-4;h(p,0xf000|(d>>12&2047),0xf800|(d>>1&2047));};
    const armbl=(p,q)=>0xeb000000|((q-p-8)>>2&0xffffff);
    w(0,0xea00003e);rom[0xb2]=0x96;
    w(0x100,0xe59f0000,0xe12fff10,ROM+t+1);
    h(t,0x4909,0x4a0a,0x4c0a);
    w(t+40,ROM+src,dst,dst+prefix+0xb8,ROM+boot);
    bl(t+6,copy);bl(t+10,installer);h(t+14,0x4b09);bl(t+16,veneer);h(t+20,0xe7fe);
    h(copy,0x1aa3,0x2003,0x181b,0x4383,0xd003,0xc901,0xc201,0x3b04,0xd1fb,0x4770);
    h(installer,0x4b01,0x4902,0x600b,0x4770);w(installer+8,dst+prefix,0x03007ffc);h(veneer,0x4718);
    w(boot,0xe92d4000,0xe59f1018,0xe3a00002,armbl(boot+12,thunk),
        0xe3a00001,0xe59f100c,armbl(boot+24,thunk),0xe8bd4000,0xe12fff1e,0,ROM+cb1+1);
    // Place separate pools immediately after the boot function.
    w(boot+36,ROM+cb0);w(boot+40,ROM+cb1+1);
    w(boot+4,0xe59f1018);w(boot+20,0xe59f100c);
    w(thunk,0xe59fc000,0xe12fff1c,ROM+setter+1);writeSetter(rom,setter,table,variant&1);
    if(prefix){
        w(cb0,0xe3a03301,0xe3a01381,0xe59f0010,0xe59f2010,0xe58300b0,0xe58310b4,
            0xe58320b8,0xe12fff1e,dst,0xa0400000|(prefix/2-1));
        for(let i=0;i<prefix/2;i++)h(src+i*2,(i+variant)%3===0?0:65535);
    }else w(cb0,0xe59f000c,0xe5901000,0xe2811001,0xe5801000,0xe12fff1e,0x02000030);
    h(cb1,0x4802,0x6801,0x3101,0x6001,0x4770,0x46c0);w(cb1+12,0x02000034);
    // IRQ hardware ABI, with a bounded mask/target table in work RAM.
    w(code,0xe3a03301,0xe5932200,0xe5931208,0xe5833208,0xe14f0000,0xe92d400b,0xe0021822,
        0xe15320b8,0xe1822001,0xe14320b8,0xe59f2084,0xe2833c02,0xe5920004,0xe3500000,0x0a000003,
        0xe0100001,0x1a000005,0xe2822008,0xeafffff8,0xe1c310b2,0xe8bd400b,0xe5831208,0xe1a0f00e,
        0xe5922000,0xe3520000,0x0afffff8,0xe10f1000,0xe3c110df,0xe381101f,0xe129f001,
        0xe1c300b2,0xe52de004,0xe28fe000,0xe12fff12,0xe49de004,0xe3a03301,0xe5833208,0xe10f3000,
        0xe3c330df,0xe3833092,0xe129f003,0xe8bd400b,0xe5831208,0xe169f000,0xe1a0f00e,table);
    const found=api.proveArmStartupBanks(rom);
    assert.equal(found.length,1);
    assert.deepEqual(found[0].guardedCalls,[{offset:prefix+0x84,reg:2,targets:[ROM+cb0,ROM+cb1+1]}]);
    for(const [at,value] of [[code+0xb4,table+8],[code+0x44,0xe2822004],[code+0x7c,0xe52de008],
        [boot+36,0x04000020]]){
        const bad=Buffer.from(rom);bad.writeUInt32LE(value>>>0,at);
        const plans=api.proveArmStartupBanks(bad);
        if(at===boot+36&&!prefix)assert.deepEqual(plans[0].guardedCalls[0].targets,[ROM+cb1+1]);
        else assert.equal(plans.length,0);
    }
    if(prefix){
        assert.deepEqual(found[0].spans,[prefix,prefix+180]);
        for(const [at,value,width] of [[src+4,5,2],[cb0+4,0xe3a01382,4],
            [cb0+36,0xa0400004,4],[cb0+36,0xa4400005,4]]){
            const bad=Buffer.from(rom);
            if(width===2)bad.writeUInt16LE(value,at);else bad.writeUInt32LE(value>>>0,at);
            assert.equal(api.proveArmStartupBanks(bad).length,0);
        }
    }
    fs.writeFileSync(`${dir}/irq-dynamic-${variant}.gba`,rom);
    fs.writeFileSync(`${dir}/irq-dynamic-${variant}.expect`,`${table} ${ROM+cb0} ${ROM+cb1+1} ${dst} ${prefix} ${variant}\n`);
}
console.log("PASS dynamic IRQ tables join structural writers to bounded call targets; mismatches rejected");
