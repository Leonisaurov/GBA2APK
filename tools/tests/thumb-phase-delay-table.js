"use strict";
const t=require("node:assert/strict"),{prove,emit}=require("../thumb-phase-delay-table"),B=0x08000000;
const fs=require("node:fs"),path=require("node:path"),animationFenceModule=require("../cart-interval-fence"),
    actorWaitModule=require("../actor-wait-countdown"),{translateThumb}=require("../arm");
// Execute the actual late-phase publication corridor against synthetic
// original Thumb blocks, so the test detects regressions from stage order.
const source=fs.readFileSync(path.join(__dirname,"../recompiler.js"),"utf8");
const stages=["    if(actorWaitArms.length){","    for(const source of new Set(phaseDelayRows.map(p=>p.source))){"]
    .map(mark=>{
        const from=source.lastIndexOf(mark),to=source.indexOf("\n    }",from);
        t.ok(from>=0&&to>from,"late phase reader integration corridor");
        return {from,body:source.slice(from,to+6)};
    }).sort((a,b)=>a.from-b.from);
const integrate=new Function("rom","phaseDelayModule","phaseDelayRows","actorWaitModule","actorWaitArms",
    "animationFenceModule","animationFence","blocks","ROM_BASE","translateThumb","romU16",stages.map(s=>s.body).join("\n"));
