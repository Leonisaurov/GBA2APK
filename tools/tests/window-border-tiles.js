"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {prepare,emit}=require("../window-border-tiles");
const B=0x08000000;
for(const [id,shift,middle,last] of [[0,0,4,12],[1,0x244,7,15]]){
    const rom=Buffer.alloc(0x3800+shift,0x99),f=0x420+shift,p=f+92,ret=p+24,
        getter=0x800+shift,alloc=0x900+shift,free=0x980+shift,transfer=0xb00+shift,
        veneer=0xc00+shift,source=0x2400+shift,cpool=f+180,sourcePool=f+176,
        heap=0x03002368+12*id;
    const hs=(a,...values)=>values.forEach((v,i)=>rom.writeUInt16LE(v,a+2*i));
    const w=(a,value)=>rom.writeUInt32LE(value>>>0,a);
    const bl=(a,d)=>{
        const delta=d-a-4;
        hs(a,0xf000|((delta>>12)&2047),0xf800|((delta>>1)&2047));
    };
    const lit=(a,r,pool,value)=>{
        const imm=(pool-((a+4)&~3))/4;
        assert.ok(Number.isInteger(imm)&&imm>=0&&imm<=255);
        hs(a,0x4800|(r<<8)|imm);w(pool,value);
    };
    hs(f,0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb082,0x0600,0x0e00,0x4682,0x2103);
    bl(f+20,getter);hs(f+24,0x0600,0x0e06,0x4650,0x2104);bl(f+32,getter);
    hs(f+36,0x0600,0x0e07,0x0178,0x4370);bl(f+44,alloc);
    hs(f+48,0x4680,0x2800,0xd034,0x2500,0x1c30,0x4378,0x9000,0x42bd,0xd223,0x2400,
        0x1c69,0x4689,0x42b4,0xd219,0x1e7b,0x2000,0x2d00,0xd003);
    hs(p-8,0x2000|middle,0x429d,0xd100,0x2000|last,0x0140);
    lit(p+2,1,sourcePool,B+source);hs(p+4,0x1808,0x1c29,0x4371,0x1909,0x0149,0x4441);
    lit(p+16,2,cpool,0x04000008);hs(p+18,0x9301);bl(p+20,veneer);
    hs(ret,0x1c60,0x0600,0x0e04,0x9b01,0x42b4,0xd3e6,0x4649,0x0608,0x0e05,0x42bd,0xd3db,
        0x9800,0x0542,0x0c12,0x4650,0x4641,0x2300);
    bl(f+150,transfer);hs(f+154,0x4640);bl(f+156,free);
    hs(f+160,0xb002,0xbc38,0x4698,0x46a1,0x46aa,0xbcf0,0xbc01,0x4700);
    hs(getter,0xb500,0x0600,0x0e02,0x0609,0x0e08,0x2807,0xd866,0x0080);
    for(const [a,tail] of [[alloc,[0xbc02,0x4708]],[free,[0xbc01,0x4700]]]){
        hs(a,0xb500,0x1c01);lit(a+4,0,a+16,heap);hs(a+6,0x6800);hs(a+12,...tail);
    }
    hs(transfer,0xb570,0x1c0e,0x0600,0x0e04,0x0415,0x041b,0x0c1a,0x2d00);
    hs(veneer,0xdf0b,0x4770);
    w(0,0xea00002e); // ARM reset vector to the test interworking veneer at 0xc0
    w(0xc0,0xe59f0000);w(0xc4,0xe12fff10);w(0xc8,B+veneer+1);
    for(let t=0;t<=last;t++)for(let i=0;i<8;i++)w(source+32*t+4*i,0xda700000+id*0x10000+256*t+i);
    const {plans,sites}=prepare(rom),tiles=plans[0]?.tiles;
    assert.deepEqual([...sites],[[B+veneer,[0]]]);
    assert.deepEqual([plans.length,plans[0].link,plans[0].source],[1,B+ret+1,B+source]);
    assert.deepEqual(tiles,[0,middle,last].map(index=>({index,words:Array.from({length:8},(_,i)=>0xda700000+id*0x10000+256*index+i)})));
    for(const [a,val] of [[f,0xb500],[f+18,0x2102],[f+30,0x2103],[f+42,0x4371],[f+52,0xd033],
        [p-18,0x2d01],[p-10,0xd002],[p-8,0x2000],[p-2,0x2020],[p,0x0100],[p+14,0x4440],
        [ret+10,0xd3e5],[ret+20,0xd3da],[transfer+2,0x1c0f],[veneer,0xdf0c],[veneer+2,0x4700],
        [getter+12,0xd865],[free+12,0xbc02],[sourcePool,0x0001],[cpool,9],[cpool+2,0x0500],[free+16,0]]){
        const neg=Buffer.from(rom);
        neg.writeUInt16LE(val,a);
        assert.equal(prepare(neg).plans.length,0,a.toString(16));
    }
    const unchanged=Buffer.from(rom),getOps=[0xb500,0x0600,0x0e02,0x0609,0x0e08,0x2807,0xd866,0x0080];
    for(const [distance,expected] of [[16,1],[4,0]]){
        const place=source-distance;
        hs(place,...getOps);bl(f+20,place);bl(f+32,place);
        assert.equal(prepare(rom).plans.length,expected,"atlas versus complete getter proof");
        unchanged.copy(rom);
    }
    for(const [distance,expected] of [[4,1],[0,0]]){
        const nearby=source-0x80;
        hs(nearby,0xb500,0x1c01);lit(nearby+4,0,source-distance,heap);
        hs(nearby+6,0x6800);hs(nearby+12,0xbc02,0x4708);bl(f+44,nearby);
        assert.equal(prepare(rom).plans.length,expected,"atlas versus allocation heap literal");
        unchanged.copy(rom);
    }
    if(process.argv[2]){
        const d=path.join(process.argv[2],String(id));
        fs.mkdirSync(d);emit(d,plans);
        fs.writeFileSync(path.join(d,"args"),[B+ret+1,B+source,middle,last,id].join(" ")+"\n");
        const fixtures=path.join(process.argv[2],"fixtures");
        fs.mkdirSync(fixtures,{recursive:true});
        fs.writeFileSync(path.join(fixtures,`window-border-${id}.gba`),rom);
    }
}
console.log("window border: 2 relocated plans; 48 static negative mutations rejected");
