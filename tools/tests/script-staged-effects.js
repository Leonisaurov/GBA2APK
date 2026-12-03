"use strict";
const assert=require("node:assert/strict"),{discover}=require("../script-staged-effects");
const ROM=0x08000000;
for(let id=0;id<2;id++){
    const r=Buffer.alloc(0x4000),delta=id*0x680,run=0x280+delta,half=run+132,word=run+160,
        bx0=run+216,bx1=run+220,history=run+224,delay=run+268,countdown=run+312,
        music=run+352,saveSong=run+428,request=run+448,msg=run+488,owner=run+552,
        interpreter=run+616,end=interpreter+(42+id)*4,source=0x2402+delta,text=source+128,
        addr=(id?0x03001340:0x020026a0),modeAddr=addr,prevAddr=addr+2,delayAddr=addr+8,
        [oHistory,oDelay,oMusic,oMessage]=[11+id,22+id,25+id,35+id],flag=id,
        h=(p,v)=>r.writeUInt16LE(v,p),w=(p,v)=>r.writeUInt32LE(v>>>0,p),
        ops=(p,...a)=>a.forEach((v,i)=>h(p+2*i,v)),
        bl=(p,q)=>{const d=q-p-4;ops(p,0xf000|((d>>12)&2047),0xf800|((d>>1)&2047));},
        lit=(p,j,q,v)=>{h(p,0x4800|j<<8|((q-((p+4)&~3))>>2));w(q,v);};
    ops(run-16,0x2202,0x7042,0x6041,0x4770);
    ops(run,0xb510,0x1c04,0x7860,0x2801,0xd019);
    ops(run+12,0xdc02,0x2800,0xd00e,0xe030,0x2802,0xd12e,0x6860,0x2800,0xd00d);
    bl(run+30,bx0);ops(run+34,0x0600,0x0e00,0x2801,0xd125,0x7060);
    ops(run+84,0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20);
    bl(run+106,bx1);ops(bx0,0x4700);ops(bx1,0x4708);
    ops(half,0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770);
    ops(word,0xb570,0x1c03,0x6898,0x7806,0x3001,0x6098,0x7805,0x1c42,0x609a,0x7844,0x1c51,
        0x6099,0x7850,0x3101,0x6099,0x0200,0x1900,0x0200,0x1940,0x0200,0x1980,0xbc70,0xbc02,0x4708);
    lit(history,2,history+24,prevAddr);lit(history+2,3,history+28,modeAddr);
    ops(history+4,0x8819,0x8011,0x6881,0x780a,0x801a,0x3101,0x6081,0x2000,0x4770);
    lit(owner,2,owner+16,prevAddr);lit(owner+2,1,owner+20,modeAddr);
    ops(owner+4,0x8808,0x8010,0x800d,0xbc30,0xbc01,0x4700);
    ops(delay,0xb510,0x1c04);bl(delay+4,half);lit(delay+8,1,delay+28,delayAddr);
    h(delay+10,0x8008);lit(delay+12,1,delay+32,ROM+countdown+1);h(delay+14,0x1c20);bl(delay+16,run-16);
    ops(delay+20,0x2001,0xbc10,0xbc02,0x4708);
    h(countdown,0xb500);lit(countdown+2,1,countdown+20,delayAddr);
    ops(countdown+4,0x8808,0x3801,0x8008,0x0400,0x2800,0xd003,0x2000,0xe002);
    ops(countdown+24,0x2001,0xbc02,0x4708);
    ops(music,0xb530,0x1c04);bl(music+4,half);
    ops(music+8,0x0400,0x0c01,0x1c0d,0x68a0,0x7802,0x3001,0x60a0);
    lit(music+22,0,music+60,addr+0x88);
    ops(music+24,0x7800,0x3802,0x0600,0x0e00,0x2801,0xd907,0x2a01,0xd102,0x1c08);
    bl(music+42,saveSong);h(music+46,0x1c28);bl(music+48,request);
    ops(music+52,0x2000,0xbc30,0xbc02,0x4708);
    lit(saveSong,1,saveSong+8,addr+0x90);ops(saveSong+2,0x6809,0x8588,0x4770);
    lit(request,1,request+20,addr+0x98);h(request+2,0x8008);
    lit(request+4,1,request+24,addr+0x9a);ops(request+6,0x2000,0x8008);
    lit(request+10,1,request+28,addr+0x9c);ops(request+12,0x2001,0x7008,0x4770);
    ops(msg,0xb510,0x1c04);bl(msg+4,word);ops(msg+8,0x2800,0xd100,0x6e60);bl(msg+14,bx1);
    ops(msg+18,0x2000,0xbc10,0xbc02,0x4708);
    for(const [opcode,target] of [[oHistory,history],[oDelay,delay],[oMusic,music],[oMessage,msg]])
        w(interpreter+opcode*4,ROM+target+1);
    r.set([oHistory,0x5a+id,oDelay,0,0,oMusic,0,0,flag,oMessage,0,0,0,0],source);
    h(source+3,128+id);h(source+6,0x208+id);w(source+10,ROM+text);
    r[text]=0xff;
    // Shape discovery must not consume even the first text byte.
    r.readUInt8=function(p){assert.notEqual(p,text);return Buffer.prototype.readUInt8.call(this,p);};
    const row={offset:ROM+source,runner:ROM+run,base:ROM+interpreter,end:ROM+end},[p]=discover(r,[row]);
    assert(p);
    assert.deepEqual(p.records.map(x=>x.kind),["mode-history","wait-frames","song-request"]);
    assert.deepEqual(p.records.map(x=>x.params),[[1],[2],[2,1]]);
    assert.deepEqual(p.records.map(x=>x.operands),[[0x5a+id],[128+id],[0x208+id,flag]]);
    assert.deepEqual(p.targets,[ROM+history+1,ROM+delay+1,ROM+music+1,ROM+countdown+1]);
    assert.equal(p.frontier,ROM+source+9);
    assert.deepEqual(p.records[0].reads,[{at:ROM+history+10,reg:2,src:1,plus:0}]);
    assert.deepEqual(p.records[2].reads,[{at:ROM+music+16,reg:2,src:0,plus:0}]);
    assert.equal(p.messageCandidate.source,ROM+text);
    assert.deepEqual(discover(r,[]),[]);
    assert.deepEqual(discover(r,[{...row,offset:row.offset+1}]),[]);
    for(const [at,value,width=2] of [
        [history+10,0x7809],[history+14,0x3102],[history+24,prevAddr+2,4],[owner+8,0x800c],
        [delay+10,0x800c],[delay+32,ROM+countdown,4],[countdown+8,0x8009],[countdown+20,delayAddr+2,4],
        [run+26,0x6870],[music+16,0x7842],[music+30,0x0e01],[saveSong+4,0x85c8],
        [request+24,addr+0x9e,4],[source+8,2,1],[source+10,0,4],[source+10,ROM+history,4],
        [msg+12,0x6ea0],
    ]){
        const bad=Buffer.from(r);
        if(width===4)bad.writeUInt32LE(value,at);else if(width===2)bad.writeUInt16LE(value,at);else bad[at]=value;
        assert.deepEqual(discover(bad,[row]),[],"unexpected staged effect after mutation "+at.toString(16));
    }
}
console.log("PASS two relocated staged-effect corridors, 38 negative controls, explicit message stays unowned");
