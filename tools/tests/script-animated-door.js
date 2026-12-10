"use strict";
const z=require("node:assert/strict"),{discover,discoverClose}=require("../script-animated-door"),ROM=0x08000000;
for(const [d,op,actor] of [[0,10,3],[0xa00,75,27]]){
    const r=Buffer.alloc(0x7000),p=n=>ROM+d+n;
    const w=(a,n)=>r.writeUInt32LE(n,a-ROM),h=(a,n)=>r.writeUInt16LE(n,a-ROM),b=(a,n)=>r.writeUInt8(n,a-ROM);
    const o=(a,...v)=>v.forEach((x,i)=>h(a+2*i,x));
    const bl=(a,q)=>{const v=q-a-4;o(a,0xf000|(v>>12&2047),0xf800|(v>>1&2047));};
    const lit=(a,i,q,v)=>{const e=q-((a+4)&~3);z(e>=0&&e<1024&&!(e&3));h(a,0x4800|(i<<8)|(e>>2));w(q,v);};
    const base=p(0x100),end=base+0x200,runner=p(0x400),half=p(0x600),word=p(0x650),fork=p(0x700),offset=fork+22,
        s=p(0x1000),v=p(0x1100),sound=p(0x1200),play=p(0x1300),open=p(0x1400),wait=p(0x1500),y=p(0x1600),
        active=p(0x1700),task=p(0x1800),isTask=p(0x1900),data=p(0x1a00),se=p(0x1b00),lookup=p(0x1c00),setup=p(0x1d00),
        create=p(0x1e00),build=p(0x1f00),tile=p(0x2000),bx=p(0x2100),get=p(0x2200),at=p(0x2300),wt=p(0x2400),
        ct=p(0x2500),ft=p(0x2600),arena=0x02005000+d;
    o(runner-16,0x2202,0x7042,0x6041,0x4770);o(runner+12,0xdc02,0x2800,0xd00e,0xe030,0x2802,0xd12e,0x6860,0x2800,0xd00d);
    bl(runner+30,bx);o(bx,0x4700);o(runner+34,0x0600,0x0e00,0x2801,0xd125,0x7060);
    o(s,0xb530,0x1c04,0,0,0x0400,0x0c00,0,0,0x1c05,0x042d,0x0c2d,0x1c20,
        0,0,0x0400,0x0c00,0,0,0x1c04,0x0424,0x3507,0x042d,0x0c2d,0x20e0,0x02c0,0x1824,0x0c24,0x1c28,0x1c21);
    bl(s+4,half);bl(s+12,v);bl(s+24,half);bl(s+32,v);bl(s+58,sound);
    o(s+62,0x0400,0x0c00,0,0,0x1c28,0x1c21,0,0,0x2000,0xbc30,0xbc02,0x4708);bl(s+66,play);bl(s+74,open);
    o(v,0xb510,0x0400,0x0c04,0x1c20);bl(v+8,get);o(v+12,0x2800,0xd001,0x8800,0xe000,0x1c20,0xbc10,0xbc02,0x4708);
    o(wait,0xb500);lit(wait+2,1,wait+32,y|1);bl(wait+4,runner-16);o(wait+8,0x2001,0xbc02,0x4708);
    o(y,0xb500);bl(y+2,active);o(y+6,0x0600,0x2800,0xd001,0x2000,0xe000,0x2001,0xbc02,0x4708);
    o(active,0xb500);lit(active+2,0,active+32,task|1);bl(active+4,isTask);o(active+8,0x0600,0x0e00,0xbc02,0x4708);
    o(sound,0xb500,0x1c03,0x1c0a,0,0x1c19);lit(sound+6,0,sound+44,data);bl(sound+10,se);
    o(sound+14,0x0600,0x2800,0xd003,0x2012,0xe002);o(sound+28,0x20f1,0xbc02,0x4708);
    o(se,0xb510,0x1c04,0x1c08,0x1c11,0,0,0x1c01,0x0409,0x0c09,0x1c20);bl(se+8,tile);bl(se+20,lookup);
    o(se+24,0x2800,0xd003,0x7880,0x0600,0x1600,0xe001,0x2001,0x4240,0xbc10,0xbc02,0x4708);
    o(lookup,0xb500,0x1c02,0x0409,0x0c09,0xe005,0x8810,0x4288,0xd101,0x1c10,0xe004,0x320c,0x6850,
        0x2800,0xd1f6,0x2000,0xbc02,0x4708);o(play,0xb500,0x0400,0x0c01);
    o(open,0xb530,0x1c04,0x1c0d,0x0420,0x1400,0x0429,0x1409);
    o(open+18,0x0600,0x0e00,0,0,0x0600,0x2800,0xd009);lit(open+32,0,open+76,data);
    o(open+34,0x1c21,0x1c2a);bl(open+38,setup);o(open+42,0x0600,0x1600,0xe003);o(open+52,0x2001,0x4240,0xbc30,0xbc02,0x4708);
    o(setup,0xb570,0x1c04,0x1c0d,0x1c16,0x1c28,0x1c31);bl(setup+12,tile);bl(setup+24,lookup);
    o(setup+60,0,0x1c20,0x1c2a,0x1c33);bl(setup+68,create);
    o(create,0xb5f0,0x4647,0xb480,0x1c06,0x1c0d,0x1c17,0x4698);lit(create+14,4,create+88,task|1);
    bl(create+18,isTask);o(create+22,0x0600,0x0e00,0x2801,0xd01a,0x1c20,0x2150);bl(create+34,build);
    o(create+38,0x0600,0x0e00,0x0081,0x1809,0x00c9,0,0x1889,0x818f,0x4642,0x81ca,0x804d,0x0c2a,0x800a,0x80ce,0x0c32,0x808a);
    lit(create+48,2,create+92,arena+8);
    o(isTask,0xb510,0x1c03,0x2200);lit(isTask+6,4,isTask+44,arena);o(isTask+8,0x0090,0x1880,0x00c0,0x1901,0x7908,0x2801,0xd106,0x6808);
    o(build,0xb5f0,0x1c02,0x0609,0x0e09,0x2600,0,0x00b0,0x1980,0x00c5,0x19ec,0x7920,0x2800,0xd112,0x6022,0x71e1);
    lit(build+10,7,build+48,arena);
    [s,wait,at,wt,ct,ft].forEach((x,i)=>w(base+4*(op+i),x|1));
    const records=[0,5,11,16].map((n,i)=>{const opcode=op+4+(i&1);b(fork+n,opcode);return {offset:fork+n,opcode,target:(i&1?ft:ct)|1};});
    const a=offset+6;
    b(offset,op);h(offset+1,12);h(offset+3,34);b(offset+5,op+1);b(a,op+2);h(a+1,actor);w(a+3,p(0x3000));
    b(a+7,op+2);h(a+8,255);w(a+10,p(0x3010));b(a+14,op+3);h(a+15,0);
    const prior={kind:"offline-structure-only",apply:{handler:at|1},wait:{handler:wt|1}};
    const opts={prior,fork:{base,end,runner,offset:fork,frontier:offset,records,readers:{half,word},
        children:[0,1].map(i=>({start:p(0x2e00)+i*18,applies:[{actor},{actor:255}]}))}};
    for(const k of ["readUInt8","readUInt16LE","readUInt32LE"])r[k]=function(n){
        z(n+ROM!==data&&n+ROM!==p(0x3000)&&n+ROM!==a+17,"denied asset or continuation read");return Buffer.prototype[k].call(this,n);};
    const x=discover(r,opts);z(x);z.equal(x.frontier,a);z.equal(x.child.continuation,a+17);
    z.deepEqual(x.records.map(c=>[c.kind,c.operands]),[["animated-door-open",[12,34]],["animated-door-wait",[]]]);
    z.deepEqual(x.targets,[s|1,wait|1,y|1]);
    for(const [a,x,n=2] of [[s+42,0x0c2c],[s+66,0],[wait+32,y+3,4],[runner+42,0x2701],[y+10,0xd002],
        [active+32,(task+2)|1,4],[sound+44,data+12,4],[open+76,data+12,4],[build+48,arena+40,4],
        [create+88,task+5,4],[create+92,arena+12,4],[lookup+20,0x4289],[offset+1,0x4000],
        [offset+6+8,254],[offset+6+15,1],[offset+6+10,p(0x3000),4]]){
        const bad=Buffer.from(r);bad.writeUIntLE(x,a-ROM,n);z.equal(discover(bad,opts),null);
    }
    const sClose=p(0x3100),closeBody=p(0x3200),closeSetup=p(0x3300),metatile=p(0x3400),tagCheck=p(0x3420);
    const phase=[0x3480,0x3490,0x34a0,0x34b0].map(p),closeAt=a+17;
    for(const k of ["readUInt8","readUInt16LE","readUInt32LE"])delete r[k];
    bl(open+14,metatile);bl(open+22,tagCheck);
    lit(setup+48,1,setup+88,phase[0]);lit(setup+60,1,setup+92,phase[1]);
    w(base+4*(op+6),sClose|1);b(closeAt,op+6);h(closeAt+1,12);h(closeAt+3,34);b(closeAt+5,op+1);
    o(sClose,0xb530,0x1c05,0,0,0x0400,0x0c00,0,0,0x1c04,0x0424,0x0c24,0x1c28,
        0,0,0x0400,0x0c00,0,0,0x1c01,0x0409,0x3407,0x0424,0x0c24,0x20e0,0x02c0,0x1809,0x0c09,0x1c20,
        0,0,0x2000,0xbc30,0xbc02,0x4708);
    bl(sClose+4,half);bl(sClose+12,v);bl(sClose+24,half);bl(sClose+32,v);bl(sClose+56,closeBody);
    o(closeBody,0xb530,0x1c04,0x1c0d,0x0420,0x1400,0x0429,0x1409);bl(closeBody+14,metatile);
    o(closeBody+18,0x0600,0x0e00,0,0,0x0600,0x2800,0xd009);bl(closeBody+22,tagCheck);
    lit(closeBody+32,0,closeBody+76,data);o(closeBody+34,0x1c21,0x1c2a,0,0,0x0600,0x1600,0xe003);
    bl(closeBody+38,closeSetup);o(closeBody+52,0x2001,0x4240,0xbc30,0xbc02,0x4708);
    o(closeSetup,0xb570,0x1c04,0x1c0d,0x1c16,0x1c28,0x1c31,0,0,0x1c01,0x0409,0x0c09,0x1c20,0,0,
        0x1c02,0x1c14,0x2a00,0xd102,0x2001,0x4240,0xe010,0x78d0,0x2800,0xd005,0,0x1c10,0xe004);
    bl(closeSetup+12,tile);bl(closeSetup+24,lookup);lit(closeSetup+48,1,closeSetup+88,phase[2]);
    lit(closeSetup+60,1,closeSetup+92,phase[3]);o(closeSetup+62,0x1c20,0x1c2a,0x1c33,0,0,0x0600,0x1600,0xbc70,0xbc02,0x4708);
    bl(closeSetup+68,create);
    const common={base,end,runner},owner={id:actor},taskProof={};
    const opening=discover(r,opts),priorMap={...common,kind:"offline-map-movement-shape",owner,task:taskProof,object:{id:actor}};
    const walk={...common,offset:a,frontier:closeAt,
        streams:opening.child.applies.map(m=>({apply:m.address,object:{id:m.actor},owner,task:taskProof,movement:{start:m.motion,end:m.motion+2}})),
        records:[...opening.child.applies.map(m=>({offset:m.address,opcode:op+2,target:at|1,
            kind:"apply-paired-movement",operands:[m.actor,m.motion]})),
            {offset:a+14,opcode:op+3,target:wt|1,kind:"wait-last-paired-movement"}]};
    const closeOpts={opening,walk,priorMap,readers:{half,word}};
    for(const k of ["readUInt8","readUInt16LE","readUInt32LE"])r[k]=function(n){
        z(![data,...phase,p(0x3000),closeAt+6].includes(n+ROM),"no asset or follow-on read");return Buffer.prototype[k].call(this,n);};
    const closed=discoverClose(r,closeOpts);z(closed);z.equal(closed.frontier,closeAt+6);
    z.deepEqual(closed.targets,[sClose|1,wait|1,y|1]);
    z.deepEqual(closed.records.map(q=>[q.kind,q.operands]),[["animated-door-close",[12,34]],["animated-door-wait",[]]]);
    for(const [k,value,size=2] of [[closeAt+1,13],[closeAt+3,35],[closeAt,op,1],[closeAt+5,op+2,1],
        [sClose+40,0x3408],[sClose+50,0x1808],[closeBody+76,data+4,4],[closeSetup+88,phase[0],4],
        [closeSetup+92,phase[2],4],[closeSetup+68,0],[walk.records[2].offset+1,255]]){
        const bad=Buffer.from(r);bad.writeUIntLE(value,k-ROM,size);z.equal(discoverClose(bad,closeOpts),null);
    }
    z.equal(discoverClose(r,{...closeOpts,walk:{...walk,streams:[]}}),null);
    z.equal(discoverClose(r,{...closeOpts,walk:{...walk,frontier:closeAt+1}}),null);
    z.equal(discoverClose(r,{...closeOpts,priorMap:{...priorMap,owner:{id:actor}}}),null);

}
console.log("PASS two relocated door waits retain same native task and arena; mirrored native close, 60 negatives, no asset grants");
