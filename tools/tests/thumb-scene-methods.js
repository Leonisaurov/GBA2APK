"use strict";
const assert=require("node:assert/strict"),{prepare}=require("../thumb-scene-methods");
const ROM=0x08000000;
function fixture(variant){
    const rom=Buffer.alloc(0x1000),ctor=variant?0x320:0x220,pool=ctor+0x100,
        load=variant?0x620:0x4b8,thunk=variant?0x760:0x600,v=variant?0x920:0x820,
        type=v+0x48,parent=type+0x30,typeName=type+0x50,parentName=type+0x60,
        methods=variant?0xb00:0xa00,alloc=ctor+0xc0,clear=ctor+0xe0,tail=load+0x80;
    const seq=(p,...ops)=>ops.forEach((x,i)=>rom.writeUInt16LE(x,p+2*i)),word=(p,x)=>rom.writeUInt32LE(x,p);
    const bl=(p,t)=>{
        const delta=(t-p-4)>>1;
        seq(p,0xf000|((delta>>11)&2047),0xf800|(delta&2047));
    };
    const b=(p,t)=>seq(p,0xe000|(((t-p-4)>>1)&2047));
    seq(ctor-20,0xb5c0,0x0028);bl(ctor-16,alloc);
    seq(ctor-12,0x0004,0x002a,0x2100);bl(ctor-6,clear);
    seq(alloc,0xb510,0x1e04,0xd100,0x3401,0x0020);bl(alloc+10,methods);
    seq(alloc+14,0x2800,0xd002,0xbc10,0xbc02,0x4708);
    seq(clear,0x4778,0xe7fd);word(clear+4,0xe51ff004);
    const lo=(pool-(ctor&~3))/4;
    seq(ctor-2,0x4b00|lo,0x6023,0x0023,0x330c,0x2500,0x6063,0x232c,0x0021,0x7325,0x54e5,0x331c,0x54e5);
    word(pool,ROM+v);word(v-8,0);word(v-4,ROM+type);
    word(type,ROM+0x100);word(type+4,ROM+typeName);word(type+8,ROM+parent);
    word(parent,ROM+0x110);word(parent+4,ROM+parentName);
    rom.write(variant?"9BlueScene":"10AmberScene",typeName,"ascii");
    rom.write("7BaseObj",parentName,"ascii");
    for(let i=0;i<11;i++){
        const p=methods+4*i;
        word(v+4*i,ROM+p+1);
        seq(p,i===3||i===10?0xb510:0x2000|i,0x4770);
    }
    seq(load-40,0x465b,0x6998,0x2800,0xd003,0x6803,0x6a9b);bl(load-28,thunk);
    seq(load-24,0x69a3,0x2b00,0xd100,0x46c0,0x0020,0x69e3,0x3010);b(load-18,tail);bl(load-10,thunk);
    bl(tail,methods);seq(tail+4,0x2107);bl(tail+6,methods);b(tail+10,tail-16);
    seq(load-6,0x465b,0x6198,0x6803,0x68db);bl(load+2,thunk);
    seq(thunk,0x4718,0x46c0);
    return {rom,ctor,load,thunk,v,type,typeName,methods,alloc,clear,tail};
}
for(const i of [0,1]){
    const {rom,ctor,load,thunk,v,type,typeName,methods,alloc,clear,tail}=fixture(i),base=ROM+v,site=ROM+load,
        {tables,sites}=prepare(rom);
    assert.equal(tables.size,1);assert.equal(sites.size,2);
    for(const [p,offset,slot] of [[site,12,3],[site-30,40,10]]){
        const m=sites.get(p),fn=new Function("R","g",m.code),result=ROM+methods+4*slot+1,R=[];
        assert.deepEqual([...m.targets],[result]);
        R[3]=base;fn(R,{rw:()=>{throw Error("proved slot reached generic bus");}});
        assert.equal(R[3],result);
        R[3]=base+4;fn(R,{rw:a=>{assert.equal(a,base+4+offset);return 77;}});
        assert.equal(R[3],77);
    }
    const mutate=(at,value,bytes)=>{
        const x=Buffer.from(rom);if(bytes===1)x.writeUInt8(value,at);else x["writeUInt"+(bytes*8)+"LE"](value,at);
        assert.equal(prepare(x).sites.size,0);
    };
    mutate(ctor-12,0x2401,2); // manufactured r4, not allocator result
    mutate(alloc+14,0x2900,2); // no result check in unrecognized allocator
    mutate(clear+4,0xe51f0004,4); // not the clearing tail veneer
    mutate(load-18,0x46c0,2); // null path falls into replacing call
    mutate(load-18,0xe000,2); // bypass does not reach proved distinct tail
    mutate(tail+4,0x2106,2); // wrong tail selector
    mutate(tail+10,0x46c0,2); // bypass does not resume in tail
    mutate(ctor,0x6063,2); // vptr publication must be field zero
    mutate(v-8,4,4); // unsupported secondary base adjustment
    mutate(type+8,ROM+type,4); // cyclic type lineage
    mutate(typeName,0x33,1); // malformed name length
    mutate(v+4*10,ROM+methods+40,4); // ISA bit not Thumb
    mutate(load-34,0xd004,2); // wrong null bypass
    mutate(load-4,0x61d8,2); // distinct destination member
    mutate(thunk,0x4708,2); // method register inconsistent with BX
}
console.log("PASS relocated C++ object replacement dispatch and exact +12/+40 method guards");

