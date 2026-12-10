"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),dir=process.argv[2],
    parser=require("../bounded-scalar-fields").stringPointerCopies,ROM=0x08000000;
for(const [id,main,source,stringStart,src,dst,scratch,regs,n,stack] of [
    [0,0x232,0x424,0x540,3,2,4,[0,1,5],3,88],
    [1,0x2ac,0x540,0x724,6,0,2,[1,3,4,7],2,136],
]){
    const b=Buffer.alloc(0xa00),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p),
        pool=0x3e0,copy=main+(id?6:4),mask=regs.reduce((a,r)=>a|(1<<r),0);
    w(0,0xea00007e);b[0xb2]=0x96;w(0x200,0xe59fc000);w(0x204,0xe12fff1c);w(0x208,ROM+main+1);
    const move=(d,s)=>0x4600|(d&8)<<4|s<<3|(d&7);
    const call=(p,t)=>{const d=t-p-4;h(p,0xf000|(d>>12&2047));h(p+2,0xf800|(d>>1&2047));};
    h(main,0xa800|scratch<<8|stack/4);
    const load=id?main+4:copy;
    h(load,0x4800|src<<8|(pool-((load+4)&~3))/4);w(pool,ROM+source-(id?36:0));
    if(id){
        const helper=0x366;
        h(main+2,move(9,scratch));h(main+6,move(11,src));call(main+8,helper);
        h(helper,0x2020);h(helper+2,0x2119);h(helper+4,0x4770);
        h(main+12,move(dst,9));h(main+14,move(src,11));h(main+16,0x3000|src<<8|36);
        b.fill(0x91,source-36,source);
    }else h(main+2,scratch<<3|dst);
    const first=id?main+18:copy+2;
    for(let i=0;i<n;i++){h(first+i*4,0xc800|src<<8|mask);h(first+2+i*4,0xc000|dst<<8|mask);}
    const end=first+n*4;
    h(end,0x6800|src<<3|src);h(end+2,0x6000|dst<<3|src);h(end+4,0xe7fe);
    const count=n*regs.length+1,pointers=[];
    for(let i=0;i<count;i++){
        const str=stringStart+i*16;
        b.write("Label "+id+"/"+i,str,"ascii");w(source+4*i,ROM+str);pointers.push(ROM+str);
    }
    const proof=parser(b);
    assert.equal(proof.plans.length,1);assert.equal(proof.sites.size,n+1);
    assert.deepEqual(proof.plans[0].strings.map(s=>s.address),pointers);
    for(const mutate of [
        x=>x.writeUInt16LE(0x2000,main),x=>x.writeUInt16LE(0xc100|mask,first+2),
        x=>x.writeUInt32LE(0x02004000,source+4),x=>x.fill(255,stringStart+16,stringStart+24),
        x=>x.writeUInt32LE(ROM+source,source+8)
    ]){
        const bad=Buffer.from(b);mutate(bad);
        assert.equal(parser(bad).plans.length,0);
    }
    if(id){
        const mismatchedAlias=Buffer.from(b);mismatchedAlias.writeUInt16LE(move(dst,10),main+12);
        assert.equal(parser(mismatchedAlias).plans.length,0);
        const wrongOffset=Buffer.from(b);wrongOffset.writeUInt16LE(0x3020|src<<8,main+16);
        assert.equal(parser(wrongOffset).plans.length,0);
    }
    fs.writeFileSync(dir+"/string-table-"+id+".gba",b);
    fs.writeFileSync(dir+"/string-table-"+id+".expected",[stack+0x03007f00,src,id,id?ROM+source-4:0,...pointers].join(" ")+"\n");
}
console.log("PASS two bounded unrolled string-reference catalogs (one across a call) and twelve rejecting mutations");
for(const [id,fn,src,dst,anchor,scratch,frame,offset,regs,groups] of [
    [2,0x258,3,2,8,5,192,44,[0,1,5],3],
    [3,0x2e0,6,1,10,2,228,124,[0,2,3,7],2],
]){
    const b=Buffer.alloc(0x1800),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const mv=(d,s)=>0x4600|(d&8)<<4|s<<3|(d&7);
    const branch=(p,t)=>h(p,0xe000|((t-p-4)>>1&2047));
    const cond=(p,t,k)=>h(p,0xd000|(k<<8)|((t-p-4)>>1&255));
    const call=(p,t)=>{const d=t-p-4;h(p,0xf000|(d>>12&2047));h(p+2,0xf800|(d>>1&2047));};
    const load=(p,r,q)=>h(p,0x4800|(r<<8)|((q-((p+4)&~3))>>>2));
    const entry=0x220,helper=0xd40,source=0xea0+id*0x40,stringStart=0x1100+id*0xc0,mask=regs.reduce((a,r)=>a|1<<r,0);
    const split=fn+0x18,skip=fn+0x40,endPool=fn+0xc0,last=fn+0x210,first=last+4,literal=last+0x48;
    w(0,0xea00007e);b[0xb2]=0x96;w(0x200,0xe59fc000);w(0x204,0xe12fff1c);w(0x208,ROM+entry+1);
    call(entry,fn);h(entry+4,0xe7fe);
    h(fn,0xb5f0);h(fn+2,mv(4,anchor));h(fn+4,0xb410);h(fn+6,0xb080|(frame>>>2));
    for(let p=fn+8;p<last;p+=2)h(p,0x46c0);
    // Distinct definitions agree at the join; the ABI keeps the high
    // alias across a call and a backwards loop edge.
    h(split,0x2000);h(split+2,0x2800);cond(split+4,split+14,0);
    h(split+6,0xa800|(scratch<<8)|(offset>>>2));h(split+8,mv(anchor,scratch));branch(split+10,split+20);
    h(split+14,0xa800|(((scratch+1)&7)<<8)|(offset>>>2));h(split+16,mv(anchor,(scratch+1)&7));
    call(split+20,helper);h(helper,0x2031);h(helper+2,0x2123);h(helper+4,0x4770);
    h(split+24,0x2202);h(split+26,0x3a01);cond(split+28,split+26,1);
    branch(skip,endPool);
    // Halfword resembling a destructive high-register move is data;
    // even the legacy backwards window starts inside this pool.
    h(endPool-12,mv(anchor,12));
    h(last,mv(dst,anchor));load(last+2,src,literal);w(literal,ROM+source);
    for(let i=0;i<groups;i++){h(first+4*i,0xc800|(src<<8)|mask);h(first+4*i+2,0xc000|(dst<<8)|mask);}
    const end=first+4*groups;h(end,0x6800|(src<<3)|src);h(end+2,0x6000|(dst<<3)|src);h(end+4,0xe7fe);
    const count=groups*regs.length+1,pointers=[];
    for(let i=0;i<count;i++){
        const at=stringStart+i*16;
        b.write("Label "+id+"/"+i,at,"ascii");w(source+4*i,ROM+at);pointers.push(ROM+at);
    }
    const proof=parser(b);
    assert.equal(proof.plans.length,1);assert.equal(proof.sites.size,groups+1);
    assert.deepEqual(proof.plans[0].strings.map(s=>s.address),pointers);
    assert.match(proof.sites.get(ROM+first).guard,new RegExp(`R\\[13\\]\\+${offset}`));
    function reject(m){const n=Buffer.from(b);m(n);assert.equal(parser(n).plans.length,0);}
    reject(n=>n.writeUInt16LE(0x46c0,entry));                         // no proven entry
    reject(n=>n.writeUInt16LE(0xb001,skip-2));                       // changed SP
    reject(n=>n.writeUInt16LE(mv(anchor,12),endPool));               // live alias overwritten
    reject(n=>n.writeUInt16LE(0xa800|(scratch<<8)|((offset+4)>>>2),split+6)); // divergent join
    reject(n=>n.writeUInt16LE(0xb080|((offset+4)>>>2),fn+6));       // write would cross locals
    reject(n=>n.writeUInt16LE(0x4700,skip-2));                       // dynamic PC
    reject(n=>n.writeUInt16LE(0xe000|(((first+2-skip-4)>>1)&2047),skip)); // branch bypasses load
    const normalSP=0x03007f00-20-4-frame;
    fs.writeFileSync(dir+"/string-table-"+id+".gba",b);
    fs.writeFileSync(dir+"/string-table-"+id+".expected",
        [normalSP+offset,src,id,0,frame+24,...pointers].join(" ")+"\n");
}
console.log("PASS two long CFG string-reference catalogs and fourteen rejecting mutations");
for(const [id,main,src,dst,tmp,base,n,regs,narrow,textAt] of [
    [4,0x232,3,2,4,48,3,[0,1,5],[0,1],0],
    [5,0x2b0,4,5,3,96,2,[0,1,2,6],[1,2,6],8],
]){
    const b=Buffer.alloc(0xc00),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const mask=regs.reduce((a,r)=>a|(1<<r),0),small=narrow.reduce((a,r)=>a|(1<<r),0);
    const source=0x510+id*0x14,pool=(main+0x80)&~3,first=main+6,last=first+4*n,count=n*regs.length+narrow.length;
    w(0,0xea00007e);b[0xb2]=0x96;w(0x200,0xe59fc000);w(0x204,0xe12fff1c);w(0x208,ROM+main+1);
    h(main,0xa800|(tmp<<8)|(base>>>2));h(main+2,(tmp<<3)|dst);
    h(main+4,0x4800|(src<<8)|((pool-((main+8)&~3))/4));w(pool,ROM+source);
    for(let p=first;p<last;p+=4){h(p,0xc800|(src<<8)|mask);h(p+2,0xc000|(dst<<8)|mask);}
    h(last,0xc800|(src<<8)|small);h(last+2,0xc000|(dst<<8)|small);h(last+4,0xe7fe);
    const ptrs=[];
    for(let i=0;i<count;i++){
        const p=0x710+id*0x10+16*i;
        b.write(i===textAt?"ON":"Label "+id+"/"+i,p,"ascii");
        w(source+4*i,ROM+p);ptrs.push(ROM+p);
    }
    const proof=parser(b);
    assert.equal(proof.plans.length,1);assert.equal(proof.sites.size,n+1);
    assert.equal(proof.plans[0].bytes,count*4);
    assert.deepEqual(proof.plans[0].strings.map(s=>s.address),ptrs);
    assert.equal(proof.plans[0].strings[textAt].text,"ON");
    assert.match(proof.sites.get(ROM+last).assignment,new RegExp(`R\\[${src}\\]\\+=${4*narrow.length};$`));
    function reject(m){const x=Buffer.from(b);m(x);assert.equal(parser(x).plans.length,0);}
    reject(x=>x.writeUInt16LE(0xc000|(dst<<8)|(small^1),last+2)); // different register lists
    reject(x=>x.writeUInt16LE(0xc000|(src<<8)|small,last+2));     // wrong destination writeback
    reject(x=>x.writeUInt16LE(0xc800|(dst<<8)|small,last));       // wrong source writeback
    reject(x=>{const wrong=small|0x80;x.writeUInt16LE(0xc800|(src<<8)|wrong,last);
        x.writeUInt16LE(0xc000|(dst<<8)|wrong,last+2);});        // not a strict subset
    reject(x=>{x.writeUInt16LE(0xc800|(src<<8)|small,last+4);
        x.writeUInt16LE(0xc000|(dst<<8)|small,last+6);});        // narrow burst not terminal
    reject(x=>{x[ptrs[textAt]-ROM+1]=0x21;});                    // two-letter case requires letters
    reject(x=>{x.writeUInt32LE(ptrs[textAt],source+4*(textAt?0:1));}); // another short entry in same table
    reject(x=>ptrs.forEach((p,i)=>{if(i!==textAt){x.fill(0,p-ROM,p-ROM+16);x.write("Identical",p-ROM,"ascii");}}));
    fs.writeFileSync(dir+"/string-table-"+id+".gba",b);
    fs.writeFileSync(dir+"/string-table-"+id+".expected",
        [0x03007f00+base,src,id,0,ROM+source+4*count,dst,...ptrs].join(" ")+"\n");
}
console.log("PASS two mixed-burst string-reference catalogs and sixteen rejecting mutations");
for(let i=0;i<2;i++){
    const b=Buffer.alloc(0x1400),p=0x310+i*0x80,pool=0x5a4+i*0x40,source=0x880+i*0x80;
    const h=(a,v)=>b.writeUInt16LE(v,a),w=(a,v)=>b.writeUInt32LE(v,a),seq=(a,...ops)=>ops.forEach((op,j)=>h(a+2*j,op));
    const labels=["Even","Odd","Prime","Combined"],addresses=[];
    seq(p-0x34,0xb5f0,0x464e,0x46de,0x4657,0x4645,0xb5e0,0x4680,0xb0b9);
    h(p-8,0x4b00|((pool-((p-4)&~3))/4));w(pool,ROM+source-80);
    seq(p-6,0xaa0c,0x4699,0x3350,0xcb13,0xc213,0x681b,0x6013,0x2300,0xae02,
        0x9603,0x9602,0x60b3,0x9501,0xaf0c,0x2020);
    for(let j=0;j<4;j++){
        const at=source+0x100+16*j;
        b.write(labels[j],at,"ascii");w(source+4*j,ROM+at);addresses.push(ROM+at);
    }
    const plan=parser(b),first=plan.sites.get(ROM+p),tail=plan.sites.get(ROM+p+4),R=[];
    assert.deepEqual(plan.plans[0]?.strings.map(x=>x.text),labels);
    const clean=x=>x.replace(/u\b/g,"");
    R[13]=0x03004000;R[2]=R[13]+48;R[3]=ROM+source;R[9]=R[3]-80;
    const allowed=new Function("R","return "+clean(first.guard)),lower=new Function("R",clean(first.assignment));
    assert.ok(allowed(R));R[9]+=4;assert.equal(allowed(R),false);R[9]-=4;
    lower(R);assert.deepEqual([R[0],R[1],R[4]],addresses.slice(0,3));assert.equal(R[3],ROM+source+12);
    R[2]+=12;assert.ok(new Function("R","return "+clean(tail.guard))(R));
    new Function("R",clean(tail.assignment))(R);assert.equal(R[3],addresses[3]);
    for(const [at,val,width] of [[p-0x26,0xb0b8,2],[p-6,0xaa0a,2],[p-4,0x4698,2],
        [p+6,0x6011,2],[source+12,addresses[0],4],[source+0x100+4,0x0001,2]]){
        const other=Buffer.from(b);other["writeUInt"+(8*width)+"LE"](val,at);
        assert.equal(parser(other).sites.size,0);
    }
}
console.log("PASS exact short staged four-label stack catalogs across two relocations");
