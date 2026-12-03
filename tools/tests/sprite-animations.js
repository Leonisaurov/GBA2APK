"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),layout=require("../sprite-layout"),
    animations=require("../sprite-animations");
const dir=process.argv[2],ROM=0x08000000;
for(const [id,tpl,fn,newEntry] of [[0,0xa00,0x900,0x220],[1,0xb40,0x990,0x240]]){
    const b=Buffer.concat([fs.readFileSync(`${dir}/sprite-layout-${id}.gba`),Buffer.alloc(0x1000)]),h=(p,v)=>b.writeUInt16LE(v,p),
        w=(p,v)=>b.writeUInt32LE(v>>>0,p),seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v));
    const table=tpl+0x50,a=tpl+0x24+4,b0=tpl+0x38,tag=0x00eb;
    // Separate command streams with a finite frame/end and a repeat/back-jump.
    w(tpl+8,ROM+table);w(tpl+16,ROM+tpl+0x5c);w(tpl+0x5c,ROM+tpl+0x60);w(tpl+0x60,32767);
    // Place streams in open space; do not overwrite the OAM descriptor.
    const one=a+4,two=b0;
    w(table,ROM+one);w(table+4,ROM+two);w(table+8,0);
    w(one,(tag<<16)|id+19);w(one+4,65535);
    w(two,65533|(3<<16));w(two+4,37);w(two+8,65534);
    w(0x208,ROM+newEntry+1);
    const delta=fn-newEntry-4;
    seq(newEntry,[0xf000|((delta>>12)&2047),0xf800|((delta>>1)&2047),0x277f,0xe7fe]);
    seq(fn,[0xb500,0x1c03,0x303f,0x7801,0x2040,0x4008,0x2800,0xd01d,0x1c18,0x302a,0x7801,0x6898,
        0x0089,0x1809,0x1c18,0x302b,0x7800,0x6809,0x0080,0x1840,0x8802,0x2100,0x5e40,0x2800,
        0xbc08,0x4718]);
    seq(fn+76,[0xbc08,0x4718]);
    const check=x=>animations.prepare(x,layout.prepare(x).plans),out=check(b);
    assert.equal(out.sites.size,3);assert.equal(out.pointers.size,2);assert.equal(out.frames.size,5);
    for(const put of [
        x=>x.writeUInt16LE(0x6849,fn+34),x=>x.writeUInt16LE(0x5e48,fn+44),
        x=>x.writeUInt32LE(ROM+one+1,table),x=>x.writeUInt32LE(ROM+tpl,table),
        x=>x.writeUInt16LE(1024,one),x=>x.writeUInt16LE(256,one+2),
        x=>x.writeUInt32LE(0x0001ffff,one+4)
    ]){const bad=Buffer.from(b);put(bad);assert.equal(check(bad).sites.size,0);}
    for(const x of [0x0000fffd,0x0100fffd,0x0004fffe]){
        const bad=Buffer.from(b);bad.writeUInt32LE(x,two);assert.equal(check(bad).pointers.size,1);
    }
    const forms=[
        [7,3,[0x1c22,0x322a,0x7811,0x68a0,0x0089,0x1809,0x7818,0x6809,0x0080,0x1840,0x8800,0x4681,0x0400,0x4680,0x1401]],
        [9,3,[0x7829,0x3804,0x4008,0x7028,0x7811,0x68a0,0x0089,0x1809,0x7818,0x6809,0x0080,0x1840,0x6800,0x0281,0x0e8b,0x0241,0x0fcf]],
        [9,3,[0x1c20,0x302a,0x7801,0x68a0,0x0089,0x1809,0x1c20,0x302b,0x7800,0x6809,0x0080,0x1840,0x6800,0x0241,0x0fcb,0x0200,0x0fc2]],
        [9,3,[0x1c23,0x332a,0x7819,0x68a0,0x0089,0x1809,0x1c22,0x322b,0x7810,0x6809,0x0080,0x1840,0x6800,0x0280,0x0e80,0x7010,0x7818,0x68a1,0x0080]],
        [7,5,[0x1c20,0x302a,0x7800,0x68a1,0x0080,0x1840,0x7811,0x6800,0x0089,0x1809,0x2203,0x2300,0x5ec8,0x2800]],
        [5,3,[0x7818,0x68a1,0x0080,0x1840,0x7811,0x6800,0x0089,0x1809,0x880f,0x46b8]]
    ];
    // The extra consumers use the same validated resources from different
    // game data-flow shapes. Altering either instruction removes the sites.
    for(const [anchor,span,ops] of forms){
        const x=Buffer.from(b),loc=0xc00+id*0x40;
        ops.forEach((op,i)=>x.writeUInt16LE(op,loc+2*i));
        const at=ROM+loc+2*anchor,checkShape=check(x);
        assert.equal(checkShape.sites.size,5);
        assert.match(checkShape.sites.get(at),/pointer/);
        assert.match(checkShape.sites.get(at+2*span),/word/);
        if(ops[ops.length-2]===0x880f){
            [0x6808,0x0281,0x0e8b].forEach((op,i)=>x.writeUInt16LE(op,loc+2*(ops.length+i)));
            assert.match(check(x).sites.get(at+10),/word.*4/);
            x.writeUInt16LE(0x6810,loc+2*ops.length);
            assert.equal(check(x).sites.has(at+10),false);
        }
        x.writeUInt16LE(0x46c0,loc+2*(anchor+span));
        assert.equal(check(x).sites.size,3);
    }
    const aff=0x3300+id*0x40,affTable=0x33c0+id*0x10,checkAt=fn+100;
    w(tpl+16,ROM+affTable);w(affTable,ROM+aff);
    seq(aff,[0xff9a+id,0x102,0x4212,0,0x7ffd,3,0,0,0x7ffe,0,0,0]);
    seq(checkAt,[0x6930,0x6800,0x2200,0x5e81,0x4770]);
    const affine=check(b);
    assert.equal(affine.affinePointers.get(ROM+affTable),ROM+aff);
    assert.equal(affine.affineFrames.size,3);
    assert.match(affine.sites.get(ROM+checkAt+2),/affinePointer/);
    for(const [at,v] of [[aff+6,1],[aff+18,7],[aff+14,1]]){
        const bad=Buffer.from(b);bad.writeUInt16LE(v,at);
        assert.equal(check(bad).affinePointers.has(ROM+affTable),false);
    }
    const d=0x3600+id*0x100,dTable=d+80,thunk=d+110;
    const literal=(p,r,s,k)=>{h(p,0x4800|r<<8|((s-((p+4)&~3))/4));w(s,k);};
    seq(d,[0x2203,0x2000,0x5e09,0,0x4281,0xdd03,0,0x1888,0x0400,0x0c02,
        0,0x0411,0x1389,0x1809,0x680a,0x1c28,0x1c21]);
    literal(d+6,0,d+60,0x7ffc);literal(d+12,2,d+64,0xffff8003);literal(d+20,0,d+68,ROM+dTable);
    const hop=thunk-(d+38);seq(d+34,[0xf000|((hop>>12)&2047),0xf800|((hop>>1)&2047)]);
    h(thunk,0x4710);
    const choices=[];
    for(let i=0;i<4;i++){const f=thunk+6+6*i;w(dTable+4*i,ROM+f+1);seq(f,[0xb500,0x2000+i,0xbd00]);choices.push(ROM+f+1);}
    assert.deepEqual(check(b).dispatchSeeds.get(ROM+d+28),choices);
    const badDispatch=Buffer.from(b);badDispatch.writeUInt16LE(0xdd02,d+10);
    assert.equal(check(badDispatch).dispatchSeeds.size,0);
    const selectors=0x5300+id*0x24,expectBank=0x5500+id*0x2e,callers=0x5800+id*0x54,
        isolated=0x56c0+id*0x18,setter=0x5920+id*0x40,n=5+id,variants=3+id;
    const call=(p,t)=>{const x=t-p-4;seq(p,[0xf000|((x>>12)&2047),0xf800|((x>>1)&2047)]);};
    seq(setter,[0x1c02,0x322a,0x7011,0x303f,0x7801,0x2204,0x4311,0x2211,0x4252,0x4011,0x7001,0x4770]);
    const directionsExpected=[];
    for(let i=0;i<=variants;i++){
        const q=i===variants?isolated:selectors+i*16,row=expectBank+n*i;
        seq(q,[0x0600,0x0e00,0x4901,0x1840,0x7800,0x4770]);w(q+12,ROM+row);
        const data=Array.from({length:n},(_,j)=>4*i+(j===0?0:(j-1)%4));
        b.set(data,row);directionsExpected.push([ROM+row,data]);
        if(i>1&&i!==variants)continue;
        const at=callers+0x20*i;
        seq(at,[0x7e20,0x0700,0x0f00]);call(at+6,q);
        seq(at+10,[0x1c01,0x0609,0x0e09,0x1c20]);call(at+18,setter);
    }
    const directions=rom=>animations.directions(rom);
    assert.deepEqual([...directions(b).rows],directionsExpected);
    assert.equal(directions(b).sites.size,variants+1);
    for(const edit of [
        x=>x.writeUInt32LE(ROM+expectBank+n+1,selectors+28),
        x=>{x[expectBank+2*n+2]=0xf0;},
        x=>x.writeUInt16LE(0x6801,setter+8),
        x=>x.writeUInt16LE(0x0640,callers+2)
    ]){
        const bad=Buffer.from(b);edit(bad);assert.equal(directions(bad).sites.size,0);
    }
    const noTail=Buffer.from(b);noTail.writeUInt16LE(0x0640,callers+0x20*variants+2);
    assert.equal(directions(noTail).sites.size,variants);
    fs.writeFileSync(`${dir}/sprite-animations-${id}.gba`,b);
    fs.writeFileSync(`${dir}/sprite-animations-${id}.expect`,[ROM+table,ROM+one,ROM+two,id+19,tag,ROM+affTable,ROM+aff,id,ROM+dTable,...choices].join(" ")+"\n");
}
console.log("PASS two typed sprite animation streams, six consumer forms and 32 mutations");
for(const [f,c,base,keysAt,seqAt,fields] of [
    [0x280,0x410,0x748,0xa00,0xc00,[[1,3,0,2],[3,2,1,0],[7,0,4,3]]],
    [0x334,0x538,0x852&~3,0xad0,0xd00,[[4,0,2,1],[5,1,6,3],[4,0,7,2],[3,0,5,1]]]
]){
    const rom=Buffer.alloc(0x1800),h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v,p);
    const ops=(p,a)=>a.forEach((v,i)=>h(p+2*i,v));
    const call=(p,t)=>{const d=t-p-4;ops(p,[0xf000|d>>12&2047,0xf800|d>>1&2047]);};
    ops(f,[0xb500,0x1c02,0x4900,0xe007,0,0,0x6808,0x4290,0xd101,0x1c08,0xe004,
        0x3108,0x6808,0x2800,0xd1f6,0x2000,0xbc02,0x4708]);
    w(f+8,ROM+base);
    ops(c-8,[0x1c20,0x302a,0x7002,0x68a0]);call(c,f);
    ops(c+4,[0x1c21,0x312b,0x2800,0xd00a,0x780a,0x7903,0x429a,0xd101,0x79c0,0xe003,
        0x7943,0x429a,0xd101,0x7980,0x7008,0xbc10,0xbc01,0x4700]);
    const alias=c+0x70;
    ops(alias-8,[0x1c20,0x302a,0x7002,0x68a0]);call(alias,f);
    ops(alias+4,[0x1c02,0x2a00,0xd00a,0x7951,0x1c20,0x302b,0x7800,0x7913,0x4298,0xd800,0x7911,0x1c20]);
    const actors=new Map(),rows=[];
    for(const [i,bytes] of fields.entries()){
        const key=keysAt+0x40*i,frames=seqAt-0x400+0x50*i;
        for(let j=0;j<8;j++){
            const from=frames+8*j;
            w(key+4*j,ROM+from);w(from,((i+j+2)<<16)|(j+4));w(from+4,65535);
        }
        if(i<2)actors.set(ROM+0x1100+36*i,{refs:[ROM+0x1200,ROM+0x1240,ROM+key,ROM+0x1280,ROM+0x12c0]});
        w(base+8*i,ROM+key);rom.set(bytes,base+8*i+4);rows.push({key:ROM+key,fields:bytes});
    }
    const discover=(x,known=actors)=>animations.prepare(x,[],known),p=discover(rom);
    assert.deepEqual(p.families.get(ROM+base),rows);
    assert.ok(p.pointers.has(rows[2].key));
    assert.deepEqual([...p.sites.keys()].sort((a,b)=>a-b),[f+12,f+24,c+14,c+20,c+24,c+30,alias+10,alias+18,alias+24].map(p=>p+ROM).sort((a,b)=>a-b));
    for(const edit of [x=>x.writeUInt16LE(0x3104,f+22),
        x=>x.writeUInt32LE(1,base+8*fields.length+4),
        x=>x.writeUInt32LE(ROM+keysAt,base+16),
        x=>x.writeUInt32LE(0x1000010,seqAt-0x400+0x50*2)]){
        const bad=Buffer.from(rom);edit(bad);assert.equal(discover(bad).families.size,0);
    }
    const brokenAlias=Buffer.from(rom);brokenAlias.writeUInt16LE(0x7950,alias+10);
    assert.ok(discover(brokenAlias).families.has(ROM+base));assert.equal(discover(brokenAlias).sites.has(ROM+alias+24),false);
    assert.equal(discover(rom,new Map([...actors].slice(0,1))).families.size,0);
    const output=`${dir}/family-${fields.length}`;
    fs.mkdirSync(output,{recursive:true});animations.emit(output,p);
}
console.log("PASS animation-family metadata with independent atlas keys, relocated byte fields and validated additional streams");

