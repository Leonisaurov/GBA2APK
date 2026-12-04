"use strict";
const assert=require("node:assert/strict"),m=require("../starter-fanfare-table");
const R=0x08000000;
function fixture(d){
    const rom=Buffer.alloc(0x4400),A=n=>R+d+n;
    const h=(p,v)=>rom.writeUInt16LE(v,p-R),w=(p,v)=>rom.writeUInt32LE(v,p-R),b=(p,v)=>rom.writeUInt8(v,p-R);
    const hs=(p,...a)=>a.forEach((v,i)=>h(p+2*i,v));
    const call=(p,t)=>{const d=t-p-4;hs(p,0xf000|(d>>12&2047),0xf800|(d>>1&2047));};
    const lit=(p,r,at,v)=>{h(p,0x4800|r<<8|(at-((p+4)&~3))/4);w(at,v);};
    const [base,offset,wrapper,lookup,inner,enqueue,wait,half,mode2,poll,task,table,stop,start]=
        [0x200,0x700,0x800,0x900,0xa00,0xb00,0xc00,0xd00,0xd80,0xe00,0xf00,0x1000,0x1100,0x1200].map(A);
    const counter=0x03000010+d,player=0x03001000+d,song=357,match=d?5:12,duration=d?235:170;
    function row(p,opcode,target){b(p,opcode);w(base+4*opcode,target|1);return {offset:p,opcode,target:target|1};}
    const play={...row(offset+15,21,wrapper),kind:"play-starter-fanfare",params:[2],operands:[song]};
    h(play.offset+1,song);
    const wRec={...row(offset+18,22,wait),kind:"wait-starter-fanfare",params:[],operands:[],nativeYield:{tag:poll|1,width:14}};
    h(wrapper,0xb500);call(wrapper+2,half);hs(wrapper+6,0x0400,0x0c00);call(wrapper+10,lookup);hs(wrapper+14,0x2000,0xbc02,0x4708);
    hs(lookup,0xb500,0x0400,0x0c03,0x2100);lit(lookup+8,2,lookup+32,table);
    hs(lookup+10,0x8810,0x4298,0xd109,0x0608,0x0e00);
    call(lookup+20,inner);call(lookup+24,enqueue);h(lookup+28,0xe00b);
    hs(lookup+36,0x3204,0x3101,0x290d,0xd9ee,0x2000);call(lookup+46,inner);call(lookup+50,enqueue);hs(lookup+54,0xbc01,0x4700);
    h(wait,0xb500);lit(wait+2,1,wait+20,poll|1);call(wait+4,mode2);hs(mode2,0x2202,0x7042,0x6041,0x4770);
    hs(inner,0xb510,0x0600,0x0e04);lit(inner+6,0,inner+24,0x02000200+d);hs(inner+8,0x7800,0x2802,0xd108);
    lit(inner+14,1,inner+28,counter);hs(inner+16,0x20ff,0x8008,0xe010);
    lit(inner+32,0,inner+64,player);call(inner+34,stop);lit(inner+38,0,inner+68,table);
    hs(inner+40,0x00a1,0x1809,0x8808);lit(inner+46,2,inner+72,counter);
    hs(inner+48,0x8849,0x8011);call(inner+52,start);hs(inner+56,0xbc10,0xbc01,0x4700);
    lit(enqueue+2,4,enqueue+32,task|1);
    hs(task,0xb510,0x0600,0x0e04);lit(task+6,1,task+20,counter);hs(task+8,0x8808,0x2800,0xd004,0x3801,0x8008,0xe007);
    lit(task+24,0,task+44,player);call(task+26,stop);call(task+32,start);
    for(let i=0;i<14;i++)hs(table+4*i,i===match?song:280+i,i===match?duration:23+i);
    const reward={kind:"starter-reward-suffix",give:{kind:"starter-give-native",frontier:offset,choice:{}},base,end:base+512,offset,runner:A(0x600),
        frontier:offset+19,half,records:[null,null,null,null,play,wRec],
        fanfare:{song,lookup,table,row:table+4*match,poll:poll|1,mode2,task:task|1}};
    return {rom,reward,h,w,b,A,inner,lookup,wrapper,match,song,duration,task,table,counter};
}
for(const delta of [0,0x444]){
    const f=fixture(delta),prove=(r=f.reward,a)=>m.discover(f.rom,{reward:r},a),q=prove();
    assert.equal(q?.duration,f.duration);assert.equal(q.index,f.match);
    assert.equal(q.scan.length,f.match+1);assert.equal(m.sites(q).size,0);
    assert.deepEqual([...m.sites(q,"valid()").keys()],q.load);
    const g={R:Array(16).fill(0),stack:new Map(),word(a,v){return this.stack.get(a)===v;},
        readProvedCartHalf(a,v){return v;}, ldrh(){return -77;}};
    const make=s=>new Function("g","site","owned",s.slice(s.indexOf("{int[] r=")+1,s.lastIndexOf("}return g.ldrh(p);")+18)
        .replace("int[] r=","const r=").replace(";int p=",";const p=").replaceAll("word(g,","g.word("));
    const run=make(m.source(q));
    g.stack.set(0,q.lookupLink);g.R[3]=f.song;
    for(let i=0;i<=f.match;i++){g.R[1]=i;g.R[2]=q.table+4*i;assert.equal(run(g,0,true),q.scan[i].value);}
    assert.equal(run(g,0,false),-77);
    g.R[1]++;g.R[2]+=4;assert.equal(run(g,0,true),-77);
    g.R[4]=q.index;g.R[1]=q.row;g.R[0]=q.table;g.stack.set(4,q.matchLink);g.stack.set(8,q.lookupLink);
    assert.equal(run(g,1,true),q.song);g.R[0]=q.song;g.R[2]=q.counter;
    assert.equal(run(g,2,true),q.duration);g.stack.delete(4);assert.equal(run(g,2,true),-77);
    assert.equal(prove(f.reward,a=>a===q.row+2),null);
    assert.equal(prove({...f.reward,frontier:f.reward.frontier+1}),null);
    for(const [p,v] of [[f.lookup+16,0x0600],[f.lookup+42,0xd9ec],[f.inner+10,0x2801],[f.inner+40,0x0081],
        [f.inner+48,0x884b],[f.inner+50,0x8010],[f.task+14,0x3802],[q.row+2,0],[q.table,q.song]]){
        const o=f.rom.readUInt16LE(p-R);f.h(p,v);assert.equal(prove(),null);f.h(p,o);
    }
    assert.deepEqual(prove(),q);
    const site=f.lookup+10,address=q.table,value=q.scan[0].value;
    const body=`if (R[2] == 0x${address.toString(16)}u) { R[0] = 0x${value.toString(16)}u; } else { R[0] = gba_ldrh(R[2]+0); }`;
    const firstReader={site,body},protectedFirst=(a,n)=>a===address&&n===2;
    const dq=m.discover(f.rom,{reward:f.reward,firstReader},protectedFirst);
    assert.deepEqual(dq?.delegatedFirst,{...firstReader,address,width:2,value});
    assert.equal(prove(f.reward,protectedFirst),null);
    assert.equal(m.discover(f.rom,{reward:f.reward,firstReader},()=>false),null);
    assert.equal(m.discover(f.rom,{reward:f.reward,firstReader:{...firstReader,site:site+2}},protectedFirst),null);
    assert.equal(m.discover(f.rom,{reward:f.reward,firstReader:{...firstReader,body:body.replace("ldrh","rb")}},protectedFirst),null);
    assert.equal(m.discover(f.rom,{reward:f.reward,firstReader:{...firstReader,body:body.replace("R[0] = 0x","R[1] = 0x")}},protectedFirst),null);
    assert.equal(m.discover(f.rom,{reward:f.reward,firstReader},(a,n)=>protectedFirst(a,n)||a===address+4),null);
    assert.equal(m.discover(f.rom,{reward:f.reward,firstReader},(a,n)=>protectedFirst(a,n)||a===q.row+2),null);
    const dr=make(m.source(dq));
    g.stack.set(0,q.lookupLink);
    g.R[3]=f.song;g.R[1]=0;g.R[2]=q.table;assert.equal(dr(g,0,true),-77);
    g.R[1]=1;g.R[2]=q.table+4;assert.equal(dr(g,0,true),q.scan[1].value);
    g.R[1]=q.index;g.R[2]=q.row;assert.equal(dr(g,0,true),q.song);
    g.R[4]=q.index;g.R[1]=q.row;g.R[0]=q.table;g.stack.set(4,q.matchLink);g.stack.set(8,q.lookupLink);
    assert.equal(dr(g,1,true),q.song);g.R[0]=q.song;g.R[2]=q.counter;assert.equal(dr(g,2,true),q.duration);
    f.h(q.row,q.scan[0].value);f.h(address,q.song);
    const firstMatch={...f.reward,fanfare:{...f.reward.fanfare,row:address}};
    const firstMatchReader={site,body:body.replace(`0x${value.toString(16)}u`,`0x${q.song.toString(16)}u`)};
    assert.equal(m.discover(f.rom,{reward:firstMatch,firstReader:firstMatchReader},protectedFirst),null);
    assert.equal(m.discover(f.rom,{reward:firstMatch})?.index,0);
}
console.log("starter fanfare table: 2 relocated proofs, delegated index 0 and strict remaining fence");

