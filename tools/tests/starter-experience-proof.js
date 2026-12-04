"use strict";
const assert=require("node:assert/strict");
const {discover,sites,source}=require("../starter-experience-proof");
const BASE=0x08000000;
function fixture(delta){
    const rom=Buffer.alloc(0x9000), [create,box,sink,script,species,xp]=[0x400,0x800,0x1100,0x1400,0x2000,0x5000].map(x=>BASE+delta+x);
    const h=(p,v)=>rom.writeUInt16LE(v,p-BASE), w=(p,v)=>rom.writeUInt32LE(v,p-BASE),
        b=(p,v)=>rom.writeUInt8(v,p-BASE), hs=(p,...values)=>values.forEach((v,i)=>h(p+2*i,v));
    const call=(p,to)=>{
        const off=to-p-4; hs(p,0xf000|(off>>12&2047),0xf800|(off>>1&2047));
    };
    const literal=(p,reg,pool,value)=>{
        h(p,0x4800|reg<<8|(pool-((p+4)&~3))/4); w(pool,value);
    };
    const slice=box+0x124;
    const wrapper=script+0x300,nativeGive=script+0x400,table=sink+0x200,leaf=sink+0x180,finish=sink+0x1c0,enc=sink+0x380;
    hs(wrapper,0xb570,0x464e,0x4645,0xb460,0xb082); call(wrapper+96,nativeGive);
    hs(nativeGive,0xb5f0,0x4647,0xb480,0xb085); call(nativeGive+54,create);
    hs(create,0xb5f0,0x4647,0xb480,0xb087);
    hs(box,0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb088,0x1c07,0x9c10,0x9812,0x250e,0x446d,0x8029,0xae04,0x7032,0x466d,0x3511,0x702b);
    hs(create+56,0x4640,0x1c31,0xaa04,0x7812,0x9b06); call(create+66,box);
    hs(slice-12,0x1c38,0x210b,0x466a,0x320e); call(slice-4,sink);
    literal(slice,4,slice+64,species);
    hs(slice+2,0x466a,0x89d1,0x00c8,0x1a40,0x0080,0x1900,0x7cc1,0x20ca,0x0040,0x1c0a,0x4342,0x466b,0x7c18,0x0080);
    literal(slice+30,1,slice+68,xp);
    hs(slice+32,0x1840,0x1812,0x1c38,0x2119); call(slice+40,sink);
    hs(sink,0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0x1c07,0x468a,0x1c14);
    hs(sink+32,0x1c38,0x2200); h(sink+40,0x4680); call(sink+80,enc+4); call(sink+122,enc);
    hs(sink+128,0x4650,0x2850,0xd900,0xe2c0,0x0080);
    literal(sink+138,1,sink+148,table); hs(sink+140,0x1840,0x6800,0x4687);
    w(table+25*4,leaf);
    hs(leaf,0x7821,0x7860,0x0200,0x1809,0x78a0,0x0400,0x1809,0x78e0,0x0600,0x1809,0x4640,0x6041);
    h(leaf+24,0xe000|(finish-leaf-28)/2);
    hs(finish,0x4650,0x280a,0xdd06,0x1c38); call(finish+8,enc+2);
    hs(finish+12,0x83b8,0x1c38); call(finish+16,enc);
    hs(finish+20,0xbc38,0x4698,0x46a1,0x46aa,0xbcf0,0xbc01,0x4700);
    const ids=[2,9,57],varId=0x4000;
    const rows=ids.map((id,i)=>{
        const root=script-0x100+8*i;
        h(root+1,varId); h(root+3,id);
        b(species+28*id+19,i===2?5:2);
        return {root,frontier:root+5,records:[null,null,null,{kind:"var",offset:root,operands:[varId,id]}]};
    });
    w(xp+2*404+20,141); w(xp+5*404+20,155);
    b(script+3,5);
    const give={kind:"starter-give-native",offset:script,frontier:script+15,native:{create,box,give:nativeGive},species:ids,
        choice:{kind:"offline-object-choice-proof",rows},records:[{kind:"give-native-party-creature",offset:script,target:wrapper+1,operands:[varId,5,0,0,0,0]}]};
    return {rom,give,rows,slice,species,xp,ids,h,w,b,sink,call,script,create,leaf,finish,table};
}
for(const delta of [0,0x344]){
    const f=fixture(delta),check=(g=f.give,fence)=>discover(f.rom,{give:g},fence);
    const good=check();
    assert.deepEqual([...sites(good).keys()], [f.leaf,f.leaf+2,f.leaf+8,f.leaf+14]);
    const java=source(good);
    const gate=new Function('g','i',java.slice(java.indexOf('{int[] r=g.R;')+1,java.lastIndexOf('}return g.rb(p+i);')+'}return g.rb(p+i);'.length)
        .replace('int[] r=g.R;int ', 'const r=g.R;const ').replaceAll('word(g,','g.word('));
    const g={R:Array(16).fill(0),slots:new Map([28,92,144,188].map((o,i)=>[o,good.links[i]])),
        word(at,val){return this.slots.get(at)===val;},readProvedCartByte(p,b){return b;},rb(){return -1;}};
    g.R[4]=f.xp+828;g.R[7]=0x02001400;g.R[8]=g.R[7]+32;g.R[13]=0x03007000;g.R[10]=25;
    assert.deepEqual([0,1,2,3].map(i=>gate(g,i)),[141,0,0,0]);
    for(const [r,bad] of [[4,f.xp+824],[7,0x06000000],[8,g.R[7]+36],[10,26],[13,g.R[13]+2]]){
        const save=g.R[r];g.R[r]=bad;assert.equal(gate(g,0),-1);g.R[r]=save;
    }
    for(const [o,v] of [...g.slots]){g.slots.delete(o);assert.equal(gate(g,0),-1);g.slots.set(o,v);if(o===188)break;}
    assert.deepEqual(good.rows.map(r=>[r.species,r.growth,r.value]),[[2,2,141],[9,2,141],[57,5,155]]);
    assert.deepEqual(good.cells,[{at:f.xp+828,width:4},{at:f.xp+2040,width:4}]);
    assert.equal(check(f.give,at=>at===f.xp+2040),null);
    assert.equal(check({...f.give,species:[2,2,57]}),null);
    assert.equal(check({...f.give,species:[2,8,57]}),null);
    assert.equal(check({...f.give,native:{...f.give.native,box:f.give.native.box+4}}),null);
    for(const [at,repl] of [[f.slice+14,0x7d41],[f.slice+16,0x20cb],[f.slice+28,0x00c0],[f.slice+38,0x2118],[f.sink+14,0x1c15],[f.create+62,0x8812],[f.rows[0].root+3,3],[f.leaf+14,0x8820],[f.leaf+22,0x6001],[f.finish+12,0x83b0]]){
        const old=f.rom.readUInt16LE(at-BASE); f.h(at,repl); assert.equal(check(),null); f.h(at,old);
    }
    f.b(f.script+3,6);assert.equal(check(),null);f.b(f.script+3,5);
    f.b(f.species+28*2+19,6);assert.equal(check(),null);f.b(f.species+28*2+19,2);
    f.w(f.xp+828,0);assert.equal(check(),null);f.w(f.xp+828,141);
    f.w(f.slice+68,f.species);assert.equal(check(),null);f.w(f.slice+68,f.xp);
    f.call(f.slice+40,f.sink+2);assert.equal(check(),null);f.call(f.slice+40,f.sink);
    assert.deepEqual(check(),good);
}
console.log("starter-experience: 2 relocated exact level-5 proofs, 56 rejections");
