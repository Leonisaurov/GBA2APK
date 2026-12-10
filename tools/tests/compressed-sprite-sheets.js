"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../compressed-sprite-sheets");
const dir=process.argv[2],ROM=0x08000000;
for(const [id,entry,fn,blit,wrap,src,book] of [
    [0,0x250,0x380,0x500,0x5a0,0x800,0x720],[1,0x2b0,0x410,0x5b0,0x680,0xa80,0x920]]){
    const b=Buffer.alloc(0x1e00),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const ops=(p,a)=>a.forEach((v,i)=>h(p+2*i,v));
    const bl=(p,d)=>{const x=d-p-4;h(p,0xf000|((x>>12)&2047));h(p+2,0xf800|((x>>1)&2047));};
    const lit=(p,r,a,v)=>{h(p,0x4800|(r<<8)|((a-((p+4)&~3))/4));w(a,v);};
    const results=0x03005100+id*0x200,scratch=0x02010000+id*0x8400,count=id?1:3;
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,ROM+entry+1);
    if(id){
        lit(entry,0,entry+0x40,ROM+book);bl(entry+2,fn);h(entry+6,0x276d);h(entry+8,0xe7fe);
        ops(fn,[0xb530,0xb082,0x1c04,0x1c0d,0x6820]);bl(fn+10,wrap);
    }else{
        ops(entry,[0x2500,0,0x1c20,0,0,0x3408,0x3501,0x2d02,0xd9f8,0x276d,0xe7fe]);
        lit(entry+2,4,entry+0x40,ROM+book);bl(entry+6,fn);
        ops(fn,[0xb530,0xb082,0x1c04,0x6820,0,0x1c29]);lit(fn+8,5,fn+0x50,scratch);bl(fn+12,wrap);
    }
    const after=fn+(id?14:16);
    ops(after,[0x9500,0x88e1,0x0409,0x88a0,0x4308,0x9001,0x4668,0,0,0xb002,0xbc30,0xbc02,0x4708]);
    bl(after+14,blit);h(wrap,0xdf11);h(wrap+2,0x4770);
    ops(blit,[0x6801,0x6842,0,0x0c14,0x00e4,0x191b,0x6810,0x6018,0x605a,0x4770]);
    h(blit+12,0x6808);
    lit(blit+4,3,blit+0x40,results);
    const rows=[];
    for(let i=0;i<count;i++){
        const from=src+i*0xc0,bytes=32*(i+1+id),tag=3+i;
        const colors=Array.from({length:bytes},(_,j)=>(5+13*j+23*i+id)&255);
        w(book+8*i,ROM+from);h(book+8*i+4,bytes);h(book+8*i+6,tag);w(from,(bytes<<8)|16);
        for(let d=0,k=from+4;d<bytes;d++){if(d%8===0)b[k++]=0;b[k++]=colors[d];}
        rows.push([tag,bytes,b.readInt8(from+5)&255,...colors.slice(1,4)]);
    }
    const a=api.prepare(b);
    assert.equal(a.plans.length,1);assert.equal(a.plans[0].rows.size,count);assert.equal(a.reads.size,3);
    for(const m of [
        x=>x.writeUInt16LE(33,book+4),x=>x.writeUInt16LE(65535,book+6),x=>x.writeUInt16LE(0xff3f,book+4),
        x=>x.writeUInt32LE(ROM+src+1,book),x=>x.writeUInt8(48,src),x=>x.writeUInt16LE(0xdf12,wrap),
        x=>x.writeUInt16LE(0x88e0,after+2),x=>x.writeUInt16LE(0x9000,after+10)
    ]){const bad=Buffer.from(b);m(bad);assert.equal(api.prepare(bad).plans.length,0);}
    // A copied LZ literal can contain two valid Thumb halfwords, but
    // if the loader calls those bytes as its BIOS veneer the roles collide.
    const lastBytes=32*(count+id),stripEnd=src+(count-1)*0xc0+4+lastBytes+lastBytes/8;
    for(const [bridge,expected] of [[stripEnd,1],[src+8,0]]){
        const shared=Buffer.from(b),site=after-4,delta=bridge-site-4;
        shared.writeUInt16LE(0xf000|((delta>>12)&2047),site);
        shared.writeUInt16LE(0xf800|((delta>>1)&2047),site+2);
        shared.writeUInt16LE(0xdf11,bridge);
        shared.writeUInt16LE(0x4770,bridge+2);
        assert.equal(api.prepare(shared).plans.length,expected,"compressed data versus executed veneer");
    }
    if(!id){
        // The third row expands to 96 bytes. A fixed buffer that fits the
        // smaller rows but spills the last one cannot prove the whole list.
        const limit=Buffer.from(b),end=0x02040000,largest=32*count;
        limit.writeUInt32LE(end-largest,fn+0x50);
        assert.equal(api.prepare(limit).plans[0]?.rows.size,count);
        limit.writeUInt32LE(end-largest+4,fn+0x50);
        assert.equal(api.prepare(limit).plans.length,0,"fixed scratch fits only the prefix");
        limit.writeUInt32LE(end-32,fn+0x50);
        assert.equal(api.prepare(limit).plans.length,0,"minimum fit is not full fit");
        const replaced=Buffer.from(b),y=(p,v)=>replaced.writeUInt16LE(v,p),
            branch=(p,d)=>{const x=d-p-4;y(p,0xf000|((x>>12)&2047));y(p+2,0xf800|((x>>1)&2047));};
        const q=entry+0x60,pool=q+0x24;
        replaced.fill(0,entry,entry+24);
        [0x4c00|((pool-((q+4)&~3))/4),0x1c20,0,0,0x1c20,0x3008,0,0,0x3410,0x1c20].forEach((v,i)=>y(q+2*i,v));
        replaced.writeUInt32LE(ROM+book,pool);
        for(const step of [4,12,20])branch(q+step,fn);
        assert.equal(api.prepare(replaced).plans[0]?.rows.size,3);
        branch(q+20,wrap);
        assert.equal(api.prepare(replaced).plans.length,0);
    }
    const raw=0xd20+id*0x90,caller=0xe80+id*0x30,swi=0xf00+id*4,
        table=0x1100+id*0x60,rawSrc=0x1320+id*0x90,rawBytes=64+32*id,rawTag=30+id;
    ops(raw,[0xb570,0x1c05,0x88a8,0x0940,0,0,0x0404,0x1426,0x2e00,0xdb13,0x88e8,0x0c24,
        0x88aa,0x0952,0x1c21,0,0,0x6828,0x0171,0,0x1889,0x88aa,0x0852,0,0,0x1c20,0xe003]);
    bl(raw+8,swi+16);bl(raw+30,swi+16);bl(raw+46,swi);
    lit(raw+38,2,raw+56,0x06010000);
    ops(raw+60,[0x2000,0xbc70,0xbc02,0x4708]);ops(swi,[0xdf0b,0x4770]);h(swi+16,0x4770);
    ops(caller,[0x2101,0x4008,0x00c0,0,0x1840]);lit(caller+6,1,caller+24,ROM+table);bl(caller+10,raw);
    for(let i=0;i<2;i++){
        w(table+8*i,ROM+rawSrc+rawBytes*i);h(table+8*i+4,rawBytes);h(table+8*i+6,rawTag);
        for(let j=0;j<rawBytes;j++)b[rawSrc+rawBytes*i+j]=(id*7+i*17+j*13)&255;
    }
    const rawResult=api.prepareRaw(b);
    assert.equal(rawResult.rawPlans[0].size,2);assert.equal(rawResult.sites.size,6);
    // Separately linked frame copies paired descriptors into the stack,
    // then its exact raw-sheet and palette call sites consume them.
    const callerFrame=0x1900+id*0x120,desc=callerFrame+0xc0,pixel=desc+0x40,color=pixel+0x80,
        pal=callerFrame+0x50,main=callerFrame, sheetRaw=raw;
    ops(main,[0xb510,0xb08b,0,0x6841,0x6800,0x9007,0x9108,0,0x6841,0x6800,0x9009,0x910a,
        0x4900,0xab06,0x2000,0x466a,0,0,0x466a,0xa807,0x88c1,0x8011,0xac09,0x88a1,0x8051,
        0x4900,0x9102,0,0,0x1c20,0,0,0x4668]);
    lit(main+4,0,main+0x78,ROM+desc);lit(main+14,0,main+0x7c,ROM+desc+8);
    bl(main+32,swi+16);bl(main+54,sheetRaw);bl(main+60,pal);
    ops(pal,[0xb530,0x1c05,0x88a8]);
    w(desc,ROM+pixel);w(desc+4,(20+id)*65536+64);w(desc+8,ROM+color);w(desc+12,20+id);
    for(let i=0;i<64;i++)b[pixel+i]=(i*19+7)&255;
    for(let i=0;i<16;i++)h(color+2*i,(i*243+id)&32767);
    const stacked=api.prepareRaw(b);
    assert.equal(stacked.stackPairs.length,1);
    assert.equal(stacked.rawPlans[0].get(ROM+desc)?.stackOffset,44);
    assert.match(stacked.sites.get(ROM+main+8).replace,/readProvedCartWord/);
    assert.match(stacked.sites.get(ROM+main+18).replace,/readProvedCartWord/);
    for(const edit of [m=>m.writeUInt16LE(0x9008,main+10),m=>m.writeUInt16LE(0xac08,main+44),
        m=>m.writeUInt16LE(0xffff,desc+12),m=>m.writeUInt16LE(0x8000,color+30),
        m=>m.writeUInt32LE(ROM+desc,desc+8),m=>m.writeUInt16LE(127,desc+4)]){
        const other=Buffer.from(b);edit(other);assert.equal(api.prepareRaw(other).stackPairs.length,0);
    }
    // Keep the existing fixture/output unchanged for its original gate.
    b.fill(0,callerFrame,color+32);
    for(const change of [
        m=>m.writeUInt32LE(1,table+20),m=>m.writeUInt16LE(rawTag+1,table+14),
        m=>m.writeUInt16LE(0x2102,caller),m=>m.writeUInt16LE(0xdf0c,swi),
        m=>m.writeUInt32LE(0x06018000,raw+56),m=>m.writeUInt32LE(ROM+table,table)
    ]){const faulty=Buffer.from(b);change(faulty);assert.equal(api.prepareRaw(faulty).rawPlans.length,0);}
    const lst=0x1540+id*0x50,rowsAt=0x1760+id*0x48,invoke=0x1820+id*0x24,
        count2=3+id,art=0x1a20+id*0x20;
    ops(lst,[0xb530,0x1c05,0x2400,0x6828,0x2800,0xd00b,0x00e0,0x1828]);bl(lst+16,raw);
    ops(lst+20,[0x1c60,0x0600,0x0e04,0x00e0,0x1940,0x6800,0x2800,0xd1f3,0xbc30,0xbc01,0x4700]);
    lit(invoke,0,invoke+12,ROM+rowsAt);bl(invoke+2,lst);
    for(let j=0;j<count2;j++){
        w(rowsAt+8*j,ROM+art+96*j);h(rowsAt+8*j+4,32+32*(j%3));h(rowsAt+8*j+6,0x44+j);
        b.fill(0x11+j,art+96*j,art+96*(j+1));
    }
    const catalog=x=>api.prepareRaw(x).rawPlans[0];
    assert.equal(catalog(b).size,count2+3);
    assert.equal(catalog(b).get(ROM+rowsAt+8*count2).data,0);
    assert.match(api.prepareRaw(b).sites.get(ROM+lst+30).replace,/raw0.*0/);
    for(const change of [x=>x.writeUInt32LE(1,rowsAt+8*count2+4),x=>x.writeUInt16LE(0xd1f0,lst+34),
        x=>x.writeUInt16LE(0x44,rowsAt+14),x=>x.writeUInt32LE(ROM+rowsAt,rowsAt)]) {
        const bad=Buffer.from(b);change(bad);assert.equal(catalog(bad).size,2);
    }
    fs.writeFileSync(`${dir}/sprite-sheets-${id}.gba`,b);
    fs.writeFileSync(`${dir}/sprite-sheets-${id}.expect`,[id,results,scratch,ROM+book,ROM+table,ROM+rawSrc,rawBytes,rawTag,...rows.flat()].join(" ")+"\n");
}
console.log("PASS loop, direct compressed and selected raw sheet contracts plus 28 mutations");
for(const [id,entry,loader,wrap,desc] of [[0,0x240,0x370,0x510,0x640],[1,0x28a,0x3b0,0x560,0x700]]){
    const b=Buffer.alloc(0xb00),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const ops=(p,v)=>v.forEach((x,i)=>h(p+2*i,x));
    const bl=(p,d)=>{const x=d-p-4;h(p,0xf000|((x>>12)&2047));h(p+2,0xf800|((x>>1)&2047));};
    const q=entry+14,pool=(entry+64)&~3,alloc=0x5c0,apply=0x5e0,src=desc+32,size=32+32*id,tag=17+id;
    w(0,0xea00007e);b[0xb2]=0x96;w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,ROM+entry+1);
    h(entry,0x4c00|((pool-((entry+4)&~3))/4));w(pool,ROM+desc);
    h(entry+2,0x2000);bl(entry+4,alloc);ops(entry+8,[0x1c01,0x1c20,0x2200|tag]);bl(q,loader);h(q+4,0xe7fe);
    h(alloc,0x4770);h(apply,0x4770);
    ops(loader,[0xb530,0x1c03,0x1c0c,0x1c15,0x20ce,0x0040,0x4285,0xdd07,0xe006]);
    ops(loader+32,[0x6818,0x1c21]);bl(loader+36,wrap);
    ops(loader+40,[0x1c20,0x1c29]);bl(loader+44,apply);h(loader+48,0xbd30);
    ops(wrap,[0xdf11,0x4770]);
    w(desc,ROM+src);h(desc+4,size);h(desc+6,tag);w(src,0x10|(size<<8));
    for(let i=0,p=src+4;i<size;i++){if(!(i&7))b[p++]=0;b[p++]=(i*11+44+id)&255;}
    const found=r=>api.prepare(r).plans.filter(x=>x.split);
    assert.equal(found(b)[0].rows.get(ROM+desc).bytes,size);
    for(const [at,val] of [[desc+6,tag+1],[loader+32,0x6810],[entry+10,0x1c28],[wrap,0xdf12],[desc+4,32+size]]){
        const x=Buffer.from(b);x.writeUInt16LE(val,at);assert.equal(found(x).length,0);
    }
    fs.writeFileSync(`${dir}/sprite-split-${id}.gba`,b);
    fs.writeFileSync(`${dir}/sprite-split-${id}.expect`,[id,ROM+wrap,ROM+loader+41,ROM+desc,ROM+src,size,tag].join(" ")+"\n");
}
console.log("PASS relocated split sprite loader and rejecting mutations");
for(const [id,start,fn,wrap,desc] of [[0,0x240,0x360,0x540,0x680],[1,0x282,0x3a0,0x560,0x700],
    [2,0x240,0x360,0x540,0x680],[3,0x282,0x3a0,0x560,0x700]]){
    const b=Buffer.alloc(0xc00),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const ops=(p,v)=>v.forEach((x,i)=>h(p+2*i,x));
    const bl=(p,d)=>{const x=d-p-4;h(p,0xf000|((x>>12)&2047));h(p+2,0xf800|((x>>1)&2047));};
    const slot=(start+32)&~3,pal=desc+32,tag=34+id,alloc=0x5a0,apply=0x5c0;
    w(0,0xea00007e);b[0xb2]=0x96;w(0x200,0xe59f7000);w(0x204,0xe12fff10);w(0x208,ROM+start+1);
    h(start,0x4800|((slot-((start+4)&~3))/4));w(slot,ROM+desc);bl(start+2,fn);h(start+6,0xe7fe);
    const obj=id>=2,size=obj?64:32;
    if(obj){
        ops(fn,[0xb530,0xb082,0x1c04,0x6820,0x6800,0x0a00,0,0,0x1c05,0x2d00,
            0xd011,0x6820,0x1c29,0,0,0x9500,0x88e1,0x0409,0x88a0,0x4308,0x9001,0x4668,
            0,0,0x1c28,0,0,0xe7fe]);
        bl(fn+44,apply);bl(fn+50,apply);
    }else{
        ops(fn,[0xb530,0xb082,0x1c04,0x6820,0x6800,0x0a00,0,0,0x1c05,0x2d00,
            0xd014,0x6820,0x1c29,0,0,0x9500,0x88a2,0x4906,0x9801,0x4008,0x4310,0x9001,0x4668,0,0,0xe7fe]);
        w(fn+60,0xffff0000);bl(fn+46,apply);
    }
    bl(fn+12,alloc);bl(fn+26,wrap);
    h(alloc,0x4770);h(apply,0x4770);ops(wrap,[0xdf11,0x4770]);
    w(desc,ROM+pal);h(desc+4,obj?size:tag);if(obj)h(desc+6,tag);w(pal,(size<<8)|16);
    for(let i=0,q=pal+4;i<size;i++){if(!(i&7))b[q++]=0;b[q++]=(i*7+id)&127;}
    const scan=x=>api.prepare(x).plans.filter(p=>obj?p.allocated:p.palette);
    assert.equal(scan(b)[0].rows.get(ROM+desc).tag,tag);
    for(const [a,v] of [[desc+(obj?4:6),1],[pal,0x1010],[obj?fn+50:fn+62,0],[fn+8,0x7800],...(obj?[]:[[pal+6,0x80]])]){
        const x=Buffer.from(b);x.writeUInt16LE(v,a);assert.equal(scan(x).length,0);
    }
    if(obj){
        const palFn=fn+0x80,f=0x900,sheets=0xa00,palettes=sheets+24,colors=0xa80;
        const literal=(p,r,a,v)=>{h(p,0x4800|(r<<8)|((a-((p+4)&~3))/4));w(a,v);};
        ops(palFn,[0xb530,0xb082,0x1c04,0x6820,0x6800,0x0a00,0,0,0x1c05,0x2d00,
            0xd014,0x6820,0x1c29,0,0,0x9500,0x88a2,0x4906,0x9801,0x4008,0x4310,0x9001,0x4668,0,0,0xe7fe]);
        w(palFn+60,0xffff0000);bl(palFn+12,alloc);bl(palFn+26,wrap);bl(palFn+46,apply);
        ops(f,[0xb530,0x0600,0,0x0d45,0x186c,0x88e0,0,0,0x0400,0,0x4288,0xd106,0x1c20,
            0,0,0,0x1828,0,0,0xbc30,0xbc01,0x4700]);
        literal(f+4,1,f+52,ROM+sheets);literal(f+18,1,f+56,0xffff0000);literal(f+30,0,f+60,ROM+palettes);
        bl(f+12,apply);bl(f+26,fn);bl(f+34,palFn);
        w(colors,0x2010);
        for(let n=0,i=colors+4;n<32;n++){if(!(n&7))b[i++]=0;b[i++]=(n*3)&127;}
        for(let n=0;n<3;n++){
            w(sheets+8*n,ROM+pal);h(sheets+8*n+4,size);h(sheets+8*n+6,100+n);
            w(palettes+8*n,ROM+colors);h(palettes+8*n+4,100+n);
        }
        assert.match(api.prepare(b).reads.get(ROM+f+10),/field/);
        const wrong=Buffer.from(b);wrong.writeUInt16LE(99,palettes+12);
        assert.equal(api.prepare(wrong).reads.has(ROM+f+10),false);
    }
    fs.writeFileSync(`${dir}/palette-compressed-${id}.gba`,b);
    fs.writeFileSync(`${dir}/palette-compressed-${id}.expect`,[id,ROM+wrap,ROM+fn+31,ROM+desc,ROM+pal,tag,size].join(" ")+"\n");
}
console.log("PASS two compressed RGB15 descriptors and rejecting mutations");
