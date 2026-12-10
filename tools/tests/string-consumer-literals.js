"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),dir=process.argv[2],
    prove=require("../bounded-scalar-fields").stringConsumerLiterals,ROM=0x08000000;
for(const [id,start,strlen,wrapper,index,value,text,split] of [
    [0,0x240,0x352,0,3,2,"v"],
    [1,0x286,0x3a0,0x338,2,1,"A literal\twith spacing"],
    [2,0x2a0,0x3b8,0x354,7,3,"split saved high register",8],
    [3,0x26a,0x3c2,0x30c,6,2,"alternate typed object text",11]
]){
    const b=Buffer.alloc(0xa00),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p),
        pool=0x410,source=0x620+id*0xb4,reg=wrapper?1:0;
    const words=(p,ops)=>ops.forEach((op,i)=>h(p+i*2,op));
    const call=(p,t)=>{const d=t-p-4;words(p,[0xf000|(d>>12&2047),0xf800|(d>>1&2047)]);};
    w(0,0xea00007e);b[0xb2]=0x96;w(0x200,0xe59fc000);w(0x204,0xe12fff1c);w(0x208,ROM+start+1);
    w(pool,ROM+source);b.write(text,source,"ascii");b[source+text.length+1]=0xb1;
    const lit=(at,r)=>h(at,0x4800|r<<8|(pool-((at+4)&~3))/4);
    lit(start,5);h(start+2,(5<<3)|reg);h(start+4,0x46c0);call(start+6,wrapper||strlen);
    words(start+10,[0x0006,0xe7fe]); // MOVS r6,r0 followed by a stable loop
    words(strlen,[0x2000|index<<8,0x5c00|index<<6|value,0x3001|index<<8,0x2800|value<<8,
        0xd1fb,0x1e40|index<<3,0x4770]);
    let restore=0;
    if(split){
        const saved=split===8?7:5,mask=split===8?0xf0:0x70,frame=split===8?2:3;
        words(wrapper,[0xb500|mask,0x46c6|((split-8)<<3),0xb500,0x0004,0xb080|frame,0x0008]);
        call(wrapper+12,strlen);
        restore=wrapper+16;
        words(restore,[0xb000|frame,0xbc00|(1<<saved),0x4680|saved<<3|(split&7),0xbc00|mask,0xbc02,0x4708]);
    }else if(wrapper){
        words(wrapper,[0x0003,0x3308,0xb510,0x0008]);
        call(wrapper+8,strlen);
        h(wrapper+12,0xbd10);
    }
    assert.deepEqual(prove(b),[{address:ROM+source,bytes:text.length+1,text}]);
    const edits=[
        x=>x.writeUInt16LE(0x46c0,strlen+8),x=>x.writeUInt8(0xc0,source+text.length),
        x=>x.writeUInt32LE(ROM+strlen,pool),
        x=>x.writeUInt16LE(wrapper?0x0000:0x2100,start+2)
    ];
    if(split)edits.push(
        x=>x.writeUInt16LE(0xb530,wrapper),
        x=>x.writeUInt16LE(0x468e,wrapper+2),  // low argument as saved source
        x=>x.writeUInt16LE(0xb501,wrapper+4),  // extra inner register
        x=>x.writeUInt16LE(0xb081,wrapper+8),  // wrong allocated stack delta
        x=>x.writeUInt16LE(x.readUInt16LE(restore+4)^1,restore+4),
        x=>x.writeUInt16LE(0xbc10,restore+6),
        x=>x.writeUInt16LE(0x4710,restore+10),
        x=>{x.copyWithin(restore+32,restore,restore+12);x.writeUInt16LE(0xe7fe,restore);},
    );
    for(const edit of edits){
        const changed=Buffer.from(b);edit(changed);
        assert.equal(prove(changed).length,0);
    }
    fs.writeFileSync(dir+"/string-consumer-"+id+".gba",b);
    fs.writeFileSync(dir+"/string-consumer-"+id+".expected",[ROM+source,text.length,0].join(" ")+"\n");
    if(split===8){
        h(restore+4,h(restore+4)^1);
        fs.writeFileSync(dir+"/string-consumer-reject.gba",b);
        fs.writeFileSync(dir+"/string-consumer-reject.expected",[ROM+source,text.length,1].join(" ")+"\n");
    }
}
console.log("PASS four literal consumers, two split saves and 32 invalid mutations");
for(let i=0;i<2;i++){
    const rom=Buffer.alloc(0x1000),R=0x08000000,d=0x40*i,p=0x700+d,t=0x200+d,z=0x300+d,
        m=0x400+d,q=p-0x18e,pool=p+0x80,s=0xc00+d;
    const h=(a,v)=>rom.writeUInt16LE(v,a),seq=(a,...v)=>v.forEach((x,j)=>h(a+2*j,x));
    const bl=(a,b)=>{const n=(b-a-4)>>1;seq(a,0xf000|((n>>11)&2047),0xf800|(n&2047));};
    seq(z,0x2300,0x5cc2,0x3301,0x2a00,0xd1fb,0x1e58,0x4770);
    seq(t,0xb570,0x0005,0x6846,0x0008,0x000c);bl(t+10,z);
    seq(t+14,0x0003,0x2000,0x429e,0xd002,0xbc70,0xbc02,0x4708,0x2e00,0xd007,0x0032,0x0021,0x6828);
    seq(m,0xb530,0x2400,0x3901,0x42a2,0xd101,0x2000,0xe005,0x5d03,0x3401,0x5d0d,0x42ab,0xd0f6,0x1b58,0xbc30,0xbc02,0x4708);
    bl(t+38,m);seq(t+42,0x4243,0x4158,0xe7f2,0x2001,0xe7f0);
    seq(q-6,0xad22,0x455f,0xd03f);h(q,0x4b00|((pool-((q+4)&~3))/4));
    seq(q+2,0x9303,0x4b00,0x9304,0x4b00,0x46a1,0x4698,0x465c,0x68b9,0x680b);
    rom.writeUInt32LE(R+s,pool);
    seq(p-22,0x2205,0x4641,0x0030);bl(p-16,m);seq(p-12,0x23c0,0x2800,0xd100,0xe001,0x0028,0x9903);
    bl(p,t);seq(p+4,0x2800,0xd100);rom.write("Label\0neighbor",s);
    const pull=()=>prove(rom).filter(x=>x.address===R+s);
    assert.deepEqual(pull(),[{address:R+s,bytes:6,text:"Label"}]);
    h(q+24,0x9403);assert.deepEqual(pull(),[]);h(q+24,0);
    h(t+18,0x4200);assert.deepEqual(pull(),[]);
}
console.log("PASS scoped stack-backed equality labels with exact NUL extent and overwrite rejection");
for(let i=0;i<2;i++){
    const rom=Buffer.alloc(0x1000),d=0x40*i,p=0x700+d,t=0x200+d,z=0x300+d,q=p-0xdc,pool=p+0x80,s=0xc00+d;
    const h=(a,v)=>rom.writeUInt16LE(v,a),seq=(a,...v)=>v.forEach((x,j)=>h(a+2*j,x));
    const bl=(a,b)=>{const n=(b-a-4)>>1;seq(a,0xf000|((n>>11)&2047),0xf800|(n&2047));};
    seq(z,0x2300,0x5cc2,0x3301,0x2a00,0xd1fb,0x1e58,0x4770);
    seq(t,0xb408,0xb404,0x46ec,0xb4f0,0x4644,0x464d,0x4656,0xb570,0x46e2,0x780c,0x3101,0x2c25,
        0xd00b,0x7004,0x3001,0x2c00,0xd1f7);
    seq(t+0x32,0x2500,0x2620,0x46a8,0x46b1,0x780c,0x3101,0x2c64,0xd01f,0x2c73,0xd012);
    seq(q-8,0x4663,0x9307,0x2300,0x469b);h(q,0x4b00|((pool-((q+4)&~3))/4));
    seq(q+2,0x9309,0xab13,0x9304,0xab24,0x469a,0xab18,0x9306);rom.writeUInt32LE(ROM+s,pool);
    seq(p-16,0x9305,0x2301,0x469c,0x44e3,0x465a,0x9909,0x0023,0x9804);bl(p,t);
    seq(p+4,0x6b3b,0x4699,0x4653,0x9804,0x602b);bl(p+14,z);
    const text=i?"%d. %.16s":"%d. %.8s";rom.write(text+"\0neighbor",s);
    const get=()=>prove(rom).filter(x=>x.address===ROM+s);
    assert.deepEqual(get(),[{address:ROM+s,bytes:text.length+1,text}]);
    rom.writeUInt32LE(0xea00003e,0);rom[0xb2]=0x96;rom.writeUInt32LE(0xeafffffe,0x100);
    fs.writeFileSync(dir+"/string-format-row-"+i+".gba",rom);
    rom[s+1]|=0x80;assert.deepEqual(get(),[]);rom[s+1]&=0x7f;
    h(q+18,0x9609);assert.deepEqual(get(),[]);h(q+18,0);
    rom.write("%n. %.8s\0",s);assert.deepEqual(get(),[]);
    const e=0x500+d,ep=e+14,cell=e+0x80,number=s+0x80;
    seq(e,0xb5f0,0x4b00|((cell-((e+6)&~3))/4),0xb0a3,0x000a,0x0004,0x0019,0xa812);
    rom.writeUInt32LE(ROM+number,cell);rom.write("%d\0neighbor",number);
    bl(ep,t);seq(ep+4,0xad02,0xa812,0x9500);bl(ep+10,z);seq(ep+14,0xab12,0x181a,0xa912,0x2300,0x4668);bl(ep+24,z);
    const getNumeric=()=>prove(rom).find(x=>x.address===ROM+number);
    assert.deepEqual(getNumeric(),{address:ROM+number,bytes:3,text:"%d"});
    h(e+10,0x0018);assert.equal(getNumeric(),undefined);

}
console.log("PASS bounded formatted-row template, exact NUL and overwritten stack rejection");
for(let i=0;i<2;i++){
    const rom=Buffer.alloc(0x1000),d=0x80*i,p=0x700+d,t=0x200+d,z=0x300+d,s=0xc00+d,b=p+0x54,pool=p+0xc0;
    const h=(a,v)=>rom.writeUInt16LE(v,a),seq=(a,...v)=>v.forEach((x,j)=>h(a+2*j,x));
    const bl=(a,b)=>{const n=(b-a-4)>>1;seq(a,0xf000|((n>>11)&2047),0xf800|(n&2047));};
    const lit=(p,r,a,v)=>{h(p,0x4800|r<<8|(a-((p+4)&~3))/4);rom.writeUInt32LE(v,a);};
    seq(z,0x2300,0x5cc2,0x3301,0x2a00,0xd1fb,0x1e58,0x4770);
    seq(t,0xb408,0xb404,0x46ec,0xb4f0,0x4644,0x464d,0x4656,0xb570,0x46e2,0x780c,0x3101,0x2c25,
        0xd00b,0x7004,0x3001,0x2c00,0xd1f7);
    seq(t+0x32,0x2500,0x2620,0x46a8,0x46b1,0x780c,0x3101,0x2c64,0xd01f,0x2c73,0xd012);
    lit(p-14,5,pool,ROM+s);seq(p-12,0xaf02,0x9100,0x464b,0x4642,0x0029,0x0038);bl(p,t);
    seq(p+4,0x0026,0x2300,0x3608,0x0038,0x6026,0x6063,0x7223,0x4698);bl(p+20,z);seq(p+24,0x0005,0x280f,0xd81d);
    seq(b-6,0x464b,0x0038);lit(b-2,1,pool+4,ROM+s+16);bl(b,t);seq(b+4,0xe7d4);
    const cases=[[s,"%02d:%02d.%02d"],[s+16,"%02d:%02d"]];
    for(const [a,text] of cases)rom.write(text+"\0",a);
    const actual=()=>prove(rom).filter(x=>cases.some(([a])=>x.address===ROM+a));
    assert.deepEqual(actual(),cases.map(([a,text])=>({address:ROM+a,bytes:text.length+1,text})));
    rom.writeUInt32LE(0xea00003e,0);rom[0xb2]=0x96;rom.writeUInt32LE(0xeafffffe,0x100);
    fs.writeFileSync(dir+"/string-clock-"+i+".gba",rom);
    rom[s+1]|=0x80;assert.equal(actual().length,1);rom[s+1]&=0x7f;
    h(b+4,0xe7d3);assert.equal(actual().length,1);
    rom[s+3]=0x6e;assert.equal(actual().length,0);
}
console.log("PASS two exact clock-format arms with relocation, wrong branch and format negatives");
for(let i=0;i<2;i++){
    const b=Buffer.alloc(0x1300),d=i*0x82,start=0x660+d,caller=0x260+d,strlen=0x480+d,
        copy=0xa80+4*i,pool=(caller+0x40)&~3,src=0xd80+0x90*i,text=i?"Fixed prefix: ":"Another prefix: ";
    const h=(p,v)=>b.writeUInt16LE(v,p),seq=(p,...ops)=>ops.forEach((v,j)=>h(p+2*j,v));
    const bl=(p,target)=>{const s=(target-p-4)>>1;seq(p,0xf000|(s>>11&2047),0xf800|(s&2047));};
    seq(start,0xb5f0,0x464e,0x4645,0x46de,0x4657,0xb5e0,0x0016,0x0004,0xb085,0x0008,0x9103);
    bl(start+0x16,strlen);
    seq(start+0x1a,0x6833,0x9302,0x2308,0x4699,0x44a1,0x464b,0x6877,0x6023,0x2300,0x6063,0x7223,
        0x183b,0x0005,0x4698,0x2b0f,0xd807);
    seq(start+0xa0,0xd332,0x2d00,0xd008,0x0030,0x4458,0x2d01,0xd056,0x002a,0x9903);
    bl(start+0xb2,copy);
    seq(start+0xb6,0x6826,0x4653,0x4652,0x6063,0x2300,0x54b3);
    seq(start+0x15c,0x9b03,0x781b,0x7003,0x6826,0xe7a8);
    seq(strlen,0x2300,0x5cc2,0x3301,0x2a00,0xd1fb,0x1e58,0x4770);
    seq(copy,0x4778,0xe7fd,0xf004,0xe51f,0x2010,0x0300);
    seq(caller,0x4900|((pool-((caller+4)&~3))/4),0x9a10,0xa84a);bl(caller+6,start);
    b.writeUInt32LE(ROM+src,pool);
    b.write(text+"\0Not a prefix merely because it is adjacent\0",src);
    assert.deepEqual(prove(b),[{address:ROM+src,bytes:text.length+1,text}]);
    const bads=[
        x=>x.writeUInt16LE(0x4a00|((pool-((caller+4)&~3))/4),caller), // wrong C-string register
        x=>x.writeUInt16LE(0x9102,start+0x14), // wrong saved prefix slot
        x=>x.writeUInt16LE(0x9803,start+0xb0), // wrong counted copy source argument
        x=>x.writeUInt16LE(0xd055,start+0xac), // wrong single-byte branch target
        x=>x.writeUInt16LE(0x9b02,start+0x15c), // wrong one-byte copy slot
        x=>x.writeUInt16LE(0x2a01,strlen+6), // not a NUL measurement
        x=>x.writeUInt16LE(0x4600,copy), // no interworking copy veneer
        x=>{x[src+text.length]=0x01;}, // declared prefix lacks NUL
        x=>x.writeUInt32LE(ROM+strlen,pool), // code alias as source
    ];
    for(const mutate of bads){
        const bad=Buffer.from(b);mutate(bad);
        assert.equal(prove(bad).length,0);
    }
}
console.log("PASS exact C-string prefixes concatenated with counted text, 2 layouts and 18 rejected variants");
