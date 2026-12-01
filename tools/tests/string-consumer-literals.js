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