for(const n of [0,1]){
    const {rom,load,thunk,v,methods,ctor}=fixture(n),word=(p,v)=>rom.writeUInt32LE(v>>>0,p),
        seq=(p,...ops)=>ops.forEach((x,i)=>rom.writeUInt16LE(x,p+2*i)),p=load+0xe0,branch=p+0x40;
    const bl=(p,t)=>{const d=(t-p-4)>>1;seq(p,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    const base=ROM+v,site=ROM+p,owner=0x03001200,object=n?0x02002380:0x02004108;
    seq(methods+4,0xb510,0x4770);
    seq(p-6,0x465b,0x6998,0x6803,0x685b);bl(p+2,thunk);
    seq(p+6,0x4b05,0x881e,0x464b);
    bl(branch-10,methods);
    seq(branch-6,0x6e6a,0x2a00,0xd100,0xe000|(((p-6-branch-4)>>1)&2047));
    const proof=prepare(rom);
    assert.equal(proof.sites.size,3);
    const m=proof.sites.get(site),R=[],get=new Function("R","g",m.code);
    assert.deepEqual([...m.targets],[ROM+methods+5]);
    const live=new Map([[owner+24,object],[object,base]]);
    const fallback={rw:a=>live.get(a)??(a===R[3]+4?29:0)};
    const reset=()=>{R[11]=owner;R[0]=object;R[3]=base;};
    reset(); get(R,{rw:a=>{if(!live.has(a))throw Error("unexpected raw read");return live.get(a);}});
    assert.equal(R[3],ROM+methods+5);
    for(const test of [
        ()=>{R[0]+=4;},()=>{R[11]+=1;},()=>{R[3]+=4;},
        ()=>{live.set(owner+24,object+4);},()=>{live.set(object,base+4);},
    ]){
        reset();live.set(owner+24,object);live.set(object,base);test();
        get(R,fallback);assert.equal(R[3],29);
    }
    for(const op of [
        b=>b.writeUInt16LE(0x68db,p),b=>b.writeUInt16LE(0x6818,p-4),
        b=>b.writeUInt16LE(0x4708,thunk),b=>b.writeUInt16LE(0x46c0,branch),
        b=>b.writeUInt16LE(0xd101,branch-2),b=>b.writeUInt32LE(0x02000200,v+4),
        b=>b.writeUInt16LE(0x2400,ctor-12),
    ]){
        const bad=Buffer.from(rom);op(bad);assert.equal(prepare(bad).sites.has(site),false);
    }
}
console.log("PASS relocated scene update at exactly slot +4 with live owner, selector and scheduler predecessor");

for(const n of [0,1]){
    const {rom,methods,v,thunk}=fixture(n),p=methods+0x40,at=p+20,slow=p+64,
        target=ROM+methods+9,base=ROM+v,owner=n?0x02004000:0x03001240,
        seq=(p,...ops)=>ops.forEach((x,i)=>rom.writeUInt16LE(x,p+2*i)),
        word=(p,value)=>rom.writeUInt32LE(value,p);
    const bl=(p,t)=>{const d=(t-p-4)>>1;seq(p,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    word(v+4,ROM+p+1);word(p+0x90,0x02001400);word(p+0x94,target);
    seq(p,0xb570,0x0004,0x2501,0x4b22,0xb09a,0x701d);bl(p+12,methods);
    seq(at-4,0x6823,0x4a20,0x689b,0x4293,0xd112);
    seq(slow,0x0020);bl(slow+2,thunk);seq(slow+6,0x2800,0xd0ee,0xe7ef);
    const m=prepare(rom).sites.get(ROM+at);
    assert.deepEqual([...m.targets],[target]);
    const get=new Function("R","g",m.code);
    const R=[0,0,target,base,owner],run=expected=>{get(R,{rw:a=>a===owner?base:77});assert.equal(R[3],expected);};
    run(target);
    for(const [i,x] of [[2,target+4],[3,base+4],[4,owner+4],[4,owner+1]]){
        R[2]=target;R[3]=base;R[4]=owner;R[i]=x;run(77);
    }
    for(const [address,bytes,value] of [
        [p+2,2,0x0005],[p+0x94,4,target+4],[at,2,0x68db],[at+4,2,0xd012],
        [slow,2,0x0028],[slow+6,2,0x2900],[slow+8,2,0xd1ee],[thunk,2,0x4708],
    ]){
        const bad=Buffer.from(rom);bad["writeUInt"+(8*bytes)+"LE"](value,address);
        assert.equal(prepare(bad).sites.has(ROM+at),false);
    }
}
console.log("PASS relocated scene selector at exactly slot +8 with direct/virtual arms and live receiver");

for(const n of [0,1]){
    const {rom,methods,v}=fixture(n),origin=n?0xc00:0xe00,dest=n?0x03001200:0x03000800,owner=n?0x03004300:0x03003f00,
        off=0x48,thunk=0x60,start=4,base=ROM+v,result=ROM+methods+1,
        seq=(p,...ops)=>ops.forEach((x,i)=>rom.writeUInt16LE(x,origin+p+2*i));
    seq(start,0xb5f8,0x46de,0x4657,0x464e,0x4645,0x4c18,0x7a23,0xb5e0,0x2b00,0xd00e);
    rom.writeUInt32LE(owner,origin+0x70);
    seq(off-14,0x781a,0x2a00,0xd006,0x2200,0x69a0,0x701a,0x6803,0x681b,
        0xf000,0xf809);
    seq(thunk,0x4718);
    const at=(offset,width=2)=>({offset,width,thumb:true});
    const bank={source:ROM+origin,dest,bytes:0x80,entryPoints:[dest+start+1],
        instructions:[...[0,2,4,6,8,10,12,14].map(i=>at(off-i)),at(off+2,4),at(thunk)]};
    const proof=prepare(rom,[bank]).copied,m=proof.get(`${bank.source}:${dest}:${off}`);
    assert.equal(proof.size,1);assert.deepEqual([...m.targets],[result]);
    const R=[];R[0]=0x02001000;R[3]=base;R[4]=owner;
    const get=new Function("R","g",m.code),words=new Map([[owner+24,R[0]],[R[0],base]]);
    get(R,{rw:a=>{assert.ok(words.has(a));return words.get(a);}});assert.equal(R[3],result);
    const fallback={rw:a=>words.get(a)??77};
    for(const [i,x] of [[0,0x02002000],[3,base+4],[4,owner+4]]){
        R[0]=0x02001000;R[3]=base;R[4]=owner;R[i]=x;get(R,fallback);assert.equal(R[3],77);
    }
    assert.equal(prepare(rom,[{...bank,source:bank.source+4}]).copied.size,0);
    assert.equal(prepare(rom,[{...bank,entryPoints:[bank.entryPoints[0]&~1]}]).copied.size,0);
    assert.equal(prepare(rom,[{...bank,instructions:bank.instructions.slice(0,-1)}]).copied.size,0);
    seq(off-6,0x69e0);assert.equal(prepare(rom,[bank]).copied.size,0);
}
console.log("PASS relocated copied-Thumb scene interrupt slot zero, exact child and code provenance");

for(let n=0;n<2;n++){
    const rom=Buffer.alloc(0x1400),p=0x200+n*0x80,base=0x840+n*0x100,count=5+n,
        requested=0x03001200+n*0x110,active=requested+0x18,work=active+0x200;
    const hw=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v,p),seq=(p,...ops)=>ops.forEach((v,i)=>hw(p+i*2,v));
    const lit=(p,r,value,i)=>{
        const pool=0x500+4*i;hw(p,0x4800|(r<<8)|((pool-((p+4)&~3))/4));w(pool,value);
    };
    seq(p-24,0xb5f8);lit(p-22,6,requested,0);lit(p-20,5,active,1);lit(p-4,3,ROM+base,2);
    seq(p-18,0x6834,0x682b,0x429c,0xd100,0xe087,0x2c00|count+1,0xd067);
    seq(p-2,0x00e1,0x58ca,0x185b,0x685f);lit(p+6,3,0x03007800,3);
    seq(p+8,0x6811,0x681b,0x18c9);lit(p+14,3,work,4);
    seq(p+16,0x7910,0x601a,0x2200,0x605f,0x609a,0x7318,0x6119,0x615a,0x761a,0x602c);
    const rows=[];let cursor=active+4;
    for(let i=count-1;i>=0;i--){const len=(i*3)%5+2;rows[i]={cursor,len};cursor+=len*8;}
    rows.forEach(({cursor,len},i)=>{w(base+8*i,cursor);w(base+8*i+4,len);});
    w(base+8*count,ROM+0xc0);
    const plan=prepare(rom);assert.equal(plan.sites.size,2);assert.equal(plan.tables.size,0);
    const read=new Function("g","R",plan.sites.get(ROM+p).code),
        size=new Function("g","R",plan.sites.get(ROM+p+4).code),R=[],state=new Map([[active,-1]]),
        g={rw:a=>state.get(a)??-555};
    for(let i=0;i<count;i++){
        state.set(requested,i);
        R[6]=requested;R[5]=active;R[4]=i;R[3]=ROM+base;R[1]=8*i;
        read(g,R);assert.equal(R[2],rows[i].cursor);
        R[3]+=8*i;size(g,R);assert.equal(R[7],rows[i].len);
    }
    for(const i of [-1,count,count+1]){state.set(requested,i);R[4]=i;R[3]=ROM+base;R[1]=8*i;read(g,R);assert.equal(R[2],-555);}
    R[4]=1;R[1]=8;state.set(active,1);state.set(requested,1);read(g,R);assert.equal(R[2],-555);
    for(const [at,value,width] of [[p-6,0xd167,2],[p+28,0x611a,2],[base+8,rows[1].cursor+4,4],
        [base+count*8,0x03002500,4],[base+8*(count-1),active+8,4]]){
        const m=Buffer.from(rom);m["writeUInt"+(8*width)+"LE"](value,at);
        assert.equal(prepare(m).sites.size,0);
    }
}
console.log("PASS relocated scene-choice descriptors and live bounds, with no mutable list reads admitted");

for(let n=0;n<2;n++){
    const {rom,methods,v,type,alloc,clear,load,thunk}=fixture(n),p=0xfee-n*0x1b0,
        image=Buffer.alloc(0x2200),base=0x1800+n*0x200,newType=base+0x80,
        name=newType+0x20,pool=(p+0x100)&~3,body=base+0xc0;
    rom.copy(image);
    const h=(p,v)=>image.writeUInt16LE(v,p),w=(p,v)=>image.writeUInt32LE(v,p),
        seq=(p,...ops)=>ops.forEach((x,i)=>h(p+2*i,x));
    const lit=(p,r,a,val)=>{h(p,0x4800|(r<<8)|((a-((p+4)&~3))/4));w(a,val);};
    const bl=(p,t)=>{const d=(t-p-4)>>1;seq(p,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    seq(p-0x86,0xb570,0x2586,0x006d,0x0028);
    bl(p-0x7e,alloc);seq(p-0x7a,0x0004,0x002a,0x2100);bl(p-0x74,clear);
    lit(p-0x70,3,pool,ROM+v);
    seq(p-0x6e,0x6023,0x230c,0x6063,0x3b09,0x6123,0x0023,0x0020);
    bl(p-0x4c,methods);bl(p-0x38,methods);
    seq(p-6,0x3204,0x50a5);lit(p-2,2,pool+4,ROM+base);
    seq(p,0x6022,0x22ec,0x0021,0x52a3,0x0023,0x31f8,0x33f0,0x3204,
        0x50a1,0x605d,0x23f8,0x54e5,0x3310,0x0020,0x54e5,0xbc70,0xbc02,0x4708);
    w(base-8,0);w(base-4,ROM+newType);w(newType,ROM+0x100);w(newType+4,ROM+name);w(newType+8,ROM+type);
    image.write("9ChildList",name,"ascii");
    for(let i=0;i<11;i++)w(base+4*i,ROM+methods+4*i+1);
    w(base+4,ROM+body+1);seq(body,0x23ed,0xb5f0,0x5cc3,0x0004,0xb087,0x2b00,0xd103);
    w(base+12,ROM+body+0x41);seq(body+0x40,0xb5f0,0x4770);
    const parent=0x1200+n*0x100,at=parent+0x64,target=body+0x140;
    w(base+44,ROM+target+1);w(v+44,ROM+target+1);w(v+12,ROM+parent+1);seq(target,0xb5f0,0x4770);
    seq(parent,0xb5f0,0x46de,0x4657,0x464e,0x4645,0xb5e0,0xb09f,0x0004);
    bl(at-14,thunk);seq(at-10,0xab18,0x469a,0x6823,0x0021,0x4650,0x6adb);bl(at+2,thunk);
    seq(at+6,0x2324,0x4698,0x44a0,0x4640);
    seq(body+0x40+0x66,0x23ed,0x2200,0x54fa,0x0038);bl(body+0x40+0x6e,parent);
    const final=parent+0x33e,leaf=body+0x180;
    w(v+48,ROM+leaf+1);w(base+48,ROM+leaf+1);
    seq(leaf,0x0003,0xb510,0x0004);lit(leaf+6,1,leaf+0x40,0x03007700);
    seq(leaf+8,0x3308,0x6003);
    seq(final-6,0x801a,0x6823,0x4650,0x6b1b,0x0021);bl(final+4,thunk);
    seq(final+8,0x4653,0x9818,0x685d,0xab1a,0x4298,0xd004);
    const parentIrq=0x1700+n*0x100,derivedIrq=body+0x240,render=parentIrq+0x64,override=body+0x280,ancestor=body+0x2c0;
    w(v,ROM+parentIrq+1);w(base,ROM+derivedIrq+1);
    w(v+60,ROM+ancestor+1);w(base+60,ROM+override+1);
    seq(ancestor,0xb5f0,0x4770);
    seq(parentIrq,0xb5f0,0x46de,0x4657,0x464e,0x4645,0xb5e0,0xb095,0x4683);
    seq(derivedIrq,0xb510);bl(derivedIrq+2,parentIrq);seq(derivedIrq+6,0xbc10,0xbc01,0x4700);
    seq(override,0xb5f0,0x46d6,0x464f,0x4646,0x23ed,0xb5c0,0x5ccb,0x0004,0xb086,0x2b00,0xd110);
    seq(render-14,0x23ec,0x465a,0x5cd3,0x2b00,0xd035,0x6813,0x4659,0x6bdb,0xa808);
    bl(render+4,thunk);seq(render+8,0x465b,0x9a09,0x6cdb,0x429a);
    const parentUpdate=parentIrq-0xa0,cursor=parentUpdate+0x40,cursorLeaf=body+0x300,baseCursor=body+0x330;
    w(v+4,ROM+parentUpdate+1);w(v+52,ROM+baseCursor+1);w(base+52,ROM+cursorLeaf+1);
    seq(baseCursor,0x2098,0x4770);
    seq(cursorLeaf,0x23ed,0x5cc3,0x425a,0x4153,0x2094,0x425b,0x4018,0x3004,0x4770);
    seq(parentUpdate,0xb5f0,0x46de,0x4657,0x464e,0x4645,0x2201,0xb5e0);
    seq(body+22,0x0020);bl(body+24,parentUpdate);
    seq(cursor-16,0x0059,0x18c9,0x0089,0x18c9,0x9b00,0x18cd,0x683b,0x0038,0x6b5b);
    bl(cursor+2,thunk);seq(cursor+6,0x2107,0x9b01,0x681b,0x6e22,0x9303,0x599b);
    const exit=parentUpdate+0x78,exitLeaf=body+0x360,parentExit=body+0x380;
    w(v+8,ROM+parentExit+1);w(base+8,ROM+exitLeaf+1);seq(parentExit,0xb510,0x4770);
    seq(exitLeaf,0x23ed,0xb510,0x5cc4,0xb084,0x2c00,0xd006);
    seq(exit-4,0x683b,0x0038,0x689b);bl(exit+2,thunk);
    seq(exit+6,0xb011,0xbcf0,0x46bb,0x46b2,0x46a9,0x46a0,0xbcf0,0xbc01,0x4700);
    const alternate=parent+0x442;
    seq(alternate-4,0x6823,0x0021,0x6b1b,0x4650);bl(alternate+4,thunk);
    seq(alternate+8,0x2020);bl(alternate+10,alloc);
    seq(alternate+14,0x0005,0x4651,0x3008);bl(alternate+20,methods);
    const plan=prepare(image);
    assert.equal(plan.tables.size,2);assert.equal(plan.tables.get(ROM+base).update,ROM+body+1);
    assert.ok(plan.sites.get(ROM+load).targets.has(ROM+body+0x41));
    const slot=plan.sites.get(ROM+at),R=[],lookup=new Function("R","g",slot.code),obj=0x02004100;
    assert.deepEqual([...slot.targets],[ROM+target+1]);
    R[13]=0x03004200; R[0]=R[13]+96;R[1]=R[4]=obj;R[3]=ROM+base;
    lookup(R,{rw:a=>{assert.equal(a,obj);return ROM+base;}});assert.equal(R[3],ROM+target+1);
    R[0]+=4;R[3]=ROM+base;lookup(R,{rw:a=>{assert.equal(a,ROM+base+44);return 77;}});assert.equal(R[3],77);
    assert.deepEqual([...plan.sites.get(ROM+exit).targets],[ROM+exitLeaf+1]);
    for(const a of [exit,exit+6,exitLeaf]){
        const bad=Buffer.from(image);bad[a]^=1;
        assert.equal(prepare(bad).sites.has(ROM+exit),false);
    }
    const extent=plan.sites.get(ROM+cursor),lookupExtent=new Function("R","g",extent.code);
    assert.deepEqual([...extent.targets],[ROM+cursorLeaf+1]);
    R[0]=R[7]=obj;R[3]=ROM+base;lookupExtent(R,{rw:a=>a===obj?ROM+base:77});assert.equal(R[3],ROM+cursorLeaf+1);
    R[0]+=4;R[3]=ROM+base;lookupExtent(R,{rw:a=>a===obj?ROM+base:77});assert.equal(R[3],77);
    for(const a of [body+24,baseCursor,cursor-2,cursorLeaf]){
        const bad=Buffer.from(image);bad[a]^=1;
        assert.equal(prepare(bad).sites.has(ROM+cursor),false);
    }
    const renderer=plan.sites.get(ROM+render), run=new Function("R","g",renderer.code);
    assert.deepEqual([...renderer.targets],[ROM+override+1]);
    R[1]=R[2]=R[11]=obj;R[3]=ROM+base;
    run(R,{rw:a=>{assert.equal(a,obj);return ROM+base;},rb:a=>{assert.equal(a,obj+236);return 1;}});
    assert.equal(R[3],ROM+override+1);
    R[3]=ROM+base;run(R,{rw:a=>a===obj?ROM+base:77,rb:()=>0});assert.equal(R[3],77);
    for(const [at,value,width] of [[derivedIrq,0xb500,2],[render-8,0xd034,2],
        [base+60,ROM+ancestor+1,4],[override+8,0x23ec,2]]){
        const bad=Buffer.from(image);bad["writeUInt"+(8*width)+"LE"](value,at);
        assert.equal(prepare(bad).sites.has(ROM+render),false);
    }
    const finish=plan.sites.get(ROM+final), finalize=new Function("R","g",finish.code);
    assert.deepEqual([...finish.targets],[ROM+leaf+1]);
    const finishOther=plan.sites.get(ROM+alternate);
    assert.deepEqual([...finishOther.targets],[ROM+leaf+1]);
    const finalizeOther=new Function("R","g",finishOther.code);
    R[10]=R[13]+96;R[1]=R[4]=obj;R[3]=ROM+base;R[0]=0;
    finalizeOther(R,{rw:a=>a===obj?ROM+base:77});assert.equal(R[3],ROM+leaf+1);
    R[1]+=4;R[3]=ROM+base;finalizeOther(R,{rw:a=>a===obj?ROM+base:77});assert.equal(R[3],77);

    R[10]=R[0]=R[13]+96;R[3]=ROM+base;
    finalize(R,{rw:a=>{assert.equal(a,obj);return ROM+base;}});assert.equal(R[3],ROM+leaf+1);
    R[10]+=4;R[3]=ROM+base;
    finalize(R,{rw:a=>{assert.equal(a,ROM+base+48);return 77;}});assert.equal(R[3],77);
    for(const [a,value,width] of [[v+48,ROM+target+1,4],[final+2,0x0029,2],[leaf,0x000b,2]]){
        const bad=Buffer.from(image);bad["writeUInt"+(8*width)+"LE"](value,a);
        assert.equal(prepare(bad).sites.has(ROM+final),false);
    }
    for(const [a,value,width] of [[v+44,ROM+methods+1,4],[at-6,0x6863,2],[at-14,0x46c0,2],
        [body+0x40+0x6c,0x0030,2]]){
        const bad=Buffer.from(image);bad["writeUInt"+(8*width)+"LE"](value,a);
        assert.equal(prepare(bad).sites.has(ROM+at),false);
    }

    for(const [a,v,n] of [[p,0x6062,2],[p-0x76,0x2101,2],[p-0x38,0xf000,2],
        [newType+8,ROM+newType,4],[base-8,4,4]]){
        const bad=Buffer.from(image);bad["writeUInt"+(8*n)+"LE"](v,a);
        assert.equal(prepare(bad).tables.has(ROM+base),false);
    }

    // Compact form: inherited body, a different builder/finalizer ABI,
    // and further inherited methods derived from this same address point.
    seq(p-0x88,0xb570,0x20f0);bl(p-0x84,alloc);seq(p-0x80,0x0004,0x22f0,0x2100);bl(p-0x7a,clear);
    lit(p-0x76,3,pool,ROM+v);seq(p-0x74,0x6023,0x230c,0x6063,0x3b09,0x6123,0x0023,0x0020);
    bl(p-0x52,methods);bl(p-0x3e,methods);
    seq(p-14,0x50a1,0x3204,0x50a5,0x3204,0x54a3);lit(p-4,3,pool+4,ROM+base);
    seq(p-2,0x0020,0x6023,0xbc70,0xbc02,0x4708);
    for(const offset of [0,4,8,12,52,60])w(base+offset,image.readUInt32LE(v+offset));
    const otherBuild=body+0x100,otherFinish=body+0x1e0;
    for(const x of [target,otherBuild])seq(x,0xb5f8,0x4657,0x464e,0x2300,0x46de,0x4645,0xb5e0,0x6000,0x6083);
    seq(otherFinish,0x0003,0xb510,0x0004);lit(otherFinish+6,2,otherFinish+0x40,0x03007700);
    seq(otherFinish+8,0x3308,0x6003);
    w(base+44,ROM+otherBuild+1);w(base+48,ROM+otherFinish+1);
    const compact=prepare(image);
    assert.equal(compact.tables.size,2);
    for(const [site,to] of [[at,otherBuild],[final,otherFinish],[alternate,otherFinish],[cursor,baseCursor],[render,ancestor],[exit,parentExit]])
        assert.deepEqual([...compact.sites.get(ROM+site).targets],[ROM+to+1]);
    for(const at of [p-0x86,p-0x7e,p-0x3e,p-6,p-2]){
        const bad=Buffer.from(image);bad[at]^=1;
        assert.equal(prepare(bad).tables.has(ROM+base),false);
    }
}
console.log("PASS relocated base-to-derived scene publications and exact child dispatch targets");

for(let n=0;n<2;n++){
    const {rom,v,type,methods,alloc,clear,thunk}=fixture(n),image=Buffer.alloc(0x5600),p=0x1800+0x80*n,
        mid=0x2200+0x40*n,leaf=0x2300+0x40*n,midType=0x2400,leafType=0x2420,u=0x4100,mt=0x2450,lt=0x2468;
    rom.copy(image);
    const h=(p,v)=>image.writeUInt16LE(v,p),w=(p,v)=>image.writeUInt32LE(v,p),
        seq=(p,...ops)=>ops.forEach((v,i)=>h(p+2*i,v));
    const lit=(p,r,pool,v)=>{h(p,0x4800|(r<<8)|((pool-((p+4)&~3))/4));w(pool,v);};
    const bl=(p,t)=>{const d=(t-p-4)>>1;seq(p,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    seq(p-0x2ae,0xb5f0,0x25bc,0x46c6,0x006d,0xb500,0x0028);bl(p-0x2a2,alloc);
    seq(p-0x29e,0x0004,0x002a,0x2100);bl(p-0x298,clear);lit(p-0x294,3,p+0x40,ROM+v);
    seq(p-0x292,0x6023,0x230c,0x6063,0x3b09,0x6123,0x0023,0x0020);
    lit(p-0x182,3,p+0x40,ROM+v);lit(p-0xb0,3,p+0x44,ROM+mid);
    seq(p-0xae,0x6023,0x23bc,0x2200,0x005b,0x50e5,0x3304,0x50e5,0x3304,0x50e5);
    seq(p-14,0x605d,0x2387,0x4642,0x009b,0x54e2);lit(p-4,3,p+0x48,ROM+leaf);
    seq(p-2,0x0020,0x6023,0xbcf0,0x46bb,0x46b2,0x46a9,0x46a0,0xbcf8,0xbc02,0x4708);
    for(const [addr,t,name,parent] of [[mid,midType,mt,type],[leaf,leafType,lt,midType]]){
        w(addr-8,0);w(addr-4,ROM+t);w(t,ROM+0x100);w(t+4,ROM+name);w(t+8,ROM+parent);
        for(let i=0;i<11;i++)w(addr+4*i,image.readUInt32LE(v+4*i));
    }
    image.write("6Middle",mt,"ascii");image.write("4Leaf",lt,"ascii");
    for(const a of [v,mid]){w(a+36,0);w(a+40,0);}
    w(leaf+4,ROM+u+1);seq(u,0x22c4,0xb5f0,0x0052,0x5883,0x0004,0xb087,0x2b00,0xdd12);
    const grandReplace=0x2890,concrete=0x2500,at=grandReplace+0x78,builder=0x2700;
    w(v+12,ROM+grandReplace+1);w(leaf+12,ROM+concrete+1);w(leaf+44,ROM+builder+1);
    seq(concrete,0xb570,0x2220,0x0004);seq(concrete+0x7a,0x0020,0x5359);bl(concrete+0x7e,grandReplace);
    seq(grandReplace,0xb5f0,0x46de,0x4657,0x464e,0x4645,0xb5e0,0x2260,0xb08b);h(grandReplace+18,0x0006);
    bl(at-16,thunk);seq(at-12,0xab04,0x469b,0x0037,0x6833,0x0031,0x4658,0x6adb);bl(at+2,thunk);
    seq(at+6,0x6a74,0x3724,0x42bc,0xd006);
    seq(builder,0xb5f0,0x464e,0x46de,0x4657,0x4645,0xb5e0,0x4680,0xb0b9,0x2030);
    const widget=0x2680+0x20*n,widgetType=0x26d0,widgetName=0x26e0,boolean=0x26c8,query=grandReplace+0x122;
    bl(builder+18,alloc);seq(builder+0x20,0x0005,0x9310,0x4650,0x2300);h(builder+0x46,0x9501);
    lit(builder+0x2c,3,builder+0xb0,ROM+widget-104);seq(builder+0x30,0x4699,0x3350);
    seq(builder+0x8c,0x464b,0x9d01,0x3368,0x602b);
    w(widget-8,0);w(widget-4,ROM+widgetType);
    w(widgetType,ROM+0x100);w(widgetType+4,ROM+widgetName);w(widgetType+8,ROM+type);
    image.write("7Chooser",widgetName,"ascii");
    for(let j=0;j<9;j++)w(widget+4*j,ROM+methods+4*j+1);
    w(widget+24,ROM+boolean+1);seq(boolean,0x2001,0x4770);
    seq(query-4,0x68a0,0x6803,0x699b);bl(query+2,thunk);seq(query+6,0x2800,0xd0f1,0x4643,0x681a);
    const fin=0x2950;
    w(leaf+48,ROM+fin+1);lit(fin,2,fin+0x40,ROM+0x2840);
    seq(fin+2,0x0003,0x0011,0xb510,0x0004,0x3308,0x6003,0x3908,0x2300);
    bl(fin+18,methods);seq(fin+22,0x0020,0xbc10,0xbc02,0x4708);
    const contexts=[
        [0x3de,[0x801a,0x6833,0x4658,0x6b1b,0x0031],[0x465b,0x9804,0xaf06,0x685c]],
        [0x484,[0xd021,0x6833,0x0031,0x6b1b,0x4658],[0x465b,0x68e2]],
        [0x4ca,[0x4645,0x6833,0x0031,0x6b1b,0x4658],[0x2020]],
    ];
    for(const [d,pre,post] of contexts){
        const at=grandReplace+d;seq(at-6,...pre);bl(at+4,thunk);seq(at+8,...post);
    }
    const stage=grandReplace+0x502,shown=0x27d0;
    w(leaf,ROM+shown+1);seq(shown,0xb5f0,0x4770);
    seq(stage-6,0x6833,0x0030,0x2590,0x681b,0x46b0);
    bl(stage+4,thunk);seq(stage+8,0x2400,0x4656,0x006d,0x0021,0x230f,0x2298);
    const ptr=0x2918,flag=0x2940;
    w(leaf+72,ROM+ptr+1);w(leaf+64,ROM+flag+1);lit(ptr,3,ptr+0x24,0x03004100);
    seq(ptr+2,0x6818,0x0093,0x189b,0x011b,0x2900,0xd008,0x2902,0xd010,0x2903,0xd009);
    seq(flag,0x2001,0x4770);
    seq(shown+0x7e,0x23be,0x005b,0x58e2,0x3b04,0x58e1,0x6823,0x0020,0x6c9b);bl(shown+0x8e,thunk);
    seq(shown+0x92,0x6823,0x9008,0x6c1b,0x0020);bl(shown+0x9a,thunk);seq(shown+0x9e,0x0005,0x280d,0xd100);
    const render=shown+0x2e4,label=0x2840;
    w(widget+20,ROM+label+1);seq(label,0xb510,0x694b,0x0004,0x6848,0x4298,0xdc1c,0x68cb);
    seq(shown,0xb5f0,0x46de,0x4657,0x464e,0x4645,0xb5e0,0xb0a9,0x0004);
    seq(render-6,0x68b9,0x680b,0xa816,0x695b);bl(render+2,thunk);seq(render+6,0x23b6,0x005b,0x58e0,0x3304);
    for(const [d,t] of [[0x368,[0x2301,0x4058]],[0x640,[0x2800,0xd001]]]){
        const q=shown+d;seq(q-8,0x4543,0xd108,0x68b8,0x6803,0x699b);bl(q+2,thunk);seq(q+6,...t);
    }
    const sibling=0x3200+32*n,siblingType=0x3250,siblingName=0x3260,siblingLabel=0x3c00,small=0x3b80;
    w(sibling-8,0);w(sibling-4,ROM+siblingType);
    w(siblingType,ROM+0x100);w(siblingType+4,ROM+siblingName);w(siblingType+8,ROM+type);
    image.write("6Number",siblingName,"ascii");
    for(let j=0;j<9;j++)w(sibling+4*j,ROM+methods+4*j+1);
    const siblingShow=0x3b00;
    w(sibling,ROM+siblingShow+1);
    seq(siblingShow,0x0003,0xb510,0x0004);lit(siblingShow+6,2,siblingShow+0x28,ROM+methods);
    seq(siblingShow+8,0x3308,0x6003,0x1f51,0x2300);bl(siblingShow+16,methods);
    seq(siblingShow+20,0x0020,0xbc10,0xbc02,0x4708);
    w(sibling+20,ROM+siblingLabel+1);
    seq(siblingLabel,0xb510,0x0004,0x6849);bl(siblingLabel+6,methods);seq(siblingLabel+10,0x0020,0xbc10,0xbc02,0x4708);
    seq(small-10,0x2010);bl(small-8,alloc);lit(small-4,3,small+0x40,ROM+sibling);
    seq(small-2,0x2400,0x6003,0x2314,0x6084,0x60c3,0x6044,0x9002,0x2030);bl(small+14,alloc);
    const emit=0x2ed0,action=0x2e70;
    w(widget+4,ROM+action+1);seq(action,0x2300,0xb5f0,0x0007,0x6043,0x7203,0x684b,0x3708,0x0004);
    bl(shown+0x640+10,emit);
    seq(emit,0x0033,0x3324,0x009b,0x18e3,0x685b,0x9304,0x68bb,0x9305,0x681b,0x685a,0x9207);
    seq(emit+22,0xaa24,0x9916,0x9222,0x4691,0x9a17,0xad22,0x0028,0x188a,0x2300);
    bl(emit+40,methods);seq(emit+44,0x002a,0x9b07,0x9905,0xa81c);bl(emit+52,thunk);
    const show=0x3100,display=0x3180,other=show+0x34;
    seq(emit+56,0x9804,0xa91c);bl(emit+60,methods);seq(emit+64,0xa81c);bl(emit+66,methods);
    seq(emit+70,0x0028);bl(emit+72,methods);bl(emit+76,show);
    seq(show,0x23b4,0x005b,0x5ce3,0x2b00,0xd100,0xe001,0x0033,0x3330,0x009b,0x18e3,0x68b9,0x685b,0x9304,0x680b,0x0028,0x681b);
    bl(show+32,thunk);seq(show+36,0x9804,0x0029);bl(show+40,methods);
    seq(other,0x2386,0x33ff,0x5ce6,0x2e00,0xd000,0xe001,0x0020,0xa916,0x3030);bl(other+18,methods);
    seq(other+22,0x68b9,0x680b,0x0028,0x681b);bl(other+30,thunk);
    seq(other+34,0x2385,0x009b,0x0029,0x18e0);bl(other+42,methods);
    w(widget,ROM+display+1);
    seq(display,0x0002,0x000b,0xb510,0x0004,0x3208,0x6002,0x3318,0xcb06,0x2300,0x188a);
    bl(display+20,methods);seq(display+24,0x0020,0xbc10,0xbc02,0x4708);
    const again=shown+0xc3e;
    seq(again-10,0x2270,0x805a,0x2d00,0xd000,0xe7fa);
    seq(again,0x23be,0x005b,0x58e2,0x3b04,0x58e1,0x6823,0x0020,0x6c9b);
    bl(again+16,thunk);seq(again+20,0x2800,0xd100,0xe7ed);
    const panel=shown+0xc86;
    seq(panel,0x23b4,0x005b,0x5ce3,0x2b00,0xd105,0x236a,0x33ff,0x5ce3,0x2b00,0xd100,0xe001);
    seq(panel+22,0x6a67,0xab24,0x469a,0xad22,0x455f,0xd03f);
    seq(panel+48,0x465c,0x68b9,0x680b,0x0028,0x681b);
    bl(panel+58,thunk);seq(panel+62,0x68bb,0x685b,0x469b,0x686b,0x682e);
    const commit=shown+0xd2c;
    seq(commit-18,0x3101);bl(commit-16,methods);
    seq(commit-12,0x683f,0x42bc,0xd1c8,0x464c,0x6823,0x0021,0x6b1b,0x0028);
    bl(commit+4,thunk);seq(commit+8,0x2385,0x0027,0x009b,0x18e6,0x686b);
    const overlay=0x4300,tail=overlay+0x262,child=0x4600;
    seq(u+0x22,0x21b6,0x0049,0x5843,0x3301,0x5043,0x39e0,0x5841,0x3901,0x428b,0xda06,0x0020);
    bl(u+56,overlay);seq(u+60,0xb007,0xbcf0,0xbc01,0x4700);
    seq(overlay,0xb5f0,0x46de,0x4645,0x4657,0x464e,0x2201,0xb5e0);
    seq(overlay+16,0xb093,0x701a,0x4680);bl(overlay+22,methods);
    seq(overlay+0x92,0x2300,0x9302,0x4643,0x9304,0x4653,0x681c);
    seq(tail-8,0x9b04,0x4698,0x681b,0x4640,0x689b);bl(tail+2,thunk);
    seq(tail+6,0xb013,0xbcf0,0x46bb,0x46b2,0x46a9,0x46a0,0xbcf0,0xbc01,0x4700);
    w(leaf+8,ROM+child+1);seq(child,0xb5f0,0x4657,0x464e,0x46de,0x4645,0x229e);
    lit(child+12,3,child+0x30,ROM+methods);
    seq(child+14,0xb5e0,0x469a,0x681b,0x0052,0x589f,0x3204,0x589a,0xb095);
    const pick=child+0x6a;
    seq(pick-22,0x22b2,0x0052,0x589d,0x23c2,0x005b,0x5cc3,0x0004,0x2b00,0xd000,0xe000,0x6803,0x6c1b);
    bl(pick+2,thunk);seq(pick+6,0x280c,0xd100,0xe000);
    const next=child+0x28e;
    seq(next-26,0x23c2,0x005b,0x5ce3,0x2b00,0xd000,0xe000,0x23be,0x005b,0x58e2,0x3b04,0x58e1,0x6823,0x0020,0x6c9b);
    bl(next+2,thunk);seq(next+6,0x2800,0xd100,0xe000,0x23c4,0x2201,0x005b);
    const tailFlag=shown+0x22a,zero=0x4050;
    w(leaf+60,ROM+zero+1);seq(zero,0x2000,0x4770);
    seq(tailFlag-22,0x9b06,0x9a0a,0x0030,0x6033,0x0011,0x2300);bl(tailFlag-10,methods);
    seq(tailFlag-6,0x4643,0x681b,0x4640,0x6bdb);bl(tailFlag+2,thunk);seq(tailFlag+6,0x2800,0xd00e,0x68e3,0x2b00,0xdd0b);
    const tailOther=shown+0x258,otherRow=shown+0x856;
    w(leaf+56,ROM+zero+1);
    bl(tailOther-10,methods);seq(tailOther-6,0x4643,0x681b,0x4640,0x6b9b);
    bl(tailOther+2,thunk);seq(tailOther+6,0x68e1,0x2800,0xd000,0xe000);
    seq(otherRow-18,0x0011,0x0030,0x6033,0x2300);bl(otherRow-10,methods);
    seq(otherRow-6,0x4643,0x681b,0x4640,0x6bdb);bl(otherRow+2,thunk);
    seq(otherRow+6,0x4643,0x681b,0x4640,0x6b9b);bl(otherRow+14,thunk);
    seq(otherRow+18,0x68f9,0x2800,0xd001);
    const redraw=shown+0xb44,redrawEnd=shown+0xb6c;
    seq(redraw-12,0x2301,0x469c,0x44e0,0x683f,0x45bb,0xd033);
    seq(redraw,0x68b9,0x680b,0x0030,0x681b);bl(redraw+8,thunk);seq(redraw+12,0x6873,0x6834,0x2b05,0xd1c5);
    seq(redrawEnd-20,0x2205,0x0020,0x9904);bl(redrawEnd-14,methods);
    seq(redrawEnd-10,0x2800,0xd1be,0x464b,0x681b,0x4649,0x6b1b,0x0028);bl(redrawEnd+4,thunk);
    const redrawLabel=shown+0xb06;
    seq(redrawLabel-84,0xad22);seq(redrawLabel-18,0x4643,0x009c,0x23ac,0x444c,0x58e3,0x469a);
    seq(redrawLabel-6,0x68b9,0x680b,0x0028,0x695b);bl(redrawLabel+2,thunk);
    seq(redrawLabel+6,0x4650,0x0029);bl(redrawLabel+10,methods);seq(redrawLabel+14,0x6828,0x9b03,0x4298,0xd003);
    const start=child+0x5da,handler=0x4e00;
    w(leaf+68,ROM+handler+1);
    seq(handler,0xb5f0,0x2324,0x4657,0x4682,0x46de,0x464e,0x4645,0x4453,0x469b,0x2300,
        0xb5e0,0x6a46,0xb0a7,0x9311,0x930f,0x930e,0x9310,0xac12,0xad18,0x455e,0xd100,0xe000);
    seq(start-16,0x2386,0x33ff,0x5ce2,0x2a00,0xd100,0xe000,0x6823,0x0020,0x6c5b);
    bl(start+2,thunk);seq(start+6,0xe000,0x2200,0x60e2);
    const getter=0x4f00;
    w(widget+16,ROM+getter+1);w(sibling+16,ROM+getter+1);seq(getter,0x6840,0x4770);
    seq(handler+0x2c,0xab1a,0x4699);lit(handler+0x30,3,handler+0x80,ROM+methods);
    seq(handler+0x32,0x930d,0x68b1,0x680b,0x0020,0x681b);bl(handler+0x3c,thunk);
    seq(handler+0x40,0x68b0,0x6803,0x691b);bl(handler+0x46,thunk);
    seq(handler+0x4a,0x464b,0x6821,0x6862,0x900c,0x602b,0x0028);
    const profile=handler+0x166;
    seq(profile-16,0x2238);lit(profile-14,1,profile+0x32,ROM+methods);seq(profile-12,0x0028);bl(profile-10,methods);
    seq(profile-6,0x4653,0x681b,0x4650,0x6c1b);bl(profile+2,thunk);
    seq(profile+6,0x0006,0x2806,0xd100,0xe000,0x2809,0xd000,0xe000);
    const cleanup=0x5200,release=cleanup+0xc2,dead=0x5400,deadShort=0x54a0;
    w(leaf+16,ROM+cleanup+1);w(v+16,ROM+cleanup+1);w(widget+32,ROM+dead+1);w(sibling+32,ROM+deadShort+1);
    seq(cleanup,0xb5f0,0x46c6);lit(cleanup+4,1,cleanup+0x140,0x03002000);
    seq(cleanup+6,0x4680,0xb500,0x074b,0xd000);
    seq(release-20,0x4643,0x4645,0x6a5c,0x3524,0x42ac,0xd009,0x68a0,0x2800,0xd04f,0x6803,0x6a1b);
    bl(release+2,thunk);seq(release+6,0x6824,0x42ac,0xd1f5,0x4646,0x4644);
    seq(dead,0xb5f8,0x0006);lit(dead+4,3,dead+0x90,ROM+widget);
    seq(dead+6,0x6003,0x0033,0x6980,0x3320,0x4298,0xd003,0x6a31,0x3101);bl(dead+22,methods);
    seq(dead+26,0x0037,0x68f4,0x370c,0x42bc,0xd01c,0x0023,0x68a0);
    const wrapper=cleanup+0x1b4;
    lit(wrapper,3,cleanup+0x1f0,ROM+v);seq(wrapper+2,0xb570,0x6003,0x0005);bl(wrapper+8,cleanup);
    seq(wrapper+12,0x23e0,0x58e8,0x002b,0x002a,0x33e8,0x32e0,0x4298,0xd003);
    seq(dead+0x38,0x2120,0x0020);bl(dead+0x3c,methods);
    seq(dead+0x4e,0x4298,0xd1ee,0x2120,0x0020);bl(dead+0x56,methods);
    seq(dead+0x5a,0x42bd,0xd1f2,0x0030,0x2130);bl(dead+0x62,methods);seq(dead+0x66,0x0030,0xbcf8,0xbc02,0x4708);
    seq(deadShort,0xb510,0x0004,0x2110);bl(deadShort+6,methods);seq(deadShort+10,0x0020,0xbc10,0xbc02,0x4708);
    const inheritedCall=0x5500;
    seq(inheritedCall-18,0x33ff,0x4298,0xd003,0x6819,0x3101);bl(inheritedCall-8,methods);
    lit(inheritedCall-4,3,inheritedCall+0x30,ROM+v);seq(inheritedCall-2,0x0028,0x602b);
    bl(inheritedCall+2,cleanup);seq(inheritedCall+6,0x23e0,0x58e8,0x002b,0x002a,0x33e8,0x32e0,0x4298,0xd003);
    const built=prepare(image),site=built.sites.get(ROM+at);
    assert.deepEqual([...site.targets],[ROM+builder+1]);
    const f=new Function("g","R",site.code),R=[],obj=0x02003400;
    R[0]=R[11]=0x03002410;R[13]=0x03002400;R[1]=R[6]=obj;R[3]=ROM+leaf;
    f({rw:a=>{assert.equal(a,obj);return ROM+leaf;}},R);assert.equal(R[3],ROM+builder+1);
    R[3]=ROM+leaf;R[0]+=4;f({rw:a=>{assert.equal(a,ROM+leaf+44);return 77;}},R);assert.equal(R[3],77);
    for(const a of [mid+44,at-12,at+2,builder+12]){
        const bad=Buffer.from(image);bad[a]^=1;
        assert.equal(prepare(bad).sites.has(ROM+at),false);
    }
    for(const [d,pre,post] of contexts){
        const at=grandReplace+d,site=built.sites.get(ROM+at);
        assert.deepEqual([...site.targets],[ROM+fin+1]);
        const fn=new Function("R","g",site.code);
        R[0]=R[11]=R[13]+16;R[1]=R[6]=obj;R[3]=ROM+leaf;
        fn(R,{rw:a=>a===obj?ROM+leaf:77});assert.equal(R[3],ROM+fin+1);
        R[d===0x3de?0:1]+=4;R[3]=ROM+leaf;
        fn(R,{rw:a=>a===obj?ROM+leaf:77});assert.equal(R[3],77);
        for(const k of [at-2,at+4,at+8]){
            const bad=Buffer.from(image);bad[k]^=1;assert.equal(prepare(bad).sites.has(ROM+at),false);
        }
    }
    assert.deepEqual([...built.sites.get(ROM+stage).targets],[ROM+shown+1]);
    for(const at of [stage-2,stage+4,stage+8]){
        const bad=Buffer.from(image);bad[at]^=1;
        assert.equal(prepare(bad).sites.has(ROM+stage),false);
    }
    const invalidFirst=Buffer.from(image);invalidFirst.writeUInt16LE(0x2001,shown);
    assert.equal(prepare(invalidFirst).sites.has(ROM+stage),false);
    const ptrSite=built.sites.get(ROM+shown+0x8c),boolSite=built.sites.get(ROM+shown+0x96);
    assert.deepEqual([...ptrSite.targets],[ROM+ptr+1]);assert.deepEqual([...boolSite.targets],[ROM+flag+1]);
    const doPtr=new Function("R","g",ptrSite.code),doBool=new Function("R","g",boolSite.code);
    R[4]=R[0]=obj;R[1]=2;R[2]=15;R[3]=ROM+leaf;
    const state={rw:a=>a===obj?ROM+leaf:a===obj+376?2:a===obj+380?15:a===R[13]+32?33:77};
    doPtr(R,state);assert.equal(R[3],ROM+ptr+1);
    R[3]=ROM+leaf;R[2]=14;doPtr(R,state);assert.equal(R[3],77);
    R[3]=ROM+leaf;R[0]=33;doBool(R,state);assert.equal(R[3],ROM+flag+1);
    R[3]=ROM+leaf;R[0]=34;doBool(R,state);assert.equal(R[3],77);
    for(const a of [ptr+4,flag+2,shown+0x96,shown+0x9a]){
        const bad=Buffer.from(image);bad[a]^=1;assert.equal(prepare(bad).sites.has(ROM+shown+0x8c),false);
    }
    const hit=built.sites.get(ROM+query),node=0x02003600;
    assert.deepEqual([...hit.targets],[ROM+boolean+1]);
    const fn=new Function("R","g",hit.code);
    R[4]=node;R[0]=obj;R[3]=ROM+widget;
    fn(R,{rw:a=>a===node+8?obj:a===obj?ROM+widget:77});assert.equal(R[3],ROM+boolean+1);
    R[3]=ROM+widget;fn(R,{rw:a=>a===node+8?obj+4:77});assert.equal(R[3],77);
    for(const at of [builder+0x90,query-4,widgetType+8,boolean]){
        const bad=Buffer.from(image);bad[at]^=1;
        assert.equal(prepare(bad).sites.has(ROM+query),false);
    }
    for(const [site,method,receiver] of [[render,label,1],[shown+0x368,boolean,0],[shown+0x640,boolean,0]]){
        const hit=built.sites.get(ROM+site),select=new Function("R","g",hit.code);
        assert.deepEqual([...hit.targets],(site===render?[ROM+method+1,ROM+siblingLabel+1]:[ROM+method+1]));
        R[7]=node;R[13]=0x03002400;R[0]=R[13]+88;R[receiver]=obj;R[3]=ROM+widget;
        const state={rw:a=>a===node+8?obj:a===obj?ROM+widget:77};
        select(R,state);assert.equal(R[3],ROM+method+1);
        R[3]=ROM+widget;R[receiver]+=4;select(R,state);assert.equal(R[3],77);
        const bad=Buffer.from(image);bad[site-2]^=1;
        assert.equal(prepare(bad).sites.has(ROM+site),false);
    }
    const labelPlace=built.sites.get(ROM+render);
    assert(labelPlace.targets.has(ROM+siblingLabel+1));
    R[7]=node;R[13]=0x03002400;R[1]=obj;R[0]=R[13]+88;R[3]=ROM+sibling;
    const selectSibling=new Function("R","g",labelPlace.code);
    const siblingCtx={rw:a=>a===node+8?obj:a===obj?ROM+sibling:77};
    selectSibling(R,siblingCtx);assert.equal(R[3],ROM+siblingLabel+1);
    R[3]=ROM+sibling;selectSibling(R,{rw:a=>a===obj?ROM+widget:siblingCtx.rw(a)});assert.equal(R[3],77);
    for(const at of [siblingType+8,small+4,siblingLabel+4]){
        const bad=Buffer.from(image);bad[at]^=1;
        const candidate=prepare(bad).sites.get(ROM+render);
        assert(candidate.targets.has(ROM+label+1));assert(!candidate.targets.has(ROM+siblingLabel+1));
    }
    const actionSite=built.sites.get(ROM+emit+18),doAction=new Function("R","g",actionSite.code);
    assert.deepEqual([...actionSite.targets],[ROM+action+1]);
    R[7]=node;R[13]=0x03002400;R[3]=ROM+widget;
    const ctx={rw:a=>a===node+8||a===R[13]+20?obj:a===obj?ROM+widget:77};
    doAction(R,ctx);assert.equal(R[2],ROM+action+1);
    doAction(R,{rw:a=>a===R[13]+20?obj+4:ctx.rw(a)});assert.equal(R[2],77);
    for(const at of [emit+14,emit+20,emit+46,emit+52,action]){
        const bad=Buffer.from(image);bad[at]^=1;assert.equal(prepare(bad).sites.has(ROM+emit+18),false);
    }
    const present=built.sites.get(ROM+show+30),doShow=new Function("R","g",present.code);
    assert.deepEqual([...present.targets],[ROM+display+1,ROM+siblingShow+1]);
    R[1]=obj;R[3]=ROM+widget;R[0]=R[5]=0x03002200;
    doShow(R,ctx);assert.equal(R[3],ROM+display+1);
    R[3]=ROM+widget;R[1]+=4;doShow(R,ctx);assert.equal(R[3],77);
    R[3]=ROM+sibling;R[1]=obj;doShow(R,siblingCtx);assert.equal(R[3],ROM+siblingShow+1);
    const badShow=Buffer.from(image);badShow[siblingShow+8]^=1;
    assert.deepEqual([...prepare(badShow).sites.get(ROM+show+30).targets],[ROM+display+1]);

    for(const at of [emit+72,show+20,show+32,display+8]){
        const bad=Buffer.from(image);bad[at]^=1;
        assert.equal(prepare(bad).sites.has(ROM+show+30),false);
    }
    assert.deepEqual([...built.sites.get(ROM+other+28).targets],[ROM+display+1,ROM+siblingShow+1]);
    const wrong=Buffer.from(image);wrong[other+22]^=1;
    assert(prepare(wrong).sites.has(ROM+show+30));
    assert(!prepare(wrong).sites.has(ROM+other+28));
    const alt=Buffer.from(image),o=0x3360,pool=o+0x20;
    alt.writeUInt16LE(0x4900|((pool-((o+4)&~3))/4),o);
    alt.writeUInt32LE(ROM+sibling,pool);
    [0x6039,0x0039,0x2200,0x61b8,0x2020,0x310c,0x607a,0x6139,0x60f9,0x617a,0x61fa,0x543a,0x9800,0x9c03]
        .forEach((op,i)=>alt.writeUInt16LE(op,o+2+i*2));
    alt.writeUInt16LE(0,small+4); // remove the small-object producer
    alt.writeUInt32LE(ROM+label+1,sibling+20);
    alt.writeUInt32LE(ROM+display+1,sibling);
    assert(prepare(alt).sites.get(ROM+render).inheritedOptions.some(s=>s.base===ROM+sibling));
    assert(prepare(alt).sites.get(ROM+show+30).inheritedOptions.some(s=>s.base===ROM+sibling));
    alt[o+12]^=1;
    assert(!prepare(alt).sites.get(ROM+render).inheritedOptions.some(s=>s.base===ROM+sibling));
    assert.deepEqual([...built.sites.get(ROM+again+14).targets],[ROM+ptr+1]);
    const alienAgain=Buffer.from(image);alienAgain[again+16]^=1;
    assert(!prepare(alienAgain).sites.has(ROM+again+14));
    assert.deepEqual([...built.sites.get(ROM+panel+56).targets],[ROM+display+1,ROM+siblingShow+1]);
    const wrongPanel=Buffer.from(image);wrongPanel[panel+52]^=1;
    assert(!prepare(wrongPanel).sites.has(ROM+panel+56));
    assert.deepEqual([...built.sites.get(ROM+commit).targets],[ROM+fin+1]);
    const wrongCommit=Buffer.from(image);wrongCommit[commit-2]^=1;
    assert(!prepare(wrongCommit).sites.has(ROM+commit));
    const tailSite=built.sites.get(ROM+tail),dispatchTail=new Function("R","g",tailSite.code);
    assert.deepEqual([...tailSite.targets],[ROM+child+1]);
    R[0]=R[8]=obj;R[3]=ROM+leaf;R[13]=0x03002400;
    dispatchTail(R,{rw:a=>a===R[13]+16?obj:a===obj?ROM+leaf:77});assert.equal(R[3],ROM+child+1);
    R[3]=ROM+leaf;dispatchTail(R,{rw:a=>a===obj?ROM+leaf:77});assert.equal(R[3],77);
    const badTail=Buffer.from(image);badTail[tail-8]^=1;
    assert(!prepare(badTail).sites.has(ROM+tail));
    assert.deepEqual([...built.sites.get(ROM+pick).targets],[ROM+flag+1]);
    const badPick=Buffer.from(image);badPick[pick+6]^=1;
    assert(!prepare(badPick).sites.has(ROM+pick));
    assert.deepEqual([...built.sites.get(ROM+next).targets],[ROM+ptr+1]);
    const wrongNext=Buffer.from(image);wrongNext[next-6]^=1;
    assert(!prepare(wrongNext).sites.has(ROM+next));
    assert.deepEqual([...built.sites.get(ROM+tailFlag).targets],[ROM+zero+1]);
    const doTailFlag=new Function("R","g",built.sites.get(ROM+tailFlag).code);
    R[3]=ROM+leaf;R[0]=R[8]=obj;R[4]=obj+4;
    doTailFlag(R,{rw:a=>a===obj?ROM+leaf:77});assert.equal(R[3],ROM+zero+1);
    R[3]=ROM+leaf;R[0]+=4;
    doTailFlag(R,{rw:a=>a===obj?ROM+leaf:77});assert.equal(R[3],77);
    const wrongFlag=Buffer.from(image);wrongFlag[tailFlag-2]^=1;
    assert(!prepare(wrongFlag).sites.has(ROM+tailFlag));
    for(const loc of [tailOther,otherRow,otherRow+12])
        assert.deepEqual([...built.sites.get(ROM+loc).targets],[ROM+zero+1]);
    const wrongOther=Buffer.from(image);wrongOther[otherRow+14]^=1;
    assert(!prepare(wrongOther).sites.has(ROM+otherRow+12));
    assert.deepEqual([...built.sites.get(ROM+redraw+6).targets],[ROM+display+1,ROM+siblingShow+1]);
    assert.deepEqual([...built.sites.get(ROM+redrawEnd).targets],[ROM+fin+1]);
    const wrongRedraw=Buffer.from(image);wrongRedraw[redraw+4]^=1;wrongRedraw[redrawEnd-2]^=1;
    assert(!prepare(wrongRedraw).sites.has(ROM+redraw+6));assert(!prepare(wrongRedraw).sites.has(ROM+redrawEnd));
    const redrawLabels=built.sites.get(ROM+redrawLabel);
    assert.deepEqual([...redrawLabels.targets],[ROM+label+1,ROM+siblingLabel+1]);
    const wrongLabel=Buffer.from(image);wrongLabel[redrawLabel-84]^=1;
    assert(!prepare(wrongLabel).sites.has(ROM+redrawLabel));
    const startHook=built.sites.get(ROM+start),doStart=new Function("R","g",startHook.code);
    assert.deepEqual([...startHook.targets],[ROM+handler+1]);
    R[3]=ROM+leaf;R[0]=R[4]=obj;
    doStart(R,{rw:a=>a===obj?ROM+leaf:77,rb:a=>a===obj+389?1:0});assert.equal(R[3],ROM+handler+1);
    R[3]=ROM+leaf;doStart(R,{rw:a=>a===obj?ROM+leaf:77,rb:()=>0});assert.equal(R[3],77);
    const badStart=Buffer.from(image);badStart[start-2]^=1;
    assert(!prepare(badStart).sites.has(ROM+start));
    assert.deepEqual([...built.sites.get(ROM+handler+0x3a).targets],[ROM+display+1,ROM+siblingShow+1]);
    assert.deepEqual([...built.sites.get(ROM+handler+0x44).targets],[ROM+getter+1]);
    const oddGetter=Buffer.from(image);oddGetter[getter]^=1;
    assert(!prepare(oddGetter).sites.has(ROM+handler+0x44));
    assert.deepEqual([...built.sites.get(ROM+profile).targets],[ROM+flag+1]);
    const badProfile=Buffer.from(image);badProfile[profile-2]^=1;
    assert(!prepare(badProfile).sites.has(ROM+profile));
    const releaseHook=built.sites.get(ROM+release),unwind=new Function("R","g",releaseHook.code);
    assert.deepEqual([...releaseHook.targets],[ROM+dead+1,ROM+deadShort+1]);
    R[3]=ROM+widget;R[0]=obj;R[4]=node;R[8]=obj+0x400;
    const cleanCtx={rw:a=>a===R[8]?ROM+leaf:a===node+8?obj:a===obj?ROM+widget:77};
    unwind(R,cleanCtx);assert.equal(R[3],ROM+dead+1);
    R[3]=ROM+widget;unwind(R,{rw:a=>a===R[8]?ROM+mid:cleanCtx.rw(a)});assert.equal(R[3],77);
    const ancestorCtx={rw:a=>a===R[8]?ROM+v:a===R[13]+20?ROM+wrapper+13:cleanCtx.rw(a)};
    R[3]=ROM+widget;R[13]=0x03002300;
    unwind(R,ancestorCtx);assert.equal(R[3],ROM+dead+1);
    R[3]=ROM+widget;unwind(R,{rw:a=>a===R[13]+20?0:ancestorCtx.rw(a)});assert.equal(R[3],77);
    R[3]=ROM+widget;unwind(R,{rw:a=>a===R[13]+20?ROM+inheritedCall+7:ancestorCtx.rw(a)});
    assert.equal(R[3],ROM+dead+1);
    const badPublish=Buffer.from(image);badPublish[inheritedCall-2]^=1;
    assert(!prepare(badPublish).sites.get(ROM+release).code.includes((ROM+inheritedCall+7).toString(16)));
    const badClean=Buffer.from(image);badClean[dead+0x90]^=1;
    assert(!prepare(badClean).sites.has(ROM+release));
    const p0=prepare(image).tables;
    assert.deepEqual([...p0.keys()],[ROM+leaf]);assert.equal(p0.get(ROM+leaf).update,ROM+u+1);
    for(const [a,value,width] of [[p-0x2a2,0xf000,2],[p-0xae,0x6022,2],[p-2,0x0021,2],
        [leafType+8,ROM+type,4],[mid+36,ROM+methods+1,4],[leaf+40,0,4]]){
        const bad=Buffer.from(image);bad["writeUInt"+(8*width)+"LE"](value,a);
        assert.equal(prepare(bad).tables.has(ROM+leaf),false);
    }
}
console.log("PASS relocated nested concrete scene with two staged abstract bases and closed methods");
for(let i=0;i<2;i++){
    const q=fixture(i),rom=Buffer.alloc(0x2200),ctor=0x1300+i*0x80,p=ctor+26,v=0x1800+i*0x80,
        ty=v+0x40,name=v+0x50,f=0x1a00+i*0x80,obj=0x02008004,owner=0x02007000;
    q.rom.copy(rom);
    const h=(a,x)=>rom.writeUInt16LE(x,a),w=(a,x)=>rom.writeUInt32LE(x,a),seq=(a,...v)=>v.forEach((x,j)=>h(a+2*j,x));
    const bl=(a,b)=>{const d=(b-a-4)>>1;seq(a,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    const lit=(a,r,cell,x)=>{h(a,0x4800|r<<8|(cell-((a+4)&~3))/4);w(cell,x);};
    w(v-8,0);w(v-4,ROM+ty);w(ty,ROM+0x100);w(ty+4,ROM+name);w(ty+8,ROM+q.type);rom.write("12WideGameView",name);
    for(let j=0;j<11;j++)w(v+j*4,rom.readUInt32LE(q.v+j*4));
    w(v+12,ROM+f+1);
    seq(ctor,0xb5f0,0x46de,0x4657,0x464e,0x4645,0x20cc,0xb5e0,0x00c0,0xb083);
    bl(p-8,q.alloc);seq(p-4,0x0006);
    lit(p-2,3,ctor+0xa0,ROM+v);seq(p,0xc608,0x23a4,0x005b,0x469b);
    lit(p+8,3,ctor+0xa4,0);seq(p+10,0x4698,0x2328,0x469a,0x331c,0x0005,0x2400,0x4699);
    lit(p+24,7,ctor+0xa8,0);seq(p+26,0x4483,0x0033,0x3308,0x0030,0x6033);
    seq(f,0xb5f0,0x46de,0x4657,0x464e,0x4645,0xb5e0);
    lit(f+12,4,f+0x40,0);seq(f+14,0x44a5,0x0004);bl(f+18,q.methods);
    lit(f+22,3,f+0x44,0);seq(f+24,0x781b,0x2b00,0xd000,0xe000);
    const draw=f+0x100,origin=0x1e00,ram=0x03001000+i*0x100,entry=4,off=0x48;
    w(v,ROM+draw+1);
    seq(draw,0xb5f0,0x46de,0x4657,0x464e,0x4645,0xb5e0);
    lit(draw+12,4,draw+0x40,0);seq(draw+14,0x6803,0x44a5,0x689b,0x4683);bl(draw+22,q.thunk);
    seq(draw+26,0x2800,0xd106);
    seq(origin+entry,0xb5f8,0x46de,0x4657,0x464e,0x4645,0x4c18,0x7a23,0xb5e0,0x2b00,0xd00e);
    w(origin+0x70,0x03004000);
    seq(origin+off-14,0x781a,0x2a00,0xd006,0x2200,0x69a0,0x701a,0x6803,0x681b);
    bl(origin+off+2,origin+0x60);seq(origin+0x60,0x4718);
    const bank={source:ROM+origin,dest:ram,bytes:0x80,entryPoints:[ram+entry+1],
        instructions:[...[0,2,4,6,8,10,12,14].map(i=>({offset:off-i,width:2,thumb:true})),
            {offset:off+2,width:4,thumb:true},{offset:0x60,width:2,thumb:true}]};
    const drawn=draw+0x60;
    w(v+8,ROM+drawn+1);seq(drawn,0xb5f0,0x4645,0x46de,0x4657,0x464e,0x2360,0xb5e0);
    lit(drawn+14,5,drawn+0x40,0);seq(drawn+16,0x5ceb,0x0004,0xb08d,0x2b00,0xd000,0xe000);
    const inner=prepare(rom,[bank]).sites.get(ROM+draw+18),hook=new Function("R","g",inner.code),probe=[];
    assert(inner.targets.has(ROM+drawn+1));
    probe[0]=obj;probe[3]=ROM+v;hook(probe,{rw:a=>a===obj?ROM+v:79});assert.equal(probe[3],ROM+drawn+1);
    probe[3]=ROM+v;hook(probe,{rw:()=>79});assert.equal(probe[3],79);
    const copied=x=>prepare(x,[bank]).copied.get(`${bank.source}:${ram}:${off}`);
    assert(copied(rom).targets.has(ROM+draw+1));
    const origins=prepare(rom,[bank]).copiedCalls.get(`${bank.source}:${ram}:96`),link=ram+off+7;
    assert(origins.has(link));assert(!origins.has(link-2));
    const [guard]=origins.get(link),mayCall=new Function("R","g","return "+guard),irqR=[];
    irqR[0]=obj;irqR[3]=ROM+draw+1;irqR[4]=0x03004000;
    const mm={rw:a=>a===irqR[4]+24?obj:a===obj?ROM+v:99};
    assert(mayCall(irqR,mm));irqR[0]+=4;assert(!mayCall(irqR,mm));

    const badDraw=Buffer.from(rom);badDraw[draw+20]^=1;
    assert(!copied(badDraw).targets.has(ROM+draw+1));
    const up=draw+0xb0,sched=0x1f40,branch=sched+0x40;
    w(v+4,ROM+up+1);
    lit(up,2,up+0x60,0x03002200);seq(up+2,0x6d53,0x3301,0xb510,0x6553,0x2330);
    lit(up+12,2,up+0x64,0x03002280);seq(up+14,0x5cd1,0x0004,0x2900,0xd10a,0x23a4,0x005b,0x5ce3,0x0020,0x2b00,0xd011);
    bl(up+34,q.methods);
    seq(sched-6,0x465b,0x6998,0x6803,0x685b);bl(sched+2,q.thunk);
    seq(sched+6,0x4b05,0x881e,0x464b);bl(branch-10,q.methods);
    seq(branch-6,0x6e6a,0x2a00,0xd100,0xe000|(((sched-6-branch-4)>>1)&2047));
    const update=prepare(rom).sites.get(ROM+sched);
    assert(update.targets.has(ROM+up+1));
    const badUpdate=Buffer.from(rom);badUpdate[up+6]^=1;
    assert(!prepare(badUpdate).sites.get(ROM+sched)?.targets.has(ROM+up+1));
    const dead=0x2000+i*0x80;
    w(v+40,ROM+dead+1);w(v+16,ROM+q.methods+1);
    seq(dead,0xb570,0x0006,0x0035);lit(dead+6,3,dead+0x64,ROM+v);
    seq(dead+8,0x6003);bl(dead+10,q.methods);
    for(const off of [0x24,0x44,0x52])bl(dead+off,q.thunk);
    seq(dead+0x4c,0x21cc,0x0030,0x00c9);
    seq(dead+0x56,0x0030,0xbc70,0xbc02,0x4708);
    const release=x=>prepare(x).sites.get(ROM+q.load-30);
    assert(release(rom).targets.has(ROM+dead+1));
    assert(!prepare(rom).sites.get(ROM+q.load).targets.has(ROM+dead+1));
    const stop=new Function("R","g",release(rom).code),regs=[];
    Object.assign(regs,{0:obj,3:ROM+v,11:owner});
    const bus=a=>a===owner+24?obj:a===obj?ROM+v:77;
    stop(regs,{rw:bus});assert.equal(regs[3],ROM+dead+1);
    regs[3]=ROM+v;stop(regs,{rw:a=>a===owner+24?obj+4:bus(a)});assert.equal(regs[3],77);
    regs[3]=ROM+v;stop(regs,{rw:a=>a===obj?ROM+v+4:bus(a)});assert.equal(regs[3],77);
    for(const [off,value] of [[dead+8,0x6001],[dead+0x4c,0x21cb],[dead+0x26,0xf800],[dead+0x58,0xbc30]]){
        const bad=Buffer.from(rom);bad.writeUInt16LE(value,off);
        assert(!release(bad).targets.has(ROM+dead+1));
    }
    const plan=()=>prepare(rom).sites.get(ROM+q.load);
    assert(plan().targets.has(ROM+f+1));
    assert(!prepare(rom).sites.get(ROM+q.load-30).targets.has(ROM+f+1));
    const forward=new Function("R","g",plan().code);
    const R=[];R[11]=owner;R[0]=obj;R[3]=ROM+v;
    const rd=a=>a===owner+24?obj:a===obj?ROM+v:79;
    forward(R,{rw:rd});assert.equal(R[3],ROM+f+1);
    R[3]=ROM+v;forward(R,{rw:a=>a===owner+24?obj+4:rd(a)});assert.equal(R[3],79);
    for(const at of [ctor+16,p,f+26]){
        const before=rom[at];rom[at]^=1;
        assert(!plan().targets.has(ROM+f+1));
        rom[at]=before;
    }
}
console.log("PASS independently allocated large scene replacement and deleting release use exact published live receiver");
