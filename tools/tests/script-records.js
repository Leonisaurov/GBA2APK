"use strict";
const assert=require("node:assert/strict"),{prepare,admitSpecial,emit}=require("../script-records"),ROM=0x08000000;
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
    // Separate background owners may all share the same properly
    // bounded standard script. Keep the legacy typed stream unchanged.
    const code=0x3000+id*0x200,load=code,standard=code+0x40,msg=code+0x90,wait=code+0xc0,
        lock=code+0xf0,button=code+0x130,release=code+0x190,stack=code+0x220,
        bankStd=0x3930+id*0x50,nStd=5+id,jStd=id+1,bg=0x4600+id*0x500,helper=bg+0x420,
        txt=helper+0x30,slot=bankStd+4*jStd,
        [loadOp,stdOp,msgOp,waitOp,lockOp,buttonOp,releaseOp]=[1,2,16,19,23,28,29];
    ss(run-16,[0x2202,0x7042,0x6041,0x4770]);
    ss(load,[0xb530,0x1c04,0x68a0,0x7805,0x3001,0x60a0,0x1c20]);
    bb(load+14,word);ss(load+18,[0x00ad,0x3464,0x1964,0x6020,0x2000,0xbc30,0xbc02,0x4708]);
    const litLong=(p,r,q,v)=>{hh(p,0x4800|r<<8|(q-((p+4)&~3))/4);ww(q,v);};
    ss(standard,[0xb500,0x1c02,0x6890,0x7801,0x3001,0x6090,0x0089]);
    litLong(standard+14,0,standard+40,ROM+bankStd);hh(standard+16,0x1809);
    litLong(standard+18,0,standard+44,ROM+bankStd+nStd*4);
    ss(standard+20,[0x4281,0xd203,0x6809,0x1c10]);bb(standard+28,push);
    ss(standard+32,[0x2000,0xbc02,0x4708]);
    bb(push+8,stack);
    ss(stack,[0xb500,0x1c02,0x1c0b,0x7811,0x1c48,0x2813,0xdc09,0x0088,0x1c11,
        0x310c,0x1809,0x600b,0x7810,0x3001,0x7010,0x2000,0xe000,0x2001,0xbc02,0x4708]);
    ss(msg,[0xb510,0x1c04]);bb(msg+4,word);ss(msg+8,[0x2800,0xd100,0x6e60]);bb(msg+14,veneer);
    ss(msg+18,[0x2000,0xbc10,0xbc02,0x4708]);
    hh(wait,0xb500);litLong(wait+2,1,wait+24,ROM+veneer+1);bb(wait+4,run-16);ss(wait+8,[0x2001,0xbc02,0x4708]);
    ss(lock,[0xb510,0x1c04]);bb(lock+4,veneer);ss(lock+8,[0x2800,0xd109]);bb(lock+12,veneer);
    litLong(lock+16,1,lock+28,ROM+veneer+1);hh(lock+18,0x1c20);bb(lock+20,run-16);
    ss(lock+24,[0x2001,0xe002]);ss(lock+32,[0x2000,0xbc10,0xbc02,0x4708]);
    ss(button,[0xb510,0x1c04]);litLong(button+4,0,button+52,arena);hh(button+6,0x6004);bb(button+8,veneer);
    ss(button+12,[0x0600,0x0e00,0x2801,0xd003]);litLong(button+20,0,button+56,arena+4);
    ss(button+22,[0x7800,0x2802,0xd102]);litLong(button+28,1,button+60,arena+8);
    ss(button+30,[0x2000,0x7008]);litLong(button+34,1,button+64,ROM+veneer+1);
    hh(button+36,0x1c20);bb(button+38,run-16);ss(button+42,[0x2001,0xbc10,0xbc02,0x4708]);
    // Three original native-yield continuations derived from the exact
    // mode-2 context load. None is part of the script's byte catalog.
    const lockYield=0x5c00+id*0x240,waitYield=lockYield+0x40,buttonYield=lockYield+0x80,
        yieldBranch=lockYield+0x140;
    ss(run+12,[0xdc02,0x2800,0xd00e,0xe030,0x2802,0xd12e,0x6860,0x2800,0xd00d]);
    bb(run+30,yieldBranch);hh(yieldBranch,0x4700);
    ss(run+34,[0x0600,0x0e00,0x2801,0xd125,0x7060]);
    ww(wait+24,ROM+waitYield+1);ww(lock+28,ROM+lockYield+1);ww(button+64,ROM+buttonYield+1);
    ss(lockYield,[0xb500,0,0,0,0x0600,0x2800,0xd106,0,0,0x2001,0xe003,0,0,0,0x2000,0xbc02,0x4708]);
    litLong(lockYield+2,0,lockYield+24,ROM+veneer+1);
    bb(lockYield+4,veneer);bb(lockYield+14,veneer);
    ss(waitYield,[0xb500,0,0x7800,0x2800,0xd004,0x2000,0xe003,0,0,0,0x2001,0xbc02,0x4708]);
    litLong(waitYield+2,0,waitYield+16,arena+16);
    ss(buttonYield,[0xb510,0,0x8dc1,0x2001,0x4008,0x2800,0xd13d,0x2002,0x4008,0x2800,0xd139,
        0,0x6820,0,0,0x0600,0x0e00,0x2801,0xd123,0x6820,0,0,0x0600,0x0e04,0x1c20,
        0,0,0x2c00,0xd019,0,0x7800,0x2802,0xd015,0,0,0x1c20,0x3809,0x0600,0x0e00,0x2801,0xd908,
        0,0,0xe018,0,0,0,0,0,0,0,0,0,0,0xe00d,0,0,0x0600,0x0e00,0x2801,0xd003,0,0x7800,
        0x2802,0xd10c,0,0x7808,0x2878,0xd106,0x2001,0xe007,0,0,0,0,0,0x3001,0x7008,0x2000,0xbc10,0xbc02,0x4708]);
    litLong(buttonYield+2,0,buttonYield+88,arena+32);litLong(buttonYield+22,4,buttonYield+92,arena);
    litLong(buttonYield+58,0,buttonYield+96,arena+4);litLong(buttonYield+122,0,buttonYield+144,arena+4);
    litLong(buttonYield+130,1,buttonYield+148,arena+8);
    for(const d of [26,40,50,66,82,100,104,110])bb(buttonYield+d,veneer);
    hh(release,0xb500);bb(release+2,veneer);ss(release+6,[0x20ff,0x2100,0x2200]);bb(release+12,veneer);
    ss(release+16,[0x1c01,0x0609,0x0e09,0x00c8,0x1840,0x0080]);litLong(release+28,1,release+52,arena+12);
    hh(release+30,0x1840);for(const d of [32,36,40])bb(release+d,veneer);ss(release+44,[0x2000,0xbc02,0x4708]);
    for(const [i,a] of [[loadOp,load],[stdOp,standard],[msgOp,msg],[waitOp,wait],[lockOp,lock],[buttonOp,button],[releaseOp,release]])
        ww(table+4*i,ROM+a+1);
    ww(slot,ROM+helper);long.set([lockOp,msgOp,0,0,0,0,waitOp,buttonOp,releaseOp,retOp],helper);
    long.set([0x44,0xff],txt);
    const roots=new Set();
    for(let n=0;n<52;n++){
        const p=bg+16*n;long.set([loadOp,0,0,0,0,0,stdOp,jStd,close,0xaa],p);ww(p+2,ROM+txt);roots.add(ROM+p);
    }
    const lastBg=bg+16*51;
    const bgWorld=r=>[{triggers:new Map(),backgroundRoots:r}];
    const bgPlan=prepare(long,bgWorld(roots));
    assert.equal(bgPlan.plans[0].streams.size,53);
    assert.equal(bgPlan.plans[0].standard.size,1);
    assert.equal(bgPlan.plans[0].standard.get(ROM+slot),ROM+helper);
    assert(bgPlan.plans[0].streams.has(ROM+lastBg));
    assert.equal(bgPlan.messageSources.length,52);
    assert.deepEqual(bgPlan.messageSources.find(x=>x.parent===ROM+lastBg),
        {parent:ROM+lastBg,child:ROM+helper,source:ROM+txt,handler:ROM+msg,runner:ROM+run});
    assert(!bgPlan.plans[0].bytes.has(ROM+lastBg+9));
    assert(!bgPlan.plans[0].bytes.has(ROM+txt));
    assert(!bgPlan.plans[0].provedHandlers.has(ROM+table+4*close)); // old opcode delivery unchanged
    assert.match(bgPlan.sites.get(ROM+standard+24),/standard0\(g,R\[1\]\)/);
    assert(!bgPlan.sites.has(ROM+standard+20)); // compare is original
    const fs=require("node:fs"),path=require("node:path");
    const tmp=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"script-records-"));
    try{
        emit(tmp,bgPlan.plans);
        const java=fs.readFileSync(path.join(tmp,"NativeScriptRecords.java"),"utf8");
        const hex=x=>"0x"+x.toString(16);
        const method=java.slice(java.indexOf("static int standard0("));
        assert(method.includes(`case ${hex(ROM+slot)}:return g.readProvedCartWord(p,${hex(ROM+helper)});`));
        assert(method.includes("default:return g.rw(p);"));
        assert(!method.includes(`case ${hex(ROM+slot-4)}:`));
        assert(java.includes(`case ${hex(ROM+lastBg)}:return g.readProvedCartByte(p,${loadOp});`));
        assert(!java.includes(`case ${hex(ROM+txt)}:`));
    }finally{fs.rmSync(tmp,{recursive:true,force:true});}
    const yieldTags=[lockYield,waitYield,buttonYield].map(p=>ROM+p+1);
    for(const t of yieldTags){
        assert(bgPlan.targets.has(t));
        assert(!bgPlan.plans[0].bytes.has(t-1));
        assert(!prepare(long,bgWorld(new Set())).targets.has(t));
    }
    for(const [at,opcode,missing] of [[lockYield+12,0xd006,0],[waitYield+4,0x7840,1],
        [buttonYield+128,0xd10b,2],[buttonYield+4,0x8d81,2],[run+24,0x68a0,-1],[yieldBranch,0x4708,-1]]){
        const changed=Buffer.from(long);changed.writeUInt16LE(opcode,at);
        const proposed=prepare(changed,bgWorld(roots));
        assert(proposed.plans[0].streams.has(ROM+lastBg));
        yieldTags.forEach((t,i)=>assert.equal(proposed.targets.has(t),missing!==-1&&missing!==i));
    }
    const unowned=prepare(long,bgWorld(new Set()));
    assert(!unowned.plans[0].streams.has(ROM+lastBg));
    assert.deepEqual(unowned.messageSources,[]);
    for(const mutate of [
        x=>x.writeUInt8(1,lastBg+1),x=>x.writeUInt8(nStd,lastBg+7),x=>x.writeUInt8(loadOp,lastBg+8),
        x=>x.writeUInt32LE(ROM+helper,lastBg+2),x=>x.writeUInt16LE(0xd303,standard+22),
        x=>x.writeUInt16LE(0x2812,stack+10),x=>x.writeUInt32LE(ROM+helper+1,slot),
        x=>x.writeUInt8(1,helper+3),x=>x.writeUInt8(close,helper+9),x=>x.writeUInt16LE(0x6ea0,msg+12),
        x=>x.writeUInt16LE(0x6014,button+6),x=>x.writeUInt32LE(ROM+veneer,wait+24),
    ]){
        const bad=Buffer.from(long);mutate(bad);assert(!prepare(bad,bgWorld(roots)).plans[0].streams.has(ROM+lastBg));
    }
    // Distinct map-owned coordinate prefix: a real native pause,
    // normal var, and GOTO whose target skips untouched padding.
    const coord=0x68a0+id*0x100,afterGoto=coord+80,row=coord+160,
        vSet=0x3c00+id*0x80,prefixGo=vSet+0x40,vOp=30,gOp=32+id;
    ss(vSet,[0xb530,0x1c05]);bb(vSet+4,read);ss(vSet+8,[0x0400,0x0c00]);bb(vSet+12,veneer);
    ss(vSet+16,[0x1c04,0x1c28]);bb(vSet+20,read);ss(vSet+24,[0x8020,0x2000,0xbc30,0xbc02,0x4708]);
    ss(prefixGo,[0xb510,0x1c04]);bb(prefixGo+4,word);ss(prefixGo+8,[0x1c01,0x1c20]);bb(prefixGo+12,take);
    ss(prefixGo+16,[0x2000,0xbc10,0xbc02,0x4708]);
    ww(table+4*vOp,ROM+vSet+1);ww(table+4*gOp,ROM+prefixGo+1);
    long.set([lockOp,vOp,1+id,0x40,7,0,gOp,0,0,0,0,close],coord);ww(coord+7,ROM+afterGoto);
    long.set([vOp,2+id,0x40,0,0,vOp,3+id,0x40,2,0,0xff,0x73],afterGoto);
    const cw=(source=ROM+coord,at=ROM+row)=>[{triggers:new Map(),coordinateRoots:new Set([source]),
        coordinates:new Map([[at,[9,3,0,source]]]),backgroundRoots:roots}];
    const inspected=prepare(long,cw()),plan=inspected.plans[0],pp=plan.coordinatePrefixes.get(ROM+coord);
    assert.deepEqual(pp.commands.map(c=>c.kind),["lock","var","goto","var","var"]);
    assert.equal(pp.frontier,ROM+afterGoto+10);
    for(const a of [coord+11,coord+12,afterGoto+10,afterGoto+11,row])assert(!plan.bytes.has(ROM+a));
    assert.equal(plan.streams.size,bgPlan.plans[0].streams.size);
    assert(inspected.targets.has(ROM+lockYield+1));
    assert(inspected.targets.has(ROM+prefixGo+1));
    assert(!prepare(long,bgWorld(new Set([ROM+coord]))).plans[0].coordinatePrefixes.size);
    assert(!prepare(long,cw(ROM+coord,ROM+coord)).plans[0].coordinatePrefixes.size);
    const specialVar=Buffer.from(long);
    specialVar.writeUInt16LE(0x8001+id,afterGoto+1);
    const frontier=prepare(specialVar,cw()).plans[0];
    assert.equal(frontier.coordinatePrefixes.get(ROM+coord).frontier,ROM+afterGoto);
    assert.deepEqual(frontier.coordinatePrefixes.get(ROM+coord).commands.map(c=>c.kind),["lock","var","goto"]);
    assert(!frontier.bytes.has(ROM+afterGoto)&&!frontier.bytes.has(ROM+afterGoto+1));
    specialVar.writeUInt16LE(0x8002+id,afterGoto+6);
    const chain=prepare(specialVar,cw()).plans[0];
    const firstHigh=ROM+afterGoto,secondHigh=firstHigh+5;
    assert.equal(admitSpecial([chain],new Set([secondHigh])).size,0);
    assert(!chain.bytes.has(secondHigh));
    assert.deepEqual([...admitSpecial([chain],new Set([firstHigh,secondHigh]))],[firstHigh,secondHigh]);
    assert(chain.provedBytes.has(secondHigh+4)&&!chain.bytes.has(secondHigh+5));
    for(const alter of [
        x=>x.writeUInt32LE(ROM+coord,coord+7),x=>x.writeUInt32LE(ROM+coord+8,coord+7),
        x=>x.writeUInt16LE(0x6082,take),x=>x.writeUInt16LE(0x1c22,prefixGo+8),
        x=>x.writeUInt16LE(0x2000,lockYield+18),x=>x.writeUInt16LE(0x6840,run+26),
        x=>x.writeUInt16LE(0x8001,coord+2),x=>x.writeUInt16LE(0x3fff,afterGoto+1),
        x=>x.writeUInt8(0xff,afterGoto),x=>x.writeUInt8(0xff,coord+6),
    ]){
        const bad=Buffer.from(long);alter(bad);assert(!prepare(bad,cw()).plans[0].coordinatePrefixes.size);
    }
    for(const mutate of [x=>x.writeUInt16LE(0x4770,veneer),
        x=>x.writeUInt16LE(0x7800,read+10),x=>x.writeUInt8(255,stream+6),
        x=>x.writeUInt32LE(ROM+end,table+4*close),x=>x.writeUInt32LE(ROM+stream+1,cPool)]){
        const bad=Buffer.from(rom);mutate(bad);assert.equal(prepare(bad).plans.length,0);
    }
}
console.log("PASS independently typed script records and retained operand/dispatch semantics, and two bounded coordinate prefixes");

