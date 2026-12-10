"use strict";
const assert=require("node:assert/strict"),{discover}=require("../script-starter-reward");
const R=0x08000000;
function setup(delta){
    const rom=Buffer.alloc(0x9000),A=n=>R+delta+n;
    const b=(p,v)=>rom.writeUInt8(v,p-R),h=(p,v)=>rom.writeUInt16LE(v,p-R),w=(p,v)=>rom.writeUInt32LE(v,p-R);
    const hs=(p,...v)=>v.forEach((x,i)=>h(p+i*2,x));
    const call=(p,q)=>{const d=q-p-4;hs(p,0xf000|(d>>12&2047),0xf800|(d>>1&2047));};
    const lit=(p,reg,s,v)=>{h(p,0x4800|reg<<8|(s-((p+4)&~3))/4);w(s,v);};
    const [base,runner,offset,half,word,wrapper,copy,buf,msg,wait,play,poll,resolve,get,strCopy,display,mode2,textTick,
        lookup,pt,pollTask,find,task,enqueue,ramTable,nameTable,songTable,text]=
        [0x400,0x800,0xa00,0x1000,0x1040,0x1080,0x1100,0x1180,0x1200,0x1280,0x1300,0x1380,0x1400,0x1480,0x1500,
            0x1580,0x1600,0x1680,0x1700,0x1780,0x1800,0x1880,0x1900,0x1980,0x1a00,0x1b00,0x1f00,0x2100].map(A);
    const end=base+512, giveAt=offset-15, species=0x4042, selector=0x4041, dst=0x404f, song=306, speciesIds=[1,8,13];
    function record(p,opcode,t){b(p,opcode);w(base+4*opcode,t|1);return {offset:p,opcode,target:t|1};}
    const award={...record(giveAt,30,wrapper),kind:"give-native-party-creature",operands:[species,5,0,0,0,0]};
    h(giveAt+1,species);
    const rows=speciesIds.map((id,i)=>{
        const root=A(0xb00+i*32), varRow=(p,v,x)=>{
            h(p+1,v);h(p+3,x);
            return {...record(p,31,wrapper+64),kind:"var",operands:[v,x]};
        };
        return {root,frontier:root+10,records:[null,null,varRow(root,selector,i),varRow(root+5,species,id)]};
    });
    [copy,buf,msg,wait,play,poll].forEach((t,i)=>record(offset+[0,5,9,14,15,18][i],40+i,t));
    h(offset+1,dst);h(offset+3,selector);b(offset+6,0);h(offset+7,species);w(offset+10,text);h(offset+16,song);
    hs(copy,0xb530,0x1c04);call(copy+4,half);hs(copy+8,0x0400,0x0c00);call(copy+12,resolve);
    hs(copy+16,0x1c05,0x1c20);call(copy+20,half);hs(copy+24,0x0400,0x0c00);call(copy+28,resolve);
    hs(copy+32,0x8800,0x8028,0x2000,0xbc30,0xbc02,0x4708);
    hs(buf,0xb510,0x6881,0x780c,0x3101,0x6081);call(buf+10,half);hs(buf+14,0x0400,0x0c00);call(buf+18,get);
    hs(buf+22,0x0400,0x0c00);lit(buf+26,1,buf+56,ramTable);lit(buf+38,0,buf+60,nameTable);w(ramTable,0x02001000);
    hs(buf+28,0x00a4,0x1864,0x6822,0x210b,0x4341);hs(buf+40,0x1809,0x1c10);call(buf+44,strCopy);
    hs(buf+48,0x2000,0xbc10,0xbc02,0x4708);
    hs(get,0xb510,0x0400,0x0c04,0x1c20);call(get+8,resolve);
    hs(get+12,0x2800,0xd001,0x8800,0xe000,0x1c20,0xbc10,0xbc02,0x4708);
    hs(resolve,0xb570,0x0400,0x0c04,0x1c26);lit(resolve+8,0,resolve+20,0x3fff);
    hs(msg,0xb510,0x1c04);call(msg+4,word);hs(msg+8,0x2800,0xd100,0x6e60);call(msg+14,display);
    hs(msg+18,0x2000,0xbc10,0xbc02,0x4708);hs(display,0xb510,0x1c01);
    hs(mode2,0x2202,0x7042,0x6041,0x4770);
    h(wait,0xb500);lit(wait+2,1,wait+16,textTick|1);call(wait+4,mode2);hs(wait+8,0x2001,0xbc02,0x4708);
    h(play,0xb500);call(play+2,half);hs(play+6,0x0400,0x0c00);call(play+10,lookup);hs(play+14,0x2000,0xbc02,0x4708);
    h(poll,0xb500);lit(poll+2,1,poll+16,pt|1);call(poll+4,mode2);hs(poll+8,0x2001,0xbc02,0x4708);
    h(pt,0xb500);call(pt+2,pollTask);hs(pt+6,0x0600,0x0e00,0xbc02,0x4708);
    h(pollTask,0xb500);lit(pollTask+2,0,pollTask+20,task|1);call(pollTask+4,find);
    hs(pollTask+8,0x0600,0x0e00,0x2801,0xd003,0x2001,0xe002);hs(pollTask+24,0x2000,0xbc02,0x4708);
    hs(find,0xb510,0x1c03,0x2200);
    hs(lookup,0xb500,0x0400,0x0c03,0x2100);lit(lookup+8,2,lookup+32,songTable);
    hs(lookup+10,0x8810,0x4298,0xd109,0x0608,0x0e00);call(lookup+20,task);call(lookup+24,enqueue);h(lookup+28,0xe00b);
    hs(lookup+36,0x3204,0x3101,0x290d,0xd9ee);hs(songTable+8,song,77);
    h(enqueue,0xb510);lit(enqueue+2,4,enqueue+32,task|1);call(enqueue+6,find);
    const yes={},give={base,end,runner,offset:giveAt,frontier:offset,kind:"starter-give-native",half,word,yes,
        prior:{kind:"starter-acquisition-tail",results:yes,frontier:giveAt},records:[award],species:speciesIds,
        choice:{kind:"offline-object-choice-proof",rows}};
    const catalog={kinds:new Map([[42,{kind:"message",target:msg|1}],[43,{kind:"message-wait",target:wait|1,nativeYield:{tag:textTick|1,width:26}}]])};
    return {rom,h,b,w,offset,base,catalog,give,buf,copy,msg,wait,mode2,lookup,pollTask,pt,poll,songTable,text,rows};
}
for(const d of [0,0x384]){
    const f=setup(d),check=(give=f.give,catalog=f.catalog,fence)=>discover(f.rom,{give,catalog},fence);
    const out=check();assert.ok(out);
    assert.deepEqual(out.records.map(r=>r.kind),["copy-starter-selector","buffer-starter-species","message","message-wait","play-starter-fanfare","wait-starter-fanfare"]);
    assert.equal(out.frontier,f.offset+19);assert.equal(out.direct.source,f.text);assert.equal(out.fanfare.row,f.songTable+8);
    assert.equal(check({...f.give,frontier:f.offset+1}),null);
    assert.equal(check({...f.give,species:[1,8,8]}),null);
    assert.equal(check({...f.give,prior:{...f.give.prior,results:{}}}),null);
    assert.equal(check(f.give,{kinds:new Map()}),null);
    assert.equal(check(f.give,f.catalog,(p,n)=>p===f.offset&&n===19),null);
    for(const [p,v] of [[f.offset+1,0x4041],[f.offset+3,0x4042],[f.offset+6,0xff00|1],
        [f.offset+7,0x4043],[f.offset+16,0],[f.copy+34,0x8020],[f.buf+34,0x210a],[f.msg+12,0x6e20],
        [f.wait+8,0x2000],[f.mode2,0x2201],[f.lookup+10,0x6810],[f.poll+8,0x2000],[f.pt+6,0x0400],
        [f.pollTask+24,0x2001],[f.songTable+12,306],[f.rows[2].root+8,12]]){
        const old=f.rom.readUInt16LE(p-R);f.h(p,v);assert.equal(check(),null);f.h(p,old);
    }
    f.b(f.offset+19,255);assert.deepEqual(check(),out); // no nickname entitlement
    const prev=f.rom.readUInt32LE(f.offset+10-R);f.w(f.offset+10,f.msg);assert.equal(check(),null);f.w(f.offset+10,prev);
}
console.log("starter reward suffix: two relocated proofs, 44 denials");
