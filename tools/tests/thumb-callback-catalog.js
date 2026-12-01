"use strict";
const fs=require("fs"),assert=require("node:assert/strict"),api=require("../thumb-callback-catalog");
const [dir]=process.argv.slice(2),BASE=0x08000000;
for(const [id,loader,validator,table,count,dest] of [
    [0,0x280,0x310,0x500,4,0x02000400],[1,0x2c2,0x240,0x508,7,0x03000428]
]){
    const b=Buffer.alloc(0x3700),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    function bl(p,to){
        const rel=to-p-4;
        h(p,0xf000|((rel>>12)&2047));h(p+2,0xf800|((rel>>1)&2047));
    }
    function ldr(p,reg,ref){h(p,0x4800|(reg<<8)|((ref-((p+4)&~3))/4));}
    const load=loader+6,ref1=loader+0x32&~3,ref2=validator+0x28;
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f0000);w(0x204,0xe12fff10);w(0x208,BASE+0x221);
    ldr(0x220,0,0x230);w(0x230,dest);bl(0x222,loader);
    ldr(0x226,0,0x230);h(0x228,0x6803);h(0x22a,0x4718);
    h(loader,0x46f4);h(loader+2,0x2100|count);ldr(loader+4,2,ref1);
    h(load,0x6813);bl(load+2,validator);
    [0xc008,0x3204,0x3901,0xdcf8,0x4760].forEach((op,i)=>h(load+6+2*i,op));
    [0xb401,0x0e50,0xd105,0,0x4282,0xd301,0x0b90,0xd000,0x2300,0xbc01,0x4770]
        .forEach((op,i)=>h(validator+2*i,op));
    ldr(validator+6,0,ref2);w(ref1,BASE+table);w(ref2,BASE+table);
    const a=0x440+id*0x10,c=0x460+id*0x10;
    h(a,0x276a);h(a+2,0xe7fe);h(c,0x4770);h(c+2,0x46c0);
    const targets=Array.from({length:count},(_,i)=>BASE+(i%2?c:a)+1);
    targets.forEach((ptr,i)=>w(table+4*i,ptr));
    assert.deepEqual(api.inspect(b,load),{load:BASE+load,base:BASE+table,targets});
    for(const mutate of [
        x=>x.writeUInt16LE(0x2101,loader+2),x=>x.writeUInt16LE(0x2141,loader+2),
        x=>x.writeUInt16LE(0xd1f8,load+12),x=>x.writeUInt16LE(0x3208,load+8),
        x=>x.writeUInt16LE(0xc004,load+6),x=>x.writeUInt16LE(0x4770,validator+2),
        x=>x.writeUInt32LE(BASE+table+4,ref2),x=>x.writeUInt32LE(BASE+table+2,ref1),
        x=>x.writeUInt32LE(BASE+a,table),x=>x.writeUInt32LE(BASE+0xb9,table),
        x=>x.writeUInt32LE(BASE+ref1+1,table),x=>x.writeUInt32LE(BASE+load+1,table),
        x=>x.writeUInt32LE(BASE+table+1,table),x=>x.writeUInt16LE(0xffff,c)
    ]){
        const bad=Buffer.from(b);mutate(bad);assert.equal(api.inspect(bad,load),null);
    }
    const setter=0x610+id*0x34,caller=setter+0x14,reader=setter+0x2c,target=setter+0x68,thunk=reader+0x28;
    const disp=id?12:20,reg=id?5:3,delta=disp/4<<6;
    ldr(setter,1,setter+8);w(setter+8,dest);h(setter+2,0x6008|delta);h(setter+4,0x4770);
    ldr(caller,0,caller+16);w(caller+16,BASE+target+1);bl(caller+2,setter);
    ldr(reader,reg,reader+0x20);w(reader+0x20,dest);
    if(id)[0x6a29,0x2900,0xd002,0x6808,0x3001,0x6008].forEach((x,i)=>h(reader+2+2*i,x));
    const get=reader+(id?14:2);
    h(get,0x6800|(reg<<3)|delta);h(get+2,0x2800);h(get+4,0xd001);bl(get+6,thunk);
    h(thunk,0x4700);h(target,0xb500);h(target+2,0x2778+id);h(target+4,0xbd00);
    assert.deepEqual([...api.discoverSetterTargets(b)],[BASE+target+1]);
    for(const mutation of [x=>x.writeUInt16LE(0x4708,thunk),x=>x.writeUInt32LE(dest+4,reader+0x20),
        x=>x.writeUInt32LE(BASE+target,caller+16)]){
        const altered=Buffer.from(b);mutation(altered);assert.equal(api.discoverSetterTargets(altered).size,0);
    }
    const swap=0x750+4*id,paired=0x778+4*id,publisher=0x7b0+4*id,second=0x7e0+4*id;
    ldr(swap,1,swap+20);w(swap+20,dest);
    [0x6048,0x2087,0x00c0,0x1809,0x2000,0x7008,0x4770].forEach((x,i)=>h(swap+2+2*i,x));
    ldr(paired,4,paired+28);w(paired+28,dest);
    for(let n=0;n<2;n++){
        const at=paired+2+10*n;h(at,0x6820|n*64);h(at+2,0x2800);h(at+4,0xd001);bl(at+6,thunk);
    }
    ldr(publisher,0,publisher+16);w(publisher+16,BASE+second+1);bl(publisher+2,swap);
    h(second,0xb500);h(second+2,0x2781+id);h(second+4,0xbd00);
    assert.deepEqual([...api.discoverSetterTargets(b)],[BASE+target+1,BASE+second+1]);
    const badSwap=Buffer.from(b);badSwap.writeUInt16LE(0x7088,swap+12);
    assert.deepEqual([...api.discoverSetterTargets(badSwap)],[BASE+target+1]);
    const create=0x920+id*0x40,runner=0x9b0+id*0x40,first=0xa40+id*0x40,
        dispatch=0xad0+id*4,publisher2=0xae0+id*0x20,task=0xb50+id*0x20;
    const seq=(at,ops)=>ops.forEach((x,i)=>h(at+2*i,x));
    seq(create,[0xb5f0,0x1c02,0x0609,0x0e09,0x2600,0,0x00b0,0x1980,0x00c5,0x19ec,0x7920,0x2800,0xd112,0x6022,0x71e1,0x1c30]);
    ldr(create+10,7,create+84);w(create+84,dest);
    seq(create+36,[0x1c38,0x3008,0x1828,0x2100,0x2220]);
    seq(create+50,[0x2001,0x7120,0x1c30,0xe008]);
    seq(create+64,[0x1c70,0x0600,0x0e06,0x2e0f,0xd9e0,0x2000,0xbcf0,0xbc02,0x4708]);
    h(runner,0xb530);bl(runner+2,first);seq(runner+6,[0x0600,0x0e00,0x2810,0xd00a]);
    ldr(runner+14,5,runner+48);w(runner+48,dest);
    seq(runner+16,[0x0084,0x1824,0x00e4,0x1964,0x6821]);bl(runner+26,dispatch);
    seq(runner+30,[0x79a0,0x28ff,0xd1f5,0xbc30,0xbc01,0x4700]);
    seq(first,[0xb500,0x2200]);ldr(first+4,0,first+44);w(first+44,dest);
    seq(first+26,[0x2a0f,0xd809,0x0090,0x1880,0x00c0,0x18c1]);h(dispatch,0x4708);
    ldr(publisher2,0,publisher2+12);w(publisher2+12,BASE+task+1);h(publisher2+2,0x2103);bl(publisher2+4,create);
    seq(task,[0xb500,0x2794+id,0xbd00]);
    assert.deepEqual([...api.discoverTaskTargets(b)],[BASE+task+1]);
    for(const m of [x=>x.writeUInt32LE(dest+4,create+84),x=>x.writeUInt16LE(0x4700,dispatch),
        x=>x.writeUInt16LE(0x2e0e,create+70)]){
        const bad=Buffer.from(b);m(bad);assert.equal(api.discoverTaskTargets(bad).size,0);
    }
    const ia=0x1900+id*0x82,indexedPool=(ia+64)&~3,pair=0x1a20+id*0x20,
        rows=0x1af0+id*0x18,selector=5+id,baseReg=1+id,indexedCount=3+id;
    seq(ia,[0x0600|(selector<<3)|selector,0x0e00|(selector<<3)|selector,0x1c00|(selector<<3)]);
    bl(ia+6,pair);ldr(ia+10,baseReg,indexedPool);w(indexedPool,BASE+rows);
    seq(ia+12,[0x0080|(selector<<3),0x1800|(baseReg<<6),0x6800,0x2102+id]);bl(ia+20,create);
    seq(ia+24,[0x1c04,0x0624,0x0e24]);ldr(ia+30,1,indexedPool+4);w(indexedPool+4,dest);
    seq(ia+32,[0x00a0,0x1900,0x00c0,0x1840]);h(pair,0x4770);
    const choices=Array.from({length:indexedCount},(_,i)=>BASE+(i%2?second:task)+1);
    choices.forEach((target,i)=>w(rows+i*4,target));
    const pairs=new Map([[pair,indexedCount]]);
    const inspectIndexed=(rom)=>{const writers=new Map();api.discoverTaskTargets(rom,null,writers);
        return api.inspectIndexedTask(rom,ia+16,pairs,writers);};
    assert.deepEqual(inspectIndexed(b),{load:BASE+ia+16,base:BASE+rows,targets:choices,address:0,result:0});
    for(const change of [
        m=>m.writeUInt16LE(0x0000,ia+12),m=>m.writeUInt16LE(0x2102,ia+4),
        m=>m.writeUInt32LE(dest+4,indexedPool+4),m=>m.writeUInt32LE(BASE+task,rows),
        m=>m.writeUInt32LE(BASE+task+1,rows+4*indexedCount),m=>m.writeUInt16LE(0x4700,dispatch),
        m=>m.writeUInt32LE(BASE+ia+1,rows),m=>m.writeUInt16LE(0xffff,task)
    ]){const bad=Buffer.from(b);change(bad);assert.equal(inspectIndexed(bad),null);}
    assert.equal(inspectIndexed(b.subarray(0,rows+4*indexedCount)),null);
    pairs.delete(pair);assert.equal(inspectIndexed(b),null);
    const objectSetter=0xc10+0x50*id,objectTask=objectSetter+0x14,objectRegister=0xd00+0x40*id,
        follow=0xd90+0x20*id;
    seq(objectSetter,[0x6001,0x2100,0x7101,0x4770]);
    seq(objectTask,[0xb510,0x0600,0x0e00,0x2100]);bl(objectTask+8,first);
    seq(objectTask+12,[0x1c04,0x6821,0x1c20]);bl(objectTask+18,dispatch);
    seq(objectTask+22,[0xbc10,0xbc01,0x4700]);
    h(objectRegister,0x1c04);ldr(objectRegister+2,1,objectRegister+20);w(objectRegister+20,BASE+follow+1);
    bl(objectRegister+4,objectSetter);ldr(objectRegister+8,0,objectRegister+24);w(objectRegister+24,BASE+objectTask+1);
    h(objectRegister+10,0x2101);bl(objectRegister+12,create);
    seq(follow,[0xb500,0x2798+id,0xbd00]);
    assert.deepEqual([...api.discoverTaskTargets(b)],[BASE+task+1,BASE+objectTask+1,BASE+follow+1]);
    const change=0xe20+id*0x20,next=0xed0+8*id;
    ldr(change,1,change+16);w(change+16,BASE+next+1);h(change+2,0x1c28);bl(change+4,objectSetter);
    seq(next,[0xb500,0x279c+id,0xbd00]);
    assert.deepEqual([...api.discoverTaskTargets(b)],[BASE+task+1,BASE+objectTask+1,BASE+follow+1,BASE+next+1]);
    const unrelated=Buffer.from(b);unrelated.writeUInt16LE(0x1c08,change+2);
    assert.equal(api.discoverTaskTargets(unrelated).has(BASE+next+1),false);
    const badFollow=Buffer.from(b);badFollow.writeUInt16LE(0x6861,objectTask+14);
    assert.deepEqual([...api.discoverTaskTargets(badFollow)],[BASE+task+1,BASE+objectTask+1]);
    const state=0xf40+0x80*id,start=state+0x100,publish=start+14,leaf=state+0x1b0,store=id?publish+2:state+0x160;
    h(state,0xb510);ldr(state+2,4,state+0xa0);w(state+0xa0,dest);
    seq(state+4,[0x7d60,0x2800,0xd037,0x2803,0xd11a]);
    seq(state+88,[0x7d20,0x0080,0x1900,0x6800,0x6008,0x68a0,0x6048,0x68e0,0x6088,0x6888,0x6920]);
    seq(state+114,[0x7d20,0x2101,0x4048,0x7520,0xbc10,0xbc01,0x4700]);
    ldr(start,0,start+0x40);w(start+0x40,dest);ldr(start+2,1,start+0x44);w(start+0x44,dest+0x182);
    seq(start+4,[0x6001,0x22f0,0x00d2,0x1889,0x6041]);
    ldr(publish,1,start+0x48);w(start+0x48,BASE+leaf+1);
    if(!id)h(publish+2,0xe000|(((store-publish-6)>>1)&2047));
    seq(store,[0x6101,0x1c01,0x9801,0x60c8,0x9800,0x6088,0x4668,0x7a00,0x7548]);
    ldr(leaf,0,leaf+24);w(leaf+24,dest);seq(leaf+2,[0x6882,0x7d01,0x0108,0x1a40,0x01c0]);
    assert.deepEqual([...api.discoverStateSlots(b)],[BASE+leaf+1]);
    for(const mutation of [
        x=>x.writeUInt32LE(dest+4,leaf+24),x=>x.writeUInt16LE(0x6141,store),
        x=>x.writeUInt32LE(dest+0x183,start+0x44)
    ]){const bad=Buffer.from(b);mutation(bad);assert.equal(api.discoverStateSlots(bad).size,0);}
    const locate=0x1240+id*0x40,check=0x1300+id*0x50,checkedTask=0x1400+id*0x28;
    seq(locate,[0xb510,0x1c03,0x2200,0]);ldr(locate+6,4,locate+60);w(locate+60,dest);
    seq(locate+8,[0x0090,0x1880,0x00c0,0x1901,0x7908,0x2801,0xd106,0x6808,0x4298,0xd103]);
    seq(locate+36,[0x1c50,0x0600,0x0e02,0x2a0f,0xd9ec,0x2000,0xbc10,0xbc02,0x4708]);
    ldr(check,4,check+32);w(check+32,BASE+checkedTask+1);h(check+2,0x1c20);bl(check+4,locate);
    seq(check+8,[0x0600,0x0e00,0x2801,0xd003,0x1c20,0x2150]);bl(check+20,create);
    seq(checkedTask,[0xb500,0x27aa+id,0xbd00]);
    assert.equal(api.discoverTaskTargets(b).has(BASE+checkedTask+1),true);
    const wrongArena=Buffer.from(b);wrongArena.writeUInt32LE(dest+0x80,locate+60);
    assert.equal(api.discoverTaskTargets(wrongArena).has(BASE+checkedTask+1),false);
    const replace=0x1450+id*0x30,replacement=0x14b0+id*0x18;
    ldr(replace,1,replace+24);w(replace+24,dest);
    seq(replace+2,id?[0x00a0,0x1900,0x00c0,0x1840]:[0x00a8,0x1940,0x00c0,0x1840,0x2100,0x8101]);
    const assigned=replace+(id?10:14);
    ldr(assigned,1,replace+28);w(replace+28,BASE+replacement+1);h(assigned+2,0x6001);
    seq(replacement,[0xb500,0x27bb+id,0xbd00]);
    assert.equal(api.discoverTaskTargets(b).has(BASE+replacement+1),true);
    const changingStride=Buffer.from(b);changingStride.writeUInt16LE(0x0100,replace+6);
    assert.equal(api.discoverTaskTargets(changingStride).has(BASE+replacement+1),false);
    const preloaded=0x1530+id*0x20,preTarget=0x1580+id*0x20;
    ldr(preloaded,0,preloaded+12);w(preloaded+12,BASE+preTarget+1);bl(preloaded+2,create);
    seq(preTarget,[0xb500,0x27bb+id,0xbd00]);
    assert.equal(api.discoverTaskTargets(b).has(BASE+preTarget+1),true);
    const badArgument=Buffer.from(b);badArgument.writeUInt16LE(b.readUInt16LE(preloaded)|0x100,preloaded);
    assert.equal(api.discoverTaskTargets(badArgument).has(BASE+preTarget+1),false);
    const retained=Buffer.from(b),retainedReg=id?6:4;
    retained.writeUInt16LE((b.readUInt16LE(preloaded)&0xf8ff)|retainedReg<<8,preloaded);
    retained.writeUInt16LE(0x1c00|retainedReg<<3,preloaded+2);
    retained.writeUInt16LE(0x2120+id*0x30,preloaded+4);
    const dt=create-(preloaded+10);
    retained.writeUInt16LE(0xf000|dt>>12&2047,preloaded+6);
    retained.writeUInt16LE(0xf800|dt>>1&2047,preloaded+8);
    assert.ok(api.discoverTaskTargets(retained).has(BASE+preTarget+1));
    for(const mutate of [x=>x.writeUInt16LE(0x1c08|retainedReg<<3,preloaded+2),
        x=>x.writeUInt16LE(0x2000,preloaded+4),x=>x.writeUInt32LE(BASE+preTarget,preloaded+12),
        x=>x.writeUInt32LE(dest+4,create+84)]){
        const bad=Buffer.from(retained);mutate(bad);
        assert.ok(!api.discoverTaskTargets(bad).has(BASE+preTarget+1));
    }
    const make=0x1610+0x40*id,invoke=0x1700+0x40*id,methodTable=0x1800+0x30*id,
        method1=0x1880+0x40*id,method2=method1+0x14,methodThunk=invoke+0x30;
    ldr(make,0,make+16);w(make+16,BASE+methodTable);seq(make+2,[0x9c46,0x60ac,0x60e8]);
    w(methodTable,0);w(methodTable+4,id?16:0);w(methodTable+8,id?8:1);
    w(methodTable+12,BASE+method1+1);w(methodTable+16,BASE+method2+1);
    seq(invoke,[0x9810,0x68c2,0xad0f,0x3520,0x0028,0x0021]);
    bl(invoke+12,methodThunk);h(methodThunk,0x4710);
    const result=0x1950+0x20*id,scale=invoke+0x48;
    const send4=invoke+0x62;
    seq(send4,[0x98f1,0x6905,0x98f0,0xa9ee,0x9100,0x2400,0x0021,0x9a99,0x0033]);
    bl(send4+18,methodThunk+4);h(methodThunk+4,0x4728);
    seq(method1,[0xb500,0x20a1,0xbd00]);seq(method2,[0x2100,0x7001,0,0x6041,0x4770]);
    ldr(method2+4,1,method2+16);w(method2+16,BASE+result);w(result,id);w(result+4,0x4000);
    seq(scale,[0x98f2,0x6801,0x6840,0x221f,0x400a,0x4090]);
    const shapes=api.objectMethods(b);
    assert.equal(shapes.sites.has(BASE+invoke+2),true);
    assert.equal(shapes.sites.get(BASE+send4+2).reg,5);
    const wrongLink=Buffer.from(b);wrongLink.writeUInt16LE(0x4718,methodThunk);
    assert.equal(api.objectMethods(wrongLink).sites.has(BASE+invoke+2),false);
    assert.equal(api.objectMethods(wrongLink).sites.has(BASE+send4+2),true);
    assert.deepEqual(shapes.tables.get(BASE+methodTable),[BASE+method1+1,BASE+method2+1]);
    assert.deepEqual(shapes.results.get(BASE+result),{shift:id,count:0x4000});
    assert.equal(shapes.resultSites.has(BASE+scale+2),true);
    const badScale=Buffer.from(b);badScale.writeUInt32LE(0x4001,result+4);
    assert.equal(api.objectMethods(badScale).results.size,0);
    for(const edit of [
        x=>x.writeUInt32LE(3,methodTable+8),
        x=>x.writeUInt32LE(BASE+method1,methodTable+12),x=>x.writeUInt16LE(0x60e9,make+6)
    ]){const faulty=Buffer.from(b);edit(faulty);assert.equal(api.objectMethods(faulty).sites.size,0);}
    const pub=0x1b00,callback=0x1c80,pool2=0x1cc0,base=pub-96;
    const proof=[0x00bb,0x19d8,0x00c0,0x1844,0x8ce0,0x8a51,0x1840,0x2100,0x8250,0x0400,0x0c00,0x4699];
    if(id){
        ldr(base-2,1,pool2);seq(base,proof);w(pool2,dest);
        ldr(pub-12,0,pool2);seq(pub-10,[0x464a,0x19d1,0x00c9,0x1809]);
    }else{
        seq(pub-40,[0x00ac,0x1960,0x00c0,0x1840]);
        ldr(pub-10,0,pool2);w(pool2,dest);seq(pub-8,[0x1961,0x00c9,0x1809]);
    }
    ldr(pub-2,0,pool2+4);w(pool2+4,BASE+callback+1);h(pub,0x6008);
    seq(callback,[0xb500,0x279a+id,0xbd00]);
    assert.equal(api.discoverTaskTargets(b).has(BASE+callback+1),true);
    for(const tweak of [x=>x.writeUInt32LE(dest+8,pool2),x=>x.writeUInt16LE(0x0100,id?base+4:pub-36),
            x=>x.writeUInt16LE(id?0x4681:0x1981,id?pub-14:pub-8)]){
        const bad=Buffer.from(b);tweak(bad);
        assert.equal(api.discoverTaskTargets(bad).has(BASE+callback+1),false);
    }
    const branch=0x1b48,exit=0x1be0,taken=callback+8;
    ldr(branch-2,1,pool2);seq(branch,[...proof,0x2802,0xd800|((exit-branch-30)/2)]);
    seq(exit,[0x2001,0x4240,0x9100,0x2102,0x2200,0x2310]);bl(exit+12,first);
    ldr(exit+16,0,pool2+8);w(pool2+8,BASE+taken+1);h(exit+18,0x6020);
    seq(taken,[0xb500,0x279e+id,0xbd00]);
    assert.equal(api.discoverTaskTargets(b).has(BASE+taken+1),true);
    const badExit=Buffer.from(b);badExit.writeUInt16LE(0xd000|(b.readUInt16LE(branch+26)&255),branch+26);
    assert.equal(api.discoverTaskTargets(badExit).has(BASE+taken+1),false);
    const tailStore=0x1c36,rowBase=0x1c10,third=callback+16;
    ldr(rowBase,0,pool2);seq(rowBase+2,[0x4641,0x008c,0x4444,0x00e4,0x1824,0x7ca0]);
    bl(rowBase+14,first);seq(rowBase+18,[0x6828,0x8287,0x3014,0x2100,0x2202]);bl(rowBase+28,first);
    seq(tailStore-6,[0x2020,0x81e0]);ldr(tailStore-2,0,pool2+12);h(tailStore,0x6020);
    w(pool2+12,BASE+third+1);seq(third,[0xb500,0x27b2+id,0xbd00]);
    assert.equal(api.discoverTaskTargets(b).has(BASE+third+1),true);
    const obsolete=Buffer.from(b);obsolete.writeUInt16LE(0x2400,rowBase+18);
    assert.equal(api.discoverTaskTargets(obsolete).has(BASE+third+1),false);
    const saved=0x1d00+0x42*id,savedStore=saved+60,savedBase=(saved+80)&~3,
        savedTarget=0x1f20+0x40*id,savedLink=BASE+savedTarget+1;
    seq(saved,[0xb5f0,0x464f,0x4646,0xb4c0,0xb080|2+id,0x0600,0x0e07,0x00b8,0x19c0,0x00c0,0x4680]);
    ldr(saved+22,0,savedBase);w(savedBase,dest+8);
    seq(saved+24,[0x4681,0x2800,0xd009]); // skips the middle on one path
    bl(saved+30,first);
    seq(saved+34,[0x2201,0x1c00,0x2000,0x2000,0x2000,0x2000,0x2000,0x2000,0x2000]);
    seq(savedStore-8,[0x4648,0x3808,0x4440]);
    ldr(savedStore-2,1,savedBase+4);w(savedBase+4,savedLink);h(savedStore,0x6001);
    seq(savedTarget,[0xb500,0x276d,0xbd00]);
    assert.equal(api.discoverTaskTargets(b).has(savedLink),true);
    for(const [at,value] of [[saved+34,0x4688],[saved+34,0x4700],[saved+28,0xd00c],
        [saved+28,0xd000],[savedStore-6,0x3804],[saved+18,0x0080]]){
        const bad=Buffer.from(b);bad.writeUInt16LE(value,at);
        assert.equal(api.discoverTaskTargets(bad).has(savedLink),false,`mutated at ${at.toString(16)}`);
    }
    const otherBase=Buffer.from(b);otherBase.writeUInt32LE(dest+12,savedBase);
    assert.equal(api.discoverTaskTargets(otherBase).has(savedLink),false);
    // Independently placed low-register variant with a different STR base
    // and choice of callback register, not a masked copy of the high form.
    const low=0x1e00+0x42*id,lowPool=(low+64)&~3,lowTarget=savedTarget+0x14,
        lowLink=BASE+lowTarget+1,lowStore=low+34;
    seq(low,[0xb5e0,0x0084,0x1904,0x00e6]);
    ldr(low+8,7,lowPool);w(lowPool,dest+8);
    h(low+10,0x2800);h(low+12,0xd001);
    bl(low+14,first);
    seq(low+18,[0x1c3d,0x3d08,0x19ad,0x2202,0x3101,0x2001,0x2102]);
    ldr(lowStore-2,3,lowPool+4);w(lowPool+4,lowLink);h(lowStore,0x602b);
    seq(lowTarget,[0xb500,0x276f,0xbd00]);
    assert.equal(api.discoverTaskTargets(b).has(lowLink),true);
    // An early exit can jump just beyond the publishing store, but
    // must end in a returning epilogue without re-entering its body.
    const early=Buffer.from(b),tail=lowStore+4;
    early.writeUInt16LE(0xd000|((tail-low-16)/2),low+12);
    [0xb001,0xbc30,0xbc01,0x4700].forEach((op,i)=>early.writeUInt16LE(op,tail+2*i));
    assert.equal(api.discoverTaskTargets(early).has(lowLink),true);
    early.writeUInt16LE(0x4708,tail+6);
    assert.equal(api.discoverTaskTargets(early).has(lowLink),false);
    for(const [at,value] of [[low+18,0x1c35],[low+20,0x3d04],[low+12,0xd003],
        [low+6,0x00a6],[low+34,0x6033]]){
        const bad=Buffer.from(b);bad.writeUInt16LE(value,at);
        assert.equal(api.discoverTaskTargets(bad).has(lowLink),false,`low-register mutation at ${at.toString(16)}`);
    }
    const born=0x2020+id*0x46,bornPool=(born+56)&~3,bornCallback=0x20da+id*12,bornLink=BASE+bornCallback+1;
    h(born,0xb5f0);ldr(born+2,0,bornPool);w(bornPool,BASE+task+1);h(born+4,0x2103);bl(born+6,create);
    seq(born+10,[0x0600,0x0e00,0x4680]);ldr(born+16,1,bornPool+4);w(bornPool+4,dest);
    seq(born+18,[0x0080,0x4440,0x00c0,0x1845,0x2900,0xd001,0x2300,0x2100]);
    ldr(born+34,0,bornPool+8);w(bornPool+8,bornLink);h(born+36,0x6028);
    seq(bornCallback,[0xb500,0x2776,0xbd00]);
    const bornSeeds=new Set();api.discoverTaskTargets(b,bornSeeds);assert.equal(bornSeeds.has(bornLink),true);
    for(const edit of [x=>x.writeUInt16LE(0x0100,born+18),x=>x.writeUInt32LE(dest+4,bornPool+4),
        x=>x.writeUInt16LE(0x4688,born+14),x=>x.writeUInt16LE(0xd00e,born+4),
        x=>x.writeUInt16LE(0x4700,dispatch),x=>x.writeUInt16LE(0x2121,born+10)]){
        const bad=Buffer.from(b),seeds=new Set();edit(bad);api.discoverTaskTargets(bad,seeds);
        assert.equal(seeds.has(bornLink),false);
    }
    const node=0x1a00,methods=0x1a80,rx=0x1a40,nodeThunk=0x1a68,last=0x1ac0;
    ldr(node,1,node+28);w(node+28,BASE+methods);
    h(node+2,0x2201);ldr(node+4,0,node+32);w(node+32,0x03000600);
    seq(node+6,[0x2500,0x6025,0x6060,0x60a2,0x60e1]);
    w(methods,BASE+last+1);w(methods+4,0);w(methods+8,1);
    [method1,method2,last].forEach((t,i)=>w(methods+12+4*i,BASE+t+1));
    seq(last,[0x2012,0x4770]);
    const owner=id?6:4;
    seq(rx,[0x6880|(owner<<3),0x68c1|(owner<<3),0x6949]);
    bl(rx+6,nodeThunk);h(nodeThunk,0x4708);
    const linked=api.objectMethods(b);
    assert.equal(linked.tables.get(BASE+methods)?.length,3);
    assert.equal(linked.sites.get(BASE+rx+4)?.reg,1);
    assert.equal(linked.sites.get(BASE+rx+4)?.baseReg,1);
    assert.equal(linked.sites.get(BASE+rx+4)?.targets.has(BASE+last+1),true);
    for(const change of [x=>x.writeUInt16LE(0x6061,node+10),
        x=>x.writeUInt32LE(0x08000020,methods),x=>x.writeUInt16LE(0x4710,nodeThunk),
        x=>x.writeUInt16LE(0x68c1|((owner+1)<<3),rx+2)]){
        const bad=Buffer.from(b);change(bad);
        assert.equal(api.objectMethods(bad).sites.has(BASE+rx+4),false);
    }
    const stateSelect=0x2120+id*0x36,statePool=(stateSelect+48)&~3,
        stateList=0x2240+id*0x24,stateSet=0x22a0+id*0x10,stateWork=0x22e0+id*0x14;
    seq(stateSelect,[0xb500,0x1c01,0x0609,0x0e09,0,0,0x0088,0x1840,0x00c0,0x1880,
        0x2208+id*6,0x5e81,0x0089,0x18c9,0x6809]);
    ldr(stateSelect+8,3,statePool);w(statePool,BASE+stateList);
    ldr(stateSelect+10,2,statePool+4);w(statePool+4,dest);
    bl(stateSelect+30,dispatch);seq(stateSelect+34,[0xbc01,0x4700]);
    w(stateList,BASE+stateSet+1);w(stateList+4,BASE+stateWork+1);
    seq(stateSet,[0x2100,0x8141,0x4770]);seq(stateWork,[0xb500,0x2700,0xbd00]);
    const proveState=rom=>{const writers=new Map();api.discoverTaskTargets(rom,null,writers);
        return api.inspectTaskStateDispatch(rom,stateSelect+28,writers);};
    assert.deepEqual(proveState(b),{load:BASE+stateSelect+28,base:BASE+stateList,
        targets:[BASE+stateSet+1,BASE+stateWork+1],address:1});
    for(const change of [x=>x.writeUInt32LE(dest+4,statePool+4),x=>x.writeUInt16LE(0x5a81,stateSelect+22),
        x=>x.writeUInt32LE(BASE+stateSelect+1,stateList),x=>x.writeUInt16LE(0xdf05,stateSet+4),
        x=>x.writeUInt32LE(0x1204,stateList+8)]){
        const bad=Buffer.from(b);change(bad);assert.equal(proveState(bad),null);
    }
    const peer=0x2740+id*0x52,peerPool=(peer+84)&~3,byteGetter=peer+110,
        getterPool=(byteGetter+32)&~3,peerLookup=0x2860+id*0x34,nPeer=3+id,peerList=stateList-nPeer*4;
    h(peer,0xb530);bl(peer+2,byteGetter);seq(peer+6,[0x0600,0x0e04,0x1c25]);
    bl(peer+12,first);seq(peer+16,[0x0600,0x0e00,0x2c08,0xd102]);bl(peer+24,first);
    seq(peer+28,[0xe00d,0x2c06,0xd102]);bl(peer+34,first);h(peer+38,0xe00f);
    seq(peer+40,[0x2d09,0xd00b]);ldr(peer+44,1,peerPool);w(peerPool,BASE+peerList);
    seq(peer+46,[0x0080,0x1840,0x6801,0x1c28]);bl(peer+54,dispatch);
    seq(peer+58,[0x0600,0x0e00,0xe004]);bl(peer+68,first);seq(peer+72,[0x2000,0xbc30,0xbc02,0x4708]);
    h(byteGetter,0xb500);ldr(byteGetter+2,0,getterPool);w(getterPool,BASE+stateSelect+1);
    bl(byteGetter+4,peerLookup);seq(byteGetter+8,[0x0600,0x0e00]);
    seq(peerLookup,[0xb500,0x1c03,0x2200]);
    seq(peerLookup+8,[0x7908,0x2801,0xd108,0x6808,0x4298,0xd105,0x0610,0x0e00,0xe007]);
    // Inline pool is skipped by the lookup's conditionals.
    ldr(peerLookup+6,1,peerLookup+28);w(peerLookup+28,dest);
    seq(peerLookup+32,[0x3128,0x3201,0x2a0f,0xddef,0x20ff,0xbc02,0x4708]);
    ldr(byteGetter+12,2,getterPool+4);w(getterPool+4,dest);
    seq(byteGetter+14,[0x0081,0x1809,0x00c9,0x1889,0x7888+64*id,0xbc02,0x4708]);
    const peerTargets=[];
    for(let j=0;j<nPeer;j++){
        const t=0x2900+id*0x40+j*8;seq(t,[0xb510,0x2000+j,0xbd10]);
        peerTargets.push(BASE+t+1);w(peerList+4*j,BASE+t+1);
    }
    const provePeer=rom=>{const writers=new Map();api.discoverTaskTargets(rom,null,writers);
        return api.inspectCompanionTaskDispatch(rom,peer+50,writers);};
    assert.deepEqual(provePeer(b),{load:BASE+peer+50,base:BASE+peerList,targets:peerTargets,address:0});
    for(const change of [x=>x.writeUInt32LE(dest+4,getterPool+4),
        x=>x.writeUInt16LE(0x7980,byteGetter+22),x=>x.writeUInt16LE(0x6800,peer+50),
        x=>x.writeUInt32LE(BASE+peer+1,peerList),x=>x.writeUInt32LE(4,stateList+8),
        x=>x.writeUInt16LE(0xd00a,peer+42),x=>x.writeUInt16LE(0x3130,peerLookup+32),x=>x.writeUInt16LE(0x4700,dispatch)]){
        const bad=Buffer.from(b);change(bad);assert.equal(provePeer(bad),null);
    }
    const threaded=0x2440+id*0x52,threadPool=(threaded+44)&~3,queue=0x2540+id*0x30,
        nextStep=0x2600+id*0xc,doneStep=0x2630+id*0xc;
    seq(threaded,[0xb530,0x1c04,0,0x2110+2*id,0x5e60,0x0080,0x1940,0x6801,0x1c20]);
    ldr(threaded+4,5,threadPool);w(threadPool,BASE+queue);
    bl(threaded+18,dispatch);seq(threaded+22,[0x0600,0x2800,0xd1f4,0xbc30,0xbc01,0x4700]);
    w(queue,BASE+nextStep+1);w(queue+4,BASE+doneStep+1);w(queue+8,0x00240119);
    seq(nextStep,[0xb570,0x2001,0xbd70]);seq(doneStep,[0x2000,0x4770]);
    const proveChain=rom=>api.inspectLoopedStateDispatch(rom,threaded+14);
    assert.deepEqual(proveChain(b),{load:BASE+threaded+14,base:BASE+queue,targets:[BASE+nextStep+1,BASE+doneStep+1],address:0});
    for(const change of [x=>x.writeUInt16LE(0xd1f6,threaded+26),x=>x.writeUInt16LE(0x4710,dispatch),
        x=>x.writeUInt16LE(0x210f,threaded+6),x=>x.writeUInt32LE(BASE+queue+1,queue),
        x=>x.writeUInt16LE(0x2001,doneStep)]){
        const bad=Buffer.from(b);change(bad);assert.equal(proveChain(bad),null);
    }
    const relay=0x2a10+id*0x62,relayPool=(relay+52)&~3,stackSlot=id+1,
        client=0x2b00+id*0x32,clientPool=(client+32)&~3,lastFn=0x2bc0+id*0x14,cbReg=id*3;
    seq(relay,[0xb5f0,0x4647,0xb480,0x4688,0x0600,0x0e07,0x0412,0x0c15,0x041b,0x0c1e]);
    ldr(relay+20,4,relayPool);w(relayPool,dest);
    seq(relay+22,[0x20e8+id,0x0140]);bl(relay+26,first);
    seq(relay+30,[0x6020,0x2800,0xd105,0x9806+stackSlot]);bl(relay+38,swap);h(relay+42,0xe010);
    ldr(client,cbReg,clientPool);w(clientPool,BASE+lastFn+1);
    seq(client+2,[0x9000|cbReg<<8|stackSlot,0x9500,0x2003,0x2300]);bl(client+10,relay);
    seq(lastFn,[0xb530,0x2014,0xbd30]);
    const proveRelay=rom=>api.discoverSetterTargets(rom).has(BASE+lastFn+1);
    assert.equal(proveRelay(b),true);
    for(const m of [x=>x.writeUInt16LE(0x9806,relay+36),x=>x.writeUInt16LE(0xb4c0,relay+4),
        x=>x.writeUInt16LE(0xb081,client+6),x=>x.writeUInt16LE(0x9500|stackSlot,client+4),
        x=>x.writeUInt16LE(0x6061,swap+2)]){
        const bad=Buffer.from(b);m(bad);assert.equal(proveRelay(bad),false);
    }
    const valueSwitch=0x2c00+id*0x54,valueTable=0x2d00+id*0x30,valueVeneer=0x2dd0+id*0x14,
        valueCount=2+id,valuePool=(valueSwitch+32)&~3,valueRoots=[];
    seq(valueSwitch,[0xb500,0x2800|valueCount-1,0xd808,0,0x0080,0x1840,0x6800]);
    ldr(valueSwitch+6,1,valueSwitch+20);w(valueSwitch+20,BASE+valueTable);
    bl(valueSwitch+14,valueVeneer);h(valueVeneer,0x4700);h(valueSwitch+18,0xe002);
    ldr(valueSwitch+24,0,valuePool);w(valuePool,dest);seq(valueSwitch+26,[0xbc02,0x4708]);
    for(let j=0;j<valueCount;j++){
        const t=0x2e00+id*0x40+j*12;valueRoots.push(BASE+t+1);w(valueTable+4*j,BASE+t+1);
        if(j===0){seq(t,[0x4800,0x4770]);w(t+4,dest+0x10);}
        else if(j===1){seq(t,[0x4801,0x6800,0x4770]);w(t+8,dest+0x18);}
        else seq(t,[0xb510,0x2030,0xbd10]);
    }
    const proveValue=rom=>api.inspectBoundedValueDispatch(rom,valueSwitch+12);
    assert.deepEqual(proveValue(b),{load:BASE+valueSwitch+12,base:BASE+valueTable,
        targets:valueRoots,address:0,result:0});
    for(const m of [x=>x.writeUInt16LE(0xd807,valueSwitch+4),x=>x.writeUInt16LE(0x4708,valueVeneer),
        x=>x.writeUInt16LE(0x2800|valueCount,valueSwitch+2),
        x=>x.writeUInt32LE(BASE+valueSwitch+1,valueTable+4),x=>x.writeUInt32LE(0x04000000,valuePool)]){
        const bad=Buffer.from(b);m(bad);assert.equal(proveValue(bad),null);
    }
    const split=0x2f20+id*0x72,splitStore=split+26,other=split+82,
        splitPool=(split+52)&~3,nextTask=0x3130+id*0x20;
    seq(split,[0xb5f0,0x0600,0x0e00,0x0084,0x1824,0x00e4]);
    ldr(split+12,5,splitPool);w(splitPool,dest);
    seq(split+14,[0x1964,0x2900,0xd000|((other-split-22)/2),0x2201,0x2302]);
    ldr(split+24,0,splitPool+4);w(splitPool+4,BASE+nextTask+1);
    seq(splitStore,[0x6020,0xbcf0,0xbc01,0x4700]);
    bl(other,first);seq(other+4,[0x2000,0xbcf0,0xbc01,0x4700]);seq(nextTask,[0xb510,0x2004,0xbd10]);
    const proveSplit=rom=>api.discoverTaskTargets(rom).has(BASE+nextTask+1);
    assert.equal(proveSplit(b),true);
    for(const m of [x=>x.writeUInt16LE(0xe000|(((splitStore-other-8)>>1)&2047),other+4),
        x=>x.writeUInt16LE(0x4700,other+4),x=>x.writeUInt16LE(0x00a4,split+10)]){
        const bad=Buffer.from(b);m(bad);assert.equal(proveSplit(bad),false);
    }
    const selected=0x3300+id*0x42,sreg=4+id,spool=(selected+40)&~3,
        scene=[0x3520+id*0x34,0x3540+id*0x34],cbWriter=selected+70;
    seq(selected,[0xb500|1<<sreg,0x2a00,0xd001,0,0xe002,0,0,0,0x1c00|sreg<<3,0x210a]);
    ldr(selected+6,sreg,spool);w(spool,BASE+scene[0]+1);
    ldr(selected+10,sreg,spool+4);w(spool+4,BASE+scene[1]+1);
    bl(selected+12,cbWriter);h(cbWriter,0x4770);bl(selected+20,create);
    seq(selected+24,[0xbc00|1<<sreg,0xbc01,0x4700]);
    for(const q of scene)seq(q,[0xb500,0x2001,0xbd00]);
    const roots=x=>api.discoverTaskTargets(x);
    for(const q of scene)assert.ok(roots(b).has(BASE+q+1));
    for(const edit of [x=>x.writeUInt16LE(0x2000|sreg<<8,selected+10),
        x=>x.writeUInt32LE(BASE+scene[1],spool+4),x=>x.writeUInt16LE(0x1c08,selected+16)]){
        const bad=Buffer.from(b);edit(bad);
        for(const q of scene)assert.equal(roots(bad).has(BASE+q+1),false);
    }
    const lookupRelay=0x35c0+id*0x4c,lookupRoot=0x36a0+id*0x18,lookupRef=(lookupRelay+44)&~3,
        relayReg=5+id,cmpAt=lookupRelay+10+2*id;
    ldr(lookupRelay,relayReg,lookupRef);w(lookupRef,BASE+lookupRoot+1);
    seq(lookupRelay+2,[0x1c00|relayReg<<3]);bl(lookupRelay+4,locate);h(lookupRelay+8,0x0600);
    if(id)h(lookupRelay+10,0x0e04);
    seq(cmpAt,[id?0x2c00:0x2800,0xd104,0x1c00|relayReg<<3,0x2150]);bl(cmpAt+8,create);
    seq(lookupRoot,[0xb500,0x2000,0xbd00]);
    assert.ok(roots(b).has(BASE+lookupRoot+1));
    for(const edit of [x=>x.writeUInt16LE(0xd102,cmpAt+2),x=>x.writeUInt16LE(0x1c20,cmpAt+4),
        x=>x.writeUInt16LE(0x1c10,lookupRelay+2),x=>x.writeUInt32LE(BASE+lookupRoot,lookupRef)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(roots(bad).has(BASE+lookupRoot+1),false);
    }
    if(dir){
        fs.writeFileSync(`${dir}/callbacks-${id}.gba`,b);
        fs.writeFileSync(`${dir}/callbacks-${id}.expect`,[BASE+table,dest,...targets,BASE+target+1,0x78+id,BASE+second+1,0x81+id,
            BASE+task+1,0x94+id,BASE+methodTable,BASE+method1+1,BASE+method2+1,BASE+result,id,0x4000].join(" ")+"\n");
    }
}
console.log("PASS two relocated callback catalogs and rejecting mutations");

