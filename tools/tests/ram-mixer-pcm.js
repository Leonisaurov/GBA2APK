"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),api=require("../ram-mixer-pcm");
const out=process.argv[2],ROM=0x08000000;
for(const variant of [0,1]){
    const rom=Buffer.alloc(0x6000),h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v>>>0,p),
        seq=(p,list)=>list.forEach((x,i)=>h(p+2*i,x)),
        wrapper=0x300+variant*0x10,kernel=0x2000+variant*0xc0,
        dest=0x03000000+variant*0x200,bank={source:ROM+kernel,dest,bytes:0x200,instructions:[]},
        shortRelay=0x530+variant*0x20,fullRelay=shortRelay+12,
        size=1200+variant*8,from=0x3040+variant*0xb00,
        init=0x900+variant*0x48,dataPool=init+0x90,secondFrom=from+size,secondSize=64;
    function ldr(p,r,slot,data){
        h(p,0x4800|(r<<8)|((slot-((p+4)&~3))/4));w(slot,data);
    }
    function bl(p,to){const d=to-p-4;seq(p,[0xf000|(d>>12&2047),0xf800|(d>>1&2047)]);}
    function mixer(at,full){
        const codes=[0xe92d0ff0,0xe59f5000,0xe1a08003];
        if(full)codes.push(0xe8911e00);
        for(let n=9;n<=12;n++)codes.push(0xe0d060f2,0xe0057446,0xe1a06c06,0xe1876446,
            full?0xe0200296+((n<<16)|(n<<12)):0xe0000296+(n<<16));
        codes.push(0xe8a11e00,0xe2588004,full?0x1affffe7:0x1affffe8,0xe8bd0ff0,0xe12fff1e);
        codes[1]+=codes.length*4-12;
        for(const [i,v] of codes.entries()){
            w(at+i*4,v);
            bank.instructions.push({offset:at+i*4-kernel,width:4,thumb:false});
        }
        w(at+4*codes.length,4095);
    }
    mixer(kernel,false);mixer(kernel+0x100,true);
    for(const [rel,off] of [[shortRelay,0],[fullRelay,0x100]]){
        seq(rel,[0x4778,0xe7fd]);w(rel+4,0xe51ff004);w(rel+8,dest+off);
    }
    seq(wrapper,[0xb5f0,0xaf03,0xb083,0x9301,0x000c,0x0005,0x2024,0x5c28,0x0081,0,
        0x9102,0x5840,0x6861,0x68a6,0x1980,0x0a00,0x68bb,0x4281,0xd804,0x7e20,0x2800,0xd024,
        0x68e0,0x0046,0x3524,0x0a30,0x6821,0x1808,0x2114,0x5e61,0x1109,0x9101,0x2b00,0xd007,0,
        0x9b02,0x58cb,0x0011,0x9a01,0,0,0xe006,0,0x9b02,0x58cb,0x0011,0x9a01,0,0,0x7828,0x0080]);
    ldr(wrapper+18,0,wrapper+0xa0,ROM+0x600);ldr(wrapper+68,1,wrapper+0xa4,ROM+0x630);
    ldr(wrapper+84,1,wrapper+0xa8,ROM+0x660);
    bl(wrapper+78,shortRelay);bl(wrapper+94,fullRelay);
    if(!variant){
        // Code schedules phase and bounds before committing sample address.
        seq(init,[0x6119,0x60d8,0x6098,0,0x6058,0x9859,0x38fc,0x8298,
            0x0090,0xa9a0,0x580a,0x1c52,0x500a,0,0x6018]);
        ldr(init+6,0,dataPool,size);ldr(init+26,0,dataPool+4,ROM+from);
    }else{
        // Same layout with different registers; compact safe tail margin.
        seq(init,[0x6121,0x60e2,0x60a2,0x9959,0x39fc,0x82a1,0,0x1f89,0x6061,
            0x0099,0xaaa0,0x5853,0x1c5b,0x5053,0,0x6021]);
        ldr(init+12,1,dataPool,size);ldr(init+28,1,dataPool+4,ROM+from);
    }
    const alt=init+0x40;
    // Independent pointer-first descriptor for another sample.
    seq(alt,[0,0x600a,0,0x2301,0x770b,0,0x618b,0x2300,0x82cb,0x604a,0x608b,0x60cb,0x9a65,0x610a]);
    ldr(alt,2,dataPool+8,ROM+secondFrom);ldr(alt+4,2,dataPool+12,secondSize);ldr(alt+10,3,dataPool+16,0);
    [0,10,13,34,92,0x8000,0xffff,0xd800,0xfffe].forEach((x,i)=>h(from+2*i,x));
    for(let p=from+18;p<secondFrom+secondSize;p+=2)h(p,(p*677+variant*331)&65535);
    const proof=api.prepare(rom,[bank]);
    assert.equal(proof.sites.size,8);
    assert.deepEqual(proof.groups[0],[{address:ROM+from,bytes:size,length:size-6*variant},
        {address:ROM+secondFrom,bytes:secondSize,length:secondSize}]);
    for(const [where,op] of [[wrapper+54,0x1800],[fullRelay,0x4770],[kernel+12,0xe5906000],[kernel+4*28,4094]]){
        const bad=Buffer.from(rom);bad.writeUInt32LE(op>>>0,where);assert.equal(api.prepare(bad,[bank]).sites.size,0);
    }
    for(const [where,op] of [[dataPool,size+1],[dataPool+4,ROM+kernel],[dataPool+4,ROM+from+2],
                [dataPool+4,ROM+secondFrom-4],[init,0x6000]]){
        const bad=Buffer.from(rom);bad.writeUInt16LE(op&65535,where);
        assert.ok(!api.prepare(bad,[bank]).groups[0]?.some(row=>row.address===ROM+from));
    }
    if(out){
        const dest=path.join(out,"pcm-"+variant);fs.mkdirSync(dest);
        api.emit(dest,rom,proof.groups);
        const e=[];
        for(const sample of proof.groups[0]){
            e.push(sample.address,sample.bytes,sample.length);
            for(let i=0;i<sample.bytes;i+=2)e.push(rom.readInt16LE(sample.address-ROM+i));
        }
        fs.writeFileSync(path.join(dest,"expected"),e.join(" ")+"\n");
    }
}
if(out){
    const stub=Buffer.alloc(0x6000);
    stub.writeUInt32LE(0xea00007e,0);stub[0xb2]=0x96;
    stub.writeUInt32LE(0xeafffffe,0x200);
    fs.writeFileSync(path.join(out,"stub.gba"),stub);
}
console.log("PASS signed PCM array/descriptor and relocated dual-kernel proofs, two variants and 18 rejecting mutations");
