"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),dir=process.argv[2];
const {inspect}=require("../local-thumb-dispatch"),ROM=0x08000000;
for(const [i,rd,base,n,pad,adr,bound] of [
    [0,0,1,2,0],[1,3,4,5,4],[2,5,6,9,8],
    [3,0,1,4,4,false,true],[4,5,6,6,0,true,true],[5,3,4,3,0,true,false],
]){
    const buf=Buffer.alloc(2048);
    const w=(at,x)=>buf.writeUInt32LE(x>>>0,at),h=(at,x)=>buf.writeUInt16LE(x,at);
    w(0,0xea00007e);buf[0xb2]=0x96;
    w(0x200,0xe59f0000);w(0x204,0xe12fff10);w(0x208,ROM+0x221);
    const pc=0x220+(bound?8:0),p=pc+6,pool=((p+7)&~3)+pad,
        table=pool+(adr?0:4),first=table+4*n+(bound?8:0),
        fallback=bound?first+n*4+4:0;
    if(bound){
        h(pc-8,0x2b00);h(pc-6,0xd101); // R3 distinto de cero: entrada directa al despacho.
        h(pc-4,0x2a00|(n-1));
        h(pc-2,0xd800|((fallback-(pc+2))/2));
        h(fallback,0x277f);h(fallback+2,0xe7fe);
    }
    h(pc,0x0090|rd);
    h(pc+2,(adr?0xa000:0x4800)|(base<<8)|((pool-(p&~3))/4));
    h(pc+4,0x1800|(i&1?((rd<<6)|(base<<3)):((base<<6)|(rd<<3)))|rd);
    h(p,0x6800|(rd<<3)|rd);h(p+2,0x4687|(rd<<3));
    if(!adr)w(pool,ROM+table);
    const markers=[],targets=[];
    for(let slot=0;slot<n;slot++){
        const at=first+4*slot,id=80+slot+i*16;
        w(table+4*slot,ROM+at);h(at,0x2700|id);h(at+2,0xe7fe);
        markers.push(id);targets.push(ROM+at);
    }
    assert.deepEqual(inspect(buf,p),{rd,table:ROM+table,targets,fallback:bound?ROM+fallback:null});
    const invalid=change=>{const bad=Buffer.from(buf);change(bad);assert.equal(inspect(bad,p),null);};
    invalid(b=>b.writeUInt16LE(0x4700|(rd<<3),p+2));
    invalid(b=>b.writeUInt32LE(ROM+first+1,table+4));
    invalid(b=>b.writeUInt32LE(ROM+table,table+4));
    invalid(b=>{
        if(adr)b.writeUInt16LE(0xb000|(base<<8),pc+2);
        else b.writeUInt32LE(ROM+table+4,pool);
    });
    invalid(b=>b.writeUInt16LE(0x0050|rd,pc));
    if(bound){
        invalid(b=>b.writeUInt16LE(0x2a3f,pc-4));
        invalid(b=>b.writeUInt16LE(0x2900|(n-1),pc-4));
        invalid(b=>b.writeUInt16LE(0xd800|((table-(pc+2))/2),pc-2));
    }
    fs.writeFileSync(`${dir}/thumb-local-${i}.gba`,buf);
    fs.writeFileSync(`${dir}/thumb-local-${i}.expect`,[rd,first,fallback,...markers].join(" ")+"\n");
}
for(const [i,n,signed,scale=0] of [[8,5,false],[9,4,true],[10,6,false,1],[11,3,true,1]]){
    const buf=Buffer.alloc(2048),h=(at,x)=>buf.writeUInt16LE(x,at),
        w=(at,x)=>buf.writeUInt32LE(x>>>0,at);
    const p=0x22a,table=p+4,helper=0x380,
        first=signed?(scale?0xd0:0x1f0):(scale?0x540:0x250),fallback=0x290;
    w(0,0xea00007e);buf[0xb2]=0x96;
    w(0x200,0xe59f0000);w(0x204,0xe12fff10);w(0x208,ROM+0x221);
    h(0x220,0x4610);h(0x222,0x2b00);h(0x224,0xd101);h(0x226,0x2800|(n-1));
    h(0x228,0xd800|((fallback-0x22c)/2));
    const delta=helper-table;
    h(p,0xf000|((delta>>12)&0x7ff));h(p+2,0xf800|((delta>>1)&0x7ff));
    const sig=scale?[0xb403,0x4671,0x0849,0x0040,0x0049,signed?0x5e09:0x5a09,0x0049,0x448e,0xbc03,0x4770]:
        [0xb402,0x4671,0x0849,0x0049,signed?0x5609:0x5c09,0x0049,0x448e,0xbc02,0x4770];
    sig.forEach((op,i)=>h(helper+2*i,op));
    h(fallback,0x277f);h(fallback+2,0xe7fe);
    const markers=[],targets=[],values=[];
    for(let slot=0;slot<n;slot++){
        const at=first+4*slot,id=70+slot,offset=(at-table)/2;
        if(scale)h(table+2*slot,offset&65535);else buf[table+slot]=offset&255;
        h(at,0x2700|id);h(at+2,0xe7fe);markers.push(id);targets.push(ROM+at);values.push(offset);
    }
    const api=require("../local-thumb-dispatch"),found=api.gccHelper(buf,helper);
    assert.deepEqual(found,{start:ROM+helper,end:ROM+helper+2*sig.length,load:ROM+helper+8+2*scale,scale,signed});
    assert.deepEqual(api.gccHelperCall(buf,p,found),{link:ROM+table+1,table:ROM+table,targets,values,scale});
    const badBody=Buffer.from(buf);badBody.writeUInt16LE(0x4700,helper+2*sig.length-2);
    assert.equal(api.gccHelper(badBody,helper),null);
    for(const change of [
        b=>b.writeUInt16LE(0x2900|(n-1),p-4),b=>b.fill(0,table,table+(1<<scale)),
        b=>b.writeUInt16LE(0xd800,p-2),b=>b.writeUInt16LE(0x2840,p-4),
    ]){
        const bad=Buffer.from(buf);change(bad);assert.equal(api.gccHelperCall(bad,p,found),null);
    }
    fs.writeFileSync(`${dir}/thumb-local-${i}.gba`,buf);
    fs.writeFileSync(`${dir}/thumb-local-${i}.expect`,[14,first,fallback,...markers].join(" ")+"\n");
}
for(const [i,rd,base,scale,n] of [[6,0,1,0,5],[7,5,6,1,7]]){
    const buf=Buffer.alloc(2048),h=(at,x)=>buf.writeUInt16LE(x,at),
        w=(at,x)=>buf.writeUInt32LE(x>>>0,at);
    w(0,0xea00007e);buf[0xb2]=0x96;
    w(0x200,0xe59f0000);w(0x204,0xe12fff10);w(0x208,ROM+0x221);
    const p=0x22c,table=0x234,fallback=table+0x12,first=table+(scale?0x220:0x20),
        kind=scale?0x5a00:0x5c00;
    h(0x220,0x2b00);h(0x222,0xd101);h(0x224,0x2a00|(n-1));h(0x226,0xd800|((fallback-0x22a)/2));
    h(0x228,(scale<<6)|0x10|rd);h(0x22a,0xa000|(base<<8)|((table-((p+2)&~3))/4));
    h(p,kind|(rd<<6)|(base<<3)|rd);h(p+2,0x0040|(rd<<3)|rd);
    h(p+4,0x1800|(base<<6)|(rd<<3)|rd);h(p+6,0x4687|(rd<<3));
    h(fallback,0x277f);h(fallback+2,0xe7fe);
    const markers=[],targets=[],values=[];
    for(let slot=0;slot<n;slot++){
        const at=first+4*slot,id=96+slot,offset=(at-table)/2;
        if(scale)h(table+2*slot,offset);else buf[table+slot]=offset;
        h(at,0x2700|id);h(at+2,0xe7fe);markers.push(id);targets.push(ROM+at);values.push(offset);
    }
    assert.deepEqual(inspect(buf,p),{rd,baseReg:base,table:ROM+table,targets,values,scale,movOffset:6,fallback:ROM+fallback});
    const invalid=change=>{const bad=Buffer.from(buf);change(bad);assert.equal(inspect(bad,p),null);};
    invalid(b=>b.writeUInt16LE(0x2900|(n-1),0x224));
    invalid(b=>b.writeUInt16LE(0xd800|((table-0x22a)/2),0x226));
    invalid(b=>b.writeUInt16LE((scale<<6)|8|rd,0x228));
    invalid(b=>b.writeUInt16LE(0x0080|(rd<<3)|rd,p+2));
    invalid(b=>b.fill(0,table,table+(1<<scale)));
    fs.writeFileSync(`${dir}/thumb-local-${i}.gba`,buf);
    fs.writeFileSync(`${dir}/thumb-local-${i}.expect`,[rd,first,fallback,...markers].join(" ")+"\n");
}
for(const [id,sel,base,source,count,ptr] of [
    [12,0,1,0,5,0x03002374],[13,2,4,5,7,0x02001420]]){
    const buf=Buffer.alloc(2048),h=(at,x)=>buf.writeUInt16LE(x,at),w=(at,x)=>buf.writeUInt32LE(x>>>0,at);
    const start=0x220+(id-12)*0x20,invert=id===13,cmp=start+(invert?6:4),p=cmp+(invert?12:10),slot=(p+7)&~3,pool=slot+4,table=pool+4,
        first=table+4*count,fallback=first+4*count+4,field=id-8;
    w(0,0xea00007e);buf[0xb2]=0x96;
    w(0x200,0xe59f0000);w(0x204,0xe12fff10);w(0x208,ROM+start+1);
    h(start,0x4800|(source<<8)|((slot-((start+4)&~3))/4));w(slot,ptr);
    h(start+2,0x7800|(field<<6)|(source<<3)|sel);
    if(invert)h(start+4,0x1c00|(source<<3)|6);
    h(cmp,0x2800|(sel<<8)|(count-1));
    if(invert){
        h(cmp+2,0xd900);h(cmp+4,0xe000|((fallback-(cmp+8))/2));
    }else h(cmp+2,0xd800|((fallback-(cmp+6))/2));
    h(p-6,0x0080|(sel<<3)|sel);
    h(p-4,0x4800|(base<<8)|((pool-(p&~3))/4));
    h(p-2,0x1800|(base<<6)|(sel<<3)|sel);
    h(p,0x6800|(sel<<3)|sel);h(p+2,0x4687|(sel<<3));w(pool,ROM+table);
    const targets=[],markers=[];
    for(let n=0;n<count;n++){
        const a=first+4*n,marker=0x40+n;
        targets.push(ROM+a);markers.push(marker);w(table+4*n,ROM+a);h(a,0x2700|marker);h(a+2,0xe7fe);
    }
    h(fallback,0x277f);h(fallback+2,0xe7fe);
    assert.deepEqual(inspect(buf,p),{rd:sel,table:ROM+table,targets,fallback:ROM+fallback});
    for(const m of [
        x=>x.writeUInt32LE(0x04000300,slot),x=>x.writeUInt32LE(0x03007fff,slot),
        x=>x.writeUInt16LE(0x6800|(source<<3)|sel,start+2),
        x=>x.writeUInt16LE(0x2800|(((sel+1)&7)<<8)|(count-1),cmp),
        x=>x.writeUInt16LE(0x46c0,start),
        x=>x.writeUInt16LE(invert?0xd901:0xd900,cmp+2),x=>x.writeUInt32LE(ROM+first+1,table)
    ]){const bad=Buffer.from(buf);m(bad);assert.equal(inspect(bad,p),null);}
    fs.writeFileSync(`${dir}/pool-switch-${id-12}.gba`,buf);
    fs.writeFileSync(`${dir}/pool-switch-${id-12}.expect`,[sel,ptr+field,first,fallback,...markers].join(" ")+"\n");
}
for(const [id,start,count,base,row] of [[2,0x260,5,0x03001700,0x03002000],[3,0x2ba,7,0x02014000,0x02009100]]){
    const buf=Buffer.alloc(2048),h=(p,v)=>buf.writeUInt16LE(v,p),w=(p,v)=>buf.writeUInt32LE(v>>>0,p);
    const q=start+10,cmp=q+12,p=cmp+12,next=p+4,slot=(next+3)&~3,pool=slot+8,table=pool+4,
        first=table+count*4,fallback=first+count*4,imm=id===2?48:67,shift=id===2?3:2;
    const lit=(p,r,s,v)=>{h(p,0x4800|(r<<8)|((s-((p+4)&~3))/4));w(s,v);};
    w(0,0xea00007e);buf[0xb2]=0x96;
    w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,ROM+start+1);
    h(start,0x0090);h(start+2,0x1880);h(start+4,id===2?0x00c6:0x00c0);
    lit(start+6,7,slot,row);
    h(start+8,id===2?0x19f5:0x19c5);
    lit(q,0,slot+4,base);h(q+2,0x2100|imm);h(q+4,0x0009|(shift<<6));
    h(q+6,0x1843);h(q+8,0x7819);h(q+10,0x1c04);
    h(cmp,0x2900|(count-1));h(cmp+2,0xd900);h(cmp+4,0xe000|((fallback-cmp-8)/2));
    h(p-6,0x0088);lit(p-4,1,pool,ROM+table);h(p-2,0x1840);h(p,0x6800);h(p+2,0x4687);
    const targets=[],markers=[];
    for(let i=0;i<count;i++){
        const at=first+4*i;
        targets.push(ROM+at);markers.push(0x50+i);w(table+4*i,ROM+at);
        h(at,0x2750+i);h(at+2,0xe7fe);
    }
    h(fallback,0x277f);h(fallback+2,0xe7fe);
    assert.deepEqual(inspect(buf,p),{rd:0,table:ROM+table,targets,fallback:ROM+fallback});
    for(const mutate of [b=>b.writeUInt32LE(0x04000000,slot),b=>b.writeUInt16LE(0x0048,start),
        b=>b.writeUInt16LE(0x1c01,q+10),b=>b.writeUInt16LE(0x1840,start+8),
        b=>b.writeUInt32LE(0x03007ffc,slot+4),b=>b.writeUInt16LE(0x2900|count,cmp)]){
        const bad=Buffer.from(buf);mutate(bad);assert.equal(inspect(bad,p),null);
    }
    fs.writeFileSync(`${dir}/pool-switch-${id}.gba`,buf);
    fs.writeFileSync(`${dir}/pool-switch-${id}.expect`,[0,base+(imm<<shift),first,fallback,...markers].join(" ")+"\n");
}
for(const [id,p,alt] of [[14,0x22c,false],[15,0x22e,true]]){
    const b=Buffer.alloc(2048),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const link=p+4,table=(link+3)&~3,helper=0x400,first=alt?0x2a0:0x1c0,fallback=0x2f0,n=4;
    const api=require("../local-thumb-dispatch");
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f0000);w(0x204,0xe12fff10);w(0x208,ROM+p-9);
    h(p-10,0x4610);h(p-8,0x2b00);
    // The normal body checks bounds; an independent branch intentionally
    // bypasses the compare to exercise the typed read's live guard.
    h(p-6,0xd101);h(p-4,0x2800|(n-1));h(p-2,0xd800|((fallback-p-2)/2));
    const delta=helper-link;h(p,0xf000|((delta>>12)&2047));h(p+2,0xf800|((delta>>1)&2047));
    const body=[0xb403,0x4671,alt?0x1c89:0x3102,0x0889,0x0080,0x0089,0x5808,
        alt?0x1808:0x1840,0x4686,0xbc03,0x46f7];
    body.forEach((v,i)=>h(helper+i*2,v));
    const offsets=[],targets=[],markers=[];
    for(let i=0;i<n;i++){
        const at=first+4*i;
        offsets.push(at-table);targets.push(ROM+at);markers.push(0x30+i);
        w(table+4*i,at-table);h(at,0x2730+i);h(at+2,0xe7fe);
    }
    h(fallback,0x277f);h(fallback+2,0xe7fe);
    const match=api.gccHelper(b,helper);
    assert.equal(match.word,true);
    assert.deepEqual(api.gccHelperCall(b,p,match),{link:ROM+link+1,table:ROM+table,targets,values:offsets,scale:2,word:true});
    for(const word of [1,0,0x7fffffff,helper-table]){
        const bad=Buffer.from(b);bad.writeUInt32LE(word,table);
        assert.equal(api.gccHelperCall(bad,p,match),null);
    }
    fs.writeFileSync(`${dir}/thumb-local-word-${id-14}.gba`,b);
    fs.writeFileSync(`${dir}/thumb-local-word-${id-14}.expect`,[-14,first,fallback,...markers].join(" ")+"\n");
}
for(const [start,sel,tmp,offReg,owner,count] of [[0x240,0,0,1,3,5],[0x2a2,4,5,6,2,7]]){
    const b=Buffer.alloc(0x900),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p),
        cmp=start+10,p=cmp+10,pool=(p+7)&~3,dispatch=pool+8,table=dispatch+4,end=table+4*count,
        fail=end+4*count,args=0x02002600+32*sel,delta=88+sel;
    const lit=(p,r,s,v)=>{h(p,0x4800|(r<<8)|((s-((p+4)&~3))/4));w(s,v);};
    lit(start,owner,pool,args);h(start+2,0x6800|(owner<<3)|tmp);lit(start+4,offReg,pool+4,delta);
    h(start+6,0x1800|(offReg<<6)|(tmp<<3)|sel);h(start+8,0x7800|(sel<<3)|sel);
    h(cmp,0x2800|(sel<<8)|(count-1));h(cmp+2,0xd800|((fail-cmp-6)/2));
    h(p-6,0x0080|(sel<<3)|sel);lit(p-4,7,dispatch,ROM+table);
    h(p-2,0x1800|(7<<6)|(sel<<3)|sel);h(p,0x6800|(sel<<3)|sel);h(p+2,0x4687|(sel<<3));
    const targets=Array.from({length:count},(_,i)=>ROM+end+4*i);
    targets.forEach((v,i)=>{w(table+4*i,v);h(v-ROM,0x2721+i);h(v-ROM+2,0xe7fe);});
    h(fail,0x277f);
    assert.deepEqual(inspect(b,p),{rd:sel,table:ROM+table,targets,fallback:ROM+fail});
    for(const m of [x=>x.writeUInt32LE(0x05000100,pool),x=>x.writeUInt32LE(0x10000,pool+4),
        x=>x.writeUInt16LE(0x8800|(owner<<3)|tmp,start+2),x=>x.writeUInt16LE(0x1900|(tmp<<3)|sel,start+6),
        x=>x.writeUInt16LE(0x2800|(((sel+1)&7)<<8)|(count-1),cmp)]){
        const bad=Buffer.from(b);m(bad);assert.equal(inspect(bad,p),null);
    }
    const shared=Buffer.from(b),back=start-12;
    shared.writeUInt32LE(ROM+back,table+4);
    shared.writeUInt16LE(0x2011,back);
    shared.writeUInt16LE(0xe000|(((fail-back-6)/2)&2047),back+2);
    assert.equal(inspect(shared,p).targets[1],ROM+back);
    for(const edit of [x=>x.writeUInt16LE(0x4600,back),x=>x.writeUInt16LE(0xe7fc,back+2),
        x=>x.writeUInt32LE(ROM+cmp,table+4),x=>x.writeUInt32LE(ROM+pool,table+4)]){
        const bad=Buffer.from(shared);edit(bad);assert.equal(inspect(bad,p),null);
    }

}
console.log("PASS workspace-byte dispatch with two independently proved pool literals");
for(const [start,n,rd,base] of [[0x240,84,0,1],[0x2a2,256,4,6]]){
    const b=Buffer.alloc(0x1800),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const pc=start+10,p=pc+6,pool=(p+7)&~3,table=pool+4,end=table+4*n,first=end+(n===256?4:0),fail=n===256?end:first+4*n+8;
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f0000);w(0x204,0xe12fff10);w(0x208,ROM+start+1);
    h(start,0x2b00);h(start+2,0xd102);h(start+4,0x2a00|n-1);h(start+6,0xd900);
    h(start+8,0xe000|((fail-(start+12))/2));
    h(pc,0x0090|rd);h(pc+2,0x4800|base<<8|((pool-(p&~3))/4));
    h(pc+4,0x1800|base<<6|rd<<3|rd);h(p,0x6800|rd<<3|rd);h(p+2,0x4687|rd<<3);
    w(pool,ROM+table);
    const markers=[],targets=[];
    for(let i=0;i<n;i++){
        const a=first+4*i,m=(32+i)&255;markers.push(m);targets.push(ROM+a);
        w(table+4*i,ROM+a);h(a,0x2700|m);h(a+2,0xe7fe);
    }
    h(fail,0x277f);h(fail+2,0xe7fe);
    assert.deepEqual(inspect(b,p),{rd,table:ROM+table,targets,fallback:ROM+fail});
    for(const mut of [x=>x.writeUInt16LE(0xda00,start+6),x=>x.writeUInt32LE(ROM+table,table+4*(n-1)),
        x=>x.writeUInt16LE(0xe7ff,start+8),x=>x.writeUInt32LE(ROM+first+1,table+4)]){
        const bad=Buffer.from(b);mut(bad);assert.equal(inspect(bad,p),null);
    }
    if(n!==256){
        fs.writeFileSync(`${dir}/thumb-local-long-${n}.gba`,b);
        fs.writeFileSync(`${dir}/thumb-local-long-${n}.expect`,[rd,first,fail,...markers].join(" ")+"\n");
    }
}
console.log("PASS full immediate-bounded 84- and 256-way Thumb switches");
for(const [f,base,sel,zero,keep,rd,link,n] of [[0x254,0,1,1,2,0,1,6],[0x2be,3,5,0,6,4,7,9]]){
    const b=Buffer.alloc(0xa00),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const cmp=f+8,pc=cmp+6,p=pc+6,ram=(p+7)&~3,pool=ram+4,t=pool+4,end=t+4*n,fail=end+4*n;
    const l=(p,r,q)=>h(p,0x4800|r<<8|((q-((p+4)&~3))/4));
    l(f,base,ram);w(ram,0x02001201+n);
    h(f+2,0x2000|zero<<8);h(f+4,0x5600|zero<<6|base<<3|sel);
    h(f+6,0x1c00|base<<3|keep);h(cmp,0x2800|sel<<8|n-1);h(cmp+2,0xd900);h(cmp+4,0xe000|((fail-cmp-8)/2));
    h(pc,0x0080|sel<<3|rd);l(pc+2,link,pool);w(pool,ROM+t);
    h(pc+4,0x1800|link<<6|rd<<3|rd);h(p,0x6800|rd<<3|rd);h(p+2,0x4687|rd<<3);
    const targets=Array.from({length:n},(_,i)=>ROM+end+4*i);
    targets.forEach((x,i)=>{w(t+4*i,x);h(x-ROM,0x2760+i);h(x-ROM+2,0xe7fe);});
    assert.deepEqual(inspect(b,p),{rd,table:ROM+t,targets,fallback:ROM+fail});
    for(const mutate of [x=>x.writeUInt16LE((b.readUInt16LE(f+2)|1),f+2),x=>x.writeUInt32LE(0x04000000,ram),
        x=>x.writeUInt16LE(0x1c00|base<<3|sel,f+6),x=>x.writeUInt16LE(0x5a00|zero<<6|base<<3|sel,f+4)]){
        const bad=Buffer.from(b);mutate(bad);assert.equal(inspect(bad,p),null);
    }
}
console.log("PASS checked signed workspace-byte switches and distinct retained base registers");
for(const [start,selector,keeper,count,delta] of [[0x240,4,6,6,32],[0x2b2,5,7,9,44]]){
    const b=Buffer.alloc(0xa00),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p),
        cmp=start+18,p=cmp+10,ram=(p+7)&~3,pool=ram+4,t=pool+4,end=t+4*count,fail=end+4*count,helper=0x600,
        workspace=selector===4?0x03003800:0x02003500;
    const seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v));
    const lit=(p,r,pool,v)=>{h(p,0x4800|r<<8|((pool-((p+4)&~3))/4));w(pool,v);};
    const bl=(p,d)=>{const x=d-p-4;seq(p,[0xf000|((x>>12)&2047),0xf800|((x>>1)&2047)]);};
    seq(start,[0xb500|(1<<selector)|(1<<keeper),0x0600,0x0e00|selector]);
    lit(start+6,1,ram,workspace);
    seq(start+8,[0x6808|((delta/4)<<6)|keeper,0x2000,0x6008|((delta/4)<<6)]);bl(start+14,helper);
    seq(helper,[0xb530,0x4b15,0x4815,0x4a16,0x8811,0x6800,0x1840,0x6018,0x8850,0x8098]);
    h(cmp,0x2800|selector<<8|count-1);h(cmp+2,0xd800|((fail-cmp-6)/2));
    h(p-6,0x0080|selector<<3);lit(p-4,1,pool,ROM+t);
    seq(p-2,[0x1840,0x6800,0x4687]);h(fail,0x277f);
    const targets=Array.from({length:count},(_,i)=>ROM+end+4*i);
    targets.forEach((a,i)=>{w(t+4*i,a);seq(a-ROM,[0x2720+i,0xe7fe]);});
    assert.deepEqual(inspect(b,p),{rd:0,table:ROM+t,targets,fallback:ROM+fail});
    for(const mutate of [
        x=>x.writeUInt16LE(0xb501,start),x=>x.writeUInt16LE(0x0e04^selector,start+4),
        x=>x.writeUInt16LE(b.readUInt16LE(start+8)^64,start+8),x=>x.writeUInt16LE(0x2001,start+10),
        x=>x.writeUInt16LE(b.readUInt16LE(start+12)^64,start+12),x=>x.writeUInt16LE(0x4600,start+14),
        x=>x.writeUInt16LE(0x6000,helper+14),x=>x.writeUInt32LE(0x03008000-delta,ram),
        x=>x.writeUInt32LE(workspace|1,ram),x=>x.writeUInt32LE(ROM+t+1,t+4)
    ]){
        const bad=Buffer.from(b);mutate(bad);assert.equal(inspect(bad,p),null);
    }
}
console.log("PASS same-WRAM-field pre-switch retain/clear in 2 relocations, 20 negative mutations");
