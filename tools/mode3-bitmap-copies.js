"use strict";
// Thumb Mode 3 clipped RGB555 blitter; includes its local literal pool.
const BODY=[
    0xb5f0,0x4644,0x465f,0x4656,0x464d,0xb4f0,0x8803,0xb08f,0x18cc,0x9302,0x9404,0x2cf0,
    0xdd01,0x25f0,0x9504,0x8843,0x18d3,0x9303,0x2ba0,0xdd01,0x23a0,0x9303,0x9d02,0x4253,
    0x1c2c,0x435c,0x43cb,0x17db,0x400b,0x469b,0x43d3,0x17db,0x9408,0x9c03,0x401a,0x1d03,
    0x4694,0x930b,0x4294,0xdc00,0xe08a,0x1c2c,0x0112,0x4665,0x1b52,0x4d4f,0x0112,0x465b,
    0x189f,0x1963,0x005b,0x9305,0x4663,0x4363,0x9c08,0x191d,0x1854,0x1b2e,0x9d05,0x35e1,
    0x35ff,0x9506,0x465d,0x1a6c,0x9d08,0x191c,0x192c,0x3402,0x0076,0x0064,0x1986,0x1904,
    0x9804,0x465d,0x1b45,0x9509,0x0068,0x086d,0x46aa,0x006d,0x46a8,0x44d8,0x9501,0x4645,
    0x950a,0x9d01,0x007f,0x2d00,0xd06e,0x9d0a,0x1a69,0x910c,0x9909,0x4699,0x230c,0x428b,
    0x419b,0x425b,0x9307,0x23c0,0x04db,0x18c3,0x930d,0x4690,0x2200,0x9b04,0x455b,0xdd38,
    0x4930,0x25c0,0x187b,0x04ed,0x1c11,0x429c,0x4151,0x1978,0x1d23,0x1c15,0x4298,0x4155,
    0x1c2b,0x430b,0x9907,0x4219,0xd03f,0x1c03,0x4323,0x2503,0x421d,0xd13a,0x9901,0x2900,
    0xd00f,0x1c21,0x2300,0x4654,0x468a,0xc920,0x3301,0xc020,0x42a3,0xd3fa,0x4653,0x9d09,
    0x46a2,0x1c1c,0x9b01,0x42ab,0xd00f,0x9808,0x990c,0x1c03,0x444b,0x185b,0x9d0b,0x980a,
    0x005b,0x5b59,0x1c03,0x4443,0x25c0,0x005b,0x04ed,0x195b,0x8019,0x9905,0x2001,0x4484,
    0x1876,0x9b06,0x9802,0x9903,0x37e1,0x25f0,0x37ff,0x18e4,0x44a8,0x4481,0x458c,0xd1b4,
    0xb00f,0xbc3c,0x4690,0x4699,0x46a2,0x46ab,0xbcf0,0xbc01,0x4700,0x9d0d,0x19e9,0x4d08,
    0x1833,0x195b,0x881b,0x8003,0x3002,0x4288,0xd1f7,0xe7dc,0x465d,0x950a,0xe78d,0x46c0,
    0xff10,0x7fff,0x0004,0x0600,0x0004,0xfa00,
];

const TRAVERSAL_BODY=[
    0xb5f0,0xffff,0xffff,0x2100,0x5870,0x0082,0x5898,0x2800,0xd034,0x1872,0x6855,0x00ac,
    0x591c,0x42a0,0xd031,0x6c17,0x00b8,0x5818,0x2800,0xd029,0x6c57,0x00bd,0x595d,0x42a8,
    0xd027,0x2c00,0xd025,0x6897,0x00b8,0x5818,0x4284,0xd020,0x2d00,0xd01e,0x6c97,0x00bc,
    0x591c,0x42a5,0xd019,0x2800,0xd014,0x68d7,0x00bd,0x595d,0x42a8,0xd012,0x2c00,0xd010,
    0x6cd2,0x0092,0x5898,0x4284,0xd00b,0x2d00,0xd009,0x2800,0xd004,0x3110,0x2940,0xd1c7,
    0x2001,0x4240,0xbcf0,0xbc02,0x4708,0x2000,0xe7fa,0x46c0,
];

const MOVE_HEAD=[
    0xb5f0,0x465f,0x4656,0x4644,0x464d,0xb4f0,0xffff,0x0183,0xffff,0x18d7,0xffff,0x1d1a,
    0xffff,0x18a4,0x3204,0x18aa,0x6809,0x46a2,0x330c,0xb099,0x18ed,0x0080,0x4693,0x4652,
    0x9117,0xffff,0x2100,0x9016,0x9501,0x9200,0x4688,0x9c00,0x683d,0x6820,0x465c,0x6824,
    0x00aa,0x0085,0x4684,0x9510,0x59a8,0x9402,0x00a5,0x9c01,0x6824,
    0x9013,0x59a8,0x9511,0x00a5,0x9014,0x59a8,0x940d,0x9512,0x9015,
];

