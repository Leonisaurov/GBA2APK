"use strict";
const a=require("node:assert/strict"),{prove,emit}=require("../script-lookahead");
const BASE=0x08000000;
for(const [o,ram] of [[0,0x03000340],[0x600,0x02003200]]){
    const r=Buffer.alloc(0x2000),p=0x200+o,q=p+0x100,tag=(BASE+p)|1,site=BASE+q+6,link=(BASE+p+30)|1,
        h=(n,v)=>r.writeUInt16LE(v,n),w=(n,v)=>r.writeUInt32LE(v>>>0,n);
    const ops=(p,...v)=>v.forEach((x,i)=>h(p+2*i,x));
    const lit=(p,reg,pool,val)=>{h(p,0x4800|reg<<8|(pool-((p+4)&~3))/4);w(pool,val);};
    const bl=(p,t)=>{const f=t-p-4;h(p,0xf000|(f>>12&2047));h(p+2,0xf800|(f>>1&2047));};
    ops(p,0xb510,0,0x8dc1,0x2001,0x4008,0x2800,0xd13d,0x2002,0x4008,0x2800,0xd139,0,
        0x6820,0,0,0x0600,0x0e00,0x2801,0xd123,0x6820);
    lit(p+2,0,p+88,ram+0x100);lit(p+22,4,p+92,ram);bl(p+26,q);
    ops(q,0xb500,0x1c02,0x6890,0x7800,0x2803,0xd107,0x7811,0x3901,0x0089,
        0x1c10,0x300c,0x1840,0x6800,0x7800,0x386b,0x0600,0x0e00,0x2801,
        0xd801,0x2001,0xe000,0x2000,0xbc02,0x4708);
    const owner={tag,width:164,contextSlot:ram},proof=prove(r,owner);
    a.deepEqual(proof,{site,returnLink:link});
    a.notEqual(proof.site,BASE+q+26);
    a.equal(prove(r,{...owner,contextSlot:ram+4}),null);
    a.equal(prove(r,{...owner,width:160}),null);
    for(const [at,op] of [[p+4,0x8d81],[p+10,0x2801],[p+12,0xd03d],[p+24,0x6818],
        [p+38,0x6818],[q+2,0x1c03],[q+4,0x68d0],[q+6,0x7840],[q+8,0x2804],
        [q+10,0xd007],[q+22,0x1800],[q+26,0x7801],[q+46,0x4700]]){
        const x=Buffer.from(r);x.writeUInt16LE(op,at);a.equal(prove(x,owner),null);
    }
    const method=new Function("g","R","NativeScriptRecords",emit(proof,0).replace("int ctx","let ctx"));
    for(const [lr,saved,ctx,typed,hit] of [
        [link,link,ram+0x200,true,true],[link,link,ram+0x200,true,false],
        [link+2,link,ram+0x200,false,false],[link,link+2,ram+0x200,false,false],
        [link,link,ram+0x201,false,false],[link,link,0x03007ff8,false,false],
        [link,link,0x04000000,false,false]]){
        const R=Array(16).fill(0x4321),addr=BASE+q+0x80+(hit?0:1);
        R[0]=addr;R[2]=ctx;R[14]=lr;
        const expected=R.slice(),calls=[];
        const g={copyStackWord(off){a.equal(off,0);return saved;},rb(p){calls.push("raw");a.equal(p,addr);return 0x88;}};
        method(g,R,{command0(g,p){calls.push("command");a.equal(p,addr);return hit?0xf2:g.rb(p);}});
        expected[0]=hit?0xf2:0x88;
        a.deepEqual(R,expected);a.deepEqual(calls,typed?(hit?["command"]:["command","raw"]):["raw"]);
    }
}
console.log("PASS two relocated current VM cursor lookaheads, exact wait parent, local guards, and unchanged fallback");