for(const [id,base,command,creator] of [[0,0x640,0x610,0x330],[1,0x718,0x6c0,0x420]]){
    const b=Buffer.alloc(0xa00),w=(at,v)=>b.writeUInt32LE(v>>>0,at);
    w(base,ROM+command);
    w(command,(7<<16)|id);w(command+4,0xffff);
    // The next word is intentionally a plausible unrelated command pointer.
    w(base+4,ROM+command);
    const pair={animation:ROM+base,desc:ROM+base+4,creator};
    const sprite={creators:new Map([[creator,0x02002000]]),rows:new Map()};
    const inspect=(rom,p=pair,s=sprite)=>animations.prepare(rom,[s],new Map(),new Map(),[p]);
    const a=inspect(b);
    assert.deepEqual([...a.pointers],[[ROM+base,ROM+command]]);
    assert.equal(a.frames.size,2);
    assert.equal(inspect(b,{...pair,desc:pair.desc+4}).pointers.size,0);
    assert.equal(inspect(b,pair,{...sprite,creators:new Map()}).pointers.size,0);
    const bad=Buffer.from(b);bad.writeUInt32LE(0x1ffff,command+4);
    assert.equal(inspect(bad).pointers.size,0);
}
console.log("PASS independently bounded one-cell animations from relocated stack templates");