const DIGIT_SHAPE=[0xffff,0x881f,0x1c26,0x437e,0x4698,0x1bae,0xab00,0x00a5,
            0x195d,0x23b4,0x469a,0x682b,0x4650,0x4358,0x1c31,0x4440,0x464a,
            0xffff,0xffff,0x19f6,0x3d04,0x3c01,0xd2f3,0xb00a,0xbc1c,0x4690,0x4699,0x46a2,0xbcf0,0xbc01,0x4700];
const ROM=0x08000000,MAX_PIXELS=192*1024;
const ROLES=[[0x0c,"width"],[0x1e,"height"],[0x112,"word"],[0x13a,"tailIndexed"],[0x184,"tail"]];
const hex=n=>"0x"+(n>>>0).toString(16);

function collect(rom){
    const entries=[],images=[],sites=new Map(),byBase=new Map(),owners=new Map();
    const result={images,sites,owners,grids:[],atlases:[],indexedConsumers:[],traversals:[],moveTraversals:[],redraws:[],digitAtlases:[]},size=rom.length;
    const fit=(p,n)=>p>=0xc0&&p+n<=size,h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const match=(mask,value)=>rom.matchHalfwords?rom.matchHalfwords(mask,value,0xc0,size-1):
        (function*(){for(let p=0xc0;p+2<=size;p+=2)if((h(p)&mask)===value)yield p;})();
    for(const t of match(0xffff,BODY[0]))
        if(!(t&3)&&fit(t,BODY.length*2)&&BODY.every((v,i)=>h(t+2*i)===v))entries.push(t);
    if(!entries.length)return result;
    const entrySet=new Set(entries);
    const constructors=new Map(),consumerCounts=new Map(),updateCounts=new Map(),glyphCounts=new Map();
    const ldr=(p,reg)=>{
        if(!fit(p,2)||(h(p)>>>8)!==0x48+reg)return null;
        const literal=((p+4)&~3)+4*(h(p)&255);
        return fit(literal,4)?{literal,value:w(literal)}:null;
    };
    // The loop has two separately proved cursors: live cells and the
    // read-only x/y projection. Its BL must call this same blitter.
    for(const p of match(0xffff,0x4699)){
        const entry=p-6;
        if(!fit(entry,52))continue;
        const exact=[[4,0x195b],[16,0x4698],[18,0x682b],[20,0x1c38],[22,0x4358],
            [24,0x6831],[26,0x6872],[28,0x4440],[30,0x3108],[32,0x3208],
            [38,0x8823],[40,0x2b9f],[42,0xd8fc],[44,0x8823],[46,0x2b9f],[48,0xd9fc]];
        if(!exact.every(([a,v])=>h(entry+a)===v)||!fit(entry+50,8)||
            ![0x3504,0x3608,0x454d,0xd1eb].every((v,i)=>h(entry+50+i*2)===v))continue;
        const cell=ldr(entry,5),pixels=ldr(entry+8,3),coords=ldr(entry+10,6),
            spacing=ldr(entry+12,7),vcount=ldr(entry+14,4);
        if(!cell||!pixels||!coords||!spacing||vcount?.value!==0x04000006||
            (h(entry+2)&0xff00)!==0x2300)continue;
        const bytes=h(entry+2)&255,count=bytes>>>2,table=coords.value-ROM,at=entry+34;
        if(bytes<16||(bytes&3)||!fit(table,count*8)||(table&3)||(cell.value&3)||
            ![[0x02000000,0x02040000],[0x03000000,0x03008000]].some(([lo,hi])=>cell.value>=lo&&cell.value+bytes<=hi)||
            (h(at)&0xf800)!==0xf000||(h(at+2)&0xf800)!==0xf800)continue;
        const target=at+4+((h(at)<<21)>>9)+((h(at+2)&2047)<<1);
        if(!entrySet.has(target))continue;
        if([cell,pixels,coords,spacing,vcount].some(x=>table<x.literal+4&&x.literal<table+count*8)||
            (table<entry+58&&entry<table+count*8)||
            entries.some(t=>table<t+BODY.length*2&&t<table+count*8))continue;
        const x=w(table),y=w(table+4),dx=w(table+8)-x;
        let columns=1;while(columns<count&&w(table+columns*8+4)===y)columns++;
        if(columns<2||columns===count||count%columns)continue;
        const dy=w(table+columns*8+4)-y,rows=count/columns;
        if(dx<=0||dy<=0||x+dx*(columns-1)+8>=240||y+dy*(rows-1)+8>=160)continue;
        if(!Array.from({length:count},(_,i)=>w(table+8*i)===x+(i%columns)*dx&&
            w(table+8*i+4)===y+Math.floor(i/columns)*dy).every(Boolean))continue;
        const grid={coords:coords.value,cell:cell.value,bytes,count,columns,rows,x,y,dx,dy,
            link:ROM+at+5,entry:ROM+target,bank:pixels.value,stride:spacing.value};
        if(sites.has(ROM+entry+24)||sites.has(ROM+entry+26))continue;
        result.grids.push({...grid,codeStart:entry,codeEnd:entry+58,
            literalSlots:[cell,pixels,coords,spacing,vcount].map(x=>x.literal)});
        sites.set(ROM+entry+24,{role:"gridX",grid});
        sites.set(ROM+entry+26,{role:"gridY",grid});
    }
    // The immediate local proof allows only straight MOV x/y between
    // LDR R0 literal and the BL. No modeled indirect image selection.
    for(const p of match(0xf800,0xf000)){
        if(!fit(p,4)||(h(p+2)&0xf800)!==0xf800)continue;
        const target=p+4+((h(p)<<21)>>9)+((h(p+2)&2047)<<1);
        if(!entrySet.has(target))continue;
        let source=null;
        for(let q=p-2;q>=p-6&&fit(q,2);q-=2){
            const op=h(q);
            if((op&0xff00)===0x2100||(op&0xff00)===0x2200)continue;
            if((op&0xff00)===0x4800){
                const literal=((q+4)&~3)+4*(op&255);
                if(fit(literal,4))source={base:w(literal),literal,q};
            }
            break;
        }
        // An alternate straight caller preserves the literal in r4-r7:
        // LDR rn,[pc,...]; MOVS r1,#x; ADDS r0,rn,#0; MOVS r2,#y.
        // Match this exact sequence, not a broader backwards search.
        if(!source&&fit(p-8,8)&&(h(p-6)&0xff00)===0x2100&&
            (h(p-4)&0xffc7)===0x1c00&&(h(p-2)&0xff00)===0x2200){
            const q=p-8,aliasReg=(h(p-4)>>3)&7,op=h(q);
            if(aliasReg>=4&&(op>>>8)===0x48+aliasReg){
                const literal=((q+4)&~3)+4*(op&255);
                if(fit(literal,4))source={base:w(literal),literal,q,aliasReg};
            }
        }
        // The same exact blitter restores r4-r7 on each return. A
        // second call can reuse the alias only along this proved
        // zero-selector continuation (the nonzero edge leaves it).
        const prior=p-0x14,first=constructors.get(prior);
        if(!source&&first?.target===target&&first.aliasReg>=4&&
            (h(prior+4)&0xff00)===0x4b00&&h(prior+6)===0x6818&&
            h(prior+8)===0x2800&&h(prior+10)===0xd000&&
            (h(prior+12)&0xf800)===0xe000&&
            h(prior+14)===(0x1c00|(first.aliasReg<<3))&&
            (h(prior+16)&0xff00)===0x2100&&(h(prior+18)&0xff00)===0x2200){
            const q=prior+4,selector=((q+4)&~3)+4*(h(q)&255);
            const branch=prior+16+((h(prior+12)<<21)>>20);
            if(fit(selector,4)&&fit(branch,2)&&(branch<first.q||branch>=p+4)){
                const slot=w(selector);
                if(!(slot&3)&&((slot>=0x02000000&&slot<=0x0203fffc)||(slot>=0x03000000&&slot<=0x03007ffc)))
                    source={base:first.base,literal:first.literal,q:first.q,aliasReg:first.aliasReg,prior,selector};
            }
        }
        if(!source)continue;
        constructors.set(p,{...source,target});
    }
    let total=0;
    const intersects=(a,b,c,d)=>a<d&&c<b;
    const candidates=[...constructors];
    for(const grid of result.grids){
        const {dx,dy,stride,bank,coords,count,codeStart,codeEnd,literalSlots}=grid,at=bank-ROM;
        if((at&3)||(stride&3)||stride!==4+2*dx*dy||!fit(at,stride))continue;
        // Each member is one full image, exactly one stride. A
        // differently sized neighbor never supplies an atlas index.
        let members=0,valid=true;
        const maxMembers=16;
        for(let i=0;i<maxMembers;i++){
            const p=at+i*stride;
            if(!fit(p,4)||h(p)!==dx||h(p+2)!==dy)break;
            const end=p+stride;
            if(!fit(p,stride)||intersects(p,end,coords-ROM,coords-ROM+count*8)||
                intersects(p,end,codeStart,codeEnd)||
                literalSlots.some(q=>intersects(p,end,q,q+4))||
                entries.some(t=>intersects(p,end,t,t+BODY.length*2))){valid=false;break;}
            for(let q=p+4;q<end;q+=2)if(h(q)&0x8000){valid=false;break;}
            if(!valid)break;
            members++;
        }
        if(!valid||members<2)continue;
        const atlas={grid,members};
        result.atlases.push(atlas);
        for(let tile=0;tile<members;tile++)
            candidates.push([grid.link-ROM-5,{base:bank+tile*stride,target:grid.entry-ROM,atlas,tile,
                q:codeStart,literal:literalSlots[1]}]);
    }
    // The single-cell updater has a different producer: index << 3
    // followed by the checked base, not the paired advancing cursors.
    for(const site of match(0xffff,0x58f9)){
        const p=site-12,loop=p-0x148;
        if(!fit(loop,6)||!fit(p,26)||
            ![0x50a1,0x4341,0xffff,0x00db,0x1850,0x58f9,0x18fb,0x685a,0x3108,0x3208]
                .every((v,i)=>v===0xffff||h(p+2+i*2)===v))continue;
        const ram=ldr(loop,4),gridRef=ldr(loop+4,7),step=ldr(p,0),bank=ldr(p+6,2),call=p+22;
        if(!ram||!gridRef||!step||!bank||(h(call)&0xf800)!==0xf000||(h(call+2)&0xf800)!==0xf800)continue;
        const target=call+4+((h(call)<<21)>>9)+((h(call+2)&2047)<<1);
        const atlas=result.atlases.find(({grid})=>grid.entry===ROM+target&&grid.cell===ram.value&&
            grid.coords===gridRef.value&&grid.stride===step.value&&grid.bank===bank.value);
        if(!atlas)continue;
        const {grid}=atlas,start=grid.coords-ROM,end=start+8*grid.count;
        if([ram,gridRef,step,bank].some(({literal})=>intersects(start,end,literal,literal+4))||
            intersects(start,end,p,call+4)||sites.has(ROM+site)||sites.has(ROM+site+4))continue;
        result.indexedConsumers.push({site:ROM+site,link:ROM+call+5,grid,atlas});
        sites.set(ROM+site,{role:"indexedX",grid});
        sites.set(ROM+site+4,{role:"indexedY",grid});
        // These bounds ensure local x+width/y+height retains the
        // original origin throughout the known pixel-copy body.
        if(grid.x+grid.columns*grid.dx+8<=240&&grid.y+grid.rows*grid.dy+8<=160&&
            [ram,gridRef,step,bank].every(({literal})=>!intersects(grid.bank-ROM,
                grid.bank-ROM+grid.stride*atlas.members,literal,literal+4))){
            for(let tile=0;tile<atlas.members;tile++)
                candidates.push([call,{base:grid.bank+tile*grid.stride,q:p,literal:bank.literal,
                    target,atlas,tile,update:true}]);
        }
    }
    // This specific unrolled reader tests four neighbors along two
    // directions. The data must independently prove all four orders.
    for(const p of match(0xffff,TRAVERSAL_BODY[0])){
        const bytes=TRAVERSAL_BODY.length*2;
        if(!fit(p,bytes)||!TRAVERSAL_BODY.every((v,i)=>v===0xffff||h(p+2*i)===v))continue;
        const board=ldr(p+2,3),table=ldr(p+4,6);
        if(!board||!table)continue;
        const grid=result.grids.find(g=>g.cell===board.value&&g.columns===4&&g.rows===4&&
            g.coords+8*g.count===table.value);
        const start=table.value-ROM,end=start+16*16;
        if(!grid||intersects(start,end,p,p+bytes)||
            [board,table].some(({literal})=>intersects(start,end,literal,literal+4))||
            !permutationTable(rom,start,grid.columns,grid.rows))continue;
        // rowOffset adds the original halfword's unsigned immediate;
        // cursor is R1 for the initial read, R2 (absolute) afterwards.
        const reads=[[8,0,0]];
        TRAVERSAL_BODY.forEach((op,i)=>{
            if((op&0xf838)===0x6810)reads.push([2*i,4*((op>>>6)&31),op&7]);
        });
        if(reads.length!==8||reads.some(([,off])=>off%64>=16||off>=128))continue;
        if(reads.some(([off])=>sites.has(ROM+p+off)))continue;
        result.traversals.push({entry:ROM+p,table:table.value,grid});
        for(const [off,rowOffset,rd] of reads)
            sites.set(ROM+p+off,{role:"traverse",table:table.value,grid,rowOffset,rd,first:off===8});
    }
    // Independent movement walker: R0 selects one of the four
    // proved orders, and each pass advances exactly one board line.
    for(const p of match(0xffff,MOVE_HEAD[0])){
        const back=p+0x1ac;
        if(!fit(p,MOVE_HEAD.length*2)||!fit(back,20)||
            !MOVE_HEAD.every((v,i)=>v===0xffff||h(p+2*i)===v)||
            ![0x2310,0x3410,0x3101,0x3710,0x9200,0x449b,0x9401,0x2904,0xd000,0xe73e]
                .every((v,i)=>h(back+i*2)===v))continue;
        const a=ldr(p+12,2),b=ldr(p+16,4),c=ldr(p+20,5),other=ldr(p+24,1),board=ldr(p+50,6);
        if(!a||!b||!c||!other||!board||a.value!==b.value||a.value!==c.value)continue;
        const plan=result.traversals.find(t=>t.table===a.value&&t.grid.cell===board.value);
        if(!plan)continue;
        const start=plan.table-ROM,end=start+16*plan.grid.count;
        if([a,b,c,other,board].some(q=>intersects(start,end,q.literal,q.literal+4))||
            intersects(start,end,p,p+MOVE_HEAD.length*2)||intersects(start,end,back,back+20))continue;
        const reads=[[0x40,7,5],[0x42,4,0],[0x46,4,4],[0x58,4,4]];
        if(reads.some(([offset])=>sites.has(ROM+p+offset)))continue;
        result.moveTraversals.push({...plan,entry:ROM+p});
        reads.forEach(([offset,baseReg,rd],lane)=>{
            sites.set(ROM+p+offset,{role:"moveTraversal",table:plan.table,grid:plan.grid,baseReg,rd,lane});
        });
        for(const [offset,baseReg,indexReg,rd,body] of [
            [0x9c,5,4,0,[0xffff,0x0080,0x0124,0x900e,0x5928,0x0084,0x59a5]],
            // Non-merging displacement writes back to the same proved board.
            [0xc6,4,0,5,[0xffff,0x0080,0x5905,0x4664,0x00a8,0x5184]],
            [0x104,5,4,0,[0xffff,0x00a4,0x5928,0x0084,0x59a5,0x46a0]],
            [0x166,0,5,4,[0xffff,0x4655,0x00ad,0x5944,0x00a5,0x59a8]],
        ]){
            const q=p+offset,ref=ldr(q,baseReg);
            if(!ref||ref.value!==plan.table||!fit(q,body.length*2)||
                !body.every((v,i)=>v===0xffff||h(q+2*i)===v)||
                intersects(start,end,ref.literal,ref.literal+4)||intersects(start,end,q,q+body.length*2))continue;
            const inside=body.findIndex(v=>v===0x5928||v===0x5944||v===0x5905),site=ROM+q+inside*2;
            if(!sites.has(site))sites.set(site,{role:"moveDestination",table:plan.table,
                grid:plan.grid,baseReg,indexReg,rd});
        }

    }
    for(const move of result.moveTraversals){
        const p=move.entry-ROM+0x1c0,call=p+34;
        if(!fit(p,44)||![0x9d17,0xffff,0x2040,0x6025,0x1980,0x1c35,0xffff,0xffff,0xffff,
            0x4681,0xcd01,0x4370,0x6821,0x6862,0x1838,0x3108,0x3208,0xffff,0xffff,0x3408,0x454d,0xd1f3]
            .every((v,i)=>v===0xffff||h(p+2*i)===v)||
            (h(call)&0xf800)!==0xf000||(h(call+2)&0xf800)!==0xf800)continue;
        const coords=ldr(p+12,4),bank=ldr(p+14,7),stride=ldr(p+16,6),other=ldr(p+2,4);
        if(!coords||!bank||!stride||!other)continue;
        const target=call+4+((h(call)<<21)>>9)+((h(call+2)&2047)<<1);
        const atlas=result.atlases.find(({grid})=>grid.coords===move.grid.coords&&grid.cell===move.grid.cell&&
            grid.coords===coords.value&&grid.bank===bank.value&&grid.stride===stride.value&&grid.entry===ROM+target);
        if(!atlas)continue;
        const {grid,members}=atlas,lo=grid.bank-ROM,hi=lo+members*grid.stride;
        if([coords,bank,stride,other].some(q=>intersects(lo,hi,q.literal,q.literal+4))||
            intersects(lo,hi,p,p+44)||sites.has(ROM+p+24)||sites.has(ROM+p+26))continue;
        const link=ROM+call+5;
        result.redraws.push({site:ROM+p+24,link,grid,atlas});
        sites.set(ROM+p+24,{role:"redrawX",grid});
        sites.set(ROM+p+26,{role:"redrawY",grid});
        for(let tile=0;tile<members;tile++)
            candidates.push([call,{base:grid.bank+tile*grid.stride,q:p,literal:bank.literal,target,atlas,tile,redraw:true}]);
    }
    // Decimal digits are separate images, not an unbounded extension
    // of the board atlas. The caller walks ten full-word stack digits.
    for(const site of match(0xffff,0x881f)){
        const p=site-2,call=p+34;
        const shape=DIGIT_SHAPE;
        const src=ldr(p,3),stride=180;
        if(!src||!fit(p,shape.length*2)||!shape.every((v,i)=>v===0xffff||h(p+2*i)===v)||
            (h(call)&0xf800)!==0xf000||(h(call+2)&0xf800)!==0xf800)continue;
        const target=call+4+((h(call)<<21)>>9)+((h(call+2)&2047)<<1);
        const at=src.value-ROM,end=at+10*stride;
        if(!entrySet.has(target)||(at&3)||!fit(at,10*stride)||
            intersects(at,end,p,p+2*shape.length)||intersects(at,end,src.literal,src.literal+4)||
            entries.some(t=>intersects(at,end,t,t+BODY.length*2)))continue;
        let valid=true;
        for(let digit=0;digit<10&&valid;digit++){
            const o=at+digit*stride;
            if(h(o)!==8||h(o+2)!==11){valid=false;break;}
            for(let q=o+4;q<o+stride;q+=2)if(h(q)&0x8000){valid=false;break;}
        }
        if(!valid)continue;
        const glyphs={base:src.value,stride,count:10,link:ROM+call+5};
        result.digitAtlases.push(glyphs);
        for(let tile=0;tile<10;tile++)
            candidates.push([call,{base:src.value+tile*stride,q:p,literal:src.literal,target,glyphs,tile}]);
    }
    // A recognized caller publishes a code operand, even when another
    // caller's RGB555 span happens to span both halves of that literal.
    const bitmapLiterals=[...new Set(candidates.map(([,c])=>c.literal))].sort((a,b)=>a-b);
    function hitsBitmapLiteral(at,end){
        let lo=0,hi=bitmapLiterals.length;
        while(lo<hi){
            const mid=(lo+hi)>>>1;
            if(bitmapLiterals[mid]+4<=at)lo=mid+1;else hi=mid;
        }
        return lo<bitmapLiterals.length&&bitmapLiterals[lo]<end;
    }
    for(const [p,{base,q,target,aliasReg,prior,selector,atlas,tile,update,redraw,glyphs}] of candidates){
        const counts=glyphs?glyphCounts:update||redraw?updateCounts:consumerCounts,count=counts.get(target)??0;
        if(count>=32||prior!==undefined&&!owners.has(ROM+prior+5))continue;
        // The update consumer may never introduce a new image.
        if((update||redraw)&&!byBase.has(base))continue;
        const at=base-ROM;
        if((at&3)||!fit(at,4))continue;
        const columns=h(at),rows=h(at+2),cells=columns*rows,end=at+4+cells*2;
        if(columns<1||columns>240||rows<1||rows>160||end>size||
            intersects(at,end,q,p+4)||hitsBitmapLiteral(at,end)||
            (selector!==undefined&&intersects(at,end,selector,selector+4))||
            entries.some(t=>intersects(at,end,t,t+BODY.length*2)))continue;
        let index=byBase.get(base);
        if(index===undefined){
            // No partially overlapping identities; adjacency is valid.
            if(total+cells>MAX_PIXELS||images.some(x=>intersects(base,ROM+end,x.base,x.end)))continue;
            const colors=[];
            for(let q=at+4;q<end;q+=2){const v=h(q);if(v&0x8000)break;colors.push(v);}
            if(colors.length!==cells)continue;
            index=images.length;images.push({base,end:ROM+end,columns,rows,colors});
            byBase.set(base,index);total+=cells;
        }
        const link=ROM+p+5,owner={link,index,base,aliasReg,atlas,tile,update,redraw,glyphs};
        if(!owners.has(link))owners.set(link,{entry:ROM+target,...owner});
        counts.set(target,count+1);
        for(const [offset,role] of ROLES){
            const site=ROM+target+offset;
            if(!sites.has(site))sites.set(site,{role,owners:[]});
            sites.get(site).owners.push(owner);
        }
    }
    return result;
}
// Each array lists every board index exactly once. Orders correspond
// to column-major, row-major, reverse row-major and bottom-up columns.
function traversalValue(columns,rows,order,i){
    switch(order){
    case 0:return (i%rows)*columns+Math.floor(i/rows);
    case 1:return i;
    case 2:return columns*rows-1-i;
    case 3:return (rows-1-(i%rows))*columns+Math.floor(i/rows);
    default:return -1;
    }
}
function permutationTable(rom,at,columns,rows){
    if(!Number.isInteger(columns)||!Number.isInteger(rows)||columns<2||rows<2||
        columns>16||rows>16||!Number.isInteger(at)||at<0||(at&3))return false;
    const count=columns*rows;
    if(at+16*count>rom.length)return false;
    for(let order=0;order<4;order++)for(let i=0;i<count;i++)
        if(rom.readUInt32LE(at+4*(order*count+i))!==traversalValue(columns,rows,order,i))return false;
    return true;
}
function expression(site,fallback){
    const role=site.role;
    if(role==="gridX"||role==="gridY"){
        const {cell,bytes,coords,columns,x,y,dx,dy}=site.grid;
        const row=`((R[5]-${hex(cell)})>>>2)`,off=role==="gridX"?`${x}+(${row}%${columns})*${dx}`:
            `${y}+(${row}/${columns})*${dy}`;
        return `if(R[5]>=${hex(cell)}&&R[5]<${hex(cell+bytes)}&&((R[5]-${hex(cell)})&3)==0&&
            R[6]==${hex(coords)}+2*(R[5]-${hex(cell)})&&R[9]==${hex(cell+bytes)}){
            R[${role==="gridX"?1:2}]=${off};
        }else { ${fallback} }`;
    }
    if(role==="moveDestination"){
        const {grid,table,baseReg,indexReg,rd}=site,order="g.rw(R[13]+88)",off=`R[${indexReg}]`;
        const rowStart=`(16*(R[1]+${order}))`,lane=`((${off}-${rowStart})>>>2)`;
        const i=`(R[1]*4+${lane})`;
        const val=`(${order}==0?${lane}*4+R[1]:${order}==4?${i}:${order}==8?15-${i}:(3-${lane})*4+R[1])`;
        return `if(R[6]==${hex(grid.cell)}&&R[${baseReg}]==${hex(table)}&&R[1]>=0&&R[1]<4&&(R[13]&3)==0&&
            ((R[13]>=0x02000000&&R[13]<=0x0203ff78)||(R[13]>=0x03000000&&R[13]<=0x03007f78))&&
            ${order}>=0&&${order}<16&&(${order}&3)==0&&${off}>=${rowStart}&&
            ${off}<${rowStart}+16&&(${off}&3)==0){R[${rd}]=${val};}else { ${fallback} }`;
    }
    if(role==="moveTraversal"){
        const {grid,table,lane,baseReg,rd}=site,order="g.rw(R[13]+88)",i=`(R[1]*4+${lane})`;
        // For this unrolled 4×4 consumer the column is R1 and the
        // lane is embedded in the particular original LDR.
        const value=`(${order}==0?${lane*4}+R[1]:${order}==4?${i}:${order}==8?15-${i}:${(3-lane)*4}+R[1])`;
        return `if(R[6]==${hex(grid.cell)}&&R[1]>=0&&R[1]<4&&(R[13]&3)==0&&
            ((R[13]>=0x02000000&&R[13]<=0x0203ff78)||(R[13]>=0x03000000&&R[13]<=0x03007f78))&&
            ${order}>=0&&${order}<16&&(${order}&3)==0&&
            R[${baseReg}]==${hex(table+4*lane)}+16*(R[1]+${order})){
            R[${rd}]=${value};
        }else { ${fallback} }`;
    }
    if(role==="traverse"){
        const {grid,table,rowOffset,rd,first}=site,domain=grid.count*4,step=4*grid.rows;
        const index=`((R[1]+${rowOffset % domain})>>>2)`,order=rowOffset>=domain?1:0;
        const result=order===1?index:`((${index}%${grid.rows})*${grid.columns}+${index}/${grid.rows})`;
        return `if(R[3]==${hex(grid.cell)}&&R[6]==${hex(table)}&&R[1]>=0&&R[1]<${domain}&&R[1]%${step}==0`+
            (first?"":`&&R[2]==${hex(table)}+R[1]`)+
            `){R[${rd}]=${result};}else { ${fallback} }`;
    }
    if(role==="redrawX"||role==="redrawY"){
        const {cell,bytes,coords,columns,x,y,dx,dy,stride,bank}=site.grid;
        const off=`(R[5]-${hex(cell+4)})`,index=`(${off}>>>2)`,xRole=role==="redrawX";
        const value=xRole?`${x}+(${index}%${columns})*${dx}`:`${y}+(${index}/${columns})*${dy}`;
        return `if(${off}>=0&&${off}<${bytes}&&(${off}&3)==0&&R[4]==${hex(coords)}+2*${off}&&
            R[6]==${hex(stride)}&&R[7]==${hex(bank)}&&R[9]==${hex(cell+bytes)}){
            R[${xRole?1:2}]=${value};
        }else { ${fallback} }`;
    }
    if(role==="indexedX"||role==="indexedY"){
        const {cell,coords,count,columns,x,y,dx,dy}=site.grid;
        const off=role==="indexedX"?"R[3]":`(R[3]-${hex(coords)})`,index=`(${off}>>>3)`;
        const xRole=role==="indexedX",value=xRole?`${x}+(${index}%${columns})*${dx}`:
            `${y}+(${index}/${columns})*${dy}`;
        return `if(R[4]==${hex(cell)}&&R[7]==${hex(coords)}&&${off}>=0&&${off}<${count*8}&&(${off}&7)==0){
            R[${xRole?1:2}]=${value};
        }else { ${fallback} }`;
    }
    const header=role==="width"||role==="height";
    const address=role==="word"?"R[1]":role==="tailIndexed"?"(R[3]+R[5])":"R[3]";
    const mode=role==="word"?4:2,rd=role==="tailIndexed"?1:3;
    const stackAt=bytes=>`(R[13]&3)==0&&((R[13]>=0x02000000&&R[13]<=${hex(0x02040000-bytes)})||(R[13]>=0x03000000&&R[13]<=${hex(0x03008000-bytes)}))`;
    const guards=site.owners.map(({link,index,base,aliasReg,atlas,tile,update,redraw,glyphs})=>{
        const sourceToken=header?`R[0]==${hex(base)}`:
            `${stackAt(96)}&&g.rw(R[13]+92)==R[14]&&g.rw(R[13]+44)==${hex(base+4)}`;
        // The prologue saved the original r4-r7 before using them as
        // work registers. Width runs before the extra 60-byte local frame.
        const savedAt=(role==="width"?16:76)+4*(aliasReg-4);
        const alias=aliasReg===undefined?"":`&&${role==="width"?stackAt(36):header?stackAt(96):"true"}&&g.rw(R[13]+${savedAt})==${hex(base)}`;
        let selected="";
        if(glyphs){
            const k=role==="width"?0:60,callee=36+k;
            const position=`g.rw(R[13]+${16+k})`,slot=`g.rw(R[13]+${20+k})`;
            selected=`&&${stackAt(callee+40)}&&g.rw(R[13]+${k})==${hex(glyphs.base)}&&g.rw(R[13]+${8+k})==${glyphs.stride}`+
                `&&${position}>=0&&${position}<10&&${slot}==R[13]+${callee}+4*${position}&&g.rw(${slot})==${tile}`;
        }else if(update){
            const {cell,coords,x,y,dx,dy,columns,rows}=atlas.grid,k=role==="width"?0:60;
            const xOrigin=header?"R[1]":`(g.rw(R[13]+16)-${dx})`;
            const yOrigin=header?"R[2]":`(g.rw(R[13]+12)-${dy})`;
            selected=`&&${role==="width"?stackAt(36):header?stackAt(96):"true"}&&g.rw(R[13]+${16+k})==${hex(cell)}`+
                `&&g.rw(R[13]+${28+k})==${hex(coords)}&&NativeMode3Bitmaps.updateType(g,${hex(cell)},${xOrigin},${yOrigin},${x+8},${y+8},${dx},${dy},${columns},${rows},${tile})`;
        }else if(redraw){
            const {cell,bytes,coords,bank,stride}=atlas.grid,k=role==="width"?0:60;
            // The redraw loop postincrements the board pointer before
            // BL. The remaining registers are saved by the proven leaf.
            const r4=`g.rw(R[13]+${16+k})`,r5=`g.rw(R[13]+${20+k})`,
                r6=`g.rw(R[13]+${24+k})`,r7=`g.rw(R[13]+${28+k})`,r9=`g.rw(R[13]+${4+k})`;
            selected=`&&${role==="width"?stackAt(36):header?stackAt(96):"true"}&&${r5}>=${hex(cell+4)}&&${r5}<=${hex(cell+bytes)}`+
                `&&((${r5}-${hex(cell+4)})&3)==0&&${r4}==${hex(coords)}+2*(${r5}-${hex(cell+4)})&&${r6}==${hex(stride)}`+
                `&&${r7}==${hex(bank)}&&${r9}==${hex(cell+bytes)}&&g.rw(${r5}-4)==${tile}`;
        }else if(atlas){
            const {cell,bytes,coords,bank,stride}=atlas.grid,k=role==="width"?0:60;
            // Same exact prologue is part of the proof. Access old R8/R9
            // from the second push and old R5/R6/R7 from the first push.
            const r5=`g.rw(R[13]+${20+k})`,r6=`g.rw(R[13]+${24+k})`,
                r7=`g.rw(R[13]+${28+k})`,r8=`g.rw(R[13]+${k})`,r9=`g.rw(R[13]+${4+k})`;
            selected=`&&${role==="width"?stackAt(36):header?stackAt(96):"true"}&&${r5}>=${hex(cell)}&&${r5}<${hex(cell+bytes)}`+
                `&&((${r5}-${hex(cell)})&3)==0&&${r6}==${hex(coords)}+2*(${r5}-${hex(cell)})&&${r7}==${hex(stride)}`+
                `&&${r8}==${hex(bank)}&&${r9}==${hex(cell+bytes)}&&g.rw(${r5})==${tile}`;
        }
        const sourceGuard=`R[14]==${hex(link)}&&${sourceToken}${alias}${selected}`;
        if(header)return `if(${sourceGuard}){R[3]=NativeMode3Bitmaps.${role}(${index});}else `;
        return `if(${sourceGuard}&&NativeMode3Bitmaps.contains(${index},${address},${mode})){
            R[${role==="word"?5:rd}]=NativeMode3Bitmaps.read(${index},${address},${mode});${role==="word"?"R[1]+=4;":""}
        }else `;
    });
    return guards.join("")+`{ ${fallback} }`;
}
function emitJava(dir,images){
    const fs=require("node:fs"),path=require("node:path"),ints=key=>images.map(x=>x[key]).join(",");
    const chunks=images.map(image=>{
        const rows=[];
        for(let i=0;i<image.colors.length;i+=256)
            rows.push('"'+image.colors.slice(i,i+256).map(v=>v.toString(16).padStart(4,"0")).join("")+'"');
        return "{"+rows.join(",\n")+"}";
    });
    // Pixel records contain only projected RGB555 colors. Hex chunks
    // keep generated JVM method and constant-pool entries small.
    fs.writeFileSync(path.join(dir,"NativeMode3Bitmaps.java"),`package com.gba2apk.game;
final class NativeMode3Bitmaps {
    private static final int[] START={${images.map(x=>x.base+4).join(",")}}, END={${ints("end")}},
        WIDTH={${ints("columns")}}, HEIGHT={${ints("rows")}};
    private static final String[][] COLORS={${chunks.join(",\n")}};
    static int width(int n){return WIDTH[n];}
    static int height(int n){return HEIGHT[n];}
    static boolean contains(int n,int at,int width){
        return (at&(width-1))==0&&at>=START[n]&&at<=END[n]-width;
    }
    static boolean updateType(Game g,int board,int x,int y,int left,int top,
        int dx,int dy,int columns,int rows,int type){
        if(x<left||x>=left+dx*columns||y<top||y>=top+dy*rows)return false;
        x-=left;y-=top;
        if(x%dx!=0||y%dy!=0)return false;
        return g.rw(board+4*((y/dy)*columns+x/dx))==type;
    }
    private static int color(int n,int pixel){
        String row=COLORS[n][pixel>>>8];int a=(pixel&255)*4,v=0;
        for(int j=0;j<4;j++)v=(v<<4)|Character.digit(row.charAt(a+j),16);
        return v;
    }
    static int read(int n,int at,int width){
        if(!contains(n,at,width))throw new IllegalStateException("Pixel Mode 3 fuera de recurso");
        int pixel=(at-START[n])>>>1,v=color(n,pixel);
        return width==4?v|(color(n,pixel+1)<<16):v;
    }
}
`);
}
module.exports={collect,expression,emitJava,blitterShape:()=>BODY.slice(),traversalShape:()=>TRAVERSAL_BODY.slice(),moveShape:()=>MOVE_HEAD.slice(),digitShape:()=>DIGIT_SHAPE.slice(),permutationTable};
