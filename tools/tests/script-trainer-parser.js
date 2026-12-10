"use strict";
const t=require("node:assert/strict"),{nominateHandler,nominateMode9Child,coversTypeSwitch,discover,sites,source}=require("../script-trainer-parser"),R=0x08000000;
function fixture(z){
    const rom=Buffer.alloc(0x3200),at=p=>R+z+p,B=(p,v)=>rom.writeUInt8(v,p+z),
        H=(p,...v)=>v.forEach((x,i)=>rom.writeUInt16LE(x,p+z+2*i)),W=(p,v)=>rom.writeUInt32LE(v,p+z),
        L=(p,q)=>{const d=(q-p-4)>>1;H(p,0xf000|(d>>11&2047),0xf800|(d&2047));},
        lit=(p,j,q,v)=>{H(p,0x4800|j<<8|((q-((p+4)&~3))/4));W(q,v);};
    const base=0x400,runner=0x220,hand=0x600,c=0x700,init=0x880,byte=0x960,word=0x940,half=0x980,
        leaf=0xa00,parse=0xb00,desc=0x1000,child=0x1080,defeat=0x10a0,victory=0x10c0,
        scripts=[0x1110,0x1150,0x1170],op=z?42:91,modeRAM=0x02000180+z;
    H(runner,0xb510,0x1c04,0x7860,0x2801,0xd019);H(runner+84,0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20);
    L(runner+106,0x310);H(0x310,0x4708);W(base+4*op,at(hand)+1);
    for(let i=0;i<scripts.length;i++){const p=scripts[i];B(p,op);B(p+1,9);H(p+2,277+i,3);W(p+6,at(defeat));W(p+10,at(victory));}
    H(hand,0xb510,0x1c04,0x68a0);L(hand+6,c);H(hand+10,0x60a0,0x2000,0xbc10,0xbc02,0x4708);
    H(c,0xb530,0x1c05);L(c+4,init);lit(c+8,4,c+40,modeRAM);H(c+10,0x1c28);L(c+12,byte);
    H(c+16,0x0600,0x0e00,0x8020,0x8820,0x3801,0x2808,0xd868,0x0080);
    lit(c+32,1,c+44,at(c+48));H(c+34,0x1840,0x6800,0x4687);W(c+48+8*4,at(leaf));
    H(byte,0x7800,0x4770);
    H(half,0x1c01,0x7808,0x7849,0x0209,0x4308,0x4770);
    H(word,0x1c02,0x7810,0x7851,0x0209,0x4308,0x7891,0x0409,0x4308,0x78d1,0x0609,0x4308,0x4770);
    lit(leaf,0,leaf+12,at(desc));H(leaf+2,0x1c29);L(leaf+4,parse);lit(leaf+8,0,leaf+16,at(child));
    H(leaf+10,0xe00a);H(leaf+34,0xbc30,0xbc02,0x4708);
    H(parse,0xb530,0x1c04,0x1c0d,0x7920,0x2806,0xd835,0x0080);lit(parse+14,1,parse+24,at(parse+28));
    H(parse+16,0x1840,0x6800,0x4687);
    const targets=[56,70,84,98,106,114,124];targets.forEach((q,i)=>W(parse+28+i*4,at(parse+q)));
    for(const [i,rd,store] of [[0,byte,[0x7008,0x3501,0xe018]],[1,half,[0x8008,0x3502,0xe011]],[2,word,[0x6008,0x3504,0xe00a]]]){
        const p=parse+targets[i];H(p,0x1c28);L(p+2,rd);H(p+6,0x6821,...store);
    }
    H(parse+98,0x6821,0x2000,0x7008,0xe006);H(parse+106,0x6821,0x2000,0x8008,0xe002);
    H(parse+114,0x6821,0x2000,0x6008,0x3408,0xe7c4);H(parse+124,0x6820,0x6005,0xbc30,0xbc01,0x4700);
    const initOffsets=[0,6,40,14,20,24,28,36,32],writes=[4,8,42,18,22,26,30,38,34],
        role=[0,1,1,5,2,2,5,5,6];
    H(init+2,0x2100);H(init+16,0x2100);H(init+44,0x4770);
    role.forEach((v,i)=>{
        const dst=modeRAM+i*4;lit(init+initOffsets[i],0,init+48+4*i,dst);
        H(init+writes[i],i<3?0x8001:0x6001);W(desc+8*i,dst);B(desc+8*i+4,v);
    });
    return {rom,at,H,B,W,L,scripts,c,init,parse,leaf,hand,desc,byte,half,word,child,defeat,victory,
        options:{engine:{base:at(base),end:at(base+512),runner:at(runner)},entries:scripts.map(at)}};
}
let denials=0;
for(const z of [0,0x400]){
    const f=fixture(z),forbidden=[f.child,f.defeat,f.victory,...f.scripts.map(p=>p+14)].map(p=>p+z);
    for(const method of ["readUInt8","readUInt16LE","readUInt32LE"]){
        f.rom[method]=function(p){
            const n=method==="readUInt8"?1:method==="readUInt16LE"?2:4;
            t.ok(!forbidden.some(x=>p<=x&&x<p+n),"no child, speech, or continued script bytes");
            return Buffer.prototype[method].call(this,p);
        };
    }
    t.equal(nominateHandler(f.rom,f.options.engine),f.at(f.hand)+1);
    t.equal(nominateMode9Child(f.rom,f.options.engine).child,f.at(f.child));
    const badMode=fixture(z);badMode.B(badMode.desc+68,5);
    t.equal(nominateMode9Child(badMode.rom,badMode.options.engine),null);
    const bad=fixture(z);bad.H(bad.hand+10,0x60a1);
    t.equal(nominateHandler(bad.rom,bad.options.engine),null);
    t.equal(nominateHandler(f.rom,{...f.options.engine,end:f.options.engine.end+2}),null);
    const q=discover(f.rom,f.options);
    t.deepEqual(q.descRows.map(r=>[r.type,r.pos]),[[0,0],[1,1],[1,3],[5,5],[2,5],[2,9],[5,13],[5,13],[6,13]]);
    t.deepEqual(q.records.map(r=>r.operands.slice(0,3)),[[9,277,3],[9,278,3],[9,279,3]]);
    t.equal(q.child,f.at(f.child));t.equal(sites(q).size,15);
    const table={table:q.typeTable,rd:0,targets:q.dispatch.slice()};
    t.equal(coversTypeSwitch(q,q.readers.typeSwitch,table),true);
    for(const p of [{...table,rd:1},{...table,indexReg:1},{...table,indexBias:0},
        {...table,loadOffset:0},{...table,table:q.typeTable+4},{...table,targets:q.dispatch.slice(1)},
        {...table,values:q.dispatch.slice().reverse(),scale:2}])
        t.equal(coversTypeSwitch(q,q.readers.typeSwitch,p),false);
    t.equal(coversTypeSwitch(q,q.readers.typeSwitch+2,table),false);
    t.match(source(q),/word\(g,d\+16\)/);
    const owners=new Map(q.records.map((r,i)=>[r.offset,40+i])),guard={ctx:0x03007100,plan:2,owners};
    const scoped=source(q,guard);t.match(scoped,/c!=0x3007100/);t.match(scoped,/word\(g,c-s\)&65535\)!=256/);
    for(const i of owners.values())t.ok(scoped.includes("ownerMatches2(g,"+i+")?cursor:0"));
    t.equal(source(q,{...guard,ctx:guard.ctx+2}),null);
    t.equal(source(q,{...guard,owners:new Map()}),null);
    t.equal(source(q,{...guard,plan:-1}),null);
    for(const edit of [f=>f.B(f.scripts[0]+1,8),f=>f.H(f.scripts[0]+4,1),f=>f.H(f.scripts[0]+2,0),
        f=>f.W(f.scripts[1]+6,f.at(f.byte)),f=>f.W(f.c+48+8*4,f.at(f.leaf+1)),
        f=>f.W(f.parse+28+4*6,f.at(f.parse+114)),f=>f.H(f.parse+120,0x3404),f=>f.B(f.desc+8*7+4,6),
        f=>f.W(f.desc+8,0x02003000),f=>f.H(f.init+8,0x7001),f=>f.H(f.half+4,0x7809),
        f=>f.H(f.word+16,0x7891),f=>f.options.entries.push(f.options.entries[0])]){
        const m=fixture(z);edit(m);t.equal(discover(m.rom,m.options),null,edit.toString());denials++;
    }
    t.equal(discover(f.rom,f.options,p=>p===f.at(f.desc)),null);denials++;
}
console.log(`native trainer parser: 2 relocations, ${denials} denials, no child or result reads`);
