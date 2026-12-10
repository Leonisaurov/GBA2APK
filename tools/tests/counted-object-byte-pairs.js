"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../bounded-scalar-fields");
const out=process.argv[2],ROM=0x08000000;
for(const [id,entry,count,cursor,index,off] of [[0,0x240,5,5,6,0x424],[1,0x286,3,6,5,0x531]]){
    const b=Buffer.alloc(0x800), h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p),
        setup=0x360+4*id,sink=setup+12,marker=0x6a0+4*id,cb=0x622+4*id,
        lp=(entry+62)&~3,cp=lp+4,p=entry+30,latch=p+8,
        lit=(at,r,atPool)=>0x4800|(r<<8)|((atPool-((at+4)&~3))/4),a=34+id*2,c=a+8,flag=60+id;
    const seq=(p,x)=>x.forEach((v,i)=>h(p+2*i,v));
    const bl=(p,t)=>{const d=t-p-4;seq(p,[0xf000|((d>>12)&2047),0xf800|((d>>1)&2047)]);};
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,ROM+entry+1);w(0x20c,ROM+marker+1);
    seq(entry,[0xb5f0,0x1c07,0x2000|(index<<8),lit(entry+6,cursor,lp),0x0080|(index<<3),
        0x1c3c,0x3420,0x1824,0x6820,0x2101,0,0,0x6820,lit(entry+26,1,cp),0x61c1,
        0x7801|(cursor<<3),0x7842|(cursor<<3),0,0,
        0x3002|(cursor<<8),0x3001|(index<<8),0x2800|(index<<8)|(count-1),
        0xdd00|((entry+8-latch-10)/2&255),0xbcf0,0xbc01,0x4700]);
    seq(sink,[0x8001|(a<<5),0x8002|(c<<5),0x3000|flag,0x7801,0x2240,0x4311,0x7001,0x4770]);
    bl(entry+20,setup);bl(p+4,sink);h(setup,0x4770);h(cb,0x4770);seq(marker,[0x2777,0xe7fe]);
    w(lp,ROM+off);w(cp,ROM+cb+1);
    for(let i=0;i<count;i++){b[off+2*i]=13+i*19;b[off+2*i+1]=210-i*11;}
    b[off+2*count]=0xef;
    const proof=api.countedObjectBytePairs(b);
    assert.deepEqual([...proof.keys()],[ROM+p,ROM+p+2]);
    assert.match(proof.get(ROM+p).guard,new RegExp('R\\['+index+'\\]<='+ (count-1)));
    assert.match(proof.get(ROM+p+2).assignment,/readProvedCartByte/);
    assert.deepEqual(proof.get(ROM+p).publication,{site:ROM+p-2,target:ROM+cb+1,objectCount:count});
    assert.equal(proof.get(ROM+p+2).publication,undefined);
    for(const edit of [
        x=>x.writeUInt16LE(0x7802|(cursor<<3),p+2),
        x=>x.writeUInt16LE(0x3001|(cursor<<8),latch),
        x=>x.writeUInt16LE(0x2001|(index<<8),entry+4),
        x=>x.writeUInt16LE(0xdd00,latch+6),
        x=>x.writeUInt16LE(0x8002|(a<<5),sink+2),
        x=>x.writeUInt16LE(0x2241,sink+8),
        x=>x.writeUInt32LE(ROM+sink,lp),
        x=>x.writeUInt32LE(ROM+cb,cp),
    ]){const m=Buffer.from(b);edit(m);assert.equal(api.countedObjectBytePairs(m).size,0);}
    if(out){
        fs.writeFileSync(out+'/object-pairs-'+id+'.gba',b);
        fs.writeFileSync(out+'/object-pairs-'+id+'.expect',[count,a,c,flag,ROM+marker].join(' ')+'\n');
    }
}
console.log('PASS two relocated object byte-pair loops and 16 strict negatives');
