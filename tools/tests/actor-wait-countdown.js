"use strict";
const assert=require("node:assert/strict"),{prepare,proveArms}=require("../actor-wait-countdown");
const B=0x08000000;
for(const [bias,arena] of [[0,0x03001200],[0x600,0x02008200]]){
    const r=Buffer.alloc(0x2000),p=0x180+bias,ready=p+0x80,rng=p+0x120,leaf=p+0x180,
        thunk=p+0x1a0,vector=p+0x220,table=p+0x280,expected=[7,23,131,0x1234],seed=arena+0x1800;
    const h=(p,v)=>r.writeUInt16LE(v,p),w=(p,v)=>r.writeUInt32LE(v>>>0,p),
        op=(p,...seq)=>seq.forEach((x,i)=>h(p+2*i,x)),
        bl=(s,t)=>{const d=t-s-4;h(s,0xf000|((d>>12)&2047));h(s+2,0xf800|((d>>1)&2047));},
        lit=(p,reg,q,v)=>{const d=q-((p+4)&~3);assert(d>=0&&(d&3)===0&&d<1024);h(p,0x4800|reg<<8|d/4);w(q,v);};
    op(p,0xb570,0x1c0e,0,0,0x0600,0x2800,0xd012,0,0,0,0x2403,0x1c21,0x4001,0x0049,0x1949,0x2000,0x5e09,0x1c30,
        0,0,0x8634,0x2001,0xe003,0,0,0,0x2000,0xbc70,0xbc02,0x4708);
    bl(p+4,ready);lit(p+14,5,p+48,B+table);bl(p+16,rng);bl(p+36,leaf);
    op(ready,0xb530,0x1c04,0x1c0d,0,0x7f20,0x0080,0x1840,0x2232,0x5ea9,0x6800,0x0089,0x1809,0x680a,0x1c20,0x1c29,
        0,0,0x0600,0x2800,0xd103,0x2000,0xe006,0,0,0x20ff,0x7720,0x2000,0x8668,0x2001,0xbc30,0xbc02,0x4708);
    lit(ready+6,1,ready+44,B+vector);bl(ready+30,thunk);op(thunk,0x4710);
    op(rng,0,0x6811,0,0x4348,0,0x1840,0x6010,0x0c00,0x4770);
    lit(rng,2,rng+20,seed);lit(rng+4,0,rng+24,13);lit(rng+8,1,rng+28,9);
    op(leaf,0x8681,0x4770);
    op(table,...expected,0x6543,0x7780);
    const arm={entry:(B+p)|1,spriteBase:arena,slots:16,stride:68,returnLink:(B+p+0x40)|1};
    const d=prepare(r,[arm],(addr,n)=>{
        assert.equal(n,8);assert.equal(addr,B+table);return false;
    });
    assert.deepEqual(d.plans,[{site:B+p+32,base:B+table,bytes:8}]);
    assert.equal(d.sites.size,1);
    assert.equal(prepare(r,[arm]).sites.size,0);
    assert.equal(prepare(r,[arm],()=>true).sites.size,0);
    assert.equal(prepare(r,[],()=>false).sites.size,0);
    assert.equal(prepare(r,[arm,arm],()=>false).sites.size,0);
    const otherArm={...arm,returnLink:arm.returnLink+8},paired=prepare(r,[arm,otherArm],()=>false);
    assert.equal(paired.sites.size,1);
    assert.equal(prepare(r,[arm,{...otherArm,stride:72}],()=>false).sites.size,0);
    const candidate=paired.sites.get(B+p+32)
        .replace("int sprite","let sprite").replace("int link","let link")
        .replace(/\(short\)g.readProvedCartHalf\(R\[1\],(\d+)\)/g,"(g.readProvedCartHalf(R[1],$1)<<16>>16)");
    const run=(offset,v,change,overlay,savedLink=arm.returnLink)=>{
        const R=[];R[1]=B+table+offset;R[5]=B+table;R[6]=arena+68;R[0]=0;R[4]=3;R[14]=(B+p+20)|1;
        if(change)change(R);
        const saved=R.slice();let calls=0;
        new Function("g","R",candidate)({
            copyStackWord(o){assert.equal(o,12);return savedLink;},
            readProvedCartHalf(a,value){assert.equal(a,R[1]);assert.equal(value,v);calls++;return overlay??value;},
            ldrsh(a){assert.equal(a,R[1]+R[0]);calls++;return -77;}
        },R);
        saved[1]=overlay===undefined?v:(overlay<<16>>16);
        assert.deepEqual(R,saved);assert.equal(calls,1);
    };
    expected.forEach((v,i)=>run(i*2,v));
    run(4,expected[2],undefined,undefined,otherArm.returnLink);
    run(4,-77,undefined,undefined,otherArm.returnLink+2);
    run(4,expected[2],undefined,0xfffe); // an overlay does not inherit the positive range
    for(const d of [-2,1,8,10])run(d,-77);
    run(0,-77,R=>R[5]+=8);run(0,-77,R=>R[6]++);run(0,-77,R=>R[6]+=16*68);
    run(0,-77,R=>R[0]=2);run(0,-77,R=>R[14]-=2);run(0,-77,R=>R[4]=7);
    for(const [a,v] of [[p+12,0xd112],[p+20,0x2407],[p+26,0x0089],[p+32,0x5a09],
        [ready+40,0x2001],[thunk,0x4718],[rng+12,0x6011],[rng+14,0x0c40],
        [leaf,0x86c1],[table+4,0],[table+2,0xffff]]){
        const copy=Buffer.from(r);copy.writeUInt16LE(v,a);
        assert.equal(prepare(copy,[arm],()=>false).sites.size,0);
    }
    const neighbor=Buffer.from(r);neighbor.writeUInt16LE(0xffff,table+8);
    assert.deepEqual([...prepare(neighbor,[arm],()=>false).sites],[...d.sites]);
    // Supply a proved-phase catalog fixture, then independently verify
    // that the scheduler and reset writer really nominate its two wrappers.
    const a=0x700+bias,bank=0x1000+bias,owner=a+0x180,dispatchVeneer=a+0x200,
        scheduler=0xb00+bias,reset=0xc00+bias,move=0xd00+bias,
        obj=arena+0x1500,animateVeneer=scheduler+0x78;
    for(let j=0;j<2;j++){
        const x=a+68*j,y=x-36;
        op(x,0xb510,0,0x2430,0x5f0a,0x0092,0x18d2,0x6812,0,0,0x0600,0x0e00,0xbc10,0xbc02,0x4708);
        lit(x+2,3,x+28,B+bank+28*j);bl(x+14,dispatchVeneer);
        op(y,0xb500,0x1c01,0x202e,0x5e0a,0x00d0,0x1880,0x0080,0x4a03,0x1880,0x4a03,0,0,0xbc01,0x4700);
        lit(y+14,2,y+28,obj);lit(y+18,2,y+32,(B+x)|1);bl(y+20,owner);
        w(move+4*(3+j*12),(B+y)|1);
    }
    op(dispatchVeneer,0x4710);op(animateVeneer,0x4708);op(owner,0x4770);
    op(scheduler,0xb5f0,0x2600,0x2701,0x0130,0x1980,0x0080,0,
        0x1844,0x1c25,0x353e,0x7829,0x1c38,0x4008,0x2800,0xd00b,0x69e1,0x1c20);
    lit(scheduler+12,1,scheduler+72,arena);bl(scheduler+34,animateVeneer);
    op(scheduler+54,0x1c70,0x0600,0x0e06,0x2e3f,0xd9e2,0xbcf0,0xbc01,0x4700);
    op(reset,0xb510,0x4684,0x0609,0x0e09,0x2300,0x7181,0x3021,0x7003,0x3001,0x7003,0,
        0x4660,0x7902,0x0110,0x1880,0x0080,0x1c22,0x321c,0x1880,0,
        0x0089,0x1889,0x6809,0x6001,0x4660,0x7901,0x0108,0x1840,0x0080,0x1900,
        0x8603,0xbc10,0xbc01,0x4700);
    lit(reset+20,4,reset+68,arena);lit(reset+38,2,reset+72,B+move);
    const one=[1,3,arm.entry,7,9,11,13],two=[1,3,arm.entry,7,9,15,13];
    [one,two].forEach((rows,j)=>rows.forEach((x,i)=>w(bank+28*j+4*i,x)));
    const phase={sites:new Map([0,1].map(j=>[B+a+12+68*j,{base:B+bank+28*j,reg:2,address:2,baseRegister:3,provedPhase:true}])),
        banks:new Map([[B+bank,one],[B+bank+28,two]])};
    const from=proveArms(r,phase);
    assert.deepEqual(from,[0,1].map(j=>({entry:arm.entry,spriteBase:arena,slots:64,stride:68,returnLink:(B+a+18+68*j)|1})));
    assert.equal(prepare(r,from,()=>false).sites.size,1);
    assert.deepEqual(proveArms(r,{...phase,sites:new Map([...phase.sites].slice(0,1))}),[]);
    for(const [at,v,width=2] of [[reset+60,0x8643],[reset+50,0x7941],[reset+46,0x6041],
        [scheduler+62,0x2e3e],[a+68+4,0x2434],[move+15*4,0,4],[reset+68,obj,4]]){
        const copy=Buffer.from(r);
        if(width===4)copy.writeUInt32LE(v,at);else copy.writeUInt16LE(v,at);
        assert.deepEqual(proveArms(copy,phase),[]);
    }

}
console.log("PASS original relocated actor wait selector, signed overlay/ordinary fallback, exact owner and adjacent exclusion");
