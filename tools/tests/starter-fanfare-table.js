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
    const wRec={...row(offset+18,22,wait),kind:"wait-starter-fanfare",params:[],operands:[]};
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
    const reward={kind:"starter-reward-suffix",give:{kind:"starter-give-native",frontier:offset},base,end:base+512,offset,
        frontier:offset+19,half,records:[null,null,null,null,play,wRec],
        fanfare:{song,lookup,table,row:table+4*match,poll:poll|1,mode2,task:task|1}};
    return {rom,reward,h,inner,lookup,wrapper,match,song,duration,task,table,counter};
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
