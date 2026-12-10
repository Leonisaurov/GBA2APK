"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),catalog=require("../sprite-palette-catalog"),
    buffers=require("../palette-buffer-copy");
const dir=process.argv[2],ROM=0x08000000;
for(const [id,helper,entry,batch,loader,leaf,finder,book] of [
    [0,0x340,0x960,0,0xa00,0xb00,0xb80,0xc80],[1,0x410,0x980,0xa00,0xb00,0xc00,0xc80,0xd80]]){
    const b=Buffer.alloc(0x1a00);fs.readFileSync(`${dir}/palette-buffer-${id}.gba`).copy(b,0,0,0xf00);
    const w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const ops=(p,a)=>a.forEach((v,i)=>h(p+2*i,v));
    const bl=(p,to)=>{const x=to-p-4;h(p,0xf000|((x>>12)&2047));h(p+2,0xf800|((x>>1)&2047));};
    const lit=(p,r,at,v)=>{h(p,0x4800|(r<<8)|((at-((p+4)&~3))/4));w(at,v);};
    const ram=0x03004c00+id*0x400,a=0x02008400+id*0x1800,count=id?2:1;
    w(0x208,ROM+entry+1);lit(entry,0,entry+0x30,ROM+book);bl(entry+2,batch||loader);
    h(entry+6,0x2770);h(entry+8,0xe7fe);
    if(batch){
        ops(batch,[0xb530,0x1c05,0x2400,0xe002,0x1c60,0x0600,0x0e04,0x00e0,0x1941,0x6808,0x2800,
            0xd006,0x1c08,0,0,0x0600,0x0e00,0x28ff,0xd1f0,0xbc30,0xbc01,0x4700]);
        bl(batch+26,loader);
    }
    ops(loader,[0xb530,0x1c05,0x88a8,0,0,0x0600,0x0e04,0x2cff,0xd001,0x1c20,0xe017,0,0,0,
        0x0600,0x0e04,0x2cff,0xd00f,0,0x0060,0x1840,0x88a9,0x8001,0x6828,0x0121,0,0,0x1c20,0xe005]);
    bl(loader+6,finder);bl(loader+24,finder);bl(loader+50,leaf);
    lit(loader+22,0,loader+0x3c,65535);lit(loader+36,1,loader+0x40,ram);
    ops(loader+68,[0x20ff,0xbc30,0xbc02,0x4708]);
    ops(leaf,[0xb500,0x0409,0x2280,0x0452,0x1889,0x0c09,0x2220,0,0,0xbc01,0x4700]);bl(leaf+14,helper);
    ops(finder,[0,0x4288,0xd104,0,0x7808,0x1c42,0x700a,0x4770,0x20ff,0x4770]);
    lit(finder,1,finder+0x28,65535);lit(finder+6,1,finder+0x2c,ram+0x40);
    const expected=[];
    for(let i=0;i<count;i++){
        const palette=book+0x30+i*0x20,tag=11+id*10+i;
        const colors=Array.from({length:16},(_,k)=>(k*0x941+id*137+0x13+i*99)&0x7fff);
        w(book+8*i,ROM+palette);w(book+8*i+4,tag);colors.forEach((q,k)=>h(palette+k*2,q));
        expected.push(tag,...colors);
    }
    if(batch){w(book+8*count,0);w(book+8*count+4,0);}
    const p=catalog.prepare(b);
    assert.equal(p.plans.length,1);assert.equal(p.sources.length,count);
    assert.deepEqual(p.catalogTermination,{canonicalSentinelLists:Number(!!batch),
        verifiedPayloadRowsBeforeSentinel:batch?count:0,nonSentinelTypedPrefixes:0,
        verifiedRowsBeforeNonSentinel:0,companionCountedSheetRows:0});
    const alias=where=>{
        const x=Buffer.from(b);
        x.writeUInt32LE(ROM+where,book);
        return catalog.prepare(x).sources;
    };
    assert.equal(alias(entry+0x30).length,0,"ROM pointer from caller literal is not a palette");
    if(batch){
        assert.equal(alias(book+8*count).length,0,"sentinel cannot be used as RGB555");
        assert.equal(alias(book+8*count+8).length,count,"asset can touch the list endpoint");
        assert.equal(alias(book+0x50).length,count,"palette can be shared by multiple descriptors");
        const corrupt=Buffer.from(b);corrupt.writeUInt32LE(1,book+8*count+4);
        assert.equal(catalog.prepare(corrupt).catalogTermination.canonicalSentinelLists,0);
    }
    const bufferPlans=buffers.prepare(b,p.sources).plans.flat();
    for(const source of p.sources)
        assert.ok(bufferPlans.some(plan=>plan.rows.has(source.source+":"+source.bytes)));
    for(const m of [
        x=>x.writeUInt16LE(65535,book+4),x=>x.writeUInt32LE(ROM+book+0x31,book),
        x=>x.writeUInt16LE(0x8001,book+0x30),x=>x.writeUInt16LE(0x88aa,loader+42),
        x=>x.writeUInt16LE(0x2230,leaf+12),x=>x.writeUInt16LE(0x3c11,loader+68)
    ]){const bad=Buffer.from(b);m(bad);assert.equal(catalog.prepare(bad).sources.length,0);}
    const byTag=0xf20+id*0x38,get=0xf90+id*0x52,pick=0x1040+id*0x54,indexBook=0x11b0+id*0x40,
        shade=0x1300+id*0x30,variants=3+id,stop=0x2345+id;
    ops(byTag,[0xb500,0x0400,0x0c00,0,0,0x0600,0x0e01,0,0x4281,0xd004,0x00c8,0,0x1840,
        0,0,0xbc01,0x4700]);bl(byTag+6,get);bl(byTag+26,pick);
    lit(byTag+14,0,(byTag+44)&~3,stop);lit(byTag+22,1,((byTag+44)&~3)+4,ROM+indexBook);
    ops(get,[0xb570,0x0400,0x0c05,0x2200,0,0x8881,0,0x1c04,0x4299,0xd015,0x1c26,0x1c19,
        0x00d0,0x1980,0x8880,0x42a8,0xd106,0x1c10,0xe00d]);
    lit(get+8,0,(get+80)&~3,ROM+indexBook);lit(get+12,3,((get+80)&~3)+4,stop);
    ops(get+48,[0x1c50,0x0600,0x0e02,0x00d0,0x1900,0x8880,0x4288,0xd1eb,0x20ff,0xbc70,0xbc02,0x4708]);
    ops(pick,[0xb510,0x1c04,0x88a0,0,0,0x0600,0x0e00,0x28ff,0xd105,0x1c20,
        0,0,0x0600,0x0e00,0xe000,0x20ff,0xbc10,0xbc02,0x4708]);
    bl(pick+6,finder);bl(pick+20,loader);
    for(let j=0;j<variants;j++){
        const rgb=shade+j*32;w(indexBook+j*8,ROM+rgb);w(indexBook+j*8+4,stop+1+j);
        for(let k=0;k<16;k++)h(rgb+k*2,(k*701+j*301+id)&0x7fff);
    }
    const lookup=x=>catalog.prepare(x).sites.get(ROM+get+28);
    assert.match(lookup(b),/field0.*true/);
    assert.match(catalog.prepare(b).sites.get(ROM+pick+4),/field0.*R\[4\].*true/);
    assert.equal(catalog.prepare(b).sources.length,count+variants);
    for(const change of [x=>x.writeUInt16LE(0x8882,get+28),x=>x.writeUInt16LE(0x00c0,byTag+20),
        x=>x.writeUInt32LE(stop,indexBook+4),x=>x.writeUInt16LE(0x800f,shade+20),
        x=>x.writeUInt32LE(1,indexBook+variants*8+4)]){
        const bad=Buffer.from(b);change(bad);assert.equal(lookup(bad),undefined);
    }
    const duo=0x1610+id*0x46,tagPool=(duo+76)&~3,tiles=0x1720+id*0x40,tileMap=0x1800+id*0x24,
        tags=0x1910+id*0x22,tagsN=3+id;
    ops(duo,[0xb570,0x4646,0xb440,0x1c05,0x1c0e,0x4690,0x062d,0x0e2d,0,0x006c,0x1820,
        0x8800,0,0,0x0100,0x4641,0x794a,0x210f,0x4011,0x4301,0x4640,0x7141,0,0x1824,0x8820,
        0,0,0x1c31,0x3140,0x8008]);
    lit(duo+16,0,tagPool,ROM+tags);lit(duo+44,0,tagPool+4,ROM+tags+2*tagsN);
    bl(duo+24,finder);bl(duo+50,tiles);
    ops(tiles,[0xb500,0x0400,0x0c00,0,0,0x0600,0x0e01,0x29ff,0xd006,0x4800,0x0089,0x1809,0x8808,0xe002]);
    bl(tiles+6,tileMap);
    ops(tileMap,[0xb500,0x0400,0x0c02,0x2100,0x4b00,0x0048,0x18c0,0x8800,0x4290,0xd103]);
    const left=Array.from({length:tagsN},(_,i)=>3+i*2),right=left.map(x=>x+40);
    ops(tags,left.concat(right));
    assert.deepEqual(catalog.prepare(b).tagPairs,[{base:ROM+tags,left,right}]);
    for(const edit of [x=>x.writeUInt16LE(0x8809,duo+22),x=>x.writeUInt16LE(0x0080,duo+18),
        x=>x.writeUInt32LE(ROM+tags+1,tagPool+4),x=>x.writeUInt16LE(65535,tags+2),
        x=>x.writeUInt16LE(4,tags+2*tagsN)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(catalog.prepare(bad).tagPairs.length,0);
    }
    // Independent relocated counted sheet preload followed by a palette
    // list whose next record is observably a different type. Only the
    // known rows and their exact assets may reach the native catalog.
    {
        const image=Buffer.alloc(0x2600);b.copy(image);
        const u=(p,v)=>image.writeUInt16LE(v,p),dw=(p,v)=>image.writeUInt32LE(v>>>0,p),
            seq=(p,...v)=>v.forEach((x,i)=>u(p+2*i,x)),base=0x1c00+id*0x40,setup=0x1a40+id*0x40,
            list=0x1b00+id*28, sheetLoader=0x1bc0+id*2, pool=setup+40,
            sheets=4+id, count=2+id, pal=base+8*sheets;
        const branch=(p,d)=>{const x=d-p-4;u(p,0xf000|((x>>12)&2047));u(p+2,0xf800|((x>>1)&2047));};
        const ld=(p,r,k,v)=>{u(p,0x4800|(r<<8)|((k-((p+4)&~3))/4));dw(k,v);};
        seq(list,0xb530,0x1c05,0x2400,0xe002,0x1c60,0x0600,0x0e04,0x00e0,0x1941,0x6808,
            0x2800,0xd006,0x1c08,0,0,0x0600,0x0e00,0x28ff,0xd1f0,0xbc30,0xbc01,0x4700);
        branch(list+26,loader);
        seq(setup,0xb530,0x2500,0,0x1c20,0,0,0x3408,0x3501,0x2d00|(sheets-1),0xd9f8,0,0,0,0xbc30,0xbc01,0x4700);
        ld(setup+4,4,pool,ROM+base);ld(setup+20,0,pool+4,ROM+pal);
        branch(setup+8,sheetLoader);branch(setup+22,list);
        const typed=[{start:sheetLoader,rows:new Map(Array.from({length:sheets},(_,i)=>[ROM+base+8*i,{tag:11+i}]))}];
        for(let i=0;i<count;i++){
            const rgb=0x2080+id*0x70+32*i;
            dw(pal+8*i,ROM+rgb);dw(pal+8*i+4,11+i);
            for(let k=0;k<16;k++)u(rgb+2*k,(k*913+i*123+id)&0x7fff);
        }
        const tail=pal+8*count;
        dw(tail,0x01020304);dw(tail+4,0x12340000);
        const relative=(rom=image,plans=typed)=>catalog.prepare(rom,plans).plans.flatMap(p=>[...p.rows.keys()])
            .filter(a=>a>=ROM+pal&&a<=ROM+tail);
        assert.deepEqual(relative(),Array.from({length:count},(_,i)=>ROM+pal+8*i));
        assert.equal(relative(image,[]).length,0);
        const termination=(x=image,plans=typed)=>catalog.prepare(x,plans).catalogTermination;
        assert.equal(termination().nonSentinelTypedPrefixes,1);
        assert.equal(termination().verifiedRowsBeforeNonSentinel,count);
        assert.equal(termination().companionCountedSheetRows,sheets);
        assert.equal(termination(image,[]).nonSentinelTypedPrefixes,0);
        const zero=Buffer.from(image);zero.fill(0,tail,tail+8);
        assert.equal(termination(zero).nonSentinelTypedPrefixes,0);
        assert.equal(termination(zero).canonicalSentinelLists,termination().canonicalSentinelLists+1);
        for(const edit of [
            x=>x.writeUInt16LE(1,pal+6), // damage within typed interval
            x=>x.writeUInt16LE(99,pal+4), // tag absent from same sheet set
            x=>x.writeUInt16LE(11,pal+12), // duplicate tag
            x=>x.writeUInt32LE(0,tail), // zero ptr plus nonzero padding isn't a sentinel
            x=>x.writeUInt16LE(0,tail+6), // no positive evidence of a different tail type
            x=>x.writeUInt32LE(ROM+pal+4,pool+4), // wrong adjacency
            x=>x.writeUInt16LE(0x3404,setup+12), // wrong companion stride
        ]){const bad=Buffer.from(image);edit(bad);assert.equal(relative(bad).length,0);}
        // Independent neighboring signed triplets, followed by an exact
        // typed compressed sheet/palette pair (proof token produced by the
        // separate paired-sprite-catalog-layout fixture).
        const signed=0x2260+id*0xa0, lp=signed+64, pairBase=ROM+tail+12,
            pairPal=pairBase+16, pairAsset=ROM+0x2380+id*32;
        dw(tail,0x00fe030a);dw(tail+4,0x00fc0014);dw(tail+8,0x00fd02f5);
        dw(tail+12,pairAsset);dw(tail+16,0x99710020);
        seq(signed-50,0x2700,0x4a00,0x4691,0x201c,0x4448,0x4682,0x2220,0x5eb1,
            0x2022,0x5e32,0x4800,0x4643,0,0,0x0600,0x0e00,0x2840,0xd021,
            0x0104,0x1824,0x00a4,0x464a,0x18a5,0x2018,0x85e8);
        seq(signed,0,0x00b9,0x1809,0x2000,0x5608,0x8c32,0x1880,0x8668,0x2001,
            0x5608,0x8c72,0x1880,0x86e8,0x2002,0x5608,0x8728,0x1c28,0,0,0x4454,
            0x4800,0x6020,0x4800,0x7901,0x1c28,0,0,0x3701,0x2f02,0xd9ce);
        ld(signed,0,lp,ROM+tail);
        for(const off of [-26,34,50])branch(signed+off,sheetLoader);
        const makeRows=(start,data)=>new Map([[start,{data}],[start+8,{data:data+0x40}]]);
        const paired=new Map([[pairBase,{base:pairBase,paletteBase:pairPal,count:2,
            tiles:makeRows(pairBase,pairAsset),palettes:makeRows(pairPal,pairAsset+0x80)}]]);
        const aliases=(x=image,ps=paired)=>catalog.prepare(x,typed,ps).plans.flatMap(p=>[...p.rows.values()])
            .filter(q=>q.addr>=ROM+tail&&q.addr<=ROM+tail+16);
        assert.deepEqual(aliases(),[
            {addr:ROM+tail,data:0x00fe030a,tag:20},
            {addr:ROM+tail+8,data:0x00fd02f5,tag:pairAsset&65535},
        ]);
        const byteView=b=>({length:b.length,readUInt8:b.readUInt8.bind(b),
            readUInt16LE:b.readUInt16LE.bind(b),readUInt32LE:b.readUInt32LE.bind(b)});
        assert.deepEqual(aliases(byteView(image)),aliases());
        for(const reserved of [3,7,11]){
            const bad=Buffer.from(image);bad[tail+reserved]=1;
            assert.deepEqual(aliases(byteView(bad)),[]);
        }
        assert.deepEqual(aliases(image,new Map()),[]);
        // Preserve an interior projection of the compressed table, but
        // not a final cross-type projection without complete proof. No
        // cartridge reader or fake low-source asset is produced.
        const ext=(x=image, firstTag=0x9876, nextData=pairAsset, contiguous=true)=>{
            const meta=paired.get(pairBase);
            const tileRows=new Map([[pairBase,{ptr:pairBase,data:pairAsset,tag:firstTag,bytes:32}],
                [pairBase+8,{ptr:pairBase+(contiguous?8:12),data:nextData,tag:0x9877,bytes:64}]]);
            const p=catalog.prepare(x,typed,new Map([[pairBase,{...meta,tiles:tileRows}]]));
            return {rows:p.plans.flatMap(o=>[...o.rows.values()]).filter(r=>r.addr>=pairBase+4&&r.addr<=pairBase+12),p};
        };
        const projected=ext();
        assert.deepEqual(projected.rows,[{addr:pairBase+4,data:0x98760020,tag:pairAsset&65535}]);
        assert(!projected.p.sources.some(s=>s.source===0x98760020));
        assert.deepEqual(ext(image,0x0876).rows,[]); // mapped/ordinary omitted
        assert.deepEqual(ext(image,0x9876,pairAsset+4).rows,[]); // different next key
        assert.deepEqual(ext(image,0x9876,pairAsset,false).rows,[]); // nonsequential row

        // Full typed record commitment by both producers. It crosses the
        // tile/palette boundary after one same-key interior projection.
        const cat=Buffer.from(image), guard=paired.get(pairBase);
        const tileEnd=pairBase+8, palAsset=pairAsset+0x80;
        const abs=addr=>addr-ROM;
        cat.writeUInt32LE(pairAsset,abs(tileEnd));
        cat.writeUInt32LE(0x98770040,abs(tileEnd+4));
        cat.writeUInt32LE(palAsset,abs(pairPal));
        const meta={...guard,
            tiles:new Map([[pairBase,{ptr:pairBase,data:pairAsset,tag:0x9876,bytes:32}],
                [tileEnd,{ptr:tileEnd,data:pairAsset,tag:0x9877,bytes:64}]]),
            palettes:new Map([[pairPal,{ptr:pairPal,data:palAsset}],[pairPal+8,{ptr:pairPal+8,data:palAsset}]]),
        };
        const inspect=(rom,layout=meta,frames,pointers,selectors,tasks)=>catalog.prepare(rom,typed,new Map([[pairBase,layout]]),frames,pointers,selectors,tasks);
        const exact=inspect(cat);
        assert.deepEqual(exact.catalogBoundaries,{boundedPrefixes:1,crossTypeUnlowered:0,
            unclassifiedAfterPrefix:0,interiorSameKeyAliasesLowered:1,crossTypeBoundaryAliasesLowered:1,interiorPaletteAliasesLowered:0,animationBoundaryAliasesLowered:0,animationPointerSourcesLowered:0,selectorBoundaryAliasesLowered:0,callbackFieldAliasesLowered:0,callbackPaletteViewsLowered:0,
            crossTypeSourceClasses:{unmappedHigh:1,low:0,mapped:0}});
        const boundary=exact.plans.find(q=>q.rows.has(tileEnd+4)).rows.get(tileEnd+4);
        assert.deepEqual(boundary,{addr:tileEnd+4,data:0x98770040,tag:palAsset&65535});
        assert(!exact.sources.some(s=>s.source===boundary.data)); // never invent a high-bus asset
        const pairRows=Buffer.from(cat);
        pairRows.writeUInt32LE(0x237,abs(pairPal+4));
        pairRows.writeUInt32LE(palAsset,abs(pairPal+8));
        pairRows.writeUInt32LE(0x638,abs(pairPal+12));
        const full={...meta,palettes:new Map([[pairPal,{ptr:pairPal,bytes:32,tag:0x237,data:palAsset}],
            [pairPal+8,{ptr:pairPal+8,bytes:32,tag:0x638,data:palAsset}]])};
        const pc=inspect(pairRows,full);
        const tab=pc.plans.find(q=>q.rows.has(tileEnd+4)).rows;
        assert.deepEqual(tab.get(pairPal+4),{addr:pairPal+4,data:0x237,tag:palAsset&65535});
        assert.equal(pc.catalogBoundaries.interiorPaletteAliasesLowered,1);
        assert(!tab.has(pairPal+12));
        const adjacent=Buffer.from(pairRows),commands=new Map();
        for(let i=0;i<3;i++){
            const offset=pairPal+16+4*i,v=7+i,flags=1;
            adjacent.writeUInt32LE(v|(flags<<16),abs(offset));
            commands.set(offset,{offset,v,flags,type:0});
        }
        const extended=inspect(adjacent,full,commands),
            guarded=extended.plans.find(q=>q.rows.has(tileEnd+4)).rows;
        assert.deepEqual(guarded.get(pairPal+12),{addr:pairPal+12,data:0x638,tag:7});
        assert.deepEqual(guarded.get(pairPal+20),{addr:pairPal+20,data:0x10008,tag:9});
        assert.equal(extended.catalogBoundaries.animationBoundaryAliasesLowered,2);
        assert.equal(inspect(adjacent,full,new Map([...commands].slice(1))).catalogBoundaries.animationBoundaryAliasesLowered,0);
        const badCommand=Buffer.from(adjacent);badCommand[abs(pairPal+20)]^=1;
        assert.equal(inspect(badCommand,full,commands).catalogBoundaries.animationBoundaryAliasesLowered,1);
        const table=pairPal+48,head=pairPal+16,withPointers=Buffer.from(adjacent),frames=new Map(commands);
        for(let i=3;i<=7;i++){
            const offset=head+i*4,type=i===7?3:0,v=i===7?0:3,flags=i===7?0:2;
            withPointers.writeUInt32LE(type===3?65535:v|(flags<<16),abs(offset));
            frames.set(offset,{offset,type,v,flags});
        }
        const pointers=new Map([0,4,8,12,16].map(d=>[table+d,d===12?head+4:head]));
        for(const [at,value] of pointers)withPointers.writeUInt32LE(value,abs(at));
        const bridge=inspect(withPointers,full,frames,pointers);
        assert.equal(bridge.catalogBoundaries.animationPointerSourcesLowered,2);
        assert(bridge.sources.some(row=>row.source===head&&row.typedWords.length===8&&row.typedWords[7]===65535));
        assert(bridge.sources.some(row=>row.source===head+4&&row.typedWords[7]===head));
        const nextOwner=Buffer.from(withPointers),owner=table+24,more=new Map(pointers);
        more.set(table+20,head);nextOwner.writeUInt32LE(head,abs(table+20));
        const selectors=[0,0,0,5,1,2,3,3,5,5,4,4];
        selectors.forEach((v,i)=>nextOwner.writeUInt8(v,abs(owner)+i));
        const end=inspect(nextOwner,full,frames,more,[{base:owner,selectors}]);
        const emitted=end.plans.find(q=>q.rows.has(tileEnd+4)).rows;
        assert.deepEqual(emitted.get(table+20),{addr:table+20,data:head,tag:0});
        assert.deepEqual(emitted.get(table+28),{addr:table+28,data:0x03030201,tag:0x0505});
        assert.equal(end.catalogBoundaries.selectorBoundaryAliasesLowered,2);
        assert(!emitted.has(table+36));
        const callbackBase=owner+12,targets=[ROM+0x1801,ROM+0x1805,ROM+0x1809,ROM+0x180d];
        targets.forEach((target,i)=>nextOwner.writeUInt32LE(target,abs(callbackBase+4*i)));
        const tasks=new Map([[ROM+0x1900,{base:callbackBase,targets}]]),sel=[{base:owner,selectors}];
        const callbacks=inspect(nextOwner,full,frames,more,sel,tasks),cb=callbacks.plans.find(q=>q.rows.has(tileEnd+4)).rows;
        assert.equal(callbacks.catalogBoundaries.callbackFieldAliasesLowered,2);
        assert.deepEqual(cb.get(callbackBase),{addr:callbackBase,data:targets[0],tag:targets[1]&65535});
        assert(!callbacks.sources.some(r=>targets.includes(r.source)));
        const colored=Buffer.from(nextOwner);
        for(let i=0;i<16;i++)colored.writeUInt16LE(i===0?0xb5f0:i===14?0x8cf0:0x0600,abs(targets[0]-1)+i*2);
        const colors=inspect(colored,full,frames,more,sel,tasks);
        assert.equal(colors.catalogBoundaries.callbackPaletteViewsLowered,1);
        const row=colors.sources.find(r=>r.source===targets[0]);
        assert(row&&row.verifiedColors.length===16&&!row.typedWords);
        const packed=x=>((x>>>19)&31)|(((x>>>11)&31)<<5)|(((x>>>3)&31)<<10)|((x>>>16)&0x8000);
        assert.equal(packed(row.verifiedColors[0]),0xb5f0);
        assert.equal(packed(row.verifiedColors[14]),0x8cf0);
        colored.writeUInt16LE(0xe000,abs(targets[0]-1)+8);
        assert.equal(inspect(colored,full,frames,more,sel,tasks).catalogBoundaries.callbackPaletteViewsLowered,0);
        const altered=Buffer.from(nextOwner);altered[abs(callbackBase)+6]^=1;
        assert.equal(inspect(altered,full,frames,more,sel,tasks).catalogBoundaries.callbackFieldAliasesLowered,0);
        nextOwner[abs(owner)+1]^=1;
        assert.equal(inspect(nextOwner,full,frames,more,[{base:owner,selectors}]).catalogBoundaries.selectorBoundaryAliasesLowered,0);
        const missing=new Map(frames);missing.delete(head+4*2);
        assert.equal(inspect(withPointers,full,missing,pointers).catalogBoundaries.animationPointerSourcesLowered,0);
        for(const off of [pairPal+4,pairPal+8]){
            const bad=Buffer.from(pairRows);bad[abs(off)]^=1;
            assert.equal(inspect(bad,full).catalogBoundaries.interiorPaletteAliasesLowered,0);
        }
        const notJoined=Buffer.from(cat);notJoined.writeUInt32LE(pairAsset+4,abs(tileEnd));
        const interrupted=inspect(notJoined,{...meta,tiles:new Map([...meta.tiles].map(([key,v])=>[
            key,key===tileEnd?{...v,data:pairAsset+4}:v
        ]))});
        assert.equal(interrupted.catalogBoundaries.crossTypeBoundaryAliasesLowered,0);
        assert.equal(interrupted.catalogBoundaries.crossTypeUnlowered,1);
        const bad=Buffer.from(cat);bad.writeUInt16LE(65,abs(tileEnd+4));
        for(const candidate of [inspect(bad),inspect(cat,{...meta,paletteBase:pairPal+8}),
            catalog.prepare(cat,typed,new Map())]){
            assert.equal(candidate.catalogBoundaries.crossTypeUnlowered,0);
            assert.equal(candidate.catalogBoundaries.unclassifiedAfterPrefix,1);
        }


        for(const edit of [
            x=>x.writeUInt16LE(0x2f03,signed+56), // longer iteration
            x=>x.writeUInt16LE(0x0079,signed+2), // wrong record stride
            x=>x.writeUInt16LE(0x5e08,signed+28), // wrong field width
            x=>x.writeUInt16LE(0xd9cd,signed+58), // invalid loop target
            x=>x.writeUInt8(1,tail+7), // no inter-record padding proof
            x=>x.writeUInt8(0x16,tail+11), // high CpuSet not admitted
            x=>x.writeUInt16LE(65535,tail+4), // cannot manufacture terminator
            x=>x.writeUInt32LE(ROM+tail+4,lp), // layout requires exact adjacency
        ]){const bad=Buffer.from(image);edit(bad);assert.deepEqual(aliases(bad),[]);}
    }
    fs.writeFileSync(`${dir}/sprite-palettes-${id}.gba`,b);
    fs.writeFileSync(`${dir}/sprite-palettes-${id}.expect`,[ram,a,ROM+book,...expected].join(" ")+"\n");
}
console.log("PASS tagged RGB15 paths and two bounded unterminated palette prefixes with negative guards");