function fixture(z){
    const r=Buffer.alloc(0x2000),at=p=>B+z+p,H=(p,...vs)=>vs.forEach((x,i)=>r.writeUInt16LE(x,z+p+2*i)),
        W=(p,x)=>r.writeUInt32LE(x,z+p),
        L=(p,q)=>{const d=q-p-4;H(p,0xf000|(d>>12&2047),0xf800|(d>>1&2047));},
        lit=(p,i,q,v)=>{H(p,0x4800|(i<<8)|((q-((p+4)&~3))/4));W(q,v);};
    const main=0x300,peer=main+0x140,phase1=main+96,phase2=peer+96,bank=0x900,asset=0x800,rng=0xb00,set=0xb40,
        one=[32,52,96,164,212].map(x=>at(main+x)+1),two=[32,52,96,156,188,264,312].map(x=>at(peer+x)+1);
    for(const [i,x] of [...one,...two].entries())W(bank+4*i,x);
    H(asset,8,22,110,700);
    H(rng,0x4a04,0x6811,0x4804,0x4348,0x4904,0x1840,0x6010,0x0c00,0x4770);
    H(set,0x8681,0x4770);
    H(phase1,0xb5f0,0x1c06,0x1c0f);H(phase1+10,0x0600,0x2800,0xd012);
    lit(phase1+16,4,phase1+64,at(asset));L(phase1+18,rng);
    H(phase1+22,0x2503,0x1c29,0x4001,0x0049,0x1909,0x2000,0x5e09,0x1c38);L(phase1+38,set);
    H(phase2,0xb570,0x1c0e);H(phase2+8,0x0600,0x2800,0xd012);
    lit(phase2+14,5,phase2+48,at(asset));L(phase2+16,rng);
    H(phase2+20,0x2403,0x1c21,0x4001,0x0049,0x1949,0x2000,0x5e09,0x1c30);L(phase2+36,set);
    const scope=(base,phaseCount)=>({base,reg:2,address:2,baseRegister:3,provedPhase:true,phaseCount});
    const old=0xc00,ready=0xc80,thunk=0xcd0,vector=0xce0,arena=0x02001200+z;
    W(rng+20,arena+0x1800);W(rng+24,13);W(rng+28,9);
    H(old,0xb570,0x1c0e);L(old+4,ready);H(old+8,0x0600,0x2800,0xd012);
    lit(old+14,5,old+48,at(asset));L(old+16,rng);
    H(old+20,0x2403,0x1c21,0x4001,0x0049,0x1949,0x2000,0x5e09,0x1c30);L(old+36,set);
    H(old+40,0x8634,0x2001,0xe003);H(old+52,0x2000,0xbc70,0xbc02,0x4708);
    H(ready,0xb530,0x1c04,0x1c0d);lit(ready+6,1,ready+44,at(vector));
    H(ready+8,0x7f20,0x0080,0x1840,0x2232,0x5ea9,0x6800,0x0089,0x1809,0x680a,0x1c20,0x1c29);
    L(ready+30,thunk);H(thunk,0x4710);H(ready+34,0x0600,0x2800,0xd103,0x2000,0xe006);
    H(ready+48,0x20ff,0x7720,0x2000,0x8668,0x2001,0xbc30,0xbc02,0x4708);
    const arm={entry:at(old)|1,spriteBase:arena,slots:16,stride:68,returnLink:at(old+0x60)|1};
    return {r,H,W,L,at,phase1,phase2,asset,rng,set,bank,old,arm,phases:{banks:new Map([[at(bank),one],[at(bank+20),two]]),
        sites:new Map([[at(main+12),scope(at(bank),5)],[at(peer+12),scope(at(bank+20),7)]])}};
}
let rejects=0;
for(const z of [0,0x300]){
    const f=fixture(z),got=prove(f.r,f.phases);
    t.deepEqual(got,[{site:f.at(f.phase1+34),baseReg:4,link:f.at(f.phase1+22)|1,source:f.at(f.asset),values:[8,22,110,700]},
        {site:f.at(f.phase2+32),baseReg:5,link:f.at(f.phase2+20)|1,source:f.at(f.asset),values:[8,22,110,700]}]);
    for(const blocked of [false,true]){
        const fence=animationFenceModule.cartridgeFence(f.r.length),assets=f.at(f.asset),
            sites=[f.at(f.old+32),...got.map(q=>q.site)];
        if(blocked)fence.protect(assets+2,2);
        const original=at=>`  ${translateThumb(0x5e09,at,null)}`;
        const blocks=sites.map(at=>({key:at|1,lines:[`  /* 0x${at.toString(16)}: ldrsh */`,original(at)]}));
        integrate(f.r,{emit},got,actorWaitModule,[f.arm],animationFenceModule,fence,blocks,B,translateThumb,
            off=>f.r.readUInt16LE(off));
        if(blocked){
            t.deepEqual(blocks.map(b=>b.lines[1]),sites.map(original));
        }else{
            t.match(blocks[0].lines[1],/copyStackWord\(12\)/);
            for(const b of blocks)t.match(b.lines[1],/readProvedCartHalf/);
            t.equal(fence.intersects(assets,8),true);
        }
    }
    for(const edit of [
        x=>x.W(x.phase2+48,x.at(x.asset+2)),x=>x.H(x.phase2+20,0x2404),x=>x.H(x.phase1+34,0x5a09),
        x=>x.H(x.asset+4,2),x=>x.H(x.asset+6,0xffff),x=>x.H(x.set,0x86c1),x=>x.H(x.rng+2,0x6818),
        x=>x.L(x.phase2+16,x.rng+2),x=>x.W(x.bank+8,x.at(x.phase2)+1)
    ]){
        const f=fixture(z);edit(f);t.deepEqual(prove(f.r,f.phases),[],edit.toString());rejects++;
    }
    t.deepEqual(prove(f.r,f.phases,x=>x===f.at(f.asset)),[]);rejects++;
    for(const p of got){
        const body=emit(p).replace(/\(short\)(g\.readProvedCartHalf\(R\[1\],\d+\))/g,"signed($1)");
        const run=new Function("g","R","signed",body);
        for(const [lane,delta,base,link,typed] of [
            [0,0,p.source,p.link,true],[2,0,p.source,p.link,true],[6,0,p.source,p.link,true],
            [1,0,p.source,p.link,false],[8,0,p.source,p.link,false],[2,2,p.source,p.link,false],
            [2,0,p.source+2,p.link,false],[2,0,p.source,p.link+2,false]
        ]){
            const R=Array(16).fill(0);R[0]=delta;R[1]=p.source+lane;R[p.baseReg]=base;R[14]=link;
            const calls=[],g={readProvedCartHalf(addr,v){calls.push(["typed",addr,v]);return 0xffff;},
                ldrsh(addr){calls.push(["raw",addr]);return 17;}};
            run(g,R,x=>(x<<16)>>16);
            t.equal(R[1],typed?-1:17);
            t.deepEqual(calls,typed?[["typed",p.source+lane,p.values[lane/2]]]:[["raw",p.source+lane+delta]]);
        }
    }
}
console.log("four exact signed phase delays: two relocations, guarded runtime reads and "+rejects+" rejection controls");