function rivalFixture(d){
    const f=fixture(d),original=f.reward,{base,end,runner}=original,first=m.discover(f.rom,{reward:original});
    // Distinct selectors may use separate object identities with the very
    // same independently authenticated choice and native award table.
    const reward={...original,give:{...original.give},records:original.records.map(x=>x?{...x}:null)};
    const play=f.A(0x2000),messageAt=play-6,waitAt=play-1,source=f.A(0x2400),ctx=0x03007180,bytes=[253,6,31,253,2,255];
    const rec=(at,opcode,kind,target,params,operands)=>{
        f.b(at,opcode);f.w(base+4*opcode,target);return {offset:at,opcode,kind,target,params,operands};
    };
    const message=rec(messageAt,31,"message",f.A(0x1300)|1,[4],[source]),
        wait=rec(waitAt,32,"message-wait",f.A(0x1340)|1,[],[]);
    f.w(messageAt+1,source);bytes.forEach((v,i)=>f.b(source+i,v));
    f.b(play,original.records[4].opcode);f.h(play+1,f.song);f.b(play+3,original.records[5].opcode);
    const dialogue={kind:"starter-rival-dialogue",base,end,runner,reward,frontier:play,
        direct:{offset:messageAt,source,cursor:waitAt},directText:{source,width:bytes.length,end:source+bytes.length},
        records:[null,null,null,null,null,null,message,wait]},
        removal={kind:"rival-removal-state-proof",base,end,runner,ctx,dialogue,followup:{message:{lo:messageAt,hi:waitAt,records:[message,wait]}}},
        mixed={mixedRival:{},buffered:{},direct:true,ctx,base,end,cursor:waitAt,source,bytes,size:{names:[{id:6},{id:2}]}};
    return {...f,first,removal,mixed,play,source};
}
for(const d of [0,0x444]){
    const f=rivalFixture(d),{removal,first,mixed}=f,run=(f,guard)=>m.discoverRival(f.rom,f,guard),q=run(f);
    assert.ok(q);assert.equal(q.first,first);assert.equal(q.removal,removal);
    assert.equal(q.offset,f.play);assert.equal(q.heldCursor,f.play+3);assert.equal(q.frontier,f.play+4);
    assert.deepEqual(q.records.map(x=>x.kind),["play-starter-fanfare","wait-starter-fanfare"]);
    assert.equal(q.records[1].nativeYield,removal.dialogue.reward.records[5].nativeYield);
    assert.equal(run(f,p=>p===q.offset),null);
    // Already-published data is not a new claim for the rival script.
    assert.ok(run(f,p=>p===first.row||p===first.row+2));
    assert.ok(run({...f,removal:{...removal,dialogue:{...removal.dialogue}}}));
    for(const edit of [
        f=>f.removal.dialogue.reward.give.choice={},
        f=>f.removal.followup.message.hi++,
        f=>f.mixed.ctx+=4,
        f=>f.mixed.size.names.reverse(),
        f=>f.mixed.cursor++,
        f=>f.mixed.bytes[1]=2,
        f=>f.h(f.play+1,f.song+1),
        f=>f.b(f.play+3,21),
        f=>f.first.duration++,
        f=>f.h(f.first.table+4,f.song),
        f=>f.h(f.first.row+2,f.duration+1),
        f=>f.first.load[1]+=2,
        f=>f.first.reward.records[5].nativeYield={tag:f.first.reward.fanfare.poll+2,width:14}
    ]){const x=rivalFixture(d);edit(x);assert.equal(run(x),null,edit.toString());}
    f.b(q.frontier,255);assert.deepEqual(run(f),q);
    assert.equal(m.heldCondition(q,""),null);
    const when=new Function("g","owner","return "+m.heldCondition(q,"owner"));
    const g={R:Array(16).fill(0),ok:true,copyStackWordAvailable(v){return this.ok&&v===q.ctx+8-this.R[13];},
        copyStackWord(){return this.cursor;}};
    g.R[13]=0x03007000;g.cursor=q.heldCursor;
    assert.ok(when(g,true));assert.ok(!when(g,false));g.cursor=q.offset;assert.ok(!when(g,true));g.cursor=q.frontier;assert.ok(!when(g,true));
    g.cursor=q.heldCursor;g.ok=false;assert.ok(!when(g,true));
}
console.log("rival second fanfare reuses exact original table/poll: two relocations, scope and mutation negatives");
