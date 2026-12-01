"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../heap-lz77-assets");
const dir=process.argv[2],ROM=0x08000000;
for(const [id,entry,parent,fn,alloc,wrap,src] of [
    [0,0x220,0,0x420,0x500,0x540,0x700],[1,0x260,0x320,0x470,0x570,0x5a8,0x800]]){
    const b=Buffer.alloc(0xb00),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v));
    const bl=(p,d)=>{const x=d-p-4;h(p,0xf000|((x>>12)&2047));h(p+2,0xf800|((x>>1)&2047));};
    const lit=(p,r,a,v)=>{h(p,0x4800|(r<<8)|((a-((p+4)&~3))/4));w(a,v);};
    const len=id?19:13,cell=0x03006100+id*0x400,visible=cell+4,config=cell+8,pool=entry+0x40;
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,ROM+entry+1);
    if(parent){
        seq(entry,[0xb081,0,0x2000,0x9000,0x2003,0x2200,0x2300,0,0,0x2779,0xe7fe]);
        lit(entry+2,1,pool,ROM+src);bl(entry+14,parent);
        seq(parent,[0xb5f0,0x464f,0x4646,0xb4c0,0xb082,0x1c0c,0x1c15,0x9909,0x0600,0x0e00,
            0x4680,0x041b,0x0c1b,0x4699,0x0609,0x0e0f,0,0x8830,0x281f,0xd81f,0x1c20,0xa901,0,0,
            0x9c01,0,0x600c,0xb002,0xbcc0,0x46b0,0x46b9,0xbcf0,0xbc02,0x4708]);
        lit(parent+32,6,parent+0x70,config);bl(parent+44,fn);
        lit(parent+50,1,parent+0x74,visible);
    }else{
        lit(entry,1,pool,visible);lit(entry+2,0,pool+4,ROM+src);
        bl(entry+4,fn);h(entry+8,0x2779);h(entry+10,0xe7fe);
    }
    seq(fn,[0xb530,0x1c05,0x7868,0x7008,0x78a8,0x7048,0x78e8,0x7088,0x2000,0x70c8,0x6808,
        0,0,0x1c04,0x2c00,0xd003,0x1c28,0x1c21,0,0,0x1c20,0xbc30,0xbc02,0x4708]);
    bl(fn+22,alloc);bl(fn+36,wrap);h(wrap,0xdf11);h(wrap+2,0x4770);
    lit(alloc,0,alloc+0x30,cell);h(alloc+2,0x6800);h(alloc+4,0x4770);
    w(src,(len<<8)|0x10);
    const bytes=Array.from({length:len},(_,i)=>(0xf0+71*i+id)&255);
    for(let i=0,j=src+4;i<len;i++){if(i%8===0)b[j++]=0;b[j++]=bytes[i];}
    const a=api.prepare(b);
    assert.equal(a.assets.get(ROM+src).data.length,len);
    assert.equal(a.readers.size,3);assert.equal(a.swis.size,1);
    for(const m of [
        x=>x.writeUInt16LE(0x7888,fn+8),x=>x.writeUInt16LE(0xdf12,wrap),
        x=>x.writeUInt16LE(0xd005,fn+30),x=>x.writeUInt32LE(ROM+src+1,pool+(parent?0:4)),
        x=>x.writeUInt8(0x11,src),x=>x.writeUInt8(0x80,src+4),
        x=>x.writeUInt16LE(0x2100,entry+4)
    ].slice(0,parent?7:6)){const bad=Buffer.from(b);m(bad);assert.equal(api.prepare(bad).assets.size,0);}
    const stackCall=0x8c0+id*0x40,stackSrc=0xa10+id*0x20;
    lit(stackCall,0,stackCall+20,ROM+stackSrc);h(stackCall+2,0xa905);bl(stackCall+4,fn);
    b.copy(b,stackSrc,src,src+4+len+Math.ceil(len/8));
    assert.deepEqual(Array.from(api.prepare(b).assets.get(ROM+stackSrc).data),bytes);
    const wrongStack=Buffer.from(b);wrongStack.writeUInt16LE(0xa005,stackCall+2);
    assert.equal(api.prepare(wrongStack).assets.has(ROM+stackSrc),false);
    const worldAsset=0xac0;
    b.copy(b,worldAsset,src,src+4+len+Math.ceil(len/8));
    assert.equal(api.prepare(b).assets.has(ROM+worldAsset),false);
    assert.deepEqual(Array.from(api.prepare(b,[{heap:fn,source:ROM+worldAsset}]).assets.get(ROM+worldAsset).data),bytes);
    assert.equal(api.prepare(b,[{heap:fn+2,source:ROM+worldAsset}]).assets.has(ROM+worldAsset),false);
    const badWorld=Buffer.from(b);badWorld.writeUInt8(0x80,worldAsset+4);
    assert.equal(api.prepare(badWorld,[{heap:fn,source:ROM+worldAsset}]).assets.has(ROM+worldAsset),false);
    fs.writeFileSync(`${dir}/heap-lz-${id}.gba`,b);
    fs.writeFileSync(`${dir}/heap-lz-${id}.expect`,[cell,visible,ROM+src,...bytes].join(" ")+"\n");
    // Another compiler can keep the compressed source in a temporary
    // register, even while preparing a different literal or stack argument.
    const renamed=Buffer.from(b);
    const move=(dst,src)=>0x4600|(dst&7)|((dst&8)<<4)|(src<<3);
    if(parent){
        const words=[0xb081,0,move(8,2),0x2000,0x9000,0x2003,0x2200,0x2300,move(1,8),0,0,0x2779,0xe7fe];
        words.forEach((v,i)=>renamed.writeUInt16LE(v,entry+2*i));
        renamed.writeUInt16LE(0x4a00|((pool-((entry+6)&~3))/4),entry+2);
        const delta=parent-(entry+18)-4;
        renamed.writeUInt16LE(0xf000|((delta>>12)&2047),entry+18);
        renamed.writeUInt16LE(0xf800|((delta>>1)&2047),entry+20);
    }else{
        const words=[0,0x1c10,0,0,0,0x2779,0xe7fe];
        words.forEach((v,i)=>renamed.writeUInt16LE(v,entry+2*i));
        renamed.writeUInt16LE(0x4a00|((pool+4-((entry+4)&~3))/4),entry);
        renamed.writeUInt16LE(0x4900|((pool-((entry+8)&~3))/4),entry+4);
        const delta=fn-(entry+6)-4;
        renamed.writeUInt16LE(0xf000|((delta>>12)&2047),entry+6);
        renamed.writeUInt16LE(0xf800|((delta>>1)&2047),entry+8);
    }
    // Use a real overlapping back-reference: repeat one byte (direct)
    // or a three-byte pattern (queued) through the end of the output.
    const period=parent?3:1,repeat=len-period;
    renamed[src+4]=0x80>>>period;
    for(let i=0;i<period;i++)renamed[src+5+i]=bytes[i];
    renamed[src+5+period]=(repeat-3)<<4;
    renamed[src+6+period]=period-1;
    const expanded=Array.from({length:len},(_,i)=>bytes[i%period]);
    assert.deepEqual(Array.from(api.prepare(renamed).assets.get(ROM+src).data),expanded);
    for(const instruction of [0x2200,0xe000,0x6812,move(parent?8:0,15)]){
        const bad=Buffer.from(renamed);
        bad.writeUInt16LE(instruction,entry+(parent?4:2));
        assert.equal(api.prepare(bad).assets.has(ROM+src),false);
    }
    fs.writeFileSync(`${dir}/heap-lz-${id+2}.gba`,renamed);
    fs.writeFileSync(`${dir}/heap-lz-${id+2}.expect`,[cell,visible,ROM+src,...expanded].join(" ")+"\n");

}
console.log("PASS direct and queued allocated LZ77 callers, aliases and 21 mutations");
