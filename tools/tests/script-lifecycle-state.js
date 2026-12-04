"use strict";
const z=require("node:assert/strict"),{discover}=require("../script-lifecycle-state"),ROM=0x08000000;
for(const [delta,op,variable,value] of [[0,7,0x4055,1],[0xa00,80,0x41a5,7]]){
    const r=Buffer.alloc(0x5000),p=a=>ROM+delta+a;
    const b=(a,v)=>r.writeUInt8(v,a-ROM),h=(a,v)=>r.writeUInt16LE(v,a-ROM),w=(a,v)=>r.writeUInt32LE(v,a-ROM);
    const o=(a,...v)=>v.forEach((n,i)=>h(a+2*i,n));
    const bl=(a,q)=>{const v=q-a-4;o(a,0xf000|(v>>12&2047),0xf800|(v>>1&2047));};
    const lit=(a,i,c,v)=>{const d=c-((a+4)&~3);z(d>=0&&d<1024&&!(d&3));h(a,0x4800|(i<<8)|(d>>2));w(c,v);};
    const base=p(0x100),end=base+0x200,runner=p(0x400),va=p(0x560),jmp=p(0x590),lock=p(0x600),cb=p(0x660),st=p(0x700),wfn=p(0x750),
        before=p(0x900),warpPC=before+5,root=p(0x980),alternate=p(0x9a0),head=p(0xa00),list=p(0xb00),
        hstart=p(0xc00),layout=p(0xd00),worldTable=p(0xe00),groupRow=p(0xf00),header=hstart+28,live=0x02004000+delta;
    const [lockOp,stateOp,warpOp,varOp]=[op,op+1,op+2,op+3];
    [lock,st,wfn,va].forEach((a,i)=>w(base+4*(op+i),a|1));
    o(runner-16,0x2202,0x7042,0x6041,0x4770);
    o(runner+12,0xdc02,0x2800,0xd00e,0xe030,0x2802,0xd12e,0x6860,0x2800,0xd00d);
    bl(runner+30,jmp);o(jmp,0x4700);o(runner+34,0x0600,0x0e00,0x2801,0xd125,0x7060);
    o(lock,0xb510,0x1c04);lit(lock+16,1,lock+48,cb|1);o(lock+18,0x1c20);bl(lock+20,runner-16);
    o(lock+24,0x2001,0xe002);o(lock+32,0x2000,0xbc10,0xbc02,0x4708);
    lit(st,2,st+32,live+2);lit(st+2,3,st+36,live);o(st+4,0x8819,0x8011,0x6881,0x780a,0x801a,0x3101,0x6081,0x2000,0x4770);
    b(before,varOp);h(before+1,variable);h(before+3,value);
    b(warpPC,warpOp);b(warpPC+1,0);b(warpPC+2,1);b(warpPC+3,255);
    b(root,lockOp);b(root+1,stateOp);b(root+2,value+10);b(root+3,0xff);
    b(head,3);w(head+1,alternate);b(head+5,2);w(head+6,list);b(head+10,0);
    h(list,variable);h(list+2,value+1);w(list+4,alternate);h(list+8,variable);h(list+10,value);w(list+12,root);h(list+16,0);
    const row=[layout,0,head,0,0,0,0];row.forEach((v,i)=>w(header+4*i,v));
    w(worldTable,groupRow);w(groupRow+4,header);
    const common={base,end,runner};
    const state={...common,offset:before,frontier:warpPC,
        records:[{kind:"var",offset:before,opcode:varOp,target:va|1,operands:[variable,value]}]};
    const warp={...common,offset:warpPC,records:[{kind:"map-warp-explicit",offset:warpPC,opcode:warpOp,target:wfn|1}],
        destination:{group:0,number:1,index:1,header,layout}};
    const engine={...common,catalog:{kinds:new Map([[lockOp,{kind:"lock",target:lock|1,params:[],nativeYield:{tag:cb|1,width:34}}]])}};
    const world={base:worldTable,offsets:[groupRow],groups:[0],headerBegin:hstart,records:[[],row],layouts:new Map([[layout,{}]]),
        triggers:new Map([[head,{addr:head,tag:3,target:alternate}],[head+5,{addr:head+5,tag:2,target:list}],[head+10,{addr:head+10,tag:0,target:0}]]),
        predicates:new Map([[list,{addr:list,lhs:variable,rhs:value+1,target:alternate}],
            [list+8,{addr:list+8,lhs:variable,rhs:value,target:root}],[list+16,{addr:list+16,lhs:0,rhs:0,target:0}]])};
    const opts={warp,state,engine,worldPlans:[world]};
    for(const key of ["readUInt8","readUInt16LE","readUInt32LE"])r[key]=function(a){
        z(![root+3-ROM,alternate-ROM].includes(a),"unowned command/alternate branch read");return Buffer.prototype[key].call(this,a);};
    const a=discover(r,opts);z(a);z.equal(a.offset,root);z.equal(a.frontier,root+3);
    z.deepEqual(a.owner,{kind:2,header,trigger:head+5,list,predicate:list+8,variable,value,root});
    z.deepEqual(a.reader,{at:st+10,reg:2,src:1});z.deepEqual(a.targets,[lock|1,cb|1,st|1]);
    z.deepEqual(a.records.map(c=>[c.kind,c.operands]),[["lock",[]],["save-replace-lifecycle-state",[value+10]]]);
    for(const [at,v,n] of [[list+10,value+1,2],[list+12,alternate,4],[list+16,1,2],[head+5,3,1],
        [head+6,alternate,4],[head+10,6,1],[header+8,alternate,4],[worldTable,groupRow+4,4],
        [lock+48,(cb+2)|1,4],[st+32,live+4,4],[st+8,0x6882,2],[st+10,0x780b,2],[st+12,0x8019,2],
        [runner+42,0x0e01,2],[before+3,value+1,2],[warpPC+3,0,1]]){
        const bad=Buffer.from(r);bad.writeUIntLE(v,at-ROM,n);z.equal(discover(bad,opts),null);
    }
    z.equal(discover(r,{...opts,worldPlans:[world,world]}),null);
    z.equal(discover(r,{...opts,state:{...state,records:[...state.records,...state.records]}}),null);
}
console.log("PASS two relocated kind-2 roots, 36 negative provenance controls, no actor/script beyond prefix");
