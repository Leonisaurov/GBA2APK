"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),ROM=0x08000000;
const directory=require("../maxmod-mas-directory"),api=require("../maxmod-mas-instrument"),outDir=process.argv[2];
const caller=[
    0xe1d030d9,0xe3530000,0xe5d52016,0xaa000006,0xe3540000,0x11d030b8,0x15c43015,0xe5c52007,
    0xe5d50007,0xe8bd4070,0xe12fff1e,0xe1d030b8,0xe1a03883,0xe1a038a3,0xe0800082,0xe19030b3,
    0xe3540000,0xe5c53007,0x11a03423,0x15c43015
];
for(const [instrumentFn,bankStart,dest,body] of [[0x200,0x360,0x03001000,0x580],[0x3a0,0x1b0,0x03000030,0x620]]){
    const b=Buffer.alloc(0xc00),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    [0x4b04,0x469c,0x6883,0x4461,0x0089,0x6940,0x58cb,0x18c0,0x4770,0x46c0].forEach((v,i)=>h(instrumentFn+2*i,v));
    w(instrumentFn+20,0x3fffffff);
    const enter=0x20,veneer=0xb0,ret=dest+enter+4;
    w(bankStart+enter,0xeb000000|((veneer-enter-8)/4));
    caller.forEach((v,i)=>w(bankStart+enter+4+4*i,v));
    w(bankStart+veneer,0xe59fc000);w(bankStart+veneer+4,0xe12fff1c);w(bankStart+veneer+8,ROM+instrumentFn+1);
    const instructions=[enter,...caller.map((_,i)=>enter+4+4*i),veneer,veneer+4]
        .map(offset=>({offset,width:4,thumb:false}));
    const bank={source:ROM+bankStart,dest,bytes:0xc0,instructions};
    const compact=304,mapped=316,mapOffset=48,sm=mapped+mapOffset+240;
    b.set([1,2,2,1],body);
    [compact,mapped,sm,sm+12,sm+24].forEach((v,i)=>w(body+276+4*i,v));
    h(body+compact+8,0x8002);
    b[body+mapped+5]=7; // one node in each of volume, pan and pitch
    for(const off of [12,24,36]){b[body+mapped+off]=12;b[body+mapped+off+5]=1;}
    b[body+mapped+36+6]=1;
    h(body+mapped+8,mapOffset);
    for(let i=0;i<120;i++)h(body+mapped+mapOffset+2*i,((i&1)+1)*256+119-i);
    const owner={bankSlot:0x03002100,bankCountSlot:0x03002108,bankAddress:ROM+0xe8,moduleCount:1,
        modules:[{address:ROM+body,bytes:0x300}]};
    const prepare=(image,banks=[bank])=>api.prepare(image,directory.prepare(image,[owner]),banks);
    const p=prepare(b);
    assert.equal(p.sites.size,4);
    const a=ROM+body+compact,m=ROM+body+mapped;
    assert.deepEqual(p.records.get(a),{index:0,kind:"single",sample:2,fields:{body:ROM+body,table:ROM+body+276,volume:0,fade:0,action:0,envelopes:0,pan:0,volumeEnvelopeBytes:-1,envelopeHeaders:[]}});
    assert.deepEqual(p.records.get(m).lanes[119],{note:0,sample:2});
    const keys=[4,0x18,0x30,0x40].map(d=>[bank.source,bank.dest,enter+d].join(":"));
    assert(keys.every(k=>p.sites.has(k)));
    for(const [at,v] of [[bankStart+veneer+8,ROM+instrumentFn],[bankStart+enter+4,0xe1d030d8],
        [bankStart+enter+0x40,0xe19030b2]]){
        const bad=Buffer.from(b);bad.writeUInt32LE(v,at);assert.equal(prepare(bad).sites.size,0);
    }
    assert.equal(prepare(b,[{...bank,source:bank.source+4}]).sites.size,0);
    for(const [off,v] of [[mapped+8,12],[mapped+10,1],[mapped+12,16],[mapped+mapOffset+238,0x0380]]){
        const bad=Buffer.from(b);bad.writeUInt16LE(v,body+off);
        const narrow=prepare(bad);assert.equal(narrow.records.has(m),false);
        assert.equal(narrow.sites.has(keys[3]),false);
    }
    const vs=bankStart+0xd0,vd=dest+0x200,vc=0x20,vv=0x90,vret=vd+vc+5,vi=[];
    const vthumb=(off,v)=>{
        h(vs+off,v);
        vi.push({offset:off,width:2,thumb:true});
    };
    [0x7a69,0x2900,0xd01e,0x0020].forEach((op,i)=>vthumb(vc-8+2*i,op));
    h(vs+vc,0xf000);h(vs+vc+2,0xf800+((vv-vc-4)>>1));vi.push({offset:vc,width:4,thumb:true});
    [0x22ff,0x21c0,0x7903,0x019b,0x4013,0x8aaa,0x438a,0x4313,0x82ab,0x7943,0x469c,0x2320,0x469b,
        0x7df2,0x4659,0x0013,0x438b,0x4661,0x0709,0xd501,0x465b,0x4313,0x75f3,0x7983,0x061a,0xd501,0x005b,
        0x70ab].forEach((op,i)=>vthumb(vc+4+2*i,op));
    vthumb(vv,0x4778);
    for(const [off,op] of [[vv+4,0xe59fc000],[vv+8,0xe12fff1c]]){
        w(vs+off,op);vi.push({offset:off,width:4,thumb:false});
    }
    w(vs+vv+12,ROM+instrumentFn+1);
    const vb={source:ROM+vs,dest:vd,bytes:0xa0,instructions:vi};
    b[body+compact+4]=3;b[body+compact+6]=155;
    const q=prepare(b,[bank,vb]);
    assert.equal(q.sites.size,7);assert.equal(q.voice,true);assert.equal(q.records.get(a).fields.action,3);
    for(const [off,v] of [[vc+8,0x7902],[vc+22,0x7903],[vc+50,0x79c3],[vv,0x4770]]){
        const bad=Buffer.from(b);bad.writeUInt16LE(v,vs+off);
        assert.equal(prepare(bad,[bank,vb]).sites.size,4);
    }
    const direct=0xa20,fade=0xb20,gain=0xb60;
    for(const [at,pre,after] of [
        [direct,[0x4651],[0x2101,0x0002,0x7943,0x4681,0x320c,0x420b,0xd06d,0x7b07,0x19d3,0x9303,0x4643]],
        [fade,[0x4651,0x0030],[0x88a3,0x7842,0x1a9b,0x43da,0x17d2,0x4013,0x80a3,0x7d61,0x465f,0x2900]],
        [gain,[0x4651,0x0030],[0x464b,0x4641,0x79da,0x4b27,0x7a1b,0x4353,0x7802,0x4353,0x7932,0x0709,0xd501]],
    ]){
        pre.forEach((v,i)=>h(at-2*pre.length+2*i,v));after.forEach((v,i)=>h(at+4+2*i,v));
        const disp=(instrumentFn-at-4)>>1;
        h(at,0xf000|((disp>>11)&2047));h(at+2,0xf800|(disp&2047));
    }
    const pan=[0x464b,0x795b,0x079b,0xd519,0x9b03,0x781b,0x4698,0x9b03,0x0021,0x469c,0x0020,0xab05,
        0x4662,0x9300,0x3119,0x0023,0x4fa4,0x3008,0x44e0];
    const pitch=[0x4643,0x9303,0x464b,0x2204,0x795b,0x4690,0x4213,0xd042,0x9b03,0x799b,0x2b00,0xd13e];
    pan.forEach((v,i)=>h(direct+0x4e+2*i,v));pitch.forEach((v,i)=>h(direct+0x86+2*i,v));
    for(const at of [direct+0x2c,direct+0x74]){
        const disp=(0x9d8-at-4)>>1;h(at,0xf000|((disp>>11)&2047));h(at+2,0xf800|(disp&2047));
    }
    b[body+compact]=85;b[body+compact+1]=37;
    const qq=prepare(b,[bank,vb]);
    assert.deepEqual([...qq.directSites.keys()],[ROM+direct+8,ROM+direct+18,ROM+direct+0x50,
        ROM+direct+0x8e,ROM+direct+0x58,ROM+direct+0x98,ROM+fade+6,ROM+gain+16]);
    assert.equal(qq.records.get(m).fields.volumeEnvelopeBytes,12);
    for(const [at,n,count] of [[direct+8,0x7983,2],[fade-4,0x4659,7],[gain+2,0xffff,7],[direct+0x50,0x799b,4],[direct+0x74,0xf380,4]]){
        const bad=Buffer.from(b);bad.writeUInt16LE(n,at);
        assert.equal(prepare(bad,[bank,vb]).directSites.size,count);
    }
    const evalStart=0xc20,evalDest=0x03006000+(dest&0xff0),blThunk=0x9d8,pool=0xbec,ev=[0xb5f0,0x4647,0x46ce,0x4689,0xb580,0x0005,0x9807,0x0019,
        0x4684,0x464b,0x781c,0x4663,0x1ca6,0x00b7,0x46b8,0x19d7,
        0x78bf,0x8828,0x067f,0x0cff,0x601f,0x2800,0xd11f,0x7897,
        0x42a7,0xd103,0x8028,0x7854,0x2002,0xe007,0x7917,0x42a7,
        0xd10c,0x7dcb,0x07db,0xd509,0x8028,0x78d4,0x464b,0x701c,
        0xbcc0,0x46b9,0x46b0,0xbcf0,0xbc02,0x4708,0x7953,0x3b01,
        0x041b,0x0c1b,0x429c,0xd109,0x2300,0x802b,0xe7e4,0x4643,
        0x5e9b,0x4343,0x10db,0x19db,0x4667,0x603b,0x00b6,0x1992,
        0x8852,0x3001,0x0400,0x0c00,0x09d2,0x4282,0xd103,0x2000,
        0x3401,0x0624,0x0e24,0x8028,0xe7ce];
    const grown=Buffer.alloc(0xd00);b.copy(grown);
    grown.writeUInt16LE(0x4738,blThunk);
    for(const [call,tail] of [[direct+0x2c,[0x0023,0x1da0,0x3118]],[direct+0x74,[0x3008,0x44e0]]]){
        const prod=call-2*(tail.length+1),imm=(pool-((prod+4)&~3))>>2;
        grown.writeUInt16LE(0x4f00|imm,prod);
        tail.forEach((v,i)=>grown.writeUInt16LE(v,prod+2+2*i));
    }
    grown.writeUInt32LE(evalDest+1,pool);
    ev.forEach((v,i)=>grown.writeUInt16LE(v,evalStart+2*i));
    grown.writeUInt16LE(0xff83,body+mapped+22); // packed point, not just low seven bits
    grown.writeInt16LE(-32768,body+mapped+20);
    const eb={source:ROM+evalStart,dest:evalDest,bytes:0xa0,
        instructions:ev.map((_,i)=>({offset:2*i,width:2,thumb:true}))};
    const typed=prepare(grown,[bank,vb,eb]);
    assert.deepEqual([...typed.envelopeReturns.values()],[0,1]);
    assert.equal(typed.sites.size,15);
    for(const [at,value] of [[blThunk,0x4730],[evalStart+32,0x787f],[evalStart+112,0x5e9c]]){
        const wrong=Buffer.from(grown);wrong.writeUInt16LE(value,at);
        assert.equal(prepare(wrong,[bank,vb,eb]).envelopeReturns.size,0);
    }
    const evalRet=(ROM+direct+0x30)|1;
    if(!outDir||instrumentFn!==0x200)continue;
    api.emit(outDir,typed);
    fs.writeFileSync(path.join(outDir,"MaxmodInstrumentProbe.java"),`
package com.gba2apk.game;
class Program {static boolean NO_CARTRIDGE=true;}
class Game { int[] R=new int[16]; int count=1,body=${ROM+body},table=${ROM+body+276},slot=1,originalReturn=0;
 int rw(int a){return a==${owner.bankSlot}?${owner.bankAddress}:a==${owner.bankCountSlot}?count:
   a==0x03003014?body:a==0x03003008?table:
   a==0x03003218?originalReturn:a==0x03003208?0x03003100:a==0x03003210?0x03003000:0;}
 int rb(int a){if(a!=0x03003109&&a!=0x03003112)throw new AssertionError(a);return slot;}}
class MaxmodInstrumentProbe {
 static void eq(int a,int b){if(a!=b)throw new AssertionError(a+" != "+b);}
 public static void main(String[] args){
  Game g=new Game(); int compact=${a},mapped=${m},ret=${ret};g.R[14]=ret;
  eq(NativeMaxmodInstrument.selector(g,compact,0,ret,0),0x8002);
  eq((byte)(NativeMaxmodInstrument.selector(g,compact,0,ret,0)>>>8),-128);
  eq(NativeMaxmodInstrument.selector(g,compact,0,ret,2),-1);
  eq(NativeMaxmodInstrument.selector(g,mapped,4,ret,2),48);
  eq(NativeMaxmodInstrument.selector(g,mapped,4,ret,1),-1);
  eq(NativeMaxmodInstrument.selector(g,compact,4,ret,0),-1);
  eq(NativeMaxmodInstrument.selector(g,compact+1,0,ret,0),-1);
  for(int note=0;note<120;note++)eq(NativeMaxmodInstrument.notePair(g,mapped+2*note,4,note,48,ret),
    ((note&1)+1)*256+119-note);
  eq(NativeMaxmodInstrument.notePair(g,mapped-2,4,-1,48,ret),-1);
  eq(NativeMaxmodInstrument.notePair(g,mapped+240,4,120,48,ret),-1);
  eq(NativeMaxmodInstrument.notePair(g,mapped+2,4,0,48,ret),-1);
  eq(NativeMaxmodInstrument.notePair(g,mapped,4,0,52,ret),-1);
  eq(NativeMaxmodInstrument.notePair(g,mapped,0,0,48,ret),-1);
  g.R[14]+=4;eq(NativeMaxmodInstrument.selector(g,compact,0,ret,0),-1);g.R[14]=ret;
  g.R[14]=${vret};int player=0x03003000,ch=0x03003100;
  eq(NativeMaxmodInstrument.voice(g,compact,player,ch,${vret},0),3);
  eq(NativeMaxmodInstrument.voice(g,compact,player,ch,${vret},1),0);
  eq(NativeMaxmodInstrument.voice(g,compact,player,ch,${vret},2),155);
  eq(NativeMaxmodInstrument.voice(g,compact+1,player,ch,${vret},2),-1);
  eq(NativeMaxmodInstrument.voice(g,compact,player+1,ch,${vret},2),-1);
  eq(NativeMaxmodInstrument.voice(g,compact,player,ch,${vret}+2,0),-1);
  g.slot=2;eq(NativeMaxmodInstrument.voice(g,compact,player,ch,${vret},0),-1);g.slot=1;
  g.table+=4;eq(NativeMaxmodInstrument.voice(g,compact,player,ch,${vret},0),-1);g.table-=4;
  g.body+=4;eq(NativeMaxmodInstrument.voice(g,compact,player,ch,${vret},0),-1);g.body-=4;
  int directRet=${(ROM+direct+4)|1};g.R[14]=directRet;
  eq(NativeMaxmodInstrument.metadata(g,compact,player,ch,1,directRet,0),0);
  eq(NativeMaxmodInstrument.metadata(g,compact,player,ch,1,directRet,1),-1);
  eq(NativeMaxmodInstrument.metadata(g,compact,player,ch,1,directRet,2),37);
  eq(NativeMaxmodInstrument.metadata(g,compact,player,ch,1,directRet,3),85);
  eq(NativeMaxmodInstrument.metadata(g,mapped,player,ch,1,directRet,1),-1);
  g.slot=2;
  eq(NativeMaxmodInstrument.metadata(g,mapped,player,ch,2,directRet,0),7);
  eq(NativeMaxmodInstrument.metadata(g,mapped,player,ch,2,directRet,1),12);
  eq(NativeMaxmodInstrument.metadata(g,mapped+12,player,ch,2,directRet,1),-1);
  eq(NativeMaxmodInstrument.metadata(g,mapped,player,ch,1,directRet,1),-1);
  g.originalReturn=${evalRet};
  eq(NativeMaxmodInstrument.evaluate(g,mapped,mapped+12,mapped+22,0,0x03003200,2,0),0x83);
  eq(NativeMaxmodInstrument.evaluate(g,mapped,mapped+12,mapped+22,0,0x03003200,2,7),0xff83);
  eq(NativeMaxmodInstrument.evaluate(g,mapped,mapped+12,mapped+20,0,0x03003200,2,6),-32768);
  eq(NativeMaxmodInstrument.evaluate(g,mapped,mapped+12,mapped+26,1,0x03003200,2,0),-65536);
  eq(NativeMaxmodInstrument.evaluate(g,mapped,mapped+24,mapped+34,0,0x03003200,2,0),-65536);
  eq(NativeMaxmodInstrument.evaluate(g,mapped,mapped+12,mapped+22,0,0x03003204,2,0),-65536);
  eq(NativeMaxmodInstrument.evaluate(g,mapped,mapped+12,mapped+22,0,0x03003200,1,0),-65536);
  eq(NativeMaxmodInstrument.envelopeHeader(g,mapped,mapped+24,player,ch,2,directRet,1),12);
  eq(NativeMaxmodInstrument.envelopeHeader(g,mapped,mapped+36,player,ch,2,directRet,2),1);
  eq(NativeMaxmodInstrument.envelopeHeader(g,mapped,mapped+12,player,ch,2,directRet,1),-1);
  eq(NativeMaxmodInstrument.envelopeHeader(g,mapped,mapped+26,player,ch,2,directRet,1),-1);
  eq(NativeMaxmodInstrument.envelopeHeader(g,mapped,mapped+36,player,ch,2,directRet,1),-1);
  g.R[14]=ret;
  g.count=2;eq(NativeMaxmodInstrument.selector(g,compact,0,ret,0),-1);
  System.out.println("PASS JVM compact/sample and mapped/note operands with rejection outside owner/slot");
 }
}
`);
}
console.log("PASS Maxmod compact and mapped descriptors, copied caller/veneer and negative note cursors");
