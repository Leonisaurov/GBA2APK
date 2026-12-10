"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),{serializerCallbacks,serializerPacketLengths}=require("../thumb-callback-catalog");
const R=0x08000000,out=process.argv[2];
if(!out)throw Error("scratch directory required");
require("./serializer-callback-vector"); // Start from the two original relocated caller/vector fixtures.
for(const id of [0,1]){
    const b=fs.readFileSync(out+"/serializer-"+id+".gba"),[index,clear,cursor,ret]=fs.readFileSync(out+"/serializer-"+id+".expect","utf8").trim().split(" ").map(Number);
    const a=0xb00+id*0x90,t=0x1070+id*0x40,q=0x960+0x34*id+116,
        state=cursor+0x40,seen=state+8,header=state+12,
        reserve=a+220,copy=a+236,pool=a+260,size=id?38:10,
        h=(a,v)=>b.writeUInt16LE(v,a),w=(a,v)=>b.writeUInt32LE(v>>>0,a),
        seq=(a,...v)=>v.forEach((x,j)=>h(a+2*j,x));
    const bl=(a,t)=>{const d=t-a-4;seq(a,0xf000|((d>>12)&2047),0xf800|((d>>1)&2047));};
    const lit=(a,r,p,v)=>{h(a,0x4800|r<<8|((p-((a+4)&~3))>>2));w(p,v);};
    seq(q,0xb510,0x1c02,0x1c0c,0x2000|index,0x1c11);bl(q+10,a);seq(q+14,0xbc10,0xbc02,0x4708);
    seq(a,0xb5f0,0x1c0c,0x0400,0x0c07);
    lit(a+8,0,a+24,state);seq(a+10,0x7840,0x2800,0xd107);
    lit(a+16,0,a+28,R+t);seq(a+18,0x1838,0x7806,0xe009);
    lit(a+32,0,a+64,R+t);seq(a+34,0x1838,0x7800,0x3804,0x0600,0x0e06,0x1c20,0x1c31);
    bl(a+48,reserve);seq(a+52,0x0600,0x2800,0xd104,0x2000,0xe02e);
    h(a+68,0x1c25);lit(a+70,2,a+128,state);
    seq(a+72,0x7851,0x2900,0xd003,0x1c08,0x4370,0x3004,0x1a2d,0x2905,0xd114);
    seq(a+90,0x2400,0x1c20,0x4370,0x1940,0x3004,0x3401,0x1c21,0x4371,0x1949,0x3104,0x1c32);
    bl(a+112,copy);seq(a+116,0x0624,0x0e24,0x2c03,0xd9ef,0x2104,0xe002);
    seq(a+132,0x7851,0x0308,0x1838,0x8028);lit(a+140,0,a+164,header);
    seq(a+142,0x8800,0x8068,0x1c08,0x4370,0x3004,0x182d,0x1c28,0xbcf0,0xbc02,0x4708);
    seq(a+168,0x0400,0x0c00);lit(a+172,2,a+196,state);h(a+174,0x8853);
    lit(a+176,2,a+200,R+t);seq(a+178,0x1880,0x7800,0x3804,0x4358,0x3004,0x1809,0x1c08,0x4770);
    lit(reserve,0,pool,seen);seq(reserve+2,0x7001,0x2001,0x4770);h(copy,0x4770);
    b[t+index]=size;b[t+index+1]=0xa7;
    const match=x=>serializerPacketLengths(x,serializerCallbacks(x)),sites=match(b);
    assert.deepEqual([...sites.keys()],[R+a+20,R+a+36]);
    assert.match(sites.get(R+a+20),new RegExp("case "+index+":R\\[6\\]=g.readProvedCartByte\\(R\\[0\\],"+size+"\\)"));
    assert.match(sites.get(R+a+36),new RegExp("case "+index+":R\\[0\\]=g.readProvedCartByte\\(R\\[0\\],"+size+"\\)"));
    assert.ok(!sites.get(R+a+20).includes("case "+(index+1)+":"));
    assert.equal(sites.has(R+a+180),false);
    for(const edit of [
        x=>x.writeUInt16LE(0x2000|(index+1),q+6),
        x=>x.writeUInt16LE(0x1c10,q+8),
        x=>x.writeUInt32LE(state+0x20,a+128),
        x=>x.writeUInt32LE(R+t+1,a+64),
        x=>x.writeUInt32LE(R+t+1,a+200),
        x=>x.writeUInt16LE(0x7846,a+20),
        x=>x.writeUInt16LE(0x3802,a+38),
        x=>x.writeUInt8(3,t+index),
        x=>x.writeUInt8(0x80,t+index),
    ]){const other=Buffer.from(b);edit(other);assert.equal(match(other).size,0);}
    fs.writeFileSync(out+"/packet-"+id+".gba",b);
    fs.writeFileSync(out+"/packet-"+id+".expect",[index,clear,cursor,ret,state,seen,header,size].join(" ")+"\n");
}
console.log("PASS verified packet ordinals, exact helper modes and 18 structural rejects");
