"use strict";
const assert=require("node:assert/strict"),{prepare}=require("../script-records"),ROM=0x08000000;
for(const [id,f,opcode,close,count] of [[0,0x234,18,31,39],[1,0x282,34,3,45]]){
    const rom=Buffer.alloc(0x1800),h=(a,v)=>rom.writeUInt16LE(v,a),w=(a,v)=>rom.writeUInt32LE(v>>>0,a);
    const seq=(a,v)=>v.forEach((x,i)=>h(a+2*i,x)),
        lit=(p,r,q,v)=>{h(p,0x4800|r<<8|(q-((p+4)&~3))/4);w(q,v);},
        bl=(p,q)=>{const d=q-p-4;seq(p,[0xf000|(d>>12&2047),0xf800|(d>>1&2047)]);};
    const pool=(f+64)&~3,arena=0x02000310+id*40,table=0xd80+id*0x180,
        init=f+120,start=f+172,run=f+212,read=f+360,handler=f+412,bit=f+484,
        end=f+574,stop=f+600,veneer=f+616,caller=f+650,cPool=(caller+16)&~3,stream=0x1103+id*0x54;
    seq(f,[0xb530,0x1c05]);lit(f+4,4,pool,arena);lit(f+6,1,pool+4,ROM+table);
    lit(f+8,2,pool+8,ROM+table+count*4);h(f+10,0x1c20);bl(f+12,init);
    seq(f+16,[0x1c20,0x1c29]);bl(f+20,start);lit(f+24,0,pool+12,arena);bl(f+26,run);
    seq(f+30,[0x0600,0x0e00,0x2801,0xd0f8,0xbc30,0xbc01,0x4700]);
    seq(init,[0xb500,0x1c03,0x2000,0x7058,0x6098,0x7018,0x6058,0x65d9,0x661a]);
    seq(start,[0x6081,0x2101,0x7041,0x2001,0x4770]);
    seq(run,[0xb510,0x1c04,0x7860,0x2801,0xd019]);
    seq(run+84,[0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20]);
    bl(run+106,veneer);h(veneer,0x4708);
    seq(read,[0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770]);
    h(handler,0xb500);bl(handler+2,read);seq(handler+6,[0x0400,0x0c00]);bl(handler+10,bit);
    seq(handler+14,[0x2000,0xbc02,0x4708]);w(table+4*opcode,ROM+handler+1);
    seq(bit,[0xb510,0x0400,0x0c04,0x1c20]);bl(bit+8,bit+64);h(bit+64,0x4770);
    seq(bit+12,[0x1c02,0x2a00,0xd006,0x2007,0x4020,0x2101,0x4081,0x7810,0x4301,
      0x7011,0x2000,0xbc10,0xbc02,0x4708]);
    h(end,0xb500);bl(end+2,stop);seq(end+6,[0x2000,0xbc02,0x4708]);seq(stop,[0x2100,0x7041,0x6081,0x4770]);
    w(table+4*close,ROM+end+1);
    lit(caller,0,cPool,ROM+stream);bl(caller+2,f);
    rom.set([opcode,22+id,1,opcode,36-id,2,close,0xd0],stream);
    const v=prepare(rom);
    assert.equal(v.plans[0].streams.get(ROM+stream).length,3);
    assert.deepEqual([...v.targets],[ROM+handler+1,ROM+end+1]);
    assert.equal(v.plans[0].bytes.has(ROM+stream+7),false);
    const word=0x800+id*0x50,compare=word+0x48,relational=compare+0x38,then=relational+0x40,
        predicates=then+0x40,push=then+0x64,ret=push+0x28,pop=ret+0x18,popField=pop+0x18,
        cmpOp=10+id,callOp=14+id,retOp=20+id,narrowOp=25+id,narrow=popField+0x22,
        graph=stream+0x20,child=graph+16;
    seq(word,[0xb570,0x1c03,0x6898,0x7806,0x3001,0x6098,0x7805,0x1c42,0x609a,0x7844,0x1c51,
        0x6099,0x7850,0x3101,0x6099,0x0200,0x1900,0x0200,0x1940,0x0200,0x1980,0xbc70,0xbc02,0x4708]);
    seq(compare,[0xb530,0x1c04]);bl(compare+4,read);seq(compare+8,[0x0400,0x0c00]);bl(compare+12,bit);
    seq(compare+16,[0x8805,0x1c20]);bl(compare+20,read);seq(compare+24,[0x1c01,0x0409,0x0c09,0x1c28]);
    bl(compare+32,relational);seq(compare+36,[0x70a0,0x2000,0xbc30,0xbc02,0x4708]);
    seq(relational,[0xb500,0x0400,0x0c00,0x0409,0x0c09,0x4288,0xd201,0x2000,0xe004,
        0x4288,0xd001,0x2002,0xe000,0x2001,0xbc02,0x4708]);
    seq(then,[0xb530,0x1c05,0x68a8,0x7804,0x3001,0x60a8,0x1c28]);bl(then+14,word);
    h(then+18,0x1c02);lit(then+20,1,(then+56)&~3,ROM+predicates);
    seq(then+22,[0x0060,0x1900,0x78ab,0x18c0,0x1840,0x7800,0x2801,0xd103,0x1c28,0x1c11]);bl(then+42,push);
    seq(then+46,[0x2000,0xbc30,0xbc02,0x4708]);
    rom.set([1,0,0,0,1,0,0,0,1,1,1,0,0,1,1,1,0,1],predicates);
    seq(push,[0xb530,0x1c04,0x1c0d,0x68a1]);bl(push+8,stop);seq(push+12,[0x60a5,0xbc30,0xbc01,0x4700]);
    h(ret,0xb500);bl(ret+2,pop);seq(ret+6,[0x2000,0xbc02,0x4708]);seq(pop,[0xb510,0x1c04]);
    bl(pop+4,popField);seq(pop+8,[0x60a0,0xbc10,0xbc01,0x4700]);
    seq(popField,[0xb500,0x1c02,0x7810,0x2800,0xd008,0x3801,0x7010]);
    h(narrow,0xb500);bl(narrow+2,read);seq(narrow+6,[0x0400,0x0c00]);bl(narrow+10,bit);
    seq(narrow+14,[0x0600,0x0e00]);bl(narrow+18,stop);seq(narrow+22,[0x2000,0xbc02,0x4708]);
    for(const [i,a] of [[cmpOp,compare],[callOp,then],[retOp,ret],[narrowOp,narrow]])w(table+4*i,ROM+a+1);
    rom.set([cmpOp,3,64,18,0,callOp,1,0,0,0,0,close],graph);w(graph+7,ROM+child);
    rom.set([narrowOp,id+1,0,retOp],child);
    const world=[{triggers:new Map([[ROM+graph,{tag:3,target:ROM+graph}]])}];
    const admitted=prepare(rom,world);
    assert.deepEqual(admitted.plans[0].streams.get(ROM+graph).map(x=>x.kind),["compare","call-if","end","narrow","return"]);
    assert.equal(admitted.sites.has(ROM+word+12),true);
    assert.equal(admitted.plans[0].bytes.has(ROM+graph+12),false);
    for(const alter of [x=>x.writeUInt32LE(ROM+graph+9,graph+7),x=>x.writeUInt8(6,graph+6),
        x=>x.writeUInt8(0,predicates+9),x=>x.writeUInt16LE(0x6030,pop+8)]){
        const bad=Buffer.from(rom);alter(bad);assert.equal(prepare(bad,world).plans[0].streams.has(ROM+graph),false);
    }
    const long=Buffer.concat([rom,Buffer.alloc(0x6000)]),testCode=0x1a00+id*0x100,
        getFlag=testCode+0x30,goto=testCode+0x60,take=goto+0x60,
        root=0x2450+id*0x40,sub=root+24,remote=root+0x5000,checkOp=4,gotoOp=5;
    const hh=(p,x)=>long.writeUInt16LE(x,p),ww=(p,x)=>long.writeUInt32LE(x>>>0,p);
    const ss=(p,x)=>x.forEach((v,i)=>hh(p+2*i,v));
    const bb=(p,q)=>{const d=q-p-4;ss(p,[0xf000|((d>>12)&2047),0xf800|((d>>1)&2047)]);};
    ss(testCode,[0xb510,0x1c04,0,0,0x0400,0x0c00,0,0,0x70a0,0x2000,0xbc10,0xbc02,0x4708]);
    bb(testCode+4,read);bb(testCode+12,getFlag);
    ss(getFlag,[0xb510,0x0400,0x0c04,0x1c20,0,0,0x2800,0xd009,0x7800,0x2107,0x4021,0x4108,0x2101,
        0x4008,0x2800,0xd001,0x2001,0xe000,0x2000,0xbc10,0xbc02,0x4708]);
    bb(getFlag+8,bit+64);
    rom.copy(long,goto,then,then+54);bb(goto+14,word);bb(goto+42,take);ss(take,[0x6081,0x4770]);
    const gPool=(goto+60)&~3;hh(goto+20,0x4900|((gPool-((goto+24)&~3))/4));ww(gPool,ROM+predicates);
    ww(table+4*checkOp,ROM+testCode+1);ww(table+4*gotoOp,ROM+goto+1);
    long.set([checkOp,0xff,1,callOp,1,0,0,0,0,close],root);ww(root+5,ROM+sub);
    long.set([checkOp,3,2,gotoOp,1,0,0,0,0,checkOp,4,2,retOp],sub);ww(sub+5,ROM+remote);long[remote]=retOp;
    const streamPlan=z=>prepare(z,[{triggers:new Map([[ROM+root,{tag:3,target:ROM+root}]])}]).plans[0]?.streams.get(ROM+root);
    assert.ok(streamPlan(long)?.some(x=>x.kind==="test-bit"));
    assert.ok(streamPlan(long)?.some(x=>x.kind==="goto-if"));
    assert.ok(streamPlan(long)?.some(x=>x.offset===ROM+remote&&x.kind==="return"));
    for(const edit of [x=>x.writeUInt16LE(0x7020,testCode+16),x=>x.writeUInt16LE(0x60a1,take),
        x=>x.writeUInt8(checkOp,remote),x=>x.writeUInt32LE(ROM+sub,sub+5),
        x=>x.writeUInt32LE(ROM+sub+2,sub+5),x=>x.writeUInt8(gotoOp,root+3)]){
        const bad=Buffer.from(long);edit(bad);assert.equal(streamPlan(bad),undefined);
    }
    const scan=0x2220+id*0x50, lp=scan-16,bank=scan+56,n=6+id,first=0x540+id*0x30;
    ss(scan-32,[0x2100,0x4c02,0x4802,0xe009]);ww(lp,ROM+bank);
    ss(scan-12,[0x2000,0xe00d,0x3002,0x3101,0x2900|(n-1),0xdc0a,0x8803,0x429a,0xd1f8,0x1c10]);
    bb(scan+8,getFlag);ss(scan+12,[0x0600,0x2800,0xd1f0,0x2001,0x7020,0xbc10,0xbc01,0x4700]);
    for(let j=0;j<n;j++)hh(bank+2*j,first+j);
    const readList=z=>prepare(z).sites.get(ROM+scan);
    assert.match(readList(long),/readProvedCartHalf/);
    for(const edit of [x=>x.writeUInt16LE(first+6,bank+6),x=>x.writeUInt16LE(0xd1f9,scan+4),
        x=>x.writeUInt16LE(0x2960,scan-4),x=>x.writeUInt16LE(0x70a1,testCode+16)]){
        const bad=Buffer.from(long);edit(bad);assert.equal(readList(bad),undefined);
    }
    const mixed=0x12c0+id*0x46,mixedOp=7+id,from=0x1410+id*0x47,side=0x1500+id*0x32,cursor=id?3:1;
    seq(mixed,[0xb510,0x1c04]);bl(mixed+4,read);bl(mixed+8,side);
    h(side,0x4770);
    h(mixed+12,0x6880|4<<3|cursor);
    for(let j=0;j<1+id;j++)seq(mixed+14+6*j,[0x7800|cursor<<3|2,0x3001|cursor<<8,0x6080|4<<3|cursor]);
    seq(mixed+20+6*id,[0x2000,0xbc10,0xbc02,0x4708]);
    w(table+4*mixedOp,ROM+mixed+1);
    const values=[mixedOp,0x34,0x12,0x77,...(id?[0x66]:[]),opcode,1,0,close];
    rom.set(values,from);
    const external=[{triggers:new Map(),predicateRoots:new Set([ROM+from])}];
    const v2=prepare(rom,external);
    assert.deepEqual(v2.plans[0].streams.get(ROM+from).map(x=>x.kind),["fixed","bit","end"]);
    assert.deepEqual(v2.plans[0].streams.get(ROM+from)[0].params,id?[2,1,1]:[2,1]);
    for(let j=0;j<1+id;j++)assert.match(v2.sites.get(ROM+mixed+14+6*j),new RegExp("R\\[2\\].*R\\["+cursor+"\\]"));
    assert.equal(v2.plans[0].bytes.has(ROM+from+values.length),false);
    for(const edit of [x=>x.writeUInt16LE(0x6000,mixed+18),x=>x.writeUInt16LE(0x1c0c,mixed+2),
        x=>x.writeUInt16LE(0x2001,mixed+20+6*id),x=>x.writeUInt16LE(0x3002|cursor<<8,mixed+16)]){
        const bad=Buffer.from(rom);edit(bad);assert.equal(prepare(bad,external).plans[0].streams.has(ROM+from),false);
    }
    for(const mutate of [x=>x.writeUInt16LE(0x4770,veneer),
        x=>x.writeUInt16LE(0x7800,read+10),x=>x.writeUInt8(255,stream+6),
        x=>x.writeUInt32LE(ROM+end,table+4*close),x=>x.writeUInt32LE(ROM+stream+1,cPool)]){
        const bad=Buffer.from(rom);mutate(bad);assert.equal(prepare(bad).plans.length,0);
    }
}
console.log("PASS independently typed script records and retained operand/dispatch semantics");