{
    const scoped=require("../script-records"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
    const t=require("node:assert/strict"),a=0x08009000,b=0x08009100,base=0x08008000,end=base+0x100;
    const owners=[{render:n=>"static boolean "+n+"(Game g){return true;}",
        records:[{offset:a,opcode:1,target:0x0800a001,params:[2],operands:[7]}]},
        {render:n=>"static boolean "+n+"(Game g){return false;}",
        records:[{offset:b,opcode:2,target:0x0800b001,params:[1],operands:[9]}]}];
    const make=()=>({bytes:new Map(),callbacks:new Map(),provedBytes:new Set(),provedHandlers:new Set(),
        commandStarts:new Set([a,b,a+64]),lookahead:true});
    let plan=make();
    t.equal(scoped.admitScopedEffects(plan,{base,end,owners:[owners[0],owners[0]]}),false);
    t.equal(plan.bytes.size,0);
    plan=make();plan.bytes.set(a+64,0xab);
    t.equal(scoped.admitScopedEffects(plan,{base,end,owners}),true);
    t.equal(plan.byteOwners.size,5);
    const temp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-script-owner-"));
    try{
        scoped.emit(temp,[plan]);
        const java=fs.readFileSync(path.join(temp,"NativeScriptRecords.java"),"utf8");
        t.match(java,/case 0x8009002:return scriptByteOwner0_0\(g\)\?g.readProvedCartByte\(p,0\):g.rb\(p\);/);
        t.match(java,/case 0x8009101:return scriptByteOwner0_1\(g\)\?g.readProvedCartByte\(p,9\):g.rb\(p\);/);
        t.match(java,/case 0x8009040:return g.readProvedCartByte\(p,171\);/);
    }finally{fs.rmSync(temp,{recursive:true,force:true});}
}

{
    const a=require("../script-records"),t=require("node:assert/strict"),fs=require("node:fs"),
        os=require("node:os"),path=require("node:path"),base=0x08004000,end=base+256,at=0x08006000;
    const rec={offset:at,opcode:17,target:0x08009001,params:[1,2],operands:[0,0x4002]};
    const make=()=>({bytes:new Map(),callbacks:new Map(),provedBytes:new Set(),provedHandlers:new Set(),
        commandStarts:new Set([at]),lookahead:true});
    const old=n=>"static boolean "+n+"(Game g){return old(g);}",
        render=n=>"static boolean "+n+"(Game g){return newer(g);}";
    const plan=make();
    t.ok(a.admitScopedEffects(plan,{base,end,owners:[{records:[rec],render:old}]}));
    const cfg={base,end,records:[rec],priorOwner:0,planIndex:0,render};
    const [bytes,owners,callbacks]=[new Map(plan.bytes),new Map(plan.byteOwners),new Map(plan.callbacks)];
    for(const edit of [{records:[{...rec,operands:[0,0x4003]}]},{records:[rec,rec]},
        {records:[{...rec,target:rec.target+2}]},{priorOwner:1},{planIndex:-1}, {records:[{...rec,params:[1],operands:[0],offset:at+1}]}]){
        t.equal(a.appendExactScopedAlias(plan,{...cfg,...edit}),false);
        t.deepEqual(plan.byteOwners,owners);
    }
    t.ok(a.appendExactScopedAlias(plan,cfg));
    t.deepEqual(plan.bytes,bytes);t.deepEqual(plan.callbacks,callbacks);
    t.deepEqual([...plan.byteOwners.values()],[1,1,1,1]);
    t.match(plan.byteOwnerCode[1]("both"),/ownerMatches0\(g,0\)\|\|bothExtra\(g\)/);
    const out=fs.mkdtempSync(path.join(os.tmpdir(),"scoped-alias-"));
    try{
        a.emit(out,[plan]);const s=fs.readFileSync(path.join(out,"NativeScriptRecords.java"),"utf8");
        t.match(s,/ownerMatches0\(g,0\)\|\|scriptByteOwner0_1Extra\(g\)/);
        t.match(s,/case 0x8006000:return scriptByteOwner0_1/);
        t.doesNotMatch(s,/case 0x8006004:/);
    }finally{fs.rmSync(out,{recursive:true,force:true});}
}
console.log("PASS native immutable shared child alias: six atomic rejection cases and old-or-new exact owner");
