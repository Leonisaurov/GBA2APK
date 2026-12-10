"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),
    {classicGbfsLookup}=require("../gbfs-archive-lookup");
const [dir]=process.argv.slice(2),BASE=0x08000000;
const magic=Buffer.from("PinEightGBFS\r\n\x1a\n","ascii");
for(const [id,mib,arm,leaf,archive,tail] of [
    ["hit",4,0x260,0x382,0x2600,0xa40],["miss",8,0x300,0x425&~1,0,0x1130],
]){
    const rom=Buffer.alloc(mib*0x100000),h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v>>>0,p);
    const main=arm+0x40, tailRef=(leaf+0xc4)&~3,headRef=(leaf+0xf8)&~3;
    const lit=(at,r,p,value)=>{
        const d=p-((at+4)&~3);assert.equal(d&3,0);h(at,0x4800|r<<8|d>>>2);w(p,value);
    };
    const make=(p)=>{magic.copy(rom,p);w(p+16,104);h(p+20,32);h(p+22,2);
        rom.write("map.bin",p+32);w(p+56,2);w(p+60,96);
        rom.write("script",p+64);w(p+88,3);w(p+92,100);
        rom[p+96]=0xde;rom[p+97]=0xad;rom[p+100]=4;rom[p+101]=5;rom[p+102]=6;
    };
    w(0,0xea000000|((arm-8)>>2));rom[0xb2]=0x96;
    w(arm,0xe59fc000);w(arm+4,0xe12fff1c);w(arm+8,BASE+main+1);
    const disp=((leaf-main-4)>>1);
    h(main,0xf000|((disp>>11)&0x7ff));h(main+2,0xf800|(disp&0x7ff));h(main+4,0xe7fe);
    [0xb570,0xb084,0x466c,0x0022,0x0000,0xcb23,0xc223,0x2080,0x21a0,0x781b,
        0x0500,0x7013,0x0509,0x0000,0xe003,0x3001,0x30ff,0x4288,0xd00f,0x6803,
        0x4293,0xd1f8,0x6845,0x6823,0x429d,0xd1f4,0x6885,0x6863,0x429d,0xd1f0,
        0x68c5,0x68a3,0x429d,0xd1ec,0xe000,0x2000,0xb004,0xbc70,0xbc02,0x4708]
        .forEach((v,i)=>h(leaf+2*i,v));
    magic.subarray(4).copy(rom,tail);
    lit(leaf+8,3,tailRef,BASE+tail);lit(leaf+26,2,headRef,magic.readUInt32LE(0));
    magic.copy(rom,0x1400,0,4); // first word matches; others do not
    magic.copy(rom,0x1700,0,15); // three words and three bytes match
    magic.copy(rom,0x2104); // unaligned magic must never match
    if(archive){make(archive);make(archive+0x400);}
    const independent=(b)=>{for(let p=0;p<b.length;p+=256)
        if(b.subarray(p,p+magic.length).equals(magic))return BASE+p;
        return null;
    };
    assert.equal(independent(rom),archive?BASE+archive:null);
    const result=classicGbfsLookup(rom);
    assert.deepEqual(result.plans,[{entry:BASE+leaf,archive:archive?BASE+archive:null,archiveBytes:archive?104:0,members:archive?2:0}]);
    assert.equal(result.sites.size,archive?6:3);
    assert.equal(classicGbfsLookup(rom.subarray(0,rom.length-4)).sites.size,0);
    const cases=[
        x=>x.writeUInt16LE(0xd1f7,leaf+42),x=>x.writeUInt16LE(0x68c6,leaf+60),
        x=>x.writeUInt16LE(0x4710,leaf+78),x=>x.writeUInt16LE(0x2109,leaf+16),
        x=>x.writeUInt32LE(BASE+tail+4,tailRef),x=>x.writeUInt8(1,tail+12),
        x=>x.writeUInt32LE(0,headRef),
    ];
    if(archive)cases.push(
        x=>x.writeUInt32LE(31,archive+16),x=>x.writeUInt32LE(x.length,archive+16),
        x=>x.writeUInt16LE(28,archive+20),x=>x.writeUInt16LE(3,archive+22),
        x=>x.writeUInt32LE(99,archive+92),x=>x.writeUInt32LE(96,archive+92),
        x=>x.writeUInt32LE(200,archive+88),x=>x.writeUInt8(1,archive+24),
        x=>x.writeUInt8(65,archive+48),x=>x.write("map.bin\0",archive+64),
        x=>magic.copy(x,0x1800), // malformed earlier magic, later good archives must not override
    );
    for(const mutate of cases){
        const x=Buffer.from(rom);mutate(x);assert.equal(classicGbfsLookup(x).sites.size,0);
    }
    fs.writeFileSync(`${dir}/gbfs-${id}.gba`,rom);
    fs.writeFileSync(`${dir}/gbfs-${id}.expect`,[BASE+leaf,BASE+main+4,archive?BASE+archive:0,BASE+tail,0].join(" ")+"\n");
    if(archive){
        w(archive+16,16);
        fs.writeFileSync(`${dir}/gbfs-malformed.gba`,rom);
        fs.writeFileSync(`${dir}/gbfs-malformed.expect`,[BASE+leaf,BASE+main+4,0,BASE+tail,1].join(" ")+"\n");
    }
}
console.log("PASS relocated GBFS hit/miss, ordered 256-byte oracle and structural/archive rejection");