for(const [id,n] of [[0,5],[1,11]]){
    const b=Buffer.alloc(0x2300),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const seq=(p,ops)=>ops.forEach((v,i)=>h(p+2*i,v));
    const bl=(p,t)=>{const off=t-p-4;seq(p,[0xf000|off>>12&2047,0xf800|off>>1&2047]);};
    const lit=(p,r,q,v)=>{h(p,0x4800|r<<8|(q-((p+4)&~3))/4);w(q,v);};
    const ctor=0x212+id*0x20,write=0x350+id*0x20,reset=0x4b0+id*0x12,property=0x5f0+id*0x14,
        base=0x840+id*0x4c,bool=base+4*n,values=bool+n,helper=0x740,root=0xa40+id*0x60;
    seq(ctor,[0xb510,0x0400,0x0c00,0x0409,0,0x0b89,0x1909,0x6809,0,0,0xbc10,0xbc01,0x4700]);
    const cp=(ctor+35)&~3,rp=(reset+55)&~3,pp=(property+45)&~3;
    lit(ctor+8,4,cp,BASE+base);bl(ctor+16,write);
    seq(write,[0xb5f0,0x1c0e,0x1c14,0x1c1f,0x0600,0x0e00]);
    bl(write+12,helper);
    seq(write+16,[0x1c05,0x8828,0x8020,0x8868,0x8060,0x6928,0x6060,0x69a8,0x60a0,0x69e8,0x60e0,0x6a28,0x6120]);
    bl(write+42,helper);seq(write+46,[0x0600,0x0e00,0x2801,0xd00a]);bl(write+54,helper);
    seq(write+58,[0x0600,0x0e00,0x2801,0xd104,0,0x6160,0xe002,0x24e5,0x0811,0x6166,0x6968,0x6038,0xbcf0,0xbc01,0x4700]);
    lit(write+66,0,(write+92)&~3,BASE+root+1);h(helper,0x4770);
    seq(reset+2,[0x4660,0x7902,0x0110,0x1880,0x0080,0x1c22,0x321c,0x1880,0,0x0089,0x1889,0x6809,
        0x6001,0x4660,0x7901,0x0108,0x1840,0x0080,0x1900,0x8603,0xbc10,0xbc01,0x4700]);
    lit(reset,4,rp,0x02000400);lit(reset+18,2,rp+4,BASE+base);
    seq(property+2,[0x7a68,0x1840,0x7801,0x1c20,0x3020]);
    h(property+22,0x1c20);bl(property+24,helper);
    seq(property+30,[0x79a0,0x1840,0x7800,0x2800,0xd019]);
    lit(property,1,pp,BASE+values);lit(property+28,1,pp+4,BASE+bool);
    const targets=Array.from({length:n},(_,i)=>i===1?0:BASE+root+8*(i%3)+1);
    targets.forEach((t,i)=>{w(base+4*i,t);b[bool+i]=i&1;b[values+i]=i%4+1;});
    for(let i=0;i<3;i++)seq(root+8*i,[0xb510,0x2000|i,0xbd10]);
    const other=0x6a2+id*0x26,otherPool=(other+14)&~3;
    lit(other,3,otherPool,BASE+values);
    seq(other+2,[0x7982,0x18d2,0x7812,0x4770]);
    const {sites,columns,propertyReads}=api.publishedActorCatalog(b);
    assert.deepEqual([...columns],[[BASE+bool,[...b.subarray(bool,values)]],[BASE+values,[...b.subarray(values,values+n)]]]);
    assert.deepEqual([...propertyReads],[
        [BASE+property+6,{base:BASE+values,address:0,dest:1}],
        [BASE+property+34,{base:BASE+bool,address:0,dest:0}],
        [BASE+other+6,{base:BASE+values,address:2,dest:2}]
    ]);
    const badRead=Buffer.from(b);badRead.writeUInt16LE(0x6812,other+6);
    assert.equal(api.publishedActorCatalog(badRead).propertyReads.size,2);
    assert.deepEqual([...sites], [ctor+14,reset+24].map(p=>[BASE+p,{load:BASE+p,base:BASE+base,targets,address:1}]));
    for(const mutate of [
        x=>x.writeUInt16LE(0x6161,write+76),x=>x.writeUInt16LE(0x6041,reset+26),
        x=>x.writeUInt32LE(BASE+base+4,rp+4),x=>x.writeUInt32LE(BASE+values+1,pp),
        x=>x.writeUInt32LE(BASE+root,base+4),x=>x.writeUInt32LE(0,base+4*(n-1)),
        x=>{x[bool+2]=2;},x=>{x[values+2]=16;}
    ]){
        const bad=Buffer.from(b);mutate(bad);assert.equal(api.publishedActorCatalog(bad).sites.size,0);
    }
}
console.log("PASS independently bounded actor callback banks with sparse rows");
for(const [f,bank,n] of [[0x252,0x640,4],[0x330,0x718,8]]){
    const b=Buffer.alloc(0x910),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v));
    const pool=(f+78)&~3,state=0x02006000,arena=0x02008000,thunk=f+140,root=f+180;
    const lit=(p,r,q,k)=>{h(p,0x4800|r<<8|(q-((p+4)&~3))/4);w(q,k);};
    seq(f,[0xb530,0,0x7844,0x2c00,0xd01a,0x2500,0x2001,0x4020,0x2800,0xd00c,
        0,0x00aa,0x1812,0,0x7941,0x00c8,0x1840,0x0080,0,0x1840,0x6811,0,0,
        0x1c68,0x0600,0x0e05,0x0864,0x2d00|(n-1),0xd9e8,0,0x2000,0x7048,0xbc30,0xbc01,0x4700]);
    lit(f+2,0,pool,state);lit(f+26,0,pool,state);lit(f+58,1,pool,state);
    lit(f+20,0,pool+4,BASE+bank);lit(f+36,1,pool+8,arena);
    const rel=thunk-f-46;seq(f+42,[0xf000|(rel>>12&2047),0xf800|(rel>>1&2047)]);
    h(thunk,0x4708);
    seq(root,[0xb500,0xbc01,0x4700]);seq(root+8,[0x4800,0x4770]);
    const targets=Array.from({length:n},(_,i)=>BASE+root+8*(i%2)+1);
    targets.forEach((x,i)=>w(bank+4*i,x));
    const inspect=rom=>api.inspectActorEventDispatch(rom,f+40);
    assert.deepEqual(inspect(b),{load:BASE+f+40,base:BASE+bank,targets,address:2});
    for(const edit of [x=>x.writeUInt16LE(0x4710,thunk),x=>x.writeUInt16LE(0xd9e9,f+56),
        x=>x.writeUInt16LE(0x2d08,f+54),x=>x.writeUInt32LE(targets[1]-1,bank+4),
        x=>x.writeUInt32LE(0x04000000,pool)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(inspect(bad),null);
    }
}
console.log("PASS full masked-event callback catalogs with verified dispatch");
for(const [f,bank,n,idx,table,addr,dest] of [
    [0x256,0x670,5,1,0,1,0],[0x33c,0x780,9,3,5,4,2]
]){
    const b=Buffer.alloc(0x920),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v)),pool=(f+36)&~3,veneer=f+60,root=f+112;
    seq(f,[0xb500,0x0600,0x0e00|idx,0x2800|idx<<8|n-1,0xd805,
        0x4800|table<<8|(pool-((f+14)&~3))/4,0x0080|idx<<3|idx,0x1800|idx<<3|table<<6|addr,
        0x6800|addr<<3|dest,0,0,0xbc01,0x4700]);
    const rel=veneer-f-22;
    seq(f+18,[0xf000|(rel>>12&2047),0xf800|(rel>>1&2047)]);h(veneer,0x4700|dest<<3);
    w(pool,BASE+bank);
    const targets=Array.from({length:n},(_,i)=>BASE+root+8*i+1);
    for(const [i,x] of targets.entries()){w(bank+4*i,x);seq(root+8*i,[0xb500,0x2000|i,0xbd00]);}
    const inspect=rom=>api.inspectGuardedCall(rom,f+16);
    assert.deepEqual(inspect(b),{load:BASE+f+16,base:BASE+bank,targets,address:addr,result:dest});
    for(const edit of [x=>x.writeUInt16LE(0xd905,f+8),x=>x.writeUInt16LE(0x4700|8*((dest+1)%8),veneer),
        x=>x.writeUInt16LE(0x0080|idx<<3|((idx+1)%8),f+12),x=>x.writeUInt32LE(targets[n-1]-1,bank+4*(n-1))]){
        const bad=Buffer.from(b);edit(bad);assert.equal(inspect(bad),null);
    }
}
console.log("PASS guarded direct Thumb calls with different address and result registers");
for(const [id,read,publish] of [[0,0x240,0x360],[1,0x2a2,0x40c]]){
    const b=Buffer.alloc(0xa00),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v));
    const rp=(read+38)&~3,pp=(publish+20)&~3,veneer=read+80,fn=publish+116,slot=0x03004400+id*36,off=id*12;
    const lit=(p,r,q,k)=>{h(p,0x4800|r<<8|(q-((p+4)&~3))/4);w(q,k);};
    lit(read,0,rp,slot);
    seq(read+2,[0x6800|(off/4<<6),0x2800,0xd003+id]);
    const rel=veneer-read-12;seq(read+8,[0xf000|(rel>>12&2047),0xf800|(rel>>1&2047)]);
    h(veneer,0x4700);seq(fn,[0xb510,0x2001,0xbd10]);
    lit(publish+2*id,1,pp,slot);
    lit(publish+2*(1-id),0,pp+4,BASE+fn+1);
    seq(publish+4,[0x6008|(off/4<<6),0x4770]);
    const roots=rom=>api.discoverSetterTargets(rom);
    assert.deepEqual([...roots(b)],[BASE+fn+1]);
    for(const edit of [x=>x.writeUInt16LE(0xd103,read+6),x=>x.writeUInt16LE(0x4708,veneer),
        x=>x.writeUInt16LE(0x6009,publish+4),x=>x.writeUInt32LE(slot+4,pp),x=>x.writeUInt32LE(BASE+fn,pp+4)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(roots(bad).size,0);
    }
}
console.log("PASS direct callback publications and guarded scheduler reads at relocated slots");
for(const [id,start,next,base,rows] of [[0,0x310,0x470,0xa00,3],[1,0x376,0x4b2,0xab0,5]]){
    const b=Buffer.alloc(0xd00),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v));
    const call=(p,q)=>{const x=q-p-4;seq(p,[0xf000|x>>12&2047,0xf800|x>>1&2047]);};
    const lit=(p,r,q,k)=>{h(p,0x4800|r<<8|(q-((p+4)&~3))/4);w(q,k);};
    const a=(start+84)&~3,n=(next+104)&~3,thunk=0x650,swi=0x660,p=0x6e0+id*0x50,pool=(p+40)&~3,
        state=0x02003200+id*128,nextData=base+rows*16,palette=0x02003a00+id*64;
    seq(start,[0xb510,0x0600,0x0e04,0,0x21d9,0x00c9,0x1850,0x7800,0x2800,0xd011,0,0x23da,0x00db,
        0x18d0,0x7800,0x0100,0x3108,0x1840,0x6800]);
    lit(start+6,2,a,state);lit(start+20,1,a+4,BASE+base);call(start+38,thunk);
    seq(start+44,[0x00a0,0x1900,0x00c0,0x1840,0,0x6001,0xbc10,0xbc01,0x4700]);
    lit(start+52,1,a+8,BASE+next+1);
    seq(next,[0xb5f0,0x4647,0xb480,0,0x20da,0x00c0,0x182e]);lit(next+6,5,n,state);
    seq(next+16,[0x186f,0x7830,0x783a,0x4290,0xd02c]);lit(next+26,0,n+4,BASE+base);
    seq(next+28,[0x4680,0x7830,0x0100,0x4641,0x310c,0x1840,0x6800]);call(next+42,thunk);
    seq(next+46,[0x0600,0x0e04,0x2c00,0xd126,0x7838,0x0100,0x4440,0x6800]);call(next+62,thunk);
    h(thunk,0x4700);seq(swi,[0xdf0b,0x4770]);
    lit(p,0,pool,BASE+nextData);lit(p+2,5,pool+4,palette);seq(p+4,[0x1c29,0x2210]);call(p+8,swi);
    seq(p+12,[0x1964,0x2000,0x7020]);lit(p+18,0,pool+8,palette+32);
    seq(p+20,[0x6005,0xbc30,0xbc01,0x4700]);
    const roots=Array.from({length:rows*4},(_,i)=>BASE+0x820+8*(i%5)+1);
    roots.forEach((v,i)=>w(base+4*i,v));
    for(let i=0;i<5;i++)seq(0x820+8*i,[0xb500,0x2000|i,0xbd00]);
    for(let i=0;i<16;i++)h(nextData+2*i,i*47+13);
    assert.deepEqual(api.effectCallbacks(b).banks.get(BASE+base),roots);
    assert.equal(api.effectCallbacks(b).sites.size,3);
    for(const edit of [x=>x.writeUInt16LE(0x4708,thunk),x=>x.writeUInt32LE(state+4,n),
        x=>x.writeUInt32LE(BASE+nextData+4,pool),x=>x.writeUInt32LE(roots[1]-1,base+4),
        x=>x.writeUInt16LE(0x0080,next+32)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(api.effectCallbacks(bad).banks.size,0);
    }
}
console.log("PASS all handlers of independently bounded transition catalogs");
for(const [id,f,start,base,rows] of [[0,0x284,0x3a0,0x840,4],[1,0x2da,0x436,0x920,8]]){
    const b=Buffer.alloc(0xb00),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v));
    const call=(p,t)=>{const x=t-p-4;seq(p,[0xf000|(x>>12&2047),0xf800|(x>>1&2047)]);};
    const lit=(p,r,q,k)=>{h(p,0x4800|r<<8|(q-((p+4)&~3))/4);w(q,k);};
    const lookup=0x5a0+id*28,lp=(lookup+28)&~3,fp=(f+40)&~3,sp=(start+76)&~3,
        veneer=0x730,arena=0x03004200+id*0x500;
    seq(f,[0xb500,0x0600,0x0e00,0,0x0081,0x1809,0x00c9,0x1889,0x2208,0x5e89,0,0x0089,0x1889,0x6809]);
    lit(f+6,2,fp,arena);lit(f+20,2,fp+4,BASE+base);call(f+28,veneer);seq(f+32,[0xbc01,0x4700]);h(veneer,0x4708);
    seq(start,[0xb510,0x0600,0x0e04]);lit(start+6,0,sp,BASE+f+1);call(start+8,lookup);
    seq(start+12,[0x0600,0x0e01,0x29ff,0xd016,0x0088,0x1840,0x00c0]);lit(start+26,1,sp+4,arena+8);
    seq(start+28,[0x1841,0x2200,0x1c08,0x301e,0x8002,0x3802,0x4288,0xdafb,0x2c00|rows-1,0xd907,
        0x2000,0x8008,0xe005]);seq(start+64,[0x800c,0xbc10,0xbc01,0x4700]);
    seq(lookup,[0xb500,0x1c03,0x2200,0,0x7908,0x2801,0xd108,0x6808,0x4298,0xd105,0x0610,0x0e00,0xe007]);
    lit(lookup+6,1,lp,arena);seq(lookup+32,[0x3128,0x3201,0x2a0f,0xddef,0x20ff,0xbc02,0x4708]);
    const root=0x790+id*16;seq(root,[0x4770,0x46c0]);seq(root+4,[0xb500,0x2001,0xbd00]);
    const targets=Array.from({length:rows},(_,i)=>BASE+root+4*(i%2)+1);
    targets.forEach((v,i)=>w(base+4*i,v));
    const proof=rom=>api.boundedAllocatedStates(rom,new Map([[0x180,arena]]));
    assert.deepEqual(proof(b).get(BASE+f+26),{load:BASE+f+26,base:BASE+base,targets,address:1});
    for(const edit of [x=>x.writeUInt16LE(0x4700,veneer),x=>x.writeUInt16LE(0xd908,start+46),
        x=>x.writeUInt32LE(arena+12,sp+4),x=>x.writeUInt16LE(0x3124,lookup+32),
        x=>x.writeUInt32LE(targets[1]-1,base+4)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(proof(bad).size,0);
    }
}
console.log("PASS allocation-state bounds from independent same-arena writers");
for(const [f,p,leaf] of [[0x2e0,0x433,0x642],[0x350,0x4d1,0x6ae]]){
    const b=Buffer.alloc(0x900),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v));
    const call=(p,q)=>{const x=q-p-4;seq(p,[0xf000|x>>12&2047,0xf800|x>>1&2047]);};
    const caller=p&~1,thunk=f+90,side=f+112,pool=(caller+16)&~3;
    seq(f,[0xb570,0x1c04,0x1c0d,0x1c16]);call(f+8,side);seq(f+12,[0x1c20,0x1c29]);call(f+16,side);
    h(f+20,0x1c20);call(f+22,side);seq(f+26,[0x0600,0x2800,0xd004,0x1c20,0x1c29]);
    call(f+36,side);seq(f+40,[0xe00a,0x7860,0x07c0,0x2800,0xd106,0x1c20,0x1c29]);
    call(f+54,thunk);seq(f+58,[0x0600,0x2800,0xd1f8,0x1c20,0x1c29]);h(thunk,0x4730);h(side,0x4770);
    h(caller-2,0x4a00|(pool-((caller+2)&~3))/4);w(pool,BASE+leaf+1);call(caller,f);seq(leaf,[0x2000,0x4770]);
    assert.deepEqual([...api.forwardedActorTargets(b)],[BASE+leaf+1]);
    for(const edit of [x=>x.writeUInt16LE(0x4710,thunk),x=>x.writeUInt16LE(0x1c1e,f+6),
        x=>x.writeUInt16LE(0x4b03,caller-2),x=>x.writeUInt16LE(0x4708,leaf+2)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(api.forwardedActorTargets(bad).size,0);
    }
}
console.log("PASS forwarded actor callback roots, including scalar-and-return leaves");
for(const [f,bank,m] of [[0x29c,0x610,0x38],[0x364,0x6e0,0x78]]){
    const b=Buffer.alloc(0x920),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v)),pool=(f+44)&~3,thunk=f+88;
    const regs=[3,4,5,6,7].filter(r=>m&1<<r),n=regs.length,saved=m&0xf0;
    seq(f,[0xb500|saved,0xb080|n,0x466a,0x4900|(pool-((f+10)&~3))/4,0xc900|m,0xc200|m,0x2230,
        0x5e81,0x0089,0x4469,0x6809,0,0,0xb000|n,0xbc00|saved,0xbc01,0x4700]);
    const rel=thunk-f-26;seq(f+22,[0xf000|(rel>>12&2047),0xf800|(rel>>1&2047)]);h(thunk,0x4708);
    w(pool,BASE+bank);
    const expected=regs.map((reg,i)=>{
        const p=0x770+10*i,t=BASE+p+1;seq(p,[0xb500,0x2000+i,0xbd00]);w(bank+4*i,t);return {reg,t};
    });
    const model=rom=>api.stackCallbackCopies(rom);
    assert.deepEqual(model(b).sites.get(BASE+f+8),{source:BASE+bank,rows:expected});
    for(const edit of [x=>x.writeUInt16LE(0xc000|m,f+10),x=>x.writeUInt16LE(0x4700,thunk),
        x=>x.writeUInt16LE(0xb080|n-1,f+2),x=>x.writeUInt32LE(expected[0].t-1,bank)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(model(bad).sites.size,0);
    }
}
console.log("PASS exact stack callback vectors for two register-list widths");
for(const [id,f,writer,target] of [[0,0x270,0x3a0,0x600],[1,0x2a6,0x412,0x64c]]){
    const b=Buffer.alloc(0x900),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v));
    const call=(p,d)=>{const x=d-p-4;seq(p,[0xf000|x>>12&2047,0xf800|x>>1&2047]);};
    const lit=(p,r,q,k)=>{h(p,0x4800|r<<8|(q-((p+4)&~3))/4);w(q,k);};
    const pool=(f+36)&~3,p2=(writer+44)&~3,thunk=f+82,side=writer+82,
        slot=0x03006700+id*32,viewer=6+id,cb=1+id,owner=4+id,off=id*12;
    lit(f,viewer,pool,slot);
    seq(f+2,[0x6800|off/4<<6|viewer<<3|cb,0x2800|cb<<8,0xd003,0x1c00|viewer<<3]);
    call(f+10,thunk);h(thunk,0x4700|cb<<3);h(f+14,0x4770);
    h(writer,0xb500|1<<owner);lit(writer+2,owner,p2,slot);call(writer+4,side);h(side,0x4770);
    seq(writer+8,[0x2800,0xd001,0x2301,0x46c0]);lit(writer+16,0,p2+4,BASE+target+1);
    seq(writer+18,[0x6000|off/4<<6|owner<<3,0xbc00|1<<owner,0xbc01,0x4700]);
    seq(target,[0xb500,0x2000,0xbd00]);
    const proof=x=>api.discoverSetterTargets(x);
    assert.deepEqual([...proof(b)],[BASE+target+1]);
    for(const edit of [x=>x.writeUInt16LE(0x4700,thunk),x=>x.writeUInt16LE(0x2000|owner<<8,writer+12),
        x=>x.writeUInt32LE(slot+4,p2),x=>x.writeUInt16LE(0x4600,f+8)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(proof(bad).size,0);
    }
}
console.log("PASS callback receivers and producers in different callee-saved registers");
for(const [f,consumer,h1,h2,veneer,record,table,count,shift,slot] of [
    [0x1e0,0x390,0x4c0,0x50a,0x558,0x02002a00,0x02002004,48,2,16],
    [0x254,0x3da,0x550,0x590,0x5d6,0x03006820,0x03004200,80,1,20]
]){
    const b=Buffer.alloc(0x800),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v,p);
    const seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v));
    const lit=(p,r,q,v)=>{h(p,0x4800|r<<8|(q-((p+4)&~3))/4);w(q,v);};
    const call=(p,t)=>{const d=t-p-4;seq(p,[0xf000|d>>12&2047,0xf800|d>>1&2047]);};
    const a=f+16,j=a+16,c=a-2,other=a+36,merge=other+16,pool=(f+128)&~3;
    seq(f,[0xb500,0xb083,0x9000,0x9101,0x9202]);lit(c-4,0,pool,0x41200001);
    h(c-2,0x4281);h(c,0xd100|((other-c-4)/2));h(j,0xe000|((merge-j-4)/2));
    for(const [i,s,t] of [[0,a,h1],[1,other,h2]]){
        const q=pool+4+12*i;lit(s,0,q,record);lit(s+2,1,q+4,table+2+2*i);
        seq(s+4,[0x6001,0x2200|count,0x0012|shift<<6,0x1889,0x6041]);
        lit(s+14,1,q+8,BASE+t+1);
        const tq=(t+26)&~3;lit(t,0,tq,record);
        seq(t+2,[0x6882,0x7d01,0x0108,0x1a40,0x01c0]);
        lit(t+12,1,tq+4,table);seq(t+14,[0x1840,...(i?[0x6800,0x6010]:[0x8800,0x8010]),0x4770]);
    }
    seq(merge,[0x6001|slot<<4,0x1c01,0x9801,0x60c8,0x9800,0x6088,0x4668,0x7a00,
        0x7548,0x4668,0x7a40,0x7588,0x75c8,0xb003,0xbc01,0x4700]);
    const r=consumer+2,p=r+106,rp=(p+24)&~3;
    h(consumer,0xb510);lit(r,4,rp,record);seq(r+2,[0x7d60,0x2800,0xd037,0x2803,0xd11a]);
    h(p-38,0x894a);seq(p-20,[0x7d20,0x0080,0x1900,0x6800,0x6008,0x68a0,0x6048,0x68e0,0x6088,0x6888]);
    h(p,0x6820|slot<<4);call(p+2,veneer);seq(p+6,[0x7d20,0x2101,0x4048,0x7520,0xbc10,0xbc01,0x4700]);h(veneer,0x4700);
    const targets=x=>[...api.discoverSetterTargets(x)].sort((a,b)=>a-b);
    assert.deepEqual(targets(b),[BASE+h1+1,BASE+h2+1]);
    for(const m of [x=>x.writeUInt16LE(0xd000|((other-c-4)/2),c),
        x=>x.writeUInt16LE(0x6001|(slot+4)<<4,merge),x=>x.writeUInt16LE(0x4708,veneer),
        x=>x.writeUInt16LE(0x8000,h1+18),x=>x.writeUInt32LE(record+4,(h2+26)&~3),
        x=>x.writeUInt32LE(table+4,((h2+26)&~3)+4)]){
        const bad=Buffer.from(b);m(bad);assert.deepEqual(targets(bad),[]);
    }
}
console.log("PASS joined RAM record callbacks with independent call sinks, reader widths, and matching relocated receivers");
for(const [f,bank,handlers,thunk,n] of [[0x1a4,0x690,0x4a0,0x580,3],[0x2a0,0x7d4,0x530,0x5ec,6]]){
    const b=Buffer.alloc(0xa00),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v,p);
    const seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v));
    const call=(p,q)=>{const d=q-p-4;seq(p,[0xf000|d>>12&2047,0xf800|d>>1&2047]);};
    const p=f+42,inc=p+62,pool=p+58;
    seq(f,[0xb5f0,0x464f,0x4646,0xb4c0,0xb081,0x1c05,0x7fa8,0x4680,0x2100,0x4668,0x8001,0x2601,
        0x4900|((pool-((f+28)&~3))/4),0x4689,0x466c,0x466f,0x3702,0x2100,0x5e60,0x0080,0x4448,0x6801,0x4640]);
    call(p+4,thunk);h(thunk,0x4708);
    seq(p+8,[0x0600,0x2800,0xd017,0x7e28,0x0900,0x4286,0xd113,0x8a28,0x8020,0x8a68,0x8038,0x1c30,0x4669,0x1c3a]);
    call(p+36,thunk+4);seq(p+40,[0x7ee8,0x2100,0x5e62,0x2100,0x5e7b,0x1c31]);
    call(p+52,thunk+4);h(p+56,0xe00e);w(pool,BASE+bank);
    seq(inc,[0x8821,0x3101,0x8021,0x1c70,0x0600,0x0e06,0x0409,0x1409,0x2900|n-1,0xddd2,0x7ee8]);
    call(inc+22,thunk+4);h(thunk+4,0x4770);
    seq(inc+26,[0xb001,0xbc18,0x4698,0x46a1,0xbcf0,0xbc01,0x4700]);
    const targets=[];
    for(let i=0;i<=n;i++){
        const t=handlers+22*i;w(bank+4*i,BASE+t+1);
        seq(t,[0xb500,0x0600,0x0e00,0x2800|(25+i*2),0xd001,0x2000,0xe000,0x2001,0xbc02,0x4708]);
        if(i<n)targets.push(BASE+t+1);
    }
    const inspect=x=>api.inspectStackPredicateLoop(x,p);
    assert.deepEqual(inspect(b),{load:BASE+p,base:BASE+bank,address:0,targets});
    for(const m of [x=>x.writeUInt16LE(0x3102,inc+2),x=>x.writeUInt16LE(0xdcd2,inc+18),
        x=>x.writeUInt16LE(0x4700,thunk),x=>x.writeUInt16LE(0x2819,handlers+28),
        x=>x.writeUInt32LE(BASE+bank+1,bank),x=>x.writeUInt16LE(0x46c0,p+56)]){
        const bad=Buffer.from(b);m(bad);assert.equal(inspect(bad),null);
    }
    if(n>=4){
        const a=f+0x130,s=a+34,twin=bank+0x50,lit=(p,r,q,v)=>{
            h(p,0x4800|r<<8|(q-((p+4)&~3))/4);w(q,v);
        };
        const ap=(a+96)&~3;
        seq(a,[0xb570,0xb081,0x0600,0x0e05,0x1c2e]);
        lit(a+10,2,ap,0x02001300);lit(a+12,0,ap+4,0x03001340);
        seq(a+14,[0x7941,0x00c8,0x1840,0x0080,0x1880,0x7f84]);
        lit(s-8,1,ap+8,BASE+twin);seq(s-6,[0x1e68,0x0080,0x1840,0x6801,0x1c20]);call(s+4,thunk);
        seq(s+8,[0x0600,0x2800,0xd13a,0x2d03,0xd10b,0x1c20]);call(s+20,thunk+4);
        seq(s+24,[0x0600,0x2800,0xd132,0x1c20]);call(s+32,thunk+4);
        seq(s+36,[0x0600,0x2800,0xd12c,0x2d04,0xd10b]);
        targets.forEach((v,i)=>w(twin+4*i,v));
        const plan=x=>api.movementClassifiers(x);
        assert.deepEqual(plan(b).banks.get(BASE+twin),targets);
        assert.deepEqual(plan(b).sites.get(BASE+s),{base:BASE+twin,reg:1,address:0});
        for(const mutate of [x=>x.writeUInt32LE(targets[0],twin+4),x=>x.writeUInt16LE(0x46c0,inc+18),
            x=>x.writeUInt16LE(0x0e01,s+26)]){
            const bad=Buffer.from(b);mutate(bad);assert.equal(plan(bad).banks.has(BASE+twin),false);
        }
    }
}
console.log("PASS stack-counter predicate banks across lengths; adjacent live pointers are not included");
for(const [f,alias,bank,code,veneer,n] of [[0x1a0,0x318,0x6a0,0x420,0x3d0,3],[0x23c,0x368,0x7c0,0x4a4,0x420,7]]){
    const b=Buffer.alloc(0xb00),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v,p);
    const seq=(p,v)=>v.forEach((op,i)=>h(p+2*i,op));
    const lit=(p,r,q,v)=>{h(p,0x4800|r<<8|(q-((p+4)&~3))/4);w(q,v);};
    const bl=(p,t)=>{const d=t-p-4;seq(p,[0xf000|d>>12&2047,0xf800|d>>1&2047]);};
    const area=0x02001004+n*16,objects=0x03002a50+n*32,p=f+34,q=alias+8;
    seq(f,[0xb5f0,0xb081]);lit(f+4,3,f+84,area);
    seq(f+6,[0x7819,0x2020,0x4008,0x2800,0xd12f]);lit(f+16,2,f+88,objects);
    seq(f+18,[0x7959,0x00c8,0x1840,0x0080,0x1880,0x7f87,0x2600]);
    lit(p-2,0,f+92,BASE+bank);
    seq(p,[0x6801,0x1c02,0x2900,0xd02e,0x2500,0x1c2c,0x18a0,0x6801,0x1c38,0x9200]);bl(p+20,veneer);
    seq(p+24,[0x0600,0x9a00,0x2800,0xd10e,0x3508,0x3601,0x18a8,0x6800]);
    lit(p+40,2,f+92,BASE+bank);seq(p+42,[0x2800,0xd1ed,0xe01a]);
    lit(p+62,0,f+108,area);seq(p+64,[0x8387,0x1d10,0x1828,0xe011]);
    h(p+78,0x2600);lit(p+80,0,f+160,BASE+bank);
    seq(p+82,[0x6801,0x1c02,0x2900,0xd005,0x1c11,0x3108,0x3601,0x6808,0x2800,0xd1fa,0x00f0,0x1d11,0x1840,0x6800]);
    bl(p+110,veneer+4);seq(p+114,[0x0600,0x0e00,0xb001,0xbcf0,0xbc02,0x4708]);
    seq(alias,[0xb5f0,0x0600,0x0e06]);lit(q-2,1,alias+60,BASE+bank);
    seq(q,[0x6808,0x2800,0xd013,0x1c0c,0x1c27,0x2500,0x6821,0x1c30]);bl(q+16,veneer);
    seq(q+20,[0x0600,0x2800,0xd004,0x1d38,0x1828,0x6800]);bl(q+32,veneer+4);
    seq(q+36,[0x3408,0x3508,0x6820,0x2800,0xd1ee,0xbcf0,0xbc01,0x4700]);
    h(veneer,0x4708);h(veneer+4,0x4700);
    const values=[];
    for(let i=0;i<=n;i++){
        const t=code+24*i,a=code+0x100+4*i;
        if(i<n)seq(t,[0xb500,0x0600,0x0e00,0x2820|i,0xd001,0x2000,0xe000,0x2001,0xbc02,0x4708]);
        seq(a,[0x2000|i%2,0x4770]);
        const row=[i<n?BASE+t+1:0,BASE+a+1];values.push(...row);
        row.forEach((v,j)=>w(bank+8*i+4*j,v));
    }
    const base=BASE+bank,inspect=x=>api.effectCallbacks(x),plan=inspect(b);
    assert.deepEqual(plan.banks.get(base),values);
    assert.deepEqual([...plan.targets].sort((a,b)=>a-b),values.filter(Boolean).sort((a,b)=>a-b));
    assert.deepEqual([...plan.sites.keys()],[p,p+14,p+38,p+82,p+96,p+108,q,q+12,q+30,q+40].map(x=>x+BASE));
    assert.deepEqual(plan.sites.get(BASE+p+96),{base,reg:0,address:1});
    for(const edit of [x=>x.writeUInt32LE(0,bank+8*n+4),x=>x.writeUInt16LE(0x3104,p+92),
        x=>x.writeUInt16LE(0x3504,p+32),x=>x.writeUInt16LE(0x4708,veneer+4),
        x=>x.writeUInt32LE(BASE+bank+1,bank+8)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(inspect(bad).banks.has(base),false);
    }
    const badAlias=Buffer.from(b);badAlias.writeUInt16LE(0x3404,q+36);
    assert.ok(inspect(badAlias).banks.has(base));assert.equal(inspect(badAlias).sites.has(BASE+q),false);
}
console.log("PASS sentinel predicate/action pairs including the fallback and all bounded aliases");
for(const [literal,get,base,handlers,veneer,r,a,b,n] of [
    [0x1d2,0x380,0x764,0x580,0x642,6,4,5,3],
    [0x254,0x410,0x7e0,0x5c0,0x686,5,7,6,5]
]){
    const rom=Buffer.alloc(0xa00),h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v,p);
    const seq=(p,v)=>v.forEach((op,i)=>h(p+2*i,op));
    const bl=(p,t)=>{const d=t-p-4;seq(p,[0xf000|d>>12&2047,0xf800|d>>1&2047]);};
    const load=literal+14,pool=(literal+38)&~3;
    seq(literal,[0x4800|r<<8|((pool-((literal+4)&~3))/4),0x1c00|a<<3]);w(pool,BASE+base);
    bl(literal+4,get);seq(load-6,[0x0600,0x0d80,0x1800|r<<6,0x6802,0x1c00|a<<3,0x1c01|b<<3]);
    bl(load+6,veneer);seq(load+10,[0xbc00|(1<<r)|(1<<a)|(1<<b),0xbc01,0x4700]);h(veneer,0x4710);
    h(get,n===3?0xb500:0xb510);
    let start=get+2;
    if(n===5){bl(start,veneer+4);h(veneer+4,0x4770);start+=4;}
    const end=start+(n-1)*8+2;
    for(let i=0;i<n-1;i++){
        const p=start+8*i;
        seq(p,[0x2800|i,0xd101,0x2000|i,0xe000|((end-p-10)/2)]);
    }
    h(end-2,0x2000|(n-1));
    seq(end,n===3?[0xbc02,0x4708]:[0xbd10]);
    const expected=[];
    for(let i=0;i<=n;i++){
        const t=handlers+8*i;w(base+4*i,BASE+t+1);seq(t,[0xb500,0xbc02,0x4708]);
        if(i<n)expected.push(BASE+t+1);
    }
    const inspect=x=>api.inspectSelectorReturnDispatch(x,load);
    assert.deepEqual(inspect(rom),{load:BASE+load,base:BASE+base,targets:expected,address:0,result:2});
    for(const edit of [x=>x.writeUInt16LE(0x2000|n,end-2),x=>x.writeUInt16LE(0xe7fe,start+6),
        x=>x.writeUInt16LE(0x4800,end-2),x=>x.writeUInt16LE(0x4708,veneer),
        x=>x.writeUInt16LE(0xb501,get),x=>x.writeUInt16LE(0xbc01,end),
        x=>x.writeUInt32LE(BASE+load+1,base+4)]){
        const bad=Buffer.from(rom);edit(bad);assert.equal(inspect(bad),null);
    }
}
console.log("PASS literal selector ranges proved across all exits, callback register allocations and Thumb return encodings");
for(const [outer,first,second,veneer,phase,count] of [[0x230,0x3b4,0x4d0,0x580,22,3],[0x2aa&~3,0x420,0x51a,0x610,40,5]]){
    const b=Buffer.alloc(0x900),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v,p);
    const seq=(p,v)=>v.forEach((op,i)=>h(p+2*i,op));
    const lit=(p,r,q,v)=>{h(p,0x4800|r<<8|(q-((p+4)&~3))/4);w(q,v);};
    const call=(p,t)=>{const d=t-p-4;seq(p,[0xf000|d>>12&2047,0xf800|d>>1&2047]);};
    seq(first,[0xb510,0x1c04,0,0x7f20,0x0080,0x1880,0x2300|phase,0x5eca,0x6800,
        0x0092,0x1812,0x6812,0x1c20]);
    call(first+26,veneer);seq(first+30,[0x0600,0x2800,0xd003]);lit(first+4,2,(first+60)&~3,BASE+outer);
    seq(second,[0xb530,0x1c04,0x1c0d,0,0x7f20,0x0080,0x1840,0x2200|phase,0x5ea9,0x6800,
        0x0089,0x1809,0x680a,0x1c20,0x1c29]);
    call(second+30,veneer);seq(second+34,[0x0600,0x2800,0xd103]);lit(second+6,1,(second+60)&~3,BASE+outer);
    h(veneer,0x4710);
    const regular=veneer+24,terminal=veneer+48;
    seq(regular,[0xb500,0x2000,0xbc02,0x4708]);seq(terminal,[0x2001,0x4770]);
    const rows=[];let next=outer+4*count;
    for(let i=0;i<count;i++){
        const n=2+(i&1),last=i===count-1;
        rows.push(next);
        for(let j=0;j<n;j++)w(next+4*j,BASE+(j<n-1?regular:terminal)+1);
        next+=4*n;
        // A nearby, independently referenced array must not be
        // attributed to the first phase row just because it is code-like.
        if(i===0){
            const other=(first+80)&~3;lit(other,3,other+20,BASE+next);h(other+2,0x6818);
            for(let j=0;j<3;j++)w(next+4*j,BASE+regular+1);next+=12;
        }
        if(last)for(let j=0;j<3;j++)w(next+4*j,BASE+regular+1);
    }
    for(let i=0;i<count;i++)w(outer+4*i,BASE+rows[(i+1)%count]);
    const base=BASE+outer,inspect=x=>api.nestedPhaseCallbacks(x),plan=inspect(b);
    assert.deepEqual(plan.banks.get(base),[...rows.slice(1),rows[0]].map(v=>BASE+v));
    assert.deepEqual(plan.nested.get(base),rows.map(v=>BASE+v));
    assert.deepEqual(plan.sites.get(BASE+first+22),{base,reg:2,address:2,bankReg:0});
    assert.deepEqual(plan.sites.get(BASE+second+24),{base,reg:2,address:1,bankReg:0});
    for(const [i,row] of rows.entries())assert.equal(plan.banks.get(BASE+row).length,2+(i&1));
    assert.deepEqual([...plan.targets].sort((a,b)=>a-b),[BASE+regular+1,BASE+terminal+1]);
    for(const edit of [x=>x.writeUInt16LE(0x2200|phase+2,second+14),x=>x.writeUInt16LE(0x4708,veneer),
        x=>x.writeUInt32LE(BASE+outer,outer),x=>x.writeUInt32LE(0,rows[1]+4),
        x=>{for(let i=0;i<8;i++)x.writeUInt32LE(BASE+regular+1,rows[count-1]+4*i);}]){
        const bad=Buffer.from(b);edit(bad);assert.equal(inspect(bad).banks.size,0);
    }
    if(dir){
        const out=require('path').join(dir,'nested-'+count);fs.mkdirSync(out,{recursive:true});
        api.emit(out,[],null,null,plan.banks,plan.nested);
    }
}
console.log("PASS reordered nested object callback directories and independently fenced child phase rows");
for(const [f,bank,code,thunk,n] of [[0x22c,0x6b0,0x4a0,0x590,3],[0x314,0x7b0,0x520,0x650,5]]){
    const b=Buffer.alloc(0x900),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v,p);
    const seq=(p,v)=>v.forEach((x,i)=>h(p+2*i,x));
    const lit=(p,r,q,v)=>{h(p,0x4800|r<<8|(q-((p+4)&~3))/4);w(q,v);};
    const bl=(p,t)=>{const d=t-p-4;seq(p,[0xf000|d>>12&2047,0xf800|d>>1&2047]);};
    seq(f,[0xb5f0,0x0409,0x0c0e,0x0412,0x0c17,0x061b,0,0x0d9b,0x1f1d,0x1869,0x7f80,0x6809]);
    bl(f+24,thunk);seq(f+28,[0x0600,0x2800,0xd10f,0,0x192c,0x0430,0x1400,0x0439,0x1409]);
    bl(f+46,thunk+4);seq(f+50,[0x0600,0x0e00,0x6821]);bl(f+56,thunk);
    seq(f+60,[0x0600,0x2800,0xd006,0x2001,0xe005]);seq(f+80,[0x2000,0xbcf0,0xbc02,0x4708]);
    lit(f+12,1,f+72,BASE+bank);lit(f+34,4,f+76,BASE+bank+4*n);h(thunk,0x4708);h(thunk+4,0x4770);
    const expected=[];
    for(let i=0;i<n;i++){
        const t=code+28*i;seq(t,[0xb500,0x0600,0x0e00,0x2820+i,0xd003,0x2850+i,0xd001,
            0x2870+i,0xd101,0x2001,0xe000,0x2000,0xbc02,0x4708]);expected.push(BASE+t+1);
    }
    const reverse=[...expected].reverse();
    expected.forEach((v,i)=>w(bank+4*i,v));reverse.forEach((v,i)=>w(bank+4*n+4*i,v));
    for(const [d,s,t,r] of [[22,0,expected,1],[54,n*4,reverse,4]]){
        assert.deepEqual(api.inspectPairedDirections(b,f+d),{load:BASE+f+d,base:BASE+bank+s,targets:t,address:r});
    }
    for(const edit of [x=>x.writeUInt16LE(0x1f0d,f+16),x=>x.writeUInt32LE(expected[0],bank+4*n),
        x=>x.writeUInt32LE(BASE+bank+8,f+76),x=>x.writeUInt16LE(0xd000,code+8),
        x=>x.writeUInt16LE(0x4700,thunk)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(api.inspectPairedDirections(bad,f+22),null);
    }
}
console.log("PASS paired direction predicates with independently typed classifiers and order-preserving aliases");
for(const [f,geometric,veneer,bank,targets,n] of [[0x240,0x452,0x4b4,0x7a0,0x590,3],[0x2d6,0x4b0,0x542,0x880,0x620,6]]){
    const b=Buffer.alloc(0xa00),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v,p),
        seq=(p,a)=>a.forEach((v,i)=>h(p+i*2,v)),p=f+56,pool=(f+100)&~3;
    const call=(p,t)=>{const d=t-p-4;seq(p,[0xf000|d>>12&2047,0xf800|d>>1&2047]);};
    seq(f,[0xb510,0x0400,0x0c03,0x0409,0x0c09,0x0612,0x0e14,0x2c00,0xd019,0x2c00|n,0xd902,0x1e20|n<<6,
        0x0600,0x0e04,0x1e60,0x0600,0x0e04,0x0418,0x1400,0x0409,0x1409]);
    call(f+42,geometric);h(geometric,0x4770);
    seq(f+46,[0x0600,0x0e00,0x4a00|((pool-((f+54)&~3))/4),0x00a1,0x1889,0x6809]);w(pool,BASE+bank);
    call(f+58,veneer);h(veneer,0x4708);
    seq(f+62,[0x0600,0x0e00,0x2801,0xd004,0x2000,0xe005]);
    seq(f+80,[0x1c60,0x0600,0x0e00,0xbc10,0xbc02,0x4708]);
    const expected=[];
    for(let i=0;i<n;i++){
        const t=targets+24*i;seq(t,[0xb500,0x0600,0x0e00,0x2840+i,0xd001,0x2000,0xe000,0x2001,0xbc02,0x4708]);
        expected.push(BASE+t+1);w(bank+4*i,BASE+t+1);
    }
    const inspect=x=>api.inspectFoldedDirections(x,p);
    assert.deepEqual(inspect(b),{load:BASE+p,base:BASE+bank,targets:expected,address:1});
    for(const edit of [x=>x.writeUInt16LE(0x2c00|n+1,f+18),x=>x.writeUInt16LE(0x1e20,f+22),
        x=>x.writeUInt16LE(0x4700,veneer),x=>x.writeUInt32LE(expected[0],bank+4)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(inspect(bad),null);
    }
}
console.log("PASS normalized two-domain direction banks and bounds-derived callback counts");
for(const [f,bank,code,thunk,n] of [[0x24c,0x5b8,0x410,0x470,3],[0x320,0x654,0x481&~1,0x550,7]]){
    const b=Buffer.alloc(0x900),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v,p),
        seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v)),pool=(f+72)&~3,col=bank+4*n;
    const lit=(p,r,q,v)=>{h(p,0x4800|r<<8|(q-((p+4)&~3))/4);w(q,v);};
    seq(f,[0xb5f0,0x1c1e,0x0612,0x0e15,0x2400,0,0x00a0,0x19c0,0x6801,0x1c28]);
    const d=thunk-(f+24);seq(f+20,[0xf000|d>>12&2047,0xf800|d>>1&2047]);
    seq(f+24,[0x0600,0x2800,0xd008,0,0x1820,0x7800,0x7030,0xe008]);
    seq(f+48,[0x1c60,0x0600,0x0e04,0x2c00|n-1,0xd9e8,0xbcf0,0xbc01,0x4700]);h(thunk,0x4708);
    lit(f+10,7,pool,BASE+bank);lit(f+30,0,pool+4,BASE+col);
    const expected=[],classes=[];
    for(let i=0;i<n;i++){
        const t=code+6*i;expected.push(BASE+t+1);classes.push(n-i+4);
        seq(t,[0x2000|i%2,0x4770]);w(bank+4*i,BASE+t+1);b[col+i]=classes[i];
    }
    const inspect=x=>api.movementClassifiers(x),p=inspect(b);
    assert.deepEqual(p.banks.get(BASE+bank),expected);assert.deepEqual(p.bytes.get(BASE+col),classes);
    assert.deepEqual(p.sites.get(BASE+f+34),{base:BASE+col,reg:0,address:0,byte:true});
    for(const m of [x=>x.writeUInt16LE(0xd8e8,f+56),x=>x.writeUInt32LE(BASE+col+1,pool+4),
        x=>x.writeUInt8(classes[0],col+1),x=>x.writeUInt32LE(expected[0],bank+4),x=>x.writeUInt16LE(0x7000,f+36)]){
        const bad=Buffer.from(b);m(bad);assert.equal(inspect(bad).banks.size,0);
    }
}
console.log("PASS bounded classifier callbacks, verified result bytes, and independently equivalent copied banks");
for(const [f,bank,leaves,callee,thunk,lo,hi] of [
    [0x280,0x7a0,0x4e0,0x620,0x648,0xc8,0x48],[0x352,0x874,0x5a2,0x660,0x6fc,0x48,0x80]
]){
    const b=Buffer.alloc(0xa00),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v,p);
    const seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v)),p=f+26,pool=(f+96)&~3;
    const call=(p,t)=>{const d=t-p-4;seq(p,[0xf000|d>>12&2047,0xf800|d>>1&2047]);};
    const regs=m=>Array.from({length:8},(_,i)=>i).filter(i=>m&1<<i),a=regs(lo),c=regs(hi),n=a.length+c.length;
    seq(f,[0xb5f0,0x4647,0xb480,0xb080|n,0x1c05,0x4688,0x1c1c,0x0612,0x0e12,0x0624,0x0e24,
        0x4669,0x4800|((pool-((p+2)&~3))/4),0xc800|lo,0xc100|lo,0xc800|hi,0xc100|hi,
        0x1c28,0x4641,0x1c23]);w(pool,BASE+bank);
    call(p+14,callee);h(callee,0x4770);
    seq(p+18,[0x00a4,0x466f,0x1939,0x7e28,0x0700,0x0f00,0x6809]);call(p+32,thunk);h(thunk,0x4708);
    seq(p+36,[0x1c02,0x0612,0x0e12,0x1c28,0x4641]);call(p+46,callee);
    seq(p+50,[0xb000|n,0xbc08,0x4698,0xbcf0,0xbc01,0x4700]);
    const words=Array.from({length:n},(_,i)=>BASE+leaves+16*i+1);
    words.forEach((v,i)=>{
        w(bank+4*i,v);seq(leaves+16*i,[0x0600,0x0e00,0x4901,0x1840,0x7800,0x4770]);
    });
    const proof=x=>api.stackCallbackCopies(x),x=proof(b);
    assert.deepEqual(x.sites.get(BASE+p),{source:BASE+bank,sourceReg:0,rows:a.map((reg,i)=>({reg,t:words[i]}))});
    assert.deepEqual(x.sites.get(BASE+p+4),{source:BASE+bank+4*a.length,sourceReg:0,rows:c.map((reg,i)=>({reg,t:words[a.length+i]}))});
    assert.deepEqual([...x.targets],words);
    for(const edit of [x=>x.writeUInt16LE(0xc100|hi^8,p+6),x=>x.writeUInt16LE(0xb080|n+1,f+6),
        x=>x.writeUInt16LE(0x4770,thunk),x=>x.writeUInt32LE(words[0]-1,bank+4*a.length),
        x=>x.writeUInt16LE(0x4668,f+22)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(proof(bad).sites.size,0);
    }
}
console.log("PASS two-segment stack copies preserve source increments, register masks and every callback entry");
for(const [f,base,firstCode,thunk,counts,order] of [
    [0x2a0,0x7a0,0x4c8,0x5d0,[2,4,3],[2,0,1]],
    [0x326,0x8d4,0x530,0x608,[3,5,2,6],[1,3,2,0]]
]){
    const b=Buffer.alloc(0xa00),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v,p),
        seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v)),pool=(f+116)&~3,times=base+4*counts.length,p=f+48;
    const lit=(p,r,q,v)=>{h(p,0x4800|r<<8|(q-((p+4)&~3))/4);w(q,v);};
    seq(f,[0xb530,0x1c04,0,0x2036,0x5e22,0x0050,0x1940,0x2338,0x5ee1,0x2300,0x5ec0,0x4281,0xda22,0,
        0x0090,0x1840,0x2138,0x5e62,0x6800,0x0092,0x1812,0x8ea1,0x0609,0x0e09,0x6812,0x1c20]);
    const d=thunk-(p+8);seq(p+4,[0xf000|d>>12&2047,0xf800|d>>1&2047]);h(thunk,0x4710);
    seq(p+8,[0x8f20,0x3001,0x8720,0x2236,0x5ea1,0x0049,0x1949,0x0400,0x1400,0x2300,0x5ec9,0x4288,
        0xdb06,0x2001,0xe005]);seq(f+96,[0x2000,0xbc30,0xbc02,0x4708]);
    lit(f+4,5,pool,BASE+times);lit(f+26,1,pool+4,BASE+base);
    const delta=0x680;
    for(let i=0;i<3;i++){
        const a=firstCode+24*i;seq(a,[0x0609,0x4a00,0x0d89,0x1889,0x880a,0x4770]);
        lit(a+2,2,(a+14)&~3,BASE+delta);
    }
    let at=base-4*counts.reduce((a,b)=>a+b,0);
    const rows=counts.map((n,j)=>{
        const addr=at,values=Array.from({length:n},(_,i)=>BASE+firstCode+24*((i+j)%3)+1);
        for(const t of values){w(at,t);at+=4;}
        return {addr,values};
    });
    order.forEach((j,i)=>{w(base+4*i,BASE+rows[j].addr);h(times+2*i,counts[j]);});
    const inspect=x=>api.timedPhaseCallbacks(x),got=inspect(b);
    assert.deepEqual(got.banks.get(BASE+base),order.map(j=>BASE+rows[j].addr));
    assert.deepEqual(got.half.get(BASE+times),order.map(j=>counts[j]));
    assert.deepEqual(got.sites.get(BASE+f+76),{base:BASE+base,half:BASE+times,reg:1,address:1});
    assert.deepEqual(got.sites.get(BASE+p),{base:BASE+base,reg:2,address:2,bankReg:0});
    for(const {addr,values} of rows)assert.deepEqual(got.banks.get(BASE+addr),values);
    for(const edit of [x=>x.writeUInt16LE(counts[order[0]]+1,times),x=>x.writeUInt16LE(0x4708,thunk),
        x=>x.writeUInt16LE(0x5ec8,f+76),x=>x.writeUInt32LE(BASE+rows[0].addr+4,base),
        x=>x.writeUInt16LE(0x0d80,firstCode+4)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(inspect(bad).banks.size,0);
    }
}
console.log("PASS exact timing columns and reordered variable-length nested phase rows");
for(const [one,two,run,bank,code,thunk,n] of [[0x26e,0x312,0x40a,0x760,0x5bc,0x666,2],[0x2c0,0x370,0x490,0x832&~3,0x640,0x6ee,3]]){
    const b=Buffer.alloc(0xa00),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v)),lit=(p,r,q,v)=>{
        h(p,0x4800|r<<8|(q-((p+4)&~3))/4);w(q,v);
    };
    const head=[0xb570,0x0600,0x0609,0x0e05,0x0e0c,0x2300];
    for(const [q,op] of [[one,0x7890],[two,0x78d0]]){
        seq(q-12,head);lit(q,1,(q+36)&~3,BASE+bank);
        seq(q+2,[0x7808,0x2800,0xd019,0x1c0e,0x0058,0x18c0,0x0080,0x1982,0x7810,0x42a8,
            0xd107,0x7850,0x42a0,0xd104,op,0xe00d]);
        seq(q+40,[0x1c58,0x0600,0x0e03,0x0058,0x18c0,0x0080,0x1840,0x7800,0x2800,0xd1e6,0x2000,0xbc70,0xbc02,0x4708]);
    }
    const p=run-10,d=thunk-p-6;
    seq(p-4,[0x1d18,0x1810,0x6800,0xf000|d>>12&2047,0xf800|d>>1&2047,0x2001,0xe01c]);h(thunk,0x4700);
    lit(run,5,(run+72)&~3,BASE+bank);
    seq(run+2,[0x0061,0x1908,0x0080,0x1940,0x7800,0x2800,0xd013,0x1c2b,0x1908,0x0082,0x18d1,0x7808,
        0x42b8,0xd102,0x7848,0x42b0,0xd0e6,0x1c60,0x0600,0x0e04,0x0061,0x1908,0x0080,0x1940,0x7800,
        0x2800,0xd1ec,0x2000,0xbcf0,0xbc02,0x4708]);
    const fns=[code,code+12,code+24].map(a=>{seq(a,[0xb500,0x2001,0xbd00]);return BASE+a+1;});
    const rows=[],slots=[];
    for(let i=0;i<2*n;i++){
        const reverse=i>=n,a=10+i%n,b=32;
        const head=reverse?[b,a,0,1]:[a,b,1,0],row=[head.reduce((v,x,i)=>v|x<<(8*i),0),fns[+reverse],fns[2]];
        rows.push(...row);slots.push(...head,...Array(8).fill(-1));row.forEach((v,j)=>w(bank+12*i+4*j,v));
    }
    slots.push(0);
    const check=x=>api.transitionPairCatalog(x),plan=check(b),base=BASE+bank;
    assert.deepEqual(plan.banks.get(base),rows);assert.deepEqual(plan.bytes.get(base),slots);
    assert.deepEqual([...plan.targets].sort((a,b)=>a-b),fns);assert.equal(plan.sites.size,15);
    assert.deepEqual(plan.sites.get(BASE+two+30),{base,reg:0,address:2,byte:true,delta:3});
    for(const mutate of [x=>x.writeUInt8(64,bank+12*n),x=>x.writeUInt16LE(0x7890,two+30),
        x=>x.writeUInt16LE(0x4708,thunk),x=>x.writeUInt32LE(fns[0],bank+24*n+4),
        x=>x.writeUInt32LE(fns[0]-1,bank+4)]){
        const bad=Buffer.from(b);mutate(bad);assert.equal(check(bad).banks.size,0);
    }
}
console.log("PASS paired transition records, both flag columns, validated reverse edges and exact sentinel");
for(const [f,slot,disp] of [[0x210,0x02001450,0],[0x2c0,0x030044a0,8]]){
    const b=Buffer.alloc(0x700),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v,p);
    const seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v));
    const call=(p,t)=>{const d=t-p-4;seq(p,[0xf000|d>>12&2047,0xf800|d>>1&2047]);};
    const bx=f+0x40,writer=f+0x80,leaf=f+0xc0;
    seq(f,[0x4807,0x6800|(disp<<4),0x2800,0xd004]);call(f+8,bx);h(bx,0x4700);w(f+32,slot);
    seq(writer,[0x4804,0x4905,0x6001|(disp<<4),0x4770]);w(writer+20,slot);w(writer+24,BASE+leaf+1);
    h(leaf,0xb500);
    assert.equal(api.discoverSetterTargets(b).has(BASE+leaf+1),true);
    for(const [a,v] of [[writer,0x4904],[writer+4,0x6000],[f+4,0x2801],[bx,0x4708]]){
        const bad=Buffer.from(b);bad.writeUInt16LE(v,a);
        assert.equal(api.discoverSetterTargets(bad).has(BASE+leaf+1),false);
    }
}
console.log("PASS reversed literal publisher for same independently owned slot, 2 relocations / 8 negatives");
