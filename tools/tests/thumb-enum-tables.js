"use strict";
const assert=require("node:assert/strict"),{prepare}=require("../thumb-enum-tables");
const ROM=0x08000000;
for(const [bits,reader,writer,table,base,index,out] of [
    [2,0x200,0x350,0x490,2,1,1],[3,0x2a2,0x3c2,0x674,3,6,5]
]){
    const rom=Buffer.alloc(0x800),count=1<<bits,data=Array.from({length:count},(_,i)=>(i+1)%count);
    const h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v,p);
    data.forEach((x,i)=>w(table+4*i,x));
    const cmp=0x4280|out,store=0x6140|(7<<3)|out;
    for(const [at,end] of [[reader,cmp],[writer,store]]){
        const pool=(at+24)&~3,lit=at+6;
        h(at,0x1c00|(4<<3)|index);
        h(at+2,((32-bits)<<6)|(index<<3)|index);
        h(at+4,0x0800|((30-bits)<<6)|(index<<3)|index);
        h(lit,0x4800|(base<<8)|((pool-((lit+4)&~3))/4));w(pool,ROM+table);
        h(at+8,0x5800|(index<<6)|(base<<3)|out);
        h(at+10,end);h(at+12,0xd102);
    }
    const proof=prepare(rom);
    assert.deepEqual([...proof.tables],[[ROM+table,data]]);
    assert.deepEqual([...proof.sites.keys()],[ROM+reader+8,ROM+writer+8]);
    assert.match(proof.sites.get(ROM+reader+8),new RegExp(`R\\[${index}\\]==${4*(count-1)}`));
    for(const mutate of [
        r=>r.writeUInt16LE(0x4280,writer+10),
        r=>r.writeUInt16LE(0x46c0,reader+12),
        r=>r.writeUInt16LE(0x0800|((31-bits)<<6)|(index<<3)|index,writer+4),
        r=>r.writeUInt32LE(count,table+4),
        r=>r.writeUInt32LE(ROM+table+2,(reader+24)&~3),
    ]){
        const bad=Buffer.from(rom);mutate(bad);assert.equal(prepare(bad).sites.size,0);
    }
}
console.log("PASS relocated bounded enum tables with independent compare and store, and rejecting mutations");
for(const [f,list,slot,values] of [
    [0x220,0x482,0x02000510,[0x101,0x205,0x0012,0xffff]],
    [0x2a2,0x674,0x03003190,[0x1901,0x03,0x0312,0x225,0xffff]]
]){
    const rom=Buffer.alloc(0x900),h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v,p),
        pool=(f+48)&~3,ref=(p,reg,q)=>h(p,0x4800|(reg<<8)|((q-((p+4)&~3))/4));
    [0xb510,0,0x2100,0x5641,0x0209,0x7840,0x0600,0x1600,0x1840,0x0400,0x0c03,0,
        0x8810,0,0x4288,0xd012,0x1c0c,0x1c11,0x8810,0x4298,0xd108,0x2001,0xe00c].forEach((v,i)=>h(f+2*i,v));
    [0x3102,0x3202,0x8808,0x42a0,0xd1ee,0x2000,0xbc10,0xbc02,0x4708].forEach((v,i)=>h(f+60+2*i,v));
    for(const [d,reg,j,v] of [[2,0,0,slot],[22,2,4,ROM+list],[26,1,8,65535]]){
        ref(f+d,reg,pool+j);w(pool+j,v);
    }
    values.forEach((x,i)=>h(list+2*i,x));
    const proof=prepare(rom);
    assert.deepEqual(proof.memberships.get(ROM+list),values);
    assert.deepEqual([...proof.sites.keys()],[24,36,64].map(d=>ROM+f+d));
    for(const m of [x=>x.writeUInt16LE(0xff00,list+2*values.length-2),
        x=>x.writeUInt16LE(0x8811,f+36),x=>x.writeUInt32LE(0x04000000,pool),
        x=>x.writeUInt16LE(0xd1ef,f+68),x=>x.writeUInt16LE(values[0],list+2)]){
        const bad=Buffer.from(rom);m(bad);assert.equal(prepare(bad).memberships.size,0);
    }
}
console.log("PASS sentinel-terminated composite IDs with bounded halfword reads");
for(const [f,list,test,n] of [[0x1c0,0x582,0x310,1],[0x244,0x668,0x3da,3]]){
    const rom=Buffer.alloc(0x900),h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v,p),
        seq=(p,v)=>v.forEach((o,i)=>h(p+2*i,o)),pool=(f+80)&~3,testPool=(test+64)&~3,
        ref=(p,r,pool,v)=>{h(p,0x4800|r<<8|(pool-((p+4)&~3))/4);w(pool,v);},
        call=(p,q)=>{const d=q-p-4;seq(p,[0xf000|(d>>12&2047),0xf800|(d>>1&2047)]);};
    seq(f,[0xb570,0x2400]);call(f+4,test+72);h(test+72,0x4770);
    ref(f+8,1,pool,ROM+list);
    seq(f+10,[0x8808,0x2800,0xd01b,0x8848,0x2800,0xd018,0x1c0d,0x1cae,0x00a1,
        0x1948,0x8800,0x1989,0x8809]);call(f+36,test);
    seq(f+40,[0x0600,0x0e00,0x2801,0xd10b,0x1c60,0x0600,0x0e04,0x00a1,0x1948,0x8800,
        0x2800,0xd003,0x1988,0x8800,0x2800,0xd1e8,0xbc70,0xbc01,0x4700]);
    seq(test,[0xb5f0,0x0400,0x0c04,0x0409,0x0c0d,0x2300]);
    ref(test+12,6,testPool,0x03005000);seq(test+14,[0x6832,0x0099,0x1850,0x27a6,0x00bf,0x19c0,0x8800,0x42a0,0xd111]);
    seq(test+44,[0x0400,0x0c00,0x1941]);ref(test+50,0,testPool+4,512+4*n);
    seq(test+52,[0x4281,0xdd21]);
    const records=Array.from({length:n},(_,i)=>[4+i*3,1+i]).flat().concat([0,0]);seq(list,records);
    const proof=prepare(rom);
    assert.deepEqual(proof.memberships.get(ROM+list),records);
    assert.deepEqual([...proof.sites.keys()],[10,16,30,34,58,66].map(d=>ROM+f+d));
    for(const m of [x=>x.writeUInt16LE(0, list+2),x=>x.writeUInt16LE(1000,list),
        x=>x.writeUInt16LE(0x8808,f+16),x=>x.writeUInt16LE(0x2800,test+52),
        x=>x.writeUInt16LE(1,list+4*n)]){
        const bad=Buffer.from(rom);m(bad);assert.equal(prepare(bad).memberships.size,0);
    }
}
console.log("PASS independently typed halfword-pair catalogs with zero-pair termination");
for(const [f,base,arena,n,m] of [[0x200,0x690,0x02001530,3,5],[0x288,0x7a2,0x03006000,6,7]]){
    const rom=Buffer.alloc(0x980),h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v,p),
        seq=(p,v)=>v.forEach((o,i)=>h(p+2*i,o)),pool=(f+120)&~3,
        ref=(p,r,at,v)=>{h(p,0x4800|r<<8|(at-((p+4)&~3))/4);w(at,v);};
    const first=0x340,second=first+n*2+4,fill=second+m*2,tail=fill+m*2;
    seq(f-4,[0xb5f0,0x2400]);h(f+30,0x2400);h(f+62,0x2400);
    for(const [d,count,start,src] of [[0,n,first,base],[32,m,second,base+2*n]]){
        ref(f+d,5,pool,arena);ref(f+d+2,3,pool+4+d/8,start);ref(f+d+4,2,pool+12+d/8,ROM+src);
        seq(f+d+6,[0x6829,0x0060,0x18c9,0x1809,0x1880,0x8800,0x8008,0x1c60,0x0400,0x0c04,
            0x2c00|count-1,0xd9f3]);
    }
    const fillCode=f+64;
    ref(fillCode,0,pool,arena);h(fillCode+2,0x4684);ref(fillCode+4,7,pool+20,fill);
    ref(fillCode+6,0,pool+24,65535);h(fillCode+8,0x1c05);ref(fillCode+10,6,pool+28,tail);
    seq(fillCode+12,[0x4660,0x6802,0x0063,0x19d1,0x18c9,0x8808,0x4328,0x8008,0x1992,0x18d2,
        0x8810,0x4328,0x8010,0x1c60,0x0400,0x0c04,0x2c00|m-1,0xd9ed]);
    const values=Array.from({length:n+m},(_,i)=>0x102+i*73);seq(base,values);
    const proof=prepare(rom);
    assert.deepEqual(proof.memberships.get(ROM+base),values.slice(0,n));
    assert.deepEqual(proof.memberships.get(ROM+base+2*n),values.slice(n));
    assert.deepEqual([...proof.sites.keys()],[ROM+f+16,ROM+f+48]);
    for(const edit of [x=>x.writeUInt32LE(ROM+base+2*n+2,pool+16),x=>x.writeUInt16LE(0x8001,f+50),
        x=>x.writeUInt32LE(0xff00,pool+24),x=>x.writeUInt32LE(second-2,pool+8),
        x=>x.writeUInt16LE(0xd9ee,fillCode+46)]){
        const bad=Buffer.from(rom);edit(bad);assert.equal(prepare(bad).memberships.size,0);
    }
}
console.log("PASS dual bounded halfword initializers and shared arena fill");
for(const [f,base,count,setter] of [[0x272,0x5c8,4,0x420],[0x320,0x6a4,7,0x512]]){
    const rom=Buffer.alloc(0xa00),h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v,p);
    const seq=(p,v)=>v.forEach((x,i)=>h(p+2*i,x)),pool=(f+142)&~3;
    const ref=(p,r,q,v)=>{h(p,0x4800|(r<<8)|((q-((p+4)&~3))/4));w(q,v);};
    const call=(p,q)=>{const d=q-p-4;seq(p,[0xf000|(d>>12&2047),0xf800|(d>>1&2047)]);};
    seq(f,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0x2200]);ref(f+12,0,pool,ROM+base);
    seq(f+14,[0x4682,0x2100|count+24,0x0089,0x1c0d,0x00d0,0x1a80,0x0080,0x1c01,0x4451,
        0x4688,0x4651,0x3108,0x1847]);
    ref(f+40,1,pool+4,ROM+base+16);
    seq(f+42,[0x1846,0x2400,0x3201,0x4691,0x4640,0x1901,0x7808,0x28ff,0xd003,0x7809,0x1868]);
    for(const [d,i] of [[68,0x1939],[84,0x1931]])seq(f+d,[i,0x7808,0x28ff,0xd003,0x7809,0x1868]);
    for(const d of [64,80,96])call(f+d,setter);
    seq(f+100,[0x1c60,0x0600,0x0e04,0x2c07,0xd9e1,0x4649,0x0608,0x0e02,0x2a00|count-1,
        0xd9ce,0xbc38,0x4698,0x46a1,0x46aa,0xbcf0,0xbc01,0x4700]);
    seq(setter,[0xb510,0x0400,0x0c04,0x1c20]);call(setter+8,setter+64);h(setter+64,0x4770);
    seq(setter+12,[0x1c02,0x2a00,0xd006,0x2007,0x4020,0x2101,0x4081,0x7810,0x4301,0x7011,
        0x2000,0xbc10,0xbc02,0x4708]);
    const ids=[];
    for(let i=0;i<count;i++)for(let j=0;j<28;j++){
        const v=j>=24?0x7b:(j%8===i?j+10:255);rom[base+i*28+j]=v;
        if(j<24)ids.push(v);
    }
    const x=prepare(rom);
    assert.deepEqual(x.flagSets.get(ROM+base),ids);
    assert.deepEqual([...x.sites.keys()],[54,60,70,76,86,92].map(d=>ROM+f+d));
    assert.equal(x.flagSets.get(ROM+base).includes(0x7b),false);
    const router=0x850,routePool=0x908;
    seq(router,[0xb570,0x24ff,0x2200]);ref(router+6,6,routePool,ROM+base-4);
    ref(router+8,0,routePool+4,0x03005008);
    seq(router+10,[0x6803,0x2504,0x575d,0x00d0,0x1a80,0x0080,0x1981,0x2000,0x5608,0x42a8,0xd107,
        0x7849,0x0609,0x1609,0x2005,0x5618,0x4281,0xd100,0x1c14,0x1c50,0x0600,0x0e02,0x2a00|count-1,
        0xd9ea,0x2cff,0xd00f]);
    call(router+86,f);seq(router+94,[0xbc70,0xbc01,0x4700]);
    for(let i=0;i<count;i++){rom[base+28*i-4]=i%2;rom[base+28*i-3]=i%2;}
    const world=[{groups:[0,2],records:Array(7).fill(null)}];
    assert.match(prepare(rom,world).sites.get(ROM+router+32),/g.rb/);
    assert.equal(prepare(rom).sites.has(ROM+router+26),false);
    const wrong=Buffer.from(rom);wrong[base-4]=3;
    assert.equal(prepare(wrong,world).sites.has(ROM+router+26),false);
    for(const edit of [x=>x.writeUInt32LE(ROM+base+24,pool+4),x=>x.writeUInt16LE(0xd9e2,f+108),
        x=>x.writeUInt16LE(0x7010,setter+30),x=>x.writeUInt16LE(0x2a20,f+116),
        x=>x.writeUInt16LE(0x1900,f+52)]){
        const bad=Buffer.from(rom);edit(bad);assert.equal(prepare(bad).flagSets.size,0);
    }
}
console.log("PASS counted flag-vector rows with excluded non-flag tails");
for(const [f,base,arena,slot] of [[0x210,0x5e4,0x02002700,0x03006120],[0x286,0x668,0x03002200,0x02006820]]){
    const rom=Buffer.alloc(0x900),h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v,p),
        seq=(p,v)=>v.forEach((o,i)=>h(p+2*i,o)),pool=(f+47)&~3,writer=f+72;
    seq(f,[0,0,0x6802,0x6850,0x6891,0x6018,0x6059,0,0x6841,0x6800,0x6050,0x6091,0,0,
        0x6841,0x6800,0x6010,0x6051,0,0x6010,0x6051,0x4770]);
    for(const [i,[at,r,x]] of [[0,3,arena],[2,0,slot],[14,0,arena+8],[24,2,arena+16],
        [26,0,ROM+base],[36,2,arena+24]].entries()){
        const q=pool+4*i;h(f+at,0x4800|r<<8|(q-((f+at+4)&~3))/4);w(q,x);
    }
    seq(writer,[0xb530,0x9c03,0x9d04,0x7001,0x7042,0x7083,0x0624,0x1624,0x8084,
        0x062d,0x162d,0x80c5,0xbc30,0xbc01,0x4700]);
    w(base,0xffffff);w(base+4,0xffffffff);
    assert.deepEqual([...prepare(rom).sites.keys()],[ROM+f+28,ROM+f+30]);
    for(const m of [x=>x.writeUInt32LE(arena+32,pool+20),x=>x.writeUInt32LE(0xffffffff,base),
        x=>x.writeUInt16LE(0x80c4,writer+22),x=>x.writeUInt32LE(0x04000000,pool)]){
        const bad=Buffer.from(rom);m(bad);assert.equal(prepare(bad).sites.size,0);
    }
}
console.log("PASS shared null coordinate template and exact record field widths");
for(const [f,caller,base,n] of [[0x274,0x340,0x5d0,2],[0x302,0x3f2,0x68a,4]]){
    const rom=Buffer.alloc(0x980),h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v,p);
    const seq=(p,v)=>v.forEach((o,i)=>h(p+2*i,o)),pool=(f+78)&~3;
    const ref=(p,r,a,v)=>{h(p,0x4800|r<<8|(a-((p+4)&~3))/4);w(a,v);};
    const call=(p,q)=>{const d=q-p-4;seq(p,[0xf000|(d>>12&2047),0xf800|(d>>1&2047)]);};
    seq(f,[0xb510,0x1c02]);ref(f+4,0,pool,0x03005120);
    seq(f+6,[0x6800,0x2104,0x5641,0x0209,0x7940,0x0600,0x1600,0x1840,0x0400,0x0c03,0x8810]);
    ref(f+28,1,pool+4,65535);seq(f+30,[0x4288,0xd00e,0x1c0c,0x1c11,0x8808,0x4298,0xd105,0x2001,0xe008]);
    seq(f+56,[0x3102,0x8808,0x42a0,0xd1f2,0x2000,0xbc10,0xbc02,0x4708]);
    const first=Array.from({length:n},(_,i)=>0x100*i+7).concat(65535),end=base+first.length*2;
    seq(base,first);h(end,65535);
    for(const [p,a] of [[caller,base],[caller+30,end]]){
        h(p,0xb500);ref(p+2,0,(p+16)&~3,ROM+a);call(p+4,f);seq(p+8,[0xbc02,0x4708]);
    }
    const proof=prepare(rom);
    assert.deepEqual(proof.memberships.get(ROM+base),first);
    assert.deepEqual(proof.memberships.get(ROM+end),[65535]);
    assert.deepEqual([...proof.sites.keys()],[26,38,58].map(a=>ROM+f+a));
    for(const m of [x=>x.writeUInt16LE(0xd1f3,f+62),x=>x.writeUInt16LE(0x4700,caller+10),
        x=>x.writeUInt16LE(0x8007,base)]){
        const bad=Buffer.from(rom);m(bad);assert.equal(prepare(bad).memberships.has(ROM+base),false);
    }
}
console.log("PASS literal-backed composite ID query with explicit empty lists");
for(const [f,sourceArena,storage,n] of [[0x220,0x840,0x02003458,8],[0x2a2,0x884,0x03006640,5]]){
    const b=Buffer.alloc(0xa00),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const seq=(p,v)=>v.forEach((x,i)=>h(p+2*i,x)),pool=(f+36)&~3,e=f+0x60,epool=(e+40)&~3;
    const l=(p,r,q,v)=>{h(p,0x4800|r<<8|(q-((p+4)&~3))/4);w(q,v);};
    h(f,0xb5f0);l(f+2,4,pool,ROM+sourceArena);l(f+4,3,pool+4,storage);
    seq(f+6,[0x2200|n-1,0x1c19,0x1c20,0xc8e0,0xc1e0,0x330c,0x3a01,0x2a00,0xdaf7,
        0x2000,0xbcf0,0xbc02,0x4708]);
    l(e,1,epool,storage);seq(e+2,[0x7ac8,0x2800,0xd00b,0x1c60,0x0600,0x0e04,0x2c00|n-1,
        0xd806,0x0060,0x1900,0x0080,0x1840,0x7ac0,0x2800,0xd1f3]);
    w(sourceArena+12,0xfeedbeef); // must not be consumed by the repeated initializer.
    assert.match(prepare(b).sites.get(ROM+f+12),/R\[0\]\+=12/);
    for(const m of [x=>x.writeUInt32LE(1,sourceArena+8),x=>x.writeUInt32LE(storage+4,epool),
        x=>x.writeUInt16LE(0x2c01,e+14),x=>x.writeUInt16LE(0x1c18,f+10)]){
        const bad=Buffer.from(b);m(bad);assert.equal(prepare(bad).sites.has(ROM+f+12),false);
    }
}
console.log("PASS repeated zero-record initialization with independent slot-counter proof");
for(const [f,base,n,len] of [[0x224,0x660,3,6],[0x2c2,0x720,4,7]]){
    const b=Buffer.alloc(0xa00),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const seq=(p,v)=>v.forEach((x,i)=>h(p+2*i,x)),pool=(f+104)&~3,g=f+28,copy=f+138;
    const l=(p,r,q,v)=>{h(p,0x4800|r<<8|(q-((p+4)&~3))/4);w(q,v);};
    const bl=(p,q)=>{const d=q-p-4;seq(p,[0xf000|(d>>12&2047),0xf800|(d>>1&2047)]);};
    l(f,0,pool,ROM+base);seq(f+2,[0x7811,0x0089,0x1809,0x6808,0x2100,0x2200|len]);bl(f+14,copy);
    seq(f+18,[0xbc10,0xbc01,0x4700]);
    seq(g,[0xb570,0x0600,0x0e02,0x2a00|len-1,0xd818]);
    l(g+10,1,pool,ROM+base);l(g+12,0,pool+4,0x02005271);
    seq(g+14,[0x7800,0x0080,0x1840,0x6801,0x0050,0xe00a]);seq(g+36,[0x1d21,0x1851]);
    l(g+40,0,pool+4,0x02005271);seq(g+42,[0x7800,0x6809,0x0040,0x1840,0x8800]);
    seq(copy,[0xb570,0x1c05,0x0609,0x0e0c,0x0612,0x0e16,0x42b4,0xd209,0x8828,0x1c21]);
    bl(copy+20,copy+44);h(copy+44,0x4770);
    seq(copy+24,[0x3502,0x1c60,0x0600,0x0e04,0x42b4,0xd3f5,0xbc70,0xbc01,0x4700]);
    const a=base-2*n*len;
    for(let i=0;i<n;i++){w(base+4*i,ROM+a+2*len*i);for(let j=0;j<len;j++)h(a+2*(i*len+j),0x1200+i*7+j);}
    const proof=prepare(b);
    assert.equal(proof.memberships.size,n);
    assert.match(proof.sites.get(ROM+g+20),/g.rw/);
    assert.match(proof.sites.get(ROM+copy+16),/NativeThumbEnumTables.member/);
    for(const m of [x=>x.writeUInt16LE(0x2201,f+12),x=>x.writeUInt16LE(0xd3f6,copy+34),
        x=>x.writeUInt32LE(ROM+a+2,base+4),x=>x.writeUInt16LE(0x0041,g+46)]){
        const bad=Buffer.from(b);m(bad);assert.equal(prepare(bad).memberships.size,0);
    }
}
console.log("PASS repeated mode lookup and independently counted row copy");
for(const [f,bank,widths] of [[0x240,0x640,[8,12,8,4]],[0x2b2,0x710,[2,9,3,7,11]]]){
    const b=Buffer.alloc(0x880),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p),
        pool=(f+40)&~3,shifts=bank+4*widths.length;
    const seq=(p,v)=>v.forEach((x,i)=>h(p+2*i,x)),l=(p,r,a,v)=>{h(p,0x4800|r<<8|(a-((p+4)&~3))/4);w(a,v);};
    seq(f,[0xb500,0x1c02,0x0609,0x0e0b,0x2b00|widths.length-1,0xd808]);
    l(f+12,1,pool,ROM+bank);seq(f+14,[0x0098,0x1840,0x6800,0x4002]);
    l(f+22,0,pool+4,ROM+shifts);seq(f+24,[0x1818,0x7800,0x40c2,0x1c10,0xbc02,0x4708]);
    let shift=0;
    for(const [i,width] of widths.entries()){b[shifts+i]=shift;w(bank+4*i,(2**width-1)<<shift);shift+=width;}
    const proof=prepare(b);
    assert.deepEqual([...proof.sites.keys()],[ROM+f+18,ROM+f+26]);
    assert.match(proof.sites.get(ROM+f+26),/g.rb/);
    for(const m of [x=>{x[shifts+1]--;},x=>x.writeUInt32LE(5,bank),
        x=>x.writeUInt16LE(0x4102,f+28),x=>x.writeUInt32LE(ROM+shifts+1,pool+4)]){
        const bad=Buffer.from(b);m(bad);assert.equal(prepare(bad).sites.size,0);
    }
}
console.log("PASS disjoint packed-field masks tied to their exact logical shifts");
for(const [f,bank,mask] of [[0x1b0,0x540,1],[0x220,0x667,4]]){
    const b=Buffer.alloc(0x900),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p),
        seq=(p,v)=>v.forEach((x,i)=>h(p+2*i,x)),pool=(f+24)&~3;
    seq(f,[0xb500,0x0600,0x0e00,0,0x1840,0x7801,0x2000|mask,0x4008,0x2800,0xd103,0x2000,0xe002]);
    h(f+6,0x4900|(pool-((f+10)&~3))/4);w(pool,ROM+bank);
    seq(f+28,[0x2001,0xbc02,0x4708]);b[bank]=mask;b[bank+31]=2;b[bank+255]=8;
    const proof=prepare(b);
    assert.equal(proof.bitBanks.get(ROM+bank)[3][7]>>>0,0x80000000);
    assert.equal(proof.bitBanks.get(ROM+bank)[31-Math.clz32(mask)][0],1);
    assert.match(proof.sites.get(ROM+f+10),/bitByte/);
    for(const m of [x=>x.writeUInt8(3,bank+255),x=>x.writeUInt16LE(0x2003,f+12),
        x=>x.writeUInt16LE(0x0c00,f+4),x=>x.writeUInt32LE(0x02005000,pool)]){
        const bad=Buffer.from(b);m(bad);assert.equal(prepare(bad).bitBanks.size,0);
    }
}
console.log("PASS full byte-domain flag banks encoded as bounded logical bitsets");
for(const [f,bank,call] of [[0x25c,0x685,0x502],[0x302,0x790,0x538]]){
    const b=Buffer.alloc(0x900),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v,p);
    const seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v));
    const pool=(f+75)&~3,lit=(p,r,q,k)=>{h(p,0x4800|r<<8|(q-((p+4)&~3))/4);w(q,k);};
    seq(f,[0xb530,0x0600,0x0e00,0x0612,0x0e12,0x1c0b,0x3329,0x2500,0x575d,0x8c4c]);
    lit(f+20,3,pool,0x02001302);
    seq(f+22,[0x1b64,0x881b,0x18e4,0x3408,0x23ff,0x401c,0x0924,0x2310,0x1b1b,0x045b]);
    lit(f+42,4,pool+4,ROM+bank);
    seq(f+44,[0x1900,0x0c1b,0x7800,0x181b,0x18d2,0x3143,0x700a,0xbc30,0xbc01,0x4700]);
    seq(call-8,[0x7ae8,0x0900,0x1c21,0x2201]);
    const rel=f-call-4;seq(call,[0xf000|(rel>>12&2047),0xf800|(rel>>1&2047)]);
    for(let i=0;i<16;i++)b[bank+i]=i^0x1b;
    const site=x=>prepare(x).sites.get(ROM+f+48);
    assert.match(site(b),new RegExp((ROM+bank+15).toString(16)+"\\?20"));
    assert.ok(!site(b).includes((ROM+bank+16).toString(16)));
    for(const edit of [x=>x.writeUInt16LE(0x08c0,call-6),x=>x.writeUInt16LE(0x6800,f+48),
        x=>x.writeUInt16LE(0x604a,f+56),x=>x.writeUInt32LE(ROM+f,pool+4)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(site(bad),undefined);
    }
}
console.log("PASS all sixteen entries of the independently scoped positional lookup");
for(const [f,bank,get] of [[0x324,0x650,0x7c0],[0x382,0x716,0x806]]){
    const b=Buffer.alloc(0x930),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v));
    const pool=(f+74)&~3,gp=(get+12)&~3;
    const lit=(p,r,q,k)=>{h(p,0x4800|r<<8|(q-((p+4)&~3))/4);w(q,k);};
    lit(f,1,pool,ROM+bank+16);
    seq(f+2,[0x7ae2,0x0612,0x0f10,0x1840,0x7800,0x1c2c,0x3442,0x213f,0x4001,0x7823,0x2040,0x4240,0x4018,0x4308,0x7020]);
    lit(f+32,0,pool+4,ROM+bank);
    seq(f+34,[0x0f12,0x1812,0x2003,0x7811,0x4001,0x0089,0x796a,0x200d,0x4240,0x4010,0x4308,
        0x7168,0xbc30,0xbc01,0x4700]);
    lit(get,1,gp,ROM+bank);seq(get+2,[0x1840,0x7800,0x4770]);
    for(let i=0;i<16;i++){b[bank+i]=i%3;b[bank+16+i]=i*3;}
    const scopes=rom=>prepare(rom).sites;
    assert.deepEqual([...scopes(b).keys()].sort((a,b)=>a-b),[ROM+f+10,ROM+f+40,ROM+get+4]);
    assert.match(scopes(b).get(ROM+f+10),/R\[0\].*g\.rb\(R\[0\]\)/);
    for(const edit of [x=>x.writeUInt16LE(0x0ed0,f+6),x=>x.writeUInt8(4,bank+15),
        x=>x.writeUInt8(64,bank+31),x=>x.writeUInt32LE(ROM+bank+17,pool)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(scopes(bad).size,0);
    }
}
console.log("PASS paired nibble flag columns and independent bounded aliases");
for(const [f,scan,bound,bank] of [[0x280,0x340,0x540,0x790],[0x2c6,0x3a0,0x5b2,0x834]]){
    const b=Buffer.alloc(0xa00),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v));
    const call=(p,t)=>{const x=t-p-4;seq(p,[0xf000|x>>12&2047,0xf800|x>>1&2047]);};
    const pool=(f+72)&~3;
    seq(f,[0xb530,0xb082,0x1c04,0x1c0d,0x4800|(pool-((f+12)&~3))/4,0x6841,0x6800,0x9000,0x9101,0x1c20]);
    w(pool,ROM+bank);call(f+20,scan);
    seq(f+24,[0x0600,0x0e02,0x2a00,0xd013,0x78a1,0x0788,0x2800,0xdb14,0x2003,0x4240,0x4008,0x2102,0x4308,
        0x70a0,0x1e50,0x0080,0x4468,0x6829,0x6800,0x4301,0x6029]);
    seq(scan,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0x1c05,0x7968]);call(scan+0x32,bound);
    seq(scan+0x130,[0x2000,0xbc38,0x4698,0x46a1,0x46aa,0xbcf0,0xbc02,0x4708]);
    seq(bound,[0xb510,0x0600,0x0e04,0x1c20]);
    seq(bound+12,[0x0600,0x2800,0xd001,0x2001,0xe008,0x1c20]);
    seq(bound+28,[0x0600,0x2800,0xd101,0x2000,0xe000,0x2002,0xbc10,0xbc02,0x4708]);
    w(bank,16);w(bank+4,64);
    const sites=x=>prepare(x).sites;
    assert.match(sites(b).get(ROM+f+10),/\?64:g\.rw/);
    assert.match(sites(b).get(ROM+f+12),/\?16:g\.rw/);
    for(const edit of [x=>x.writeUInt32LE(48,bank+4),x=>x.writeUInt16LE(0x2004,bound+38),
        x=>x.writeUInt16LE(0x1ed0,f+52),x=>x.writeUInt32LE(ROM+f,pool)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(sites(bad).has(ROM+f+12),false);
    }
}
console.log("PASS positional stack flag pairs and rejecting selectors");
for(const [first,second,obj,bank,scale] of [[0x2a0,0x2ee,0x41c,0x6a4,4],[0x31a,0x3a0,0x49a,0x750,2]]){
    const b=Buffer.alloc(0x900),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v,p);
    const seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v));
    const lit=(p,r,q)=>{h(p,0x4800|r<<8|(q-((p+4)&~3))/4);w(q,ROM+bank);};
    for(const [f,s] of [[first,0],[second,scale]]){
        seq(f,[0xb510,0x0600,0,0x0d80,0x18c0,0x8803,...(s?[0x001b|s<<6]:[]),
            0x880c,0x191b,0x800b,0x8840,...(s?[s<<6]:[]),
            0x8811,0x1840,0x8010,0xbc10,0xbc01,0x4700]);
        lit(f+4,3,(f+40)&~3);
    }
    seq(obj,[0x0609,0,0x0d89,0x1889,0x880a,0x0053,0x18d2,0x8c03,0x18d2,0x8402,
        0x8849,0x004a,0x1889,0x8c42,0x1889,0x8441,0x4770]);lit(obj+2,2,(obj+44)&~3);
    const data=[[0,0],[-1,-1],[0,1],[1,-1],[0,-1],[1,1],[-1,0],[-1,1],[1,0]].flat().map(v=>v&65535);
    seq(bank,data);h(bank+36,0x1234);
    const sign=obj+72;
    seq(sign+2,[0x0d80,0x1845,0x2000,0x5e29,0x2900,0xdd04]);
    seq(sign+38,[0x2002,0x5e29,0x2900,0xdd04]);lit(sign,1,(sign+56)&~3);
    const seen=x=>prepare(x),proof=seen(b);
    assert.deepEqual(proof.memberships.get(ROM+bank),data);
    for(const p of [first+10,first+18,second+10,second+20,obj+8,obj+20,sign+8,sign+40])assert.ok(proof.sites.has(ROM+p));
    assert.match(proof.sites.get(ROM+sign+40),/,true\)/);
    for(const mutate of [x=>x.writeUInt16LE(2,bank+34),x=>x.writeUInt16LE(0xffff,bank),
        x=>x.writeUInt16LE(0x0040,second+22),x=>x.writeUInt32LE(ROM+first,(first+40)&~3)]){
        const bad=Buffer.from(b);mutate(bad);assert.equal(seen(bad).memberships.has(ROM+bank),false);
    }
    const brokenAlias=Buffer.from(b);brokenAlias.writeUInt16LE(0x4444,obj+32);
    assert.ok(seen(brokenAlias).memberships.has(ROM+bank));assert.equal(seen(brokenAlias).sites.has(ROM+obj+20),false);
}
console.log("PASS all nine signed coordinate pairs, relocated scoped aliases, and invalid selector/record evidence");
for(const [f,test,bank,s] of [[0x278,0x4a2,0x68c,1],[0x2ce,0x50c,0x758,-1]]){
    const rom=Buffer.alloc(0x900),h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v>>>0,p);
    const seq=(p,v)=>v.forEach((x,i)=>h(p+2*i,x));
    const lit=(p,r,q,v)=>{h(p,0x4800|r<<8|((q-((p+4)&~3))/4));w(q,v);};
    const pool=(f+72)&~3,p=f+16;
    seq(f,[0xb530,0,0x680c,0x2100,0x5e63,0,0x00c0,0x1881,0x6809,0x3107,0x185b,0x2502,
        0x5f61,0x3204,0x1880,0x6800,0x3007,0x1809,0x1c18]);
    lit(f+2,1,pool,0x03004520);lit(f+10,2,pool+4,ROM+bank);
    const d=test-f-42;seq(f+38,[0xf000|d>>12&2047,0xf800|d>>1&2047,0x2101,0x4249,0x4288,0xd006,0x2001,0xe005]);
    seq(test,[0xb5f0,0x4647,0xb480,0x1c07,0x4688,0x2f00,0xdb18,0x4901,0x680a,0x4297,0xda14,0x4640,0x2800,0xdb11,0x6848]);
    const data=[[0,0],[s,0],[-s,0],[s,1],[-s,-1],[0,1],[0,-1],[s,-1],[-s,1]].flat();
    data.forEach((v,i)=>w(bank+4*i,v));w(bank+72,0xfedcba98);
    const sites=x=>prepare(x).sites,k=ROM+p,result=sites(rom);
    assert.match(result.get(k),new RegExp((ROM+bank+8).toString(16)+"\\?"+s+":"));
    assert.match(result.get(k+14),new RegExp((ROM+bank+68).toString(16)+"\\?1:g.rw"));
    assert.ok(!result.get(k).includes((ROM+bank+72).toString(16)));
    for(const edit of [x=>x.writeUInt32LE(256,bank+68),x=>x.writeUInt32LE(0,bank+8),
        x=>x.writeUInt16LE(0x3214,f+26),x=>x.writeUInt16LE(0xd814,test+20)]){
        const bad=Buffer.from(rom);edit(bad);assert.equal(sites(bad).has(k),false);
    }
}
console.log("PASS complete signed word coordinate grids and both axes at relocated map-query sites");
for(const [f,fn,bank,count,mask] of [[0x1e0,0x350,0x674,4,0x4000],[0x272,0x430,0x788,8,0x8000]]){
    const b=Buffer.alloc(0x900),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v,p);
    const seq=(p,v)=>v.forEach((x,i)=>h(p+2*i,x)),pool=(f+58)&~3,p=f+12;
    const lit=(p,r,q,v)=>{h(p,0x4800|r<<8|(q-((p+4)&~3))/4);w(q,v);};
    seq(f,[0x9887,0x1c54,0x9983,0x9102,0x0040,0,0x5a08,0x9001,0xa8e4,0x3098,0,0x4469,0x9b81]);
    lit(p-2,1,pool,ROM+bank);lit(p+8,1,pool+4,0x13e0);
    const d=fn-(p+18);seq(p+14,[0xf000|d>>12&2047,0xf800|d>>1&2047]);
    seq(fn,[0xb5f0,0xaf03,0xb098,0x9110,0x0005,0x68be,0x7a34,0xa81d,0x7004,0x7ca9,0xa81e,0x7001,
        0x940c,0x428c,0xd000,0xe2ec,0x201f,0x4010]);
    for(let i=0;i<count;i++)h(bank+2*i,mask+i);
    h(bank+2*count,0x1350);
    const inspect=x=>prepare(x),v=inspect(b);
    assert.deepEqual(v.memberships.get(ROM+bank),Array.from({length:count},(_,i)=>mask+i));
    assert.match(v.sites.get(ROM+p),/member\(g,R\[1\]\+R\[0\]/);
    for(const m of [x=>x.writeUInt16LE(mask+5,bank+4),x=>x.writeUInt16LE(0x5a09,p),
        x=>x.writeUInt16LE(0x1c09,p+10),x=>x.writeUInt16LE(0x200f,fn+32),
        x=>x.writeUInt32LE(0x401,pool+4)]){
        const bad=Buffer.from(b);m(bad);assert.equal(inspect(bad).memberships.has(ROM+bank),false);
    }
}
console.log("PASS ordinal halfword attribute columns for independent stack and renderer layouts");
for(const [atlas,fn,base,stride,imm,shift] of [[0x258,0x210,0x780,32,3,1],[0x310,0x2c6,0x8c4,48,4,2]]){
    const b=Buffer.alloc(0x1100),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v,p);
    const seq=(p,v)=>v.forEach((x,i)=>h(p+2*i,x)),n=(imm<<shift)+1;
    const literal=(p,r,q,v)=>{h(p,0x4800|r<<8|(q-((p+4)&~3))/4);w(q,v);};
    const bl=(p,t)=>{const d=t-p-4;seq(p,[0xf000|d>>12&2047,0xf800|d>>1&2047]);};
    seq(fn,[0xb500,0x0400,0x0c01,0x2000|imm,shift<<6,0x4281,0xd801,0x1c08,0xe000,0x2000,0xbc02,0x4708]);
    seq(atlas,[0xb500,0x0400,0x0c00]);bl(atlas+6,fn);
    seq(atlas+10,[0x0400,0x0c00,0x2100|stride,0x4348,0,0x1840,0xbc02,0x4708]);
    literal(atlas+18,1,atlas+32,ROM+base);
    const schema=[[2,1],[3,1],[6,2],[10,2],[16,4],[24,1]];
    const reads=[];
    for(const [i,[off,width]] of schema.entries()){
        const f=atlas+48+44*i,mul=f+18;
        seq(f,[0xb510,0x0400,0x0c00]);literal(f+6,4,(f+36)&~3,ROM+base);bl(f+8,fn);
        seq(f+12,[0x0400,0x0c00,0x2100|stride,0x4348]);
        const pad=width===4?off:0,extra=width===4;
        seq(mul+2,[(extra?0x3400|pad:0x1900),...(extra?[0x1900]:[]),([0,0x7800,0x8800,0,0x6800][width])|((off-pad)/width)<<6,
            0xbc10,0xbc02,0x4708]);
        reads.push(mul+(extra?6:4));
        for(let j=0;j<n;j++){
            const p=base+stride*j+off,v=width===4?ROM+0x600+(j%3)*4:7+2*j+i;
            if(width===4)w(p,v);else if(width===2)h(p,v);else b[p]=v;
        }
    }
    const inspect=x=>prepare(x),proof=inspect(b).recordBanks.get(ROM+base);
    assert.equal(proof.stride,stride);assert.equal(proof.n,n);
    assert.deepEqual([...proof.values.keys()],schema.map(x=>x[0]));
    assert.equal(proof.values.get(16).column.at(-1),ROM+0x600+(n-1)%3*4);
    assert.equal(proof.values.get(6).column.at(-1),9+2*(n-1));
    reads.forEach(a=>assert.match(inspect(b).sites.get(ROM+a),/NativeThumbEnumTables.record/));
    for(const edit of [x=>x.writeUInt16LE(0xd800,fn+12),x=>x.writeUInt16LE(0x1c00,atlas+20),
        x=>x.writeUInt16LE(0x6801,reads[4]),x=>x.writeUInt32LE(0x8017000,base+16),
        x=>x.writeUInt16LE(0x8840,reads[3])]){
        const bad=Buffer.from(b);edit(bad);assert.equal(inspect(bad).recordBanks.has(ROM+base),false);
    }
    const dst=process.argv[2];if(dst){
        const fs=require("fs"),dir=dst+"/"+n;fs.mkdirSync(dir,{recursive:true});
        const all=inspect(b);require("../thumb-enum-tables").emit(dir,all.memberships,all.flagSets,all.bitBanks,all.recordBanks);
    }
}
console.log("PASS normalized strided catalogs across independently typed widths, schema field offsets and bounds guards");
