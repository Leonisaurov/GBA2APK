"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs");
const api=require("../q8-sine-lowering"),ROM=0x08000000;
const wrapped=[
    {ops:[0x2380,0x3406,0x009b,0x429c,0xdb00,0x2400,null,0x0062,0x5ed3,0x12db],literal:6,read:8,rd:3},
    {ops:[0x9b0e,0x3306,0x001a,0x930e,0x2380,0x009b,0x429a,0xdb01,0x2300,0x930e,0x9a0e,null,0x0052,0x5ed4,0x12e3],literal:11,read:13,rd:4},
];
const reference=Array.from({length:512},(_,i)=>Math.trunc(4096*Math.sin(i*Math.PI/256)));
const java=fs.readFileSync(require("node:path").resolve(__dirname,"../../java/src/com/gba2apk/game/Game.java"),"utf8");
const quarter=java.match(/Q12_SINE_QUARTER=\{([\s\d,]+)\}/)[1].trim().split(",").filter(a=>a.trim()).map(Number);
assert.deepEqual(quarter,reference.slice(0,129));
for(const [a,b,table] of [[0x200,0x346,0x502],[0x316,0x238,0x660]]){
    const image=Buffer.alloc(0xc00),base=ROM+table;
    for(let i=0;i<512;i++)image.writeInt16LE(reference[i],table+2*i);
    image.writeUInt32LE(0xbeefaced,table+1024);
    for(const [i,p] of [a,b].entries()){
        const f=wrapped[i],pc=p+2*f.literal,pool=(p+0x40)&~3;
        f.ops.forEach((op,n)=>image.writeUInt16LE(op??(0x4b00|((pool-((pc+4)&~3))/4)),p+2*n));
        image.writeUInt32LE(base,pool);
    }
    const both=api.prepareQ12(image);
    assert.equal(both.size,2);
    assert.equal(api.prepare(image).size,0); // Q8 never consumes Q12
    for(const [i,p] of [a,b].entries()){
        const f=wrapped[i], site=ROM+p+2*f.read;
        assert.equal(both.get(site),`R[${f.rd}]=g.q12SineHalf(R[3],R[2],0x${base.toString(16)});`);
        for(const [position,value] of [
            [f.read,0x5ad0|f.rd], // LDRH, not LDRSH
            [f.read+1, f.ops[f.read+1]-0x800], // LSR, not ASR
            [i===0?4:7,0xda00], // different signed/unsigned branch path
            [i===0?5:8,0x2301], // no reset to exact zero
        ]){
            const wrong=Buffer.from(image);wrong.writeUInt16LE(value,p+2*position);
            assert.equal(api.prepareQ12(wrong).has(site),false);
        }
        const wrongBase=Buffer.from(image);wrongBase.writeUInt32LE(base+2,(p+0x40)&~3);
        assert.equal(api.prepareQ12(wrongBase).has(site),false);
    }
    for(const i of [128,255,256,384,511]){
        const wrong=Buffer.from(image);wrong.writeInt16LE(reference[i]+1,table+2*i);
        assert.equal(api.prepareQ12(wrong).size,0);
    }
    const changedNeighbor=Buffer.from(image);changedNeighbor.writeUInt32LE(0xcafe0bad,table+1024);
    assert.deepEqual(api.prepareQ12(changedNeighbor),both);
    for(let i=0;i<512;i++){
        const phase=i&255,q=quarter[phase<=128?phase:256-phase],sample=i>=256&&q?-q:q;
        assert.equal(sample,reference[i]);
    }
}
assert.equal(reference[384]>>11,-2);
assert.notEqual(reference[384]>>>11,-2);
console.log("PASS two relocated signed Q12 paths, 512 samples and scoped fallback");

