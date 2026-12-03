"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../palette-buffer-copy");
const dir=process.argv[2],ROM=0x08000000;
for(const [id,p,helper,wrap,from,num] of [[0,0x240,0x340,0x480,0x600,9],[1,0x2c0,0x410,0x570,0x700,160]]){
    const b=Buffer.alloc(0x2f00),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const bl=(p,to)=>{const x=to-p-4;h(p,0xf000|((x>>12)&2047));h(p+2,0xf800|((x>>1)&2047));};
    const lit=(p,reg,at,v)=>{h(p,0x4800|(reg<<8)|((at-((p+4)&~3))/4));w(at,v);};
    const a=0x02008400+id*0x1800,c=a+1024;
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,ROM+p+1);
        const sizeSite=p+(id?6:4),linkSite=sizeSite+(id?4:2);
    lit(p,id?5:0,p+0x20,ROM+from);
    if(id)h(p+2,0x1c28);
    h(sizeSite-2,0x1c19);h(sizeSite,0x2200|(id?num:2*num));
    if(id)h(sizeSite+2,0x0052);
    bl(linkSite,helper);
    h(linkSite+4,0x2767);h(linkSite+6,0xe7fe);
    [0xb570,0x1c06,0x1c0c,0x1c15,0x0424,0x042d,0x0be4,0,0x1861,0x0c6d,0x1c2a,
        0,0,0,0x1824,0x1c30,0x1c21,0x1c2a,0,0,0xbc70,0xbc01,0x4700].forEach((v,i)=>h(helper+2*i,v));
    lit(helper+14,1,helper+0x40,a);lit(helper+26,0,helper+0x44,c);
    bl(helper+22,wrap);bl(helper+36,wrap);
    h(wrap,0xdf0b);h(wrap+2,0x4770);
    const palette=Array.from({length:num},(_,i)=>(i*0x545+0xbe+id)&0x7fff);
    palette.forEach((x,i)=>h(from+2*i,x));
    const start=0xb40+id*0x80,seq=(p,ops)=>ops.forEach((op,i)=>h(p+2*i,op));
    if(id){
        seq(start,[0x2300,0,0,0,0x1c84,0x20f1,0x0040,0x1809,0x1812,0x8820,0x8010,0x8820,0x8008,
            0x3402,0x3102,0x3202,0x3301,0x2b04,0xddf5]);
        lit(start+2,2,start+0x2c,a);lit(start+4,0,start+0x30,ROM+from);lit(start+6,1,start+0x34,c);
    }else{
        seq(start,[0,0,0,0x20f1,0x0040,0x1809,0x1812,0x2304,0x89a0,0x8010,0x89a0,0x8008,
            0x3102,0x3202,0x3b01,0x2b00,0xdaf6]);
        lit(start,2,start+0x2c,a);lit(start+2,4,start+0x30,ROM+from);lit(start+4,1,start+0x34,c);
    }
    const plan=api.prepare(b);
    assert.equal(plan.plans.length,1);
    assert.equal(plan.plans[0][0].rows.size,1);
    assert.equal(plan.peekSites.size,2);
    for(const change of [
        b=>b.writeUInt32LE(c+4,start+0x34),
        b=>b.writeUInt16LE(0x8410,start+(id?20:18))
    ]){const mutation=Buffer.from(b);change(mutation);assert.equal(api.prepare(mutation).peekSites.size,0);}
    for(const mut of [
        x=>x.writeUInt32LE(ROM+from+1,p+0x20),x=>x.writeUInt16LE(0x2001,sizeSite),
        x=>x.writeUInt16LE(0x2710,sizeSite),x=>x.writeUInt32LE(c+4,helper+0x44),
        x=>x.writeUInt32LE(0x04000000,helper+0x40),x=>x.writeUInt16LE(0xdf0c,wrap),
        x=>x.writeUInt16LE(0x8001,from+6),x=>x.writeUInt16LE(0x182c,helper+28),
        x=>x.writeUInt16LE(0x0d6d,helper+18)]){
        const bad=Buffer.from(b);mut(bad);assert.equal(api.prepare(bad).plans.length,0);
    }
    if(id)for(const [where,op] of [[p+2,0x1c20],[sizeSite+2,0x0292]]){
        const changed=Buffer.from(b);changed.writeUInt16LE(op,where);
        assert.equal(api.prepare(changed).plans.length,0);
    }
    const standalone=Buffer.from(b),dc=0x2680+id*0x40,dp=dc+24,
        ds=0x27c0+id*0x40,dd=(id?c:a)+32*(id?19:7),link=ROM+dc+11;
    const dh=(q,x)=>standalone.writeUInt16LE(x,q),dw=(q,x)=>standalone.writeUInt32LE(x>>>0,q);
    dh(dc,0x4800|((dp-((dc+4)&~3))/4));dh(dc+2,0x4900|((dp+4-((dc+6)&~3))/4));
    dw(dp,ROM+ds);dw(dp+4,dd);dh(dc+4,0x2210);
    const branch=wrap-dc-10;
    dh(dc+6,0xf000|((branch>>12)&2047));dh(dc+8,0xf800|((branch>>1)&2047));
    dh(dc+10,0x2767);dh(dc+12,0xe7fe);dw(0x208,ROM+dc+1);
    for(let i=0;i<16;i++)dh(ds+2*i,(0x67+683*i+id)&0x7fff);
    const scoped=x=>api.prepare(x).plans.some(v=>v.some(c=>c.directCopies?.has(link)));
    assert.equal(scoped(standalone),true);
    for(const edit of [x=>x.writeUInt32LE(dd+2,dp+4),x=>x.writeUInt32LE(0x05000000,dp+4),
        x=>x.writeUInt32LE(ROM+ds+1,dp),x=>x.writeUInt16LE(0x220f,dc+4),
        x=>x.writeUInt16LE(0xdf0c,wrap),x=>x.writeUInt16LE(0x8000,ds+30)]){
        const changed=Buffer.from(standalone);edit(changed);assert.equal(scoped(changed),false);
    }
    fs.writeFileSync(dir+'/palette-direct-'+id+'.gba',standalone);
    fs.writeFileSync(dir+'/palette-direct-'+id+'.expect',[dd,id,ROM+dc+12].join(' ')+"\n");
    const select=0xa00+id*0x50,caller=0x940+id*0x40,sw=select+16,pool=(sw+7)&~3,
        table=pool+4,first=table+12,tail=first+12,pat=0xd00+id*0x60;
    if(pat+96<=b.length){
        seq(select,[0xb500,0x0600,0x0e00,0x2802,0xd800|(((first+8)-(select+12))>>1),0x0080,0,0x1840,0x6800,0x4687]);
        lit(select+12,1,pool,ROM+table);
        for(let j=0;j<3;j++){
            const arm=first+j*4;
            w(table+4*j,ROM+arm);h(arm,0x2000|16*j);h(arm+2,0xe000|(((tail-(arm+6))>>1)&2047));
            for(let c=0;c<16;c++)h(pat+32*j+2*c,(j*41+c*73)&32767);
        }
        seq(tail,[0x0040,0,0x1840,0xbc02,0x4708]);lit(tail+2,1,tail+0x14,ROM+pat);
        bl(caller,select);h(caller+4,0x1c29);h(caller+6,0x2220);bl(caller+8,helper);
        bl(caller+16,select);seq(caller+20,[0x301e,0x2100,0x2202]);bl(caller+26,helper);
        const extended=api.prepare(b).plans[0][0].rows;
        for(let j=0;j<3;j++){
            assert.equal(extended.get((ROM+pat+32*j)+":32")?.colors.length,16);
            assert.equal(extended.get((ROM+pat+32*j+30)+":2")?.colors.length,1);
        }
        const outOfBank=Buffer.from(b);outOfBank.writeUInt16LE(0x3020,caller+20);
        assert.equal(api.prepare(outOfBank).plans[0][0].rows.has((ROM+pat+32)+":2"),false);
        const broken=Buffer.from(b);broken.writeUInt16LE(0x2011,first+4);
        assert.equal(api.prepare(broken).plans[0][0].rows.has((ROM+pat)+":32"),false);
    }
    const viaGetter=Buffer.from(standalone),choice=id?2:1,copied=ROM+pat+32*choice,
        getterLink=ROM+dc+15,next=dc+16;
    b.copy(viaGetter,select,select,tail+24);
    b.copy(viaGetter,pat,pat,pat+96);
    const gh=(p,v)=>viaGetter.writeUInt16LE(v,p),gw=(p,v)=>viaGetter.writeUInt32LE(v>>>0,p);
    const gbl=(p,t)=>{const k=t-p-4;gh(p,0xf000|(k>>12&2047));gh(p+2,0xf800|(k>>1&2047));};
    gh(dc,0x2000|choice);gbl(dc+2,select);
    gh(dc+6,0x4900|((dp+4-((dc+10)&~3))/4));gh(dc+8,0x2210);gbl(dc+10,wrap);
    gh(dc+14,0x2767);gh(next,0xe7fe);
    gw(dp+4,dd);
    for(let i=0;i<16;i++)gh(copied-ROM+2*i,(0x67+683*i+id)&0x7fff);
    const receipt=x=>api.prepare(x).plans.flat().map(p=>p.directCopies?.get(getterLink)).find(Boolean),
        gp=api.prepare(viaGetter).plans.flat().find(p=>p.directCopies?.has(getterLink)),selectedBank=receipt(viaGetter);
    assert.equal(selectedBank.source,copied);
    assert.equal(selectedBank.dest,dd);
    assert.equal(selectedBank.bytes,32);
    assert.equal(selectedBank.colors.length,16);
    assert.ok(!gp.rows.has(selectedBank.key));
    assert.equal([...gp.directCopies.values()].some(x=>x.source===ROM+pat),false);
    for(const mutate of [
        x=>x.writeUInt16LE(0x2003,dc),
        x=>x.writeUInt16LE(0x2211,dc+8),
        x=>x.writeUInt16LE(0x46c0,dc+8),
        x=>x.writeUInt16LE(0xdf0c,wrap),
        x=>x.writeUInt16LE(0x200f,first+4),
        x=>x.writeUInt32LE(dd+2,dp+4),
        x=>x.writeUInt32LE(0x05000000,dp+4),
        x=>x.writeUInt16LE(0x8000,copied-ROM+12),
        x=>x.writeUInt32LE(ROM+pat+1,tail+0x14),
        x=>x.writeUInt32LE(ROM+tail,tail+0x14),
    ]){const bad=Buffer.from(viaGetter);mutate(bad);assert.equal(receipt(bad),undefined);}
    const otherBank=Buffer.from(viaGetter);otherBank.writeUInt16LE(0xf123,pat+4);
    assert.deepEqual(receipt(otherBank),selectedBank); // no ownership inferred from unselected bank bytes
    fs.writeFileSync(dir+'/palette-getter-'+id+'.gba',viaGetter);
    fs.writeFileSync(dir+'/palette-getter-'+id+'.expect',[dd,id,ROM+next].join(' ')+"\n");
    const fade=0x1020+id*0x60,get=0x1160+id*0x80,mixer=0x1200+id*0x80,
        bank=0x1480+id*0xc0,indices=get+24,arms=indices+20,done=arms+18;
    seq(get,[0xb500,0x0600,0x0e00,0x2804,0xd800|(((arms+16)-(get+12))>>1),0x0080,0,0x1840,0x6800,0x4687]);
    lit(get+12,1,indices-4,ROM+indices);
    for(let i=0;i<5;i++){
        const q=arms+4*i;
        w(indices+4*i,ROM+q);h(q,0x2000+i*16);
        if(i<4)h(q+2,0xe000|(((done-q-6)>>1)&2047));
        for(let n=0;n<16;n++)h(bank+i*32+n*2,(i*67+n*17+id*23)&32767);
    }
    seq(done,[0x0040,0,0x1840,0xbc02,0x4708]);lit(done+2,1,get+88,ROM+bank);
    seq(fade,[0x2002,0,0,0x8bc2,0,0x2101,0x4249,0x9200,id?0x2210:0x2200,id?0x2300:0x2310]);
    bl(fade+2,get);lit(fade+8,0,fade+32,0xffffdfff);bl(fade+20,mixer);
    seq(mixer,[0xb5f0,0x4647,0xb480,0x1c04,0x9806,0x0609,0x0e0e,0x0612,0x0e12,0x4694,0x061b,0x0e1f]);
    const selected=api.prepareFadeColors(b);
    assert.equal(selected.sites.has(ROM+fade+6),true);assert.equal(selected.colors.size,5);
    for(const change of [
        x=>x.writeUInt16LE(0x2011,arms+4),x=>x.writeUInt16LE(0x8b82,fade+6),
        x=>x.writeUInt16LE(0x8000,bank+8),x=>x.writeUInt32LE(ROM+x.length-120,get+88)
    ]){const faulty=Buffer.from(b);change(faulty);assert.equal(api.prepareFadeColors(faulty).colors.size,0);}
    const unroll=0x1610+id*0x100,src=0x1920+id*0xc0,bytes=id?96:64,paletteSlot=29+id,limitSlot=47-id;
    seq(unroll-56,[0x2005,0x0600,0x9000|paletteSlot]);
    if(id){
        seq(unroll-42,[0x2016,0x9008,0x9808,0x00c1,0x181a,0x910a,0x980a,0x3850,0x9000|limitSlot]);
    }else seq(unroll-20,[0x2000|bytes,0x9000|limitSlot]);
    h(unroll-6,0x9b00|paletteSlot);lit(unroll-4,4,unroll+0x54,ROM+src);h(unroll-2,0x9e00|limitSlot);
    seq(unroll,[0x5b60,0x5358,0x1958,0x1961]);
    for(let j=1;j<16;j++){
        const r=j===15?1:2;
        seq(unroll+4+4*j,[0x8808|(j<<6)|r,0x8000|(j<<6)|r]);
    }
    seq(unroll+68,[0x3520,0x42ae,0xd1da]);
    const colors=Array.from({length:bytes/2},(_,i)=>i>=32?0:(i*537+id*511)&32767);
    colors.forEach((x,i)=>h(src+2*i,x));h(src+bytes,0xffff);
    const expanded=api.prepareUnrolledRows(b);
    assert.equal(expanded.sites.size,16);assert.deepEqual(expanded.rows.get(ROM+src),colors);
    for(const ch of [
        x=>x.writeUInt16LE(0x3540,unroll+68),x=>x.writeUInt16LE(0x805a,unroll+10),
        x=>x.writeUInt16LE(0x8000,src+bytes-2),x=>x.writeUInt16LE(0x2004,unroll-56),
        x=>x.writeUInt16LE(0x9e01,unroll-2),x=>{if(id)x.writeUInt16LE(0x1801,unroll-34);
            else x.writeUInt16LE(0x2041,unroll-20);}
    ]){const bad=Buffer.from(b);ch(bad);assert.equal(api.prepareUnrolledRows(bad).sites.size,0);}
    const blend=0x1a50+id*0x22,pool2=(blend+156)&~3,theme=0x1b54+id*0x44;
    seq(blend,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb081,0x0400,0x0c00,0x4680,0x0409,0x0c09,
        0x468c,0x0612,0x0e17,0x4668,0x8003,0x2600,0x4566,0xd22f,0,0x4682,0,0x4689,0x4640,
        0x1835,0x042d,0x0bed,0x4651,0x1868,0x6803,0x06dc,0x059a,0x045b,0x444d,0x0ee4,0x9900,
        0x06c8,0x0ec0,0x1b00,0x4378,0x1100,0x1824,0x0ed2,0x0588,0x0ec0,0x1a80,0x4378,0x1100,
        0x1812,0x0152,0x4314,0x0edb,0x0449,0x0ec9,0x1ac9,0x1c08,0x4378,0x1100,0x181b,0x029b,
        0x431c,0x802c,0x1c70,0x0400,0x0c06,0x4566,0xd3d3,0xb001,0xbc38,0x4698,0x46a1,0x46aa,
        0xbcf0,0xbc01,0x4700]);
    lit(blend+38,0,pool2,a);lit(blend+42,1,pool2+4,c);
    const indexed=Array.from({length:5+id},(_,j)=>20+j*911+id*1051);
    seq(theme,[...indexed,id?0x8000:0,0x7777]);
    const reads=[];
    for(let k=0;k<3;k++){
        const q=0x820+id*0x20+0x28*k+(id?2:0),read=q+8;
        reads.push(read);
        h(q,k===2?0x7a32:0x46c0);
        lit(q+2,k===2?3:2,(q+25)&~3,ROM+theme);
        seq(q+4,[0x0041|((7-id)<<3),k===2?0x18c9:0x1889,0x880b,0x2110]);
        if(k<2)h(q+12,0x2200+k*16);
        bl(q+(k===2?12:14),blend);
    }
    const indexedResult=api.prepareIndexedFadeColors(b);
    assert.deepEqual(indexedResult.plans,[{base:ROM+theme,data:indexed}]);
    assert.deepEqual([...indexedResult.sites.keys()],reads.map(p=>ROM+p));
    for(const change of [
        x=>x.writeUInt16LE(0x880a,reads[0]),x=>x.writeUInt16LE(0x2210,reads[0]+4),
        x=>x.writeUInt16LE(0x0048,reads[2]-4),x=>x.writeUInt32LE(c+2,pool2+4),
        x=>x.writeUInt16LE(0xd3d2,blend+132),x=>x.writeUInt16LE(0,theme+2),
        x=>x.writeUInt32LE(ROM+theme+2,(reads[2]+17)&~3)
    ]){const bad=Buffer.from(b);change(bad);assert.equal(api.prepareIndexedFadeColors(bad).plans.length,0);}
    // A transfer spanning the next independently valid compressed asset
    // must preserve the whole halfword, including its ignored color bit.
    const n=id?96:72,bound=from+(id?64:32),payload=192;
    h(sizeSite,0x2200|(id?n/2:n)); // id 1 already scales this byte count by two.
    for(let q=from;q<bound;q+=2)h(q,(q*17+id*23)&32767);
    w(bound,0x10|(payload<<8));
    for(let j=0,k=bound+4;j<payload;j++){if(!(j&7))b[k++]=0;b[k++]=(j*5+192+id)&255;}
    const mixed=api.prepare(b).plans[0][0].rows.get((ROM+from)+":"+n);
    assert(mixed.colors.some(x=>x<0));
    const damaged=Buffer.from(b);damaged[bound]=0x11;
    assert.equal(api.prepare(damaged).plans[0]?.[0]?.rows.has((ROM+from)+":"+n)??false,false);
    const early=Buffer.from(b);early.writeUInt16LE(0x8001,from+2);
    assert.equal(api.prepare(early).plans[0]?.[0]?.rows.has((ROM+from)+":"+n)??false,false);
    const cropped=Buffer.from(b);cropped.writeUInt32LE(0x00000810,bound);
    assert.equal(api.prepare(cropped).plans[0]?.[0]?.rows.has((ROM+from)+":"+n)??false,false);
    const exact=Array.from({length:n/2},(_,i)=>b.readUInt16LE(from+2*i));
    const uploader=0x1c20+id*0x34,search=0x1d00+id*0x50,tagBank=0x1e00+id*0x48,
        tagColors=0x2000+id*0x70,sPool=(search+76)&~3,uPool=(uploader+58)&~3,tagCount=2+id;
    seq(uploader,[0xb510,0x1c0c,0x0400,0x0c00,0x0624,0x0e24]);bl(uploader+12,search);
    h(uploader+16,0x0600);lit(uploader+18,1,uPool,ROM+tagBank);
    seq(uploader+20,[0x0d40,0x1840,0x6800,0x0521,0x2280,0x0452,0x1889,0x0c09,0x2220]);
    bl(uploader+38,helper);h(uploader+42,0x1c20);bl(uploader+44,helper);
    seq(uploader+48,[0xbc10,0xbc01,0x4700]);
    seq(search,[0xb570,0x0400,0x0c05,0x2200]);lit(search+8,0,sPool,ROM+tagBank);h(search+10,0x8881);
    lit(search+12,3,sPool+4,0x11fe+id);
    seq(search+14,[0x1c04,0x4299,0xd015,0x1c26,0x1c19,0x00d0,0x1980,0x8880,0x42a8,0xd106,0x1c10,0xe00d]);
    seq(search+48,[0x1c50,0x0600,0x0e02,0x00d0,0x1900,0x8880,0x4288,0xd1eb,0x20ff,0xbc70,0xbc02,0x4708]);
    for(let j=0;j<tagCount;j++){
        w(tagBank+8*j,ROM+tagColors+32*j);h(tagBank+8*j+4,0x1104+j);
        for(let i=0;i<16;i++)h(tagColors+32*j+2*i,((j+1)*153+i*117)&32767);
    }
    const indexedTags=api.prepare(b);
    assert.match(indexedTags.peekSites.get(ROM+uploader+24),/g.rw/);
    assert.equal(indexedTags.plans[0][0].rows.get((ROM+tagColors+32)+":32")?.colors.length,16);
    for(const edit of [x=>x.writeUInt16LE(0x1117,tagBank+tagCount*8+4),x=>x.writeUInt16LE(0x8000,tagColors+6),
        x=>x.writeUInt16LE(0x221f,uploader+36),x=>x.writeUInt16LE(0x1104,tagBank+12)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(api.prepare(bad).peekSites.has(ROM+uploader+24),false);
    }
    const allocCopy=0x2260+id*0x68,alloc=0x2360+id*0x6c,tagSearch=0x2480+id*0x64,
        allocPool=(allocCopy+46)&~3,finderPool=(tagSearch+60)&~3,emptyPool=(alloc+50)&~3,allocColors=0x25e0+id*0x40;
    seq(allocCopy,[0x2090+id,0x0140]);bl(allocCopy+4,alloc);
    seq(allocCopy+8,[0x1c05,0x062d,0x0e2d]);lit(allocCopy+14,0,allocPool,ROM+allocColors);
    h(allocCopy+16,0x0169);lit(allocCopy+18,2,allocPool+4,a+512);h(allocCopy+20,0x1889);
    lit(allocCopy+22,2,allocPool+8,0x04000008);bl(allocCopy+24,wrap);h(allocCopy+28,0x1c28);bl(allocCopy+30,helper);
    seq(alloc,[0xb510,0x0400,0x0c04]);lit(alloc+6,0,emptyPool,65535);bl(alloc+8,tagSearch);
    seq(alloc+12,[0x0600,0x0e02,0x2aff,0xd009]);lit(alloc+20,1,emptyPool+4,0x03001c00+16*id);
    seq(alloc+22,[0x0050,0x1840,0x8004,0x1c10,0xe004]);seq(alloc+40,[0x20ff,0xbc10,0xbc02,0x4708]);
    seq(tagSearch,[0xb500,0x0400,0x0c02]);lit(tagSearch+6,0,finderPool,0x03003300);
    seq(tagSearch+8,[0x7801,0x290f,0xd811]);lit(tagSearch+14,3,finderPool+4,0x03001c00+16*id);
    seq(tagSearch+16,[0x0048,0x18c0,0x8800,0x4290,0xd106,0x1c08,0xe00a]);
    seq(tagSearch+46,[0x290f,0xd9ee,0x20ff,0xbc02,0x4708]);
    for(let j=0;j<16;j++)h(allocColors+2*j,(129*j+40+id)&32767);
    const directAlloc=rom=>api.prepare(rom).plans[0][0].allocations?.get(ROM+allocCopy+29);
    assert.deepEqual(directAlloc(b),{key:(ROM+allocColors)+":32",source:ROM+allocColors,dest:a+512});
    for(const m of [x=>x.writeUInt32LE(0x04000009,allocPool+8),x=>x.writeUInt32LE(a,allocPool+4),
        x=>x.writeUInt32LE(0x03001c20,finderPool+4),x=>x.writeUInt16LE(0x2910,tagSearch+46),
        x=>x.writeUInt16LE(0x8000,allocColors+8)]){
        const invalid=Buffer.from(b);m(invalid);assert.equal(directAlloc(invalid),undefined);
    }
    const variantSize=3+id,variantBook=[0x2a80+id*0x14,0x2b70+id*0x20],slotColumns=0x2d20+id*8,
        selectorRAM=a+0x260,namespace=0x1100+id*2,renderTag=0x1104,variantStop=0x11fe+id,
        variantRead=[0x2716+id*0x40,0x281a+id*0x58];
    b.set([1,7,2,3,255,255],slotColumns);
    const cond=(p,d,c)=>h(p,0xd000|(c<<8)|(((d-p-4)/2)&255));
    const jump=(p,d)=>h(p,0xe000|(((d-p-4)/2)&2047));
    for(const [i,p] of variantRead.entries()){
        const pool=(p+53)&~3,tail=p+66+4*i,catalog=variantBook[i];
        seq(p-12,[0x1c20,0x1c29,0,0,0x2300,0,0x8808,0,0x4290]);
        bl(p-8,uploader);lit(p-2,1,pool,ROM+catalog);lit(p+2,2,pool+4,variantStop);
        cond(p+6,tail+16,0);lit(p+8,0,pool+8,ROM+slotColumns);
        seq(p+10,[0x182d,0x1c16,0x00da,0x1850,0x8800,0x42a0]);
        cond(p+22,tail,1);
        seq(p+24,[0x3104,0x1851,0,0x7800,0x6809,0x0040,0x1840,0x8800,0x7829]);
        lit(p+28,0,pool+12,selectorRAM);bl(p+42,uploader);jump(p+46,tail+16);
        seq(tail,[0x1c58,0x0600,0x0e03,0x00d8,0x1840,0x8800,0x42b0,0,0xbc70,0xbc01,0x4700]);
        cond(tail+14,p+14,1);
        for(let j=0;j<2;j++){
            const vec=catalog-(j+1)*2*variantSize;
            for(let k=0;k<variantSize;k++)h(vec+2*k,renderTag+i+j+k);
            h(catalog+8*j,namespace+4*i+j);w(catalog+8*j+4,ROM+vec);
        }
        h(catalog+16,variantStop);
    }
    const variantSites=rom=>require("../palette-buffer-copy").prepare(rom).peekSites;
    const variants=variantSites(b);
    for(const [i,p] of variantRead.entries()){
        for(const j of [0,18,32,38,40,76+4*i])assert.ok(variants.has(ROM+p+j),`missing typed variant site ${i}/${j}`);
        assert.equal(variants.has(ROM+p+78+4*i),false);
        assert.match(variants.get(ROM+p+32),/g.rw\(R\[1\]\)/);
        assert.match(variants.get(ROM+p+38),/g.ldrh\(R\[0\]\)/);
        assert.match(variants.get(ROM+p+40),/g.rb\(R\[5\]\)/);
    }
    for(const edit of [
        x=>x.writeUInt16LE(variantStop^4,variantBook[0]+16),x=>x.writeUInt16LE(namespace,variantBook[0]+8),
        x=>x.writeUInt32LE(selectorRAM+1,((variantRead[0]+53)&~3)+12),x=>x[slotColumns+4]=0xfe,
        x=>x.writeUInt16LE(0x6009,variantRead[1]+32),
        x=>x.writeUInt32LE(ROM+variantBook[0]-1,variantBook[0]+4)
    ]){
        const bad=Buffer.from(b);edit(bad);assert.equal(variantSites(bad).has(ROM+variantRead[0]),false);
    }
    const worldSource=0x2df0,worldBytes=id?192:222;
    for(let i=0;i<worldBytes/2;i++)h(worldSource+2*i,(i*23+19)&0x7fff);
    const world=[{helper:ROM+helper,source:ROM+worldSource,bytes:worldBytes}];
    assert.equal(api.prepare(b,world).plans.flatMap(x=>x).flatMap(x=>[...x.rows.values()])
        .find(r=>r.source===ROM+worldSource)?.colors.length,worldBytes/2);
    const invalidColors=Buffer.from(b);invalidColors.writeUInt16LE(0x8000,worldSource+worldBytes-2);
    assert.equal(api.prepare(invalidColors,world).plans.flatMap(x=>x).some(x=>x.rows.has((ROM+worldSource)+":"+worldBytes)),false);
    fs.writeFileSync(`${dir}/palette-buffer-${id}.gba`,b);
    fs.writeFileSync(`${dir}/palette-buffer-${id}.expect`,[a,c,ROM+from,ROM+helper+27,ROM+bank,id,ROM+src,bytes,...exact,ROM+allocColors,ROM+allocCopy+29].join(" ")+"\n");
    // Keep the same palette consumer and use a different argument schedule.
    // The byte count goes through R8 in one variant and can be prepared
    // before the source literal. R1 remains a live index during the copy.
    const renamed=Buffer.from(b);
    const mov=(dst,src)=>0x4600|(dst&7)|((dst&8)<<4)|(src<<3);
    const steps=id
        ?[0x2000|(n/2),mov(8,0),0x1c19,0, mov(0,4),mov(2,8),0x0052]
        :[0x2400|n,0x1c19,0,0x1c22,mov(0,5)];
    const litIndex=id?3:2,load=p+2*litIndex,call=p+2*steps.length;
    steps[litIndex]=0x4800|((id?4:5)<<8)|((p+0x20-((load+4)&~3))/4);
    const delta=helper-call-4;
    [...steps,0xf000|((delta>>12)&2047),0xf800|((delta>>1)&2047),0x2767,0xe7fe]
        .forEach((v,i)=>renamed.writeUInt16LE(v,p+2*i));
    const key=(ROM+from)+":"+n,got=rom=>api.prepare(rom).plans.some(g=>g.some(x=>x.rows.has(key)));
    assert.equal(got(renamed),true);
    const corruptAt=id?1:3;
    for(const op of [0xe000,0x6812,mov(id?8:2,15),0x2201]){
        const bad=Buffer.from(renamed);
        bad.writeUInt16LE(op,p+2*corruptAt);
        assert.equal(got(bad),false);
    }
    fs.writeFileSync(`${dir}/palette-buffer-${id+2}.gba`,renamed);
    fs.copyFileSync(`${dir}/palette-buffer-${id}.expect`,`${dir}/palette-buffer-${id+2}.expect`);

}
console.log("PASS two dual-buffer RGB15 paths, indexed color selectors and bounded unrolled copies with rejecting mutations");
