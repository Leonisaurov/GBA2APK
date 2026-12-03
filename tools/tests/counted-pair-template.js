"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),{prepare}=require("../counted-pair-template");
const R=0x08000000,out=process.argv[2];
for(const [id,frame,q,data] of [[0,0x244,0x606,0xc14],[1,0x302,0x746,0xd40]]){
    const p=frame+160,b=Buffer.alloc(0x1000),h=(a,v)=>b.writeUInt16LE(v,a),w=(a,v)=>b.writeUInt32LE(v>>>0,a),
        seq=(a,...ops)=>ops.forEach((v,i)=>h(a+2*i,v)),
        slot=0x03002000+id*0x80,count=slot+0x12,cursor=slot+0x18,other=0x02004000+id*0x40,
        timer=slot+0x1c,state=slot+0x22,rows=0x02002800+id*0x100,
        pool=(p+180)&~3,rpool=(q+230)&~3,ret=0x9a0+id*4,
        row0=0x160f230d+id,row1=(0x97000000|(0x0200<<8)|0x7452)+id;
    const lit=(p,r,at,v)=>{h(p,0x4800|(r<<8)|((at-((p+4)&~3))>>2));w(at,v);};
    const branch=(p,t,op,mask)=>h(p,op|((t-p-4)>>1&mask));
    seq(frame,0xb5f0,0x464f,0x4646,0xb4c0,0x1c0b,0x0600,0x0e00,0x0414,0x2801,0xd000,0x2802);
    branch(frame+22,p,0xd000,255);
    lit(p,1,pool,slot);h(p+2,0x600b);lit(p+4,5,pool+4,count);
    seq(p+6,0x0ce0,0x8028,0x2400);lit(p+12,2,pool+8,other);
    seq(p+14,0x4690,0x4284,0xda0c,0x1c0e);lit(p+22,0,pool+12,R+data);
    seq(p+24,0x6802,0x6843,0x6831,0x00e0,0x1840,0x6002,0x6043,0x3401,0x8828,0x4284,0xdbf6);
    lit(p+46,4,pool+16,cursor);seq(p+48,0x2200,0x8022,0x4641,0x800a,0x2100);
    lit(p+58,3,pool,slot);seq(p+60,0x6818,0x8081,0x7182,0xbc18,0x4698,0x46a1,0xbcf0,0xbc01,0x4700);
    lit(q-4,5,rpool,state);lit(q-2,4,rpool+4,cursor);lit(q,6,rpool+8,slot);
    branch(q+2,q+64,0xe000,2047);
    seq(q+16,0x8820,0x3001,0x8020);lit(q+22,1,rpool+12,count);
    seq(q+24,0x0400,0x0c00,0x8809,0x4288,0xd250,0x8820,0x6831,0x00c0,0x1840,0x8880);
    seq(q+64,0x8820,0x6831,0x00c0,0x1843,0x7998,0x2802,0xd024,0x2802,0xdc08,0x2800,0xd010,0x2801,0xd014,0xe02f);
    lit(q+132,0,rpool+16,timer);seq(q+134,0x7819,0x0049,0x3001,0x1809,0x78d8,0x7008);
    branch(q+146,q+188,0xe000,2047);seq(q+188,0x782a,0x2a00);branch(q+192,q+16,0xd100,255);
    w(data,row0);w(data+4,row1);w(data+8,0x13572468);
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,R+frame+1);w(0x20c,R+ret+1);
    seq(ret,0x2777,0xe7fe);
    const sites=prepare(b);
    assert.deepEqual([...sites.keys()],[R+p+24,R+p+26]);
    assert.match(sites.get(R+p+26),/readProvedCartWord\(R\[0\]\+4,0x9702745[23]\)/);
    for(const edit of [
        x=>x.writeUInt16LE(0x6883,p+26), // adjacent +8 is not part of the row
        x=>x.writeUInt16LE(0x7843,p+26), // narrow partial read
        x=>x.writeUInt16LE(0x6042,p+36), // second store aliases wrong value
        x=>x.writeUInt16LE(0x00a0,p+30), // stride 4, not 8
        x=>x.writeUInt16LE(0x00a0,q+68),
        x=>x.writeUInt32LE(count+2,rpool+12), // independent consumer count disagrees
        x=>x.writeUInt32LE(slot+4,rpool+8),
        x=>x.writeUInt32LE(cursor+2,rpool+4),
        x=>x.writeUInt32LE(R+data+2,pool+12),
        x=>x.writeUInt32LE(R+p,pool+12), // impostor in producer code
        x=>x.writeUInt32LE(R+rpool+8,pool+12), // impostor in consumer literal pool
        x=>x.writeUInt16LE(0x4770,q+192),
        x=>x.writeUInt16LE(0xd100,frame+22),
    ]){const reject=Buffer.from(b);edit(reject);assert.equal(prepare(reject).size,0);}
    const switched=Buffer.from(b),shared=(p+101)&~3,helper=p+210;
    const sh=(a,...ops)=>ops.forEach((v,i)=>switched.writeUInt16LE(v,a+2*i));
    [[0,1,0,slot],[4,5,4,count],[12,2,8,other],[22,0,12,R+data],
        [46,4,16,cursor],[58,3,0,slot],[90,1,20,R+shared+24]].forEach(([off,reg,d,value])=>{
        const at=p+off,cell=shared+d;
        sh(at,0x4800|(reg<<8)|((cell-((at+4)&~3))>>2));
        switched.writeUInt32LE(value,cell);
    });
    const delta=helper-(p+80);
    sh(p+66,0x8820,0x6819,0x00c0,0x1840,0x7002,0xf000|((delta>>12)&2047),
        0xf800|((delta>>1)&2047),0x0600,0x0e00,0x2804,0xd830,0x0080);
    sh(p+92,0x1840,0x6800,0x4687);
    sh(helper,0x4770);
    const receipts=new Map();
    assert.equal(prepare(switched,receipts).size,2);
    assert.deepEqual([...receipts],[[p+94,{loads:[0,4,12,22,46].map((off,i)=>({site:p+off,slot:shared+4*i}))}]]);
    for(const [off,op] of [[68,0x6821],[74,0x7042],[76,0x46c0],[82,0x0dc0],[86,0xda30],[96,0x4700]]){
        const reject=Buffer.from(switched),found=new Map();
        reject.writeUInt16LE(op,p+off);
        assert.equal(prepare(reject,found).size,2);
        assert.equal(found.size,0);
    }
    for(const nonCode of [shared,shared+20,shared+24]){
        const reject=Buffer.from(switched),found=new Map(),disp=nonCode-(p+80);
        reject.writeUInt16LE(0xf000|((disp>>12)&2047),p+76);
        reject.writeUInt16LE(0xf800|((disp>>1)&2047),p+78);
        assert.equal(prepare(reject,found).size,2);
        assert.equal(found.size,0);
    }
    if(out){
        fs.writeFileSync(out+"/pair-"+id+".gba",b);
        fs.writeFileSync(out+"/pair-"+id+".expect",[rows,R+ret,row0,row1].join(" ")+"\n");
    }
}
console.log("PASS two relocated counted templates, owned switch literals, and separate rejection controls");