for(const [p,table] of [[0x212,0x604],[0x316,0x5a0]]){
    const img=Buffer.alloc(0xc00),base=ROM+table, pool=(p+0x80)&~3;
    for(let i=0;i<512;i++)img.writeInt16LE(reference[i],table+2*i);
    img.writeUInt32LE(base,pool);
    const a=[0x80da,0x83da,null,0x0042,0x5ed2,0x0053,0x189b,0x131b,0x2b03,0xd100],
        b=[0x68e2,null,0x0052,0x5ed0,0x22f8,0x7a26,0x00b3,0x18e3,0x589a,0x4692,0x22f0,0x589b,0x3308,0x0fdf,0x18ff,0x12c0];
    for(const [ops,at,read,shift,rd] of [[a,p,4,7,2],[b,p+0x40,3,15,0]]){
        ops.forEach((op,i)=>img.writeUInt16LE(op??(0x4b00|((pool-((at+2*i+4)&~3))/4)),at+2*i));
        const site=ROM+at+2*read;
        assert.equal(api.prepareQ12(img).get(site),`R[${rd}]=g.q12SineHalf(R[3],R[2],0x${base.toString(16)});`);
        for(const i of [0,read,shift]){
            const corrupt=Buffer.from(img);corrupt.writeUInt16LE(ops[i]^0x800,at+2*i);
            assert.equal(api.prepareQ12(corrupt).has(site),false);
        }
        const corrupt=Buffer.from(img);corrupt.writeUInt16LE(1,table+1022);
        assert.equal(api.prepareQ12(corrupt).has(site),false);
    }
    assert.equal(api.prepareQ12(img).size,2);
}
console.log("PASS relocated Q12 fixed-point object consumers and exact signed operands");
for(const [p,table] of [[0x270,0x604],[0x2b6,0x5a8]]){
    const image=Buffer.alloc(0xc00),base=ROM+table,pool=(p+0x40)&~3;
    reference.forEach((v,i)=>image.writeInt16LE(v,table+2*i));
    const ops=[0x4659,0x22dc,0x588a,null,0x0052,0x5ed3,0x12db,0x0018,0x9306];
    ops.forEach((v,i)=>image.writeUInt16LE(v??(0x4b00|((pool-((p+10)&~3))/4)),p+2*i));
    image.writeUInt32LE(base,pool);
    const site=ROM+p+10;
    assert.equal(api.prepareQ12(image).get(site),`R[3]=g.q12SineHalf(R[3],R[2],0x${base.toString(16)});`);
    for(const [i,x] of [[0,0x4651],[2,0x5882],[5,0x5ad3],[6,0x0adb]]){
        const q=Buffer.from(image);q.writeUInt16LE(x,p+2*i);assert.equal(api.prepareQ12(q).size,0);
    }
}
console.log("PASS exact relocated scene-phase signed sine consumers");
const phases=[
    [[0x22b2,0x0052,0x58a2,null,0x0052,0x5ed3,0x12db,0x0018,0x930b],3,5,3],
    [[0x4659,0x0052,0x588a,null,0x0052,0x5ed3,0x12db,0x0018,0x9308],3,5,3],
    [[0x2b01,0xd160,0x69c2,null,0x0052,0x5ed3,0x12db,0x0018,0x9302],3,5,3],
    [[0x2705,0x9c01,0x6922,null,0x0052,0x5ed0,0x12c0,0x1945],3,5,0],
    [[0x6de2,null,0x0052,0x5ed3,0x12d8,0x6da3,0x881a],1,3,3],
    [[0x4649,0x0052,0x588a,null,0x0052,0x5ed0,0x12c0],3,5,0],
];
for(let n=0;n<2;n++){
    const image=Buffer.alloc(0x1600),table=0x900+0x82*n,base=ROM+table;
    reference.forEach((v,i)=>image.writeInt16LE(v,table+2*i));
    for(const [i,[ops,li,read,rd]] of phases.entries()){
        const at=0x240+i*0x60+n*0x42,pc=at+2*li,pool=(at+0x44)&~3;
        ops.forEach((op,j)=>image.writeUInt16LE(op??(0x4b00|((pool-((pc+4)&~3))/4)),at+2*j));
        image.writeUInt32LE(base,pool);
        const site=ROM+at+2*read;
        assert.equal(api.prepareQ12(image).get(site),`R[${rd}]=g.q12SineHalf(R[3],R[2],0x${base.toString(16)});`);
        for(const i of [0,read,read+1]){
            const q=Buffer.from(image);q.writeUInt16LE(ops[i]^0x800,at+2*i);
            assert.ok(!api.prepareQ12(q).has(site));
        }
    }
    assert.equal(api.prepareQ12(image).size,phases.length);
    image.writeUInt16LE(0xffff,table+1024);assert.equal(api.prepareQ12(image).size,phases.length);
    image.writeInt16LE(4095,table+256);assert.equal(api.prepareQ12(image).size,0);
}
console.log("PASS six additional relocated signed scene-phase consumers and whole-table/neighbor guards");

for(const [pub,read,table] of [[0x240,0x360,0x604],[0x288,0x418,0x6b6]]){
    const image=Buffer.alloc(0x1100),base=ROM+table, pool=(read+0x70)&~3,
        lit=0x4b00|((pool-((pub+12)&~3))/4),put=(at,seq)=>seq.forEach((op,i)=>image.writeUInt16LE(op,at+i*2));
    const lanes=[0x9a03,0x0412,0x0dd2,0x0050,0x3280,0x9c0c,0x05d2,0x0d92,0x5f00,0x3b01,0x5f12,
        0x3bff,0x0014,0x435c,0x0149,0x4451,0x1324,0x80cc,0x4244,0x4363,0x131b,0x81cb,0x4643,
        0x1100,0x1112,0x82c8,0x83ca];
    put(pub,[0x46da,0x4693,0x4b20,0x4699,lit,0x930c]);
    put(read,lanes);
    reference.forEach((v,i)=>image.writeInt16LE(v,table+2*i));image.writeUInt32LE(base,pool);
    const both=api.prepareQ12(image);
    assert.deepEqual([...both],[[ROM+read+16,`R[0]=g.q12SineHalf(R[4],R[0],0x${base.toString(16)});`],
                                 [ROM+read+20,`R[2]=g.q12SineHalf(R[4],R[2],0x${base.toString(16)});`]]);
    for(const [at,v] of [[pub+10,0x930d],[read+10,0x9c0d],[read+8,0x3240],[read+14,0x0d52],
        [read+16,0x5b00],[read+20,0x5b12],[read+32,0x0b24],[read+52,0x834a],[table+768,0]]){
        const bad=Buffer.from(image);bad.writeUInt16LE(v,at);assert.equal(api.prepareQ12(bad).size,0);
    }
    const bad=Buffer.from(image);bad.writeUInt32LE(base+2,pool);assert.equal(api.prepareQ12(bad).size,0);
    const neighbor=Buffer.from(image);neighbor.writeUInt16LE(0xface,table+1024);
    assert.deepEqual(api.prepareQ12(neighbor),both);
    for(const phase of [0,1,128,257,383,384,511]){
        const expectedX=reference[phase],expectedY=reference[(phase+128)&511];
        const param=(phase<<7)|127, x=((param<<16)>>>23)*2,
            y=((((param<<16)>>>23)+128)<<23)>>>22;
        assert.equal(image.readInt16LE(table+x),expectedX);
        assert.equal(image.readInt16LE(table+y),expectedY);
    }
}
assert.ok(java.includes("if(base!=expected||offset<0||offset>=1024||(offset&1)!=0)return ldrsh(base+offset);"));
console.log("PASS relocated stack-published affine Q12 sine/cosine, exact wrapping, alternate stack and signed access guards");

const sceneCorridors=[
    [[0x9b0f,0x3306,0x001a,0x930f,0x2380,0x009b,0x429a,0xdb01,0x2300,0x930f,0x9a0f,null,0x0052,0x5ed6,null,0x22ce,0x81a3,0x2300,0x12f6],11,13,18,6,3,2,14],
    [[0x2280,0x6c33,0x3306,0x0092,0x4293,0xdb00,0x2300,null,0x6433,0x005b,0x5e9b,0x12d8,0x6b73,0x9001],7,10,11,3,2,3],
    [[0x22b2,0x4445,0x46a8,0x0ff3,0x199b,0x0052,0x58a2,0x105b,0x4498,null,0x0052,0x5ed0,0x0033,0x3308,0x0fde,0x18f6,0x12c0,0x1076,0x1836],9,11,16,0,3,2],
    [[0x9b04,null,0x005b,0x5ed5,0x12ed,0x0028,0x9213],1,3,4,5,2,3],
];
for(const [start,table] of [[0x200,0x904],[0x286,0xa16]]){
    const image=Buffer.alloc(0x1200),expected=new Map(),base=ROM+table;
    reference.forEach((v,i)=>image.writeInt16LE(v,table+2*i));
    for(const [i,[ops,li,read,shift,rd,b,o,other]] of sceneCorridors.entries()){
        const at=start+0x90*i,pool=(at+0x70)&~3;
        const literal=(pc,r,target)=>(0x4800|r<<8)|((target-((pc+4)&~3))/4);
        ops.forEach((v,j)=>image.writeUInt16LE(v??literal(at+2*j,j===li?b:3,j===li?pool:pool+4),at+2*j));
        image.writeUInt32LE(base,pool);
        image.writeUInt32LE(0x12345678,pool+4);
        const site=ROM+at+2*read;
        expected.set(site,`R[${rd}]=g.q12SineHalf(R[${b}],R[${o}],0x${base.toString(16)});`);
        for(const [index,opcode] of [[0,ops[0]^1],[read,ops[read]^0x400],[shift,ops[shift]^0x800],[read-1,ops[read-1]^0x40]]){
            const invalid=Buffer.from(image);invalid.writeUInt16LE(opcode,at+index*2);
            assert.equal(api.prepareQ12(invalid).has(site),false);
        }
        if(other!==undefined){
            const invalid=Buffer.from(image);
            invalid.writeUInt16LE(literal(at+2*other,3,pool),at+2*other);
            assert.equal(api.prepareQ12(invalid).has(site),false);
        }
    }
    assert.deepEqual(api.prepareQ12(image),expected);
    for(const index of [128,256,511]){
        const invalid=Buffer.from(image);invalid.writeInt16LE(reference[index]+1,table+index*2);
        assert.equal(api.prepareQ12(invalid).size,0);
    }
    image.writeUInt16LE(0xffff,table+1024);
    assert.deepEqual(api.prepareQ12(image),expected);
}
console.log("PASS four Q12 scene offset forms in two layouts; guarded sources, lanes, shifts and neighbors");
