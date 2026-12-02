"use strict";
const fs=require("node:fs"),path=require("node:path");
const MAX_ROWS_PER_COPY=128,MAX_BYTES_PER_COPY=0x40000,MAX_ROWS_TOTAL=512,MAX_DIALOG_ROWS_PER_COPY=32;
const ROM=0x08000000,hex=x=>"0x"+(x>>>0).toString(16);
// Aligned ARM memset tail. Verify the zero tile's actual callee as
// well as the immediately following graphics upload.
const FILL=[
    0xe1a02c02,0xe1822422,0xe1822822,0xe1a03002,0xe3510040,0xba00000c,0xe92d03f0,0xe1a04002,
    0xe1a05003,0xe1a06002,0xe1a07003,0xe1a08002,0xe1a09003,0xe2511020,0xa8a003fc,0xcafffffc,
    0xe8bd03f0,0x012fff1e,0xe2811020,0xe2511008,0xa8a0000c,0xcafffffc,0x012fff1e,0xe2911004,
    0xa4802004,0x012fff1e,0xe1b01f81,0x20c020b2,0x44c02001,0xe12fff1e,
];
const COPY=require("./bounded-scalar-fields").armReferenceCopyBody();
const FAST_TILE_COPY=[0xe202c007,0xe1b021a2,0x0a000005,0xe92d07f0,0xe8b107f8,0xe8a007f8,0xe2522001,
    0x8afffffb,0xe8bd07f0,0xe25cc001,0x28b10008,0x28a00008,0x8afffffb,0xe12fff1e];
const PALETTE_COPY=[0xe2522002,0xa0d130b2,0xa0c030b2,0xcafffffb,0x012fff1e,
    0xe2922002,0x15d13000,0x15c03000,0xe12fff1e];
function vramTileUploads(rom,banks){
    const sites=new Map(),tableSites=new Map(),plans=[],tablePlans=[],atlasPlans=[],result={sites,plans,tableSites,tablePlans,atlasPlans,dispatches:[],gridPlans:[],gridSites:new Map(),edgePlans:[],edgeSites:new Map(),edgeLookupSites:new Map(),pointerPlans:[],pointerSites:new Map(),pointerLookupSites:new Map(),pagePlans:[],neighborPlans:[]},size=rom.length,
        h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),b=p=>rom.readUInt8(p),fit=(p,n)=>p>=0xc0&&p<=size-n;
    const entries=new Set(),fills=new Set(),halves=new Set(),fastEntries=new Set(),fastScopes=new Map(),scopes=new Map();
    let totalRows=0;
    for(const bank of banks||[]){
        const a=bank.source-ROM;
        if(!fit(a,bank.bytes))continue;
        const code=new Set(bank.instructions.filter(i=>!i.thumb&&i.width===4).map(i=>i.offset));
        for(const at of code){
            if(at+FAST_TILE_COPY.length*4<=bank.bytes&&w(a+at)===FAST_TILE_COPY[0]&&
                FAST_TILE_COPY.every((x,j)=>code.has(at+4*j)&&w(a+at+4*j)===x))fastEntries.add(bank.dest+at);
            if(at+PALETTE_COPY.length*4<=bank.bytes&&w(a+at)===PALETTE_COPY[0]&&
                PALETTE_COPY.every((x,j)=>code.has(at+4*j)&&w(a+at+4*j)===x))halves.add(bank.dest+at);
            if(at+FILL.length*4<=bank.bytes&&w(a+at)===FILL[0]&&
                FILL.every((x,j)=>code.has(at+4*j)&&w(a+at+4*j)===x))fills.add(bank.dest+at);
            const k=at-56;
            if(k>=0&&k+37*4<=bank.bytes&&COPY.slice(14,37).every((x,j)=>code.has(at+4*j)&&w(a+at+4*j)===x))
                entries.add(bank.dest+k);
        }
    }
    if(!entries.size&&!fastEntries.size)return result;
    const literal=(p,r)=>{
        const x=h(p),q=((p+4)&~3)+4*(x&255);
        return x>>>8===0x48+r&&fit(q,4)?w(q):null;
    };
    const call=p=>{
        if(!fit(p,4))return -1;
        const hi=h(p),lo=h(p+2);
        if((hi&0xf800)!==0xf000||(lo&0xf800)!==0xf800)return -1;
        return p+4+(((((hi&2047)<<11)|(lo&2047))<<10)>>9);
    };
    const found=rom.matchHalfwords?rom.matchHalfwords(0xffff,0x3220,0xc8,size-1):
        (function*(){for(let p=0xc8;p+2<=size;p+=2)if(h(p)===0x3220)yield p;})();
    for(const p of found){
        if(!fit(p-12,18)||literal(p-12,3)!==0x0400001c||h(p-10)!==0x801a||
            literal(p-8,3)!==0x0400001e||h(p-4)!==0x801a)continue;
        const v=call(p+2);
        if(!fit(v,12)||(v&3)||w(v)!==0xe7fd4778||w(v+4)!==0xe51ff004||!entries.has(w(v+8)-56))continue;
        const entry=w(v+8)-56,group=[],literalSites=[p-12,p-8,p-6,p-2];
        function upload(start,source,dst,n,follow){
            if(source===null||dst===null||source&3||dst&31||n<32||n>512||n&31||
                !fit(source-ROM,n)||dst<0x06000000||dst+n>0x06010000||call(follow)!==v)return false;
            const bytes=Array.from({length:n},(_,i)=>b(source-ROM+i)),colors=new Set();
            for(const x of bytes){colors.add(x&15);colors.add(x>>>4);}
            const varied=colors.size>=2;
            group.push({start,link:(ROM+follow+4)|1,source,dst,n,bytes,varied});
            return true;
        }
        if(!upload(p-6,literal(p-6,1),literal(p-2,0),32,p+2))continue;
        let q=p+6;
        while(group.length<16&&fit(q,12)&&(h(q)>>>8)===0x22){
            let next=q+6,n=h(q)&255;
            if(h(next)===0x0052){n*=2;next+=2;}
            if(!upload(q,literal(q+2,1),literal(q+4,0),n,next))break;
            literalSites.push(q+2,q+4);
            q=next+4;
        }
        // Tile data may be reused by multiple uploads, but it cannot
        // reinterpret the live instructions or any of their literal words.
        const protectedSpans=[[p-12,q-(p-12)],[v,12],
            ...literalSites.map(at=>[(((at+4)&~3)+4*(h(at)&255)),4])];
        if(group.filter(x=>x.varied).length<3||
            group.some(({source,n})=>protectedSpans.some(([at,bytes])=>source-ROM<at+bytes&&at<source-ROM+n)))continue;
        const direct=group.slice();
        let tablePlan=null,tableProof=null,atlasPlan=null;
        if(fit(q,22)&&[0x0020,0x2220,0xcd02,0x3420].every((x,i)=>h(q+6+2*i)===x)&&
            call(q+14)===v&&h(q+18)===0x42b4&&h(q+20)===0xd1f7){
            const dst=literal(q,4),table=literal(q+2,5),end=literal(q+4,6),t=(table??0)-ROM;
            const tiles=dst!==null&&end!==null?(end-dst)/32:0,tableBytes=4*tiles,tileBytes=32*tiles;
            if(Number.isInteger(tiles)&&tiles>=2&&tiles<=16&&dst>=0x06010000&&end<=0x06018000&&!(dst&31)&&
                fit(t,tableBytes)&&!(t&3)&&(t+tableBytes<=p-12||t>=q+22)){
                const ptrs=Array.from({length:tiles},(_,i)=>w(t+4*i)),first=ptrs[0]-ROM;
                if(fit(first,tileBytes)&&!(first&3)&&(first+tileBytes<=t||first>=t+tableBytes)&&
                    (first+tileBytes<=p-12||first>=q+22)&&ptrs.every((a,i)=>a===ptrs[0]+32*i)){
                    const colors=new Set();
                    for(let i=0;i<tileBytes;i++){const x=b(first+i);colors.add(x&15);colors.add(x>>>4);}
                    if(colors.size>=3&&(scopes.get(entry)?.length??0)+group.length+tiles<=MAX_ROWS_PER_COPY){
                        const cursor=`(R[5]-${hex(table)})`;
                        tableProof={
                            guard:`Program.NO_CARTRIDGE&&Program.ROM_LENGTH==${size}&&R[6]==${hex(end)}&&${cursor}>=0&&${cursor}<${tableBytes}&&(${cursor}&3)==0&&R[4]==${hex(dst)}+8*${cursor}&&R[0]==R[4]&&R[2]==32`,
                            assignment:`R[1]=${hex(ptrs[0])}+8*${cursor};R[5]+=4;`,
                        };
                        for(let i=0;i<tiles;i++)group.push({link:(ROM+q+18)|1,source:ptrs[i],dst:dst+32*i,n:32,
                            bytes:Array.from({length:32},(_,j)=>b(first+32*i+j))});
                        tablePlan={entry,site:ROM+q+10,table,source:ptrs[0],destination:dst,tiles};
                    }
                }
            }
        }
        if(tablePlan&&fit(q+22,22)&&h(q+22)===0x2200&&h(q+24)===0x2120&&
            (h(q+32)>>>8)===0x22&&h(q+36)===0x0112&&call(q+40)===v){
            const fill=call(q+28),blank=literal(q+26,0),src=literal(q+34,1),dst=literal(q+38,0),
                bytes=(h(q+32)&255)*16;
            if(fit(fill,12)&&!(fill&3)&&w(fill)===0xe7fd4778&&w(fill+4)===0xe51ff004&&fills.has(w(fill+8))&&
                blank>=0x06000000&&blank<0x06010000&&!(blank&31)&&dst===blank+32&&dst+bytes<=0x06010000&&
                bytes>=1024&&bytes<=4096&&!(bytes&31)&&src!==null&&!(src&3)&&fit(src-ROM,bytes)&&
                (src-ROM+bytes<=p-12||src-ROM>=q+44)&&(scopes.get(entry)?.length??0)+group.length<MAX_ROWS_PER_COPY){
                const data=Array.from({length:bytes},(_,i)=>b(src-ROM+i)),colors=new Set(),diverse=new Set();
                for(const x of data){colors.add(x&15);colors.add(x>>>4);}
                for(let i=0;i<bytes;i+=32){
                    const tile=data.slice(i,i+32);
                    if(new Set(tile).size>=3)diverse.add(tile.join(","));
                }
                if(colors.size>=4&&diverse.size>=8){
                    const link=(ROM+q+44)|1;
                    group.push({link,source:src,dst,n:bytes,bytes:data});
                    atlasPlan={entry,link,source:src,destination:dst,tiles:bytes/32};
                }
            }
        }
        if(!addCases(entry,group))continue;
        if(tablePlan){tableSites.set(tablePlan.site,tableProof);tablePlans.push(tablePlan);}
        if(atlasPlan)atlasPlans.push(atlasPlan);
        plans.push({entry,first:ROM+group[0].start,copies:direct.map(({link,source,dst,n})=>({link,source,dst,n}))});
        if(plans.length===8)break;
    }
    function addCases(entry,group){
        const cases=scopes.get(entry)||[];
        if(cases.length+group.length>MAX_ROWS_PER_COPY||totalRows+group.length>MAX_ROWS_TOTAL||
            cases.concat(group).reduce((n,row)=>n+row.bytes.length,0)>MAX_BYTES_PER_COPY)return false;
        cases.push(...group);totalRows+=group.length;
        scopes.set(entry,cases);
        return true;
    }
    for(const {entry,rows,bgRows,first} of pairedObjPages(rom,fit,literal,call,entries,halves,banks||[])){
        if(!addCases(entry,rows))continue;
        plans.push({entry,first:ROM+first,copies:rows.map(({link,source,dst,n})=>({link,source,dst,n}))});
        if(bgRows.length&&addCases(entry,bgRows))
            plans.push({entry,first:ROM+first+34,copies:bgRows.map(({link,source,dst,n})=>({link,source,dst,n}))});
    }
    for(const {entry,row,first} of sceneObjPairs(rom,fit,literal,call,entries,banks||[])){
        if(addCases(entry,[row]))plans.push({entry,first:ROM+first,copies:[row].map(({link,source,dst,n})=>({link,source,dst,n}))});
    }
    for(const {entry,rows,first} of optionListBgTiles(rom,fit,literal,call,entries,banks||[])){
        if(addCases(entry,rows))plans.push({entry,first:ROM+first,copies:rows.map(({link,source,dst,n})=>({link,source,dst,n}))});
    }
    for(const {entry,row,first} of optionListObjTiles(rom,fit,literal,call,entries,banks||[])){
        if(addCases(entry,[row]))plans.push({entry,first:ROM+first,copies:[row].map(({link,source,dst,n})=>({link,source,dst,n}))});
    }
    const skinCopies=sceneSkinTiles(rom,fit,literal,call,entries,banks||[]);
    for(const {entry,rows,first,dialog} of skinCopies){
        if(dialog)continue;
        if(addCases(entry,rows))plans.push({entry,first:ROM+first,copies:rows.map(({link,source,dst,n})=>({link,source,dst,n}))});
    }
    const skins=boardSkinSelectors(rom,fit,literal,call,entries,banks||[]);
    for(const [site,proof] of skins.sites)if(!tableSites.has(site))tableSites.set(site,proof);
    for(const {entry,first,row} of skins.rows)if(addCases(entry,[row]))
        plans.push({entry,first:ROM+first,copies:[{link:row.link,source:row.source,dst:row.dst,n:row.n}]});
    for(const [site,proof] of boardDisplaySelectors(rom,fit,literal))
        if(!tableSites.has(site))tableSites.set(site,proof);
    for(const [site,proof] of stackTileAssembly(rom,fit,literal,call,entries,banks||[]))
        if(!tableSites.has(site))tableSites.set(site,proof);
    for(const {entry,rows,first,table} of sceneBoardTiles(rom,fit,literal,call,entries,banks||[])){
        if(!addCases(entry,rows))continue;
        const copies=rows.flatMap(({link,source,dst,n,repeat=1})=>Array.from({length:repeat},(_,k)=>({link,source,dst:dst+32*k,n})));
        plans.push({entry,first:ROM+first,copies});
        if(table){
            const cursor=`(R[6]-${hex(table.table)})`;
            tableSites.set(table.site,{
                guard:`Program.NO_CARTRIDGE&&Program.ROM_LENGTH==${size}&&R[7]==${hex(table.end)}&&${cursor}>=0&&${cursor}<${4*table.tiles}&&(${cursor}&3)==0&&R[5]==${hex(table.destination)}+8*${cursor}&&R[0]==R[5]&&R[2]==32`,
                assignment:`R[1]=${hex(table.source)}+8*${cursor};R[6]+=4;`,
            });
            const {end,...metadata}=table;tablePlans.push(metadata);
        }
    }
    // A bounded Thumb dispatch may select a page through separate literal
    // producers which merge into a single descriptor publication and copy.
    // Never treat the literal adjacent to the shared tail as dominating it.
    for(const {entry,rows,reuse,first} of selectedTilePages(rom,fit,literal,call,entries,banks||[])){
        if(!addCases(entry,rows))continue;
        for(const group of reuse)if(addCases(entry,group))rows.push(...group);
        plans.push({entry,first:ROM+first,copies:rows.map(({link,source,dst,n})=>({link,source,dst,n}))});
    }
    result.gridPlans=indexedHalfwordGrids(rom,fit,literal,call,entries)
        .concat(orientedCellCatalogs(rom,fit,literal,call,entries),pieceTileAtlases(rom,fit,literal,call,entries,banks||[]));
    result.gridPlans.forEach((plan,i)=>{
        const key=plan.entry+72,rows=result.gridSites.get(key)||[];
        rows.push({guard:`Program.NO_CARTRIDGE&&g.cond(10)&&NativeVramTiles.Grid${i}.matches(g)`,
                   assignment:`NativeVramTiles.Grid${i}.apply(g);`});
        result.gridSites.set(key,rows);
    });
    const connected=connectedTileAtlases(rom,result.gridPlans,fit,literal,call);
    result.edgePlans=connected.edges.concat(taggedTileRows(rom,fit,literal),switchedTileRows(rom,fit,literal,call,fastEntries,banks||[]),biasedTileRows(rom,fit,literal,call,fastEntries,banks||[]));result.pointerPlans=connected.pointers;
    result.edgePlans.forEach((plan,i)=>{
        if(plan.switched){
            const source=`((R[5]>=0x02000000&&R[5]<=0x0203fffe)||(R[5]>=0x03000000&&R[5]<=0x03007ffe))&&(R[5]&1)==0`;
            const iReg=plan.biasedReg,
                idx=iReg===undefined?"R[3]":`(R[${iReg}]+52-${hex(plan.map)})`,
                base=iReg===undefined?`R[2]==${hex(plan.map)}&&`:"";
            result.edgeLookupSites.set(plan.site,{guard:`Program.NO_CARTRIDGE&&${base}${idx}>=0&&${idx}<${2*plan.indices.length}&&(${idx}&1)==0&&${source}&&2*(g.rh(R[5])>>>4)==${idx}`,
                assignment:`R[1]=NativeVramTiles.Edge${i}.index(${idx}>>>1);`});
            return;
        }
        if(plan.lookupOnly){
            result.edgeLookupSites.set(plan.site,{guard:`Program.NO_CARTRIDGE&&NativeVramTiles.Edge${i}.matchesIndex(g)`,
                assignment:`R[3]=NativeVramTiles.Edge${i}.index(R[3]>>>1);`});
            return;
        }
        const key=plan.entry+72,rows=result.edgeSites.get(key)||[];
        rows.push({guard:`Program.NO_CARTRIDGE&&g.cond(10)&&NativeVramTiles.Edge${i}.matches(g)`,
                   assignment:`NativeVramTiles.Edge${i}.apply(g);`});
        result.edgeSites.set(key,rows);
        result.edgeLookupSites.set(plan.site,{
            guard:`Program.NO_CARTRIDGE&&R[2]==${hex(plan.map)}&&R[3]>=0&&R[3]<${2*plan.indices.length}&&(R[3]&1)==0`,
            assignment:`R[1]=NativeVramTiles.Edge${i}.index(R[3]>>>1);`,
        });
    });
    result.pointerPlans.forEach((plan,i)=>{
        const key=plan.entry+72,rows=result.pointerSites.get(key)||[];
        rows.push({guard:`Program.NO_CARTRIDGE&&g.cond(10)&&NativeVramTiles.Pointer${i}.matches(g)`,
                   assignment:`NativeVramTiles.Pointer${i}.apply(g);`});
        result.pointerSites.set(key,rows);
        result.pointerLookupSites.set(plan.site,{
            guard:`Program.NO_CARTRIDGE&&R[3]==${hex(plan.base)}&&R[2]>=0&&R[2]<64&&(R[2]&3)==0&&R[9]>=0&&R[9]<7&&((R[2]>>>2)&7)==R[9]`,
            assignment:`R[1]=NativeVramTiles.Pointer${i}.pointer(R[2]>>>2);`,
        });
    });
    for(const {entry,rows,first} of settingsTileChoices(rom,fit,literal,call,entries,fills)){
        if(!addCases(entry,rows))continue;
        plans.push({entry,first:ROM+first,copies:rows.map(({link,source,dst,n})=>({link,source,dst,n}))});
    }
    const fastTiles=fastSceneTiles(rom,fit,literal,call,fastEntries,banks||[]);
    for(const {entry,rows,first} of fastTiles){
        const pending=fastScopes.get(entry)||[];
        if(pending.length+rows.length>16)continue;
        pending.push(...rows);fastScopes.set(entry,pending);
        plans.push({entry,first:ROM+first,copies:rows.map(({link,source,dst,n})=>({link,source,dst,n}))});
    }
    for(const {entry,rows,first} of stackSceneTiles(rom,fit,literal,call,entries,banks||[],fastTiles)){
        if(addCases(entry,rows))plans.push({entry,first:ROM+first,copies:rows.map(({link,source,dst,n})=>({link,source,dst,n,stack:true}))});
    }
    for(const [entry,rows] of scopes){
        const i=result.dispatches.length;
        result.dispatches.push(rows);
        sites.set(entry+72,{
            guard:`Program.NO_CARTRIDGE&&Program.ROM_LENGTH==${size}&&g.cond(10)&&NativeVramTiles.Site${i}.find(g)>=0`,
            assignment:`NativeVramTiles.Site${i}.apply(g);`,
        });
    }
    for(const [entry,rows] of fastScopes){
        const i=result.dispatches.length;
        result.dispatches.push(rows);
        sites.set(entry+16,{
            guard:`Program.NO_CARTRIDGE&&Program.ROM_LENGTH==${size}&&NativeVramTiles.Site${i}.find(g)>=0`,
            assignment:`NativeVramTiles.Site${i}.apply(g);`,
        });
    }
    result.edgePlans.forEach((plan,i)=>{
        if(!plan.switched||!plan.fastEntry)return;
        const key=plan.fastEntry+16,own=`Program.NO_CARTRIDGE&&NativeVramTiles.Edge${i}.fast(g)>=0`,
            apply=`NativeVramTiles.Edge${i}.apply(g);`,prior=sites.get(key);
        sites.set(key,prior?{guard:`(${own})||(${prior.guard})`,
            assignment:`if(${own}){${apply}}else{${prior.assignment}}`}:{guard:own,assignment:apply});
    });
    // A newly proved dialog must not spend the original copier budget
    // before established families are considered. Its separately bounded
    // table is tried only after the legacy table; all rows still share the
    // overall budget, and each dialog remains an all-or-nothing proof.
    const dialogScopes=new Map();
    for(const {entry,rows,first,dialog} of skinCopies){
        if(!dialog)continue;
        const pending=dialogScopes.get(entry)||[];
        if(pending.length+rows.length>MAX_DIALOG_ROWS_PER_COPY||totalRows+rows.length>MAX_ROWS_TOTAL)continue;
        pending.push(...rows);dialogScopes.set(entry,pending);totalRows+=rows.length;
        plans.push({entry,first:ROM+first,copies:rows.map(({link,source,dst,n})=>({link,source,dst,n}))});
    }
    for(const [entry,rows] of dialogScopes){
        const i=result.dispatches.length,key=entry+72,prior=sites.get(key);
        result.dispatches.push(rows);
        const guard=`Program.NO_CARTRIDGE&&Program.ROM_LENGTH==${size}&&g.cond(10)&&NativeVramTiles.Site${i}.find(g)>=0`,
            assignment=`NativeVramTiles.Site${i}.apply(g);`;
        sites.set(key,prior?{guard:`(${prior.guard})||(${guard})`,
            assignment:`if(${prior.guard}){${prior.assignment}}else{${assignment}}`}:{guard,assignment});
    }
    result.pagePlans=ownedObjectPages(rom,banks||[]);
    for(const [i,plan] of result.pagePlans.entries()){
        for(const arm of plan.arms){
            const read=`NativeVramTiles.Page${i}.pointer(g,${hex(arm.read)})`;
            result.tableSites.set(arm.read,{guard:`Program.NO_CARTRIDGE&&${read}>=0`,assignment:`R[1]=${read};`});
        }
        const key=plan.entry+72,own=`Program.NO_CARTRIDGE&&g.cond(10)&&NativeVramTiles.Page${i}.chunk(g)>=0`,
            apply=`NativeVramTiles.Page${i}.apply(g);`,prior=sites.get(key);
        sites.set(key,prior?{guard:`(${own})||(${prior.guard})`,
            assignment:`if(${own}){${apply}}else{${prior.assignment}}`}:{guard:own,assignment:apply});
    }
    result.neighborPlans=neighborTilePlans(rom);
    result.neighborPlans.forEach((p,i)=>{
        p.reads.forEach(site=>{
            if(result.tableSites.has(site.pc))return;
            const read=`NativeVramTiles.Neighbor${i}.descriptor(g,${site.owner})`;
            result.tableSites.set(site.pc,{guard:`Program.NO_CARTRIDGE&&${read}>=0`,assignment:`R[5]=${read};`});
        });
        p.idReads?.forEach(site=>{
            if(result.tableSites.has(site.pc))return;
            const base=site.slot!==undefined?`g.copyStackWord(${site.slot})`:site.idx!==undefined?`R[${site.addr}]-R[${site.idx}]`:`R[${site.carrier}]`;
            const method=site.graphics?"graphicsTileId":"mapTileId";
            const read=`NativeVramTiles.Neighbor${i}.${method}(R[${site.addr}],${base})`;
            result.tableSites.set(site.pc,{guard:`Program.NO_CARTRIDGE&&${read}>=0`,assignment:`R[${site.rd}]=${read};`});
        });
    });
    return result;
}
// Four-neighbor connectivity selects one of 16 packed tile/flip descriptors
// in a mixed object. This is not the adjacent halfword or graphics-pointer table.
function neighborTilePlans(rom){
    const find=require("./halfword-candidates"),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),
        fit=(p,n)=>p>=0xc0&&p+n<=rom.length,
        eq=(a,ops)=>fit(a,2*ops.length)&&ops.every((x,i)=>x===null||h(a+2*i)===x),
        lit=(a,r)=>{if(!fit(a,2)||h(a)>>>8!==0x48+r)return null;
            const p=((a+4)&~3)+4*(h(a)&255);return fit(p,4)?{p,v:w(p)}:null;};
    const lead=[0x2300,0x1a52,0x9206,0x4642,0x9312,0x930e,null,0x9310,0x464b,0x465c,0x46d1,0x46ab,0x46c2],
          prefix=[0x4665,0x00ad,0x46ac,0x9d10],
          // Both variants scale the packed four-neighbor mask in R12.
          // R0/R7 are signed screen coordinates used by the later store.
          variants=[
            {before:[0x4644,0x00f6,0x444e,0x44b4,0x2c26,0xdc0a,0x6806,0x1e74,0x4326,0x9c12,
                0x0ff6,0x4326,0x2401,0x4066,0x0636,0x0e36,0x44b4],
             seq:[0x46a9,0x44cc,0x4665,0x6e6d,0x46ac,0x9d0f,0x46a9,0x44cc,0x4664,null,0x007e,0x5374],read:7,out:13,owner:9},
            {before:[0x00db,0x4463,0x469c,0x9b02,0x44b4,0x2b26,0xdc0d,0x9b07,0x9c06,0x189b,0x591b,
                0x1e5e,0x9c12,0x4333,0x0fdb,0x4323,0x2401,0x4063,0x061b,0x0e1b,0x449c],
             seq:[0x4643,0x46a8,0x44c4,0x4665,0x6e6d,0x46ac,0x9d0f,0x46a8,0x44c4,0x4664,null,0x0046,0x5374],read:8,out:14,owner:8}
          ];
    const candidates=[];
    for(const a of find(rom,0xffff,lead[0],0xc0,rom.length-26)){
        if(!eq(a,lead))continue;
        const catalog=lit(a+12,3),base=catalog?.v-ROM,start=base+100;
        if(!Number.isInteger(base)||(base&3)||!fit(base,164)||catalog.p<a+26)continue;
        const entries=Array.from({length:16},(_,i)=>w(start+4*i));
        if(entries.some(x=>x>0xfff)||new Set(entries).size<8)continue;
        const reads=variants.map(f=>{
            const matches=[];
            for(let p=a+26;p<=a+2048&&fit(p,2);p+=2){
                if(h(p)!==prefix[0]||!eq(p,[...prefix,...f.seq])||!eq(p-2*f.before.length,f.before))continue;
                const dst=lit(p+2*f.out,5);
                if(!dst||dst.v<0x06000000||dst.v>0x0600f800||(dst.v&2047)||
                    [catalog.p,dst.p].some(x=>x>=base&&x<start+64)||
                    p<start+64&&base<p+2*(prefix.length+f.seq.length))continue;
                matches.push({pc:ROM+p+2*f.read,owner:f.owner,dst:dst.v});
            }
            return matches.length===1?matches[0]:null;
        });
        if(reads.some(r=>!r)||reads[0].dst!==reads[1].dst||a<start+64&&base<a+26)continue;
        candidates.push({base:catalog.v,entries,reads});
        if(candidates.length>8)return [];
    }
    return candidates.filter(p=>p.reads.every(r=>candidates.filter(q=>q.reads.some(s=>s.pc===r.pc)).length===1))
        .map(p=>({...p,...neighborTileIds(rom,p.base)}));
}
// Separate lane of the same proven object: 24 unsigned tile IDs, in
// permutation order. Reads may feed a map cell (+128), or form an address
// into an independent graphics resource (*32); no graphics bytes authorized.
function neighborTileIds(b,base){
    const find=require("./halfword-candidates"),h=p=>b.readUInt16LE(p),w=p=>b.readUInt32LE(p),off=base-ROM,start=off+52,
        fit=(p,n)=>p>=0xc0&&p+n<=b.length,
        eq=(p,ops)=>fit(p,2*ops.length)&&ops.every((x,i)=>x===null||h(p+2*i)===x),
        literal=(p,r)=>{if(!fit(p,2)||h(p)>>>8!==0x48+r)return null;
            const k=((p+4)&~3)+4*(h(p)&255);return fit(k,4)&&!(off<k+4&&k<off+164)?w(k):null;};
    if(!fit(start,48))return {};
    const ids=Array.from({length:24},(_,i)=>h(start+2*i));
    if(new Set(ids).size!==24||ids.some(x=>x>=24))return {};
    const forms=[
        {ops:[0x24f7,0x44cc,0x00a4,0x45a4,0xd807,null,0x46a4,0x111b,0x005b,0x4463,0x8e9b,0x3380,0x001d],read:10,lit:[5,4],addr:3,rd:3,carrier:12},
        {ops:[0x00a4,0x45a1,0xd808,null,0x46a1,0x2480,0x46a2,0x1136,0x0076,0x444e,0x8eb6,0x44b2],read:10,lit:[3,4],addr:6,rd:6,carrier:9},
        {ops:[0x20f7,0x3c0b,0x0080,0x4284,0xd807,0x9807,0x4680,0x1109,0x0049,0x4441,0x8e89,0x3180,0x4688],read:10,slot:28,pub:[null,0x1b86,0x9207],pr:2,addr:1,rd:1},
        {ops:[0x25f7,0x3f0b,0x00ad,0x42af,0xd806,null,0x1100,0x0040,0x183f,0x8eb8,0x3080,0x4681],read:9,lit:[5,7],addr:7,rd:0,idx:0},
        {ops:[0x390b,0x2701,0x00a4,0x42a1,0xd806,0x9906,0x4688,0x111b,0x005b,0x4443,0x8e9f,0x3780],read:10,slot:24,pub:[null,0x9306,0x4b32,0x469c],pr:3,addr:3,rd:7},
        {ops:[0x9a02,0x4694,0x111b,0x005b,0x4463,0x8e99,null,0x0149,0x18c9,0x2208,0x0030],read:5,slot:8,pub:[null,null,0x9302,0x464b,0x46d9,0x46a3],pr:3,addr:3,rd:1,graphics:true,gfx:[6,3]},
        {ops:[null,0x111b,0x005b,0x18d2,0x8e91,null,0x0149],read:4,lit:[0,2],addr:2,rd:1,idx:3,graphics:true,gfx:[5,3],shared:true},
    ];
    const idReads=[];
    for(const f of forms){
        for(const ins of find(b,0xffff,f.ops[f.read],0xc0,b.length-1)){
            const p=ins-2*f.read,end=p+2*f.ops.length;
            if(!eq(p,f.ops)||off<end&&p<off+164)continue;
            if(f.graphics){
                const [i,r]=f.gfx,g=literal(p+2*i,r);
                if(g===null||(g&3)||!fit(g-ROM,24*32)||off<g-ROM+24*32&&g-ROM<off+164)continue;
                if(f.shared){
                    if(!fit(end,2)||(h(end)&0xf800)!==0xe000)continue;
                    const target=end+4+((h(end)<<21)>>20);
                    if(!eq(target,[0x18c9,0x2208,0x0030]))continue;
                }
            }
            if(f.lit){
                if(literal(p+2*f.lit[0],f.lit[1])!==base)continue;
            }else{
                let owners=0;
                for(let a=Math.max(0xc0,p-512);a+2*f.pub.length<=p;a+=2){
                    if(eq(a,f.pub)&&literal(a,f.pr)===base&&!(off<a+2*f.pub.length&&a<off+164))owners++;
                }
                if(owners!==1)continue;
            }
            idReads.push({pc:ROM+ins,...f});
            if(idReads.length>16)return {};
        }
    }
    return {ids,idReads};
}
function ownedObjectPages(rom,banks){
    const plans=[],find=require("./halfword-candidates");
    for(const p of find(rom,0xffff,0x588a,0xf0,rom.length-6)){
        const proof=inspectOwnedPages(rom,ROM+p,banks);
        if(!proof)continue;
        plans.push({...proof,data:proof.pages.map(a=>Array.from({length:proof.span},(_,i)=>rom.readUInt8(a-ROM+i)))});
        if(plans.length>8)return [];
    }
    return plans;
}
function inspectOwnedPages(b,dispatch,banks){
    const fit=(p,n)=>p>=0xc0&&p+n<=b.length,h=p=>b.readUInt16LE(p),w=p=>b.readUInt32LE(p),
        eq=(p,ops)=>fit(p,2*ops.length)&&ops.every((v,i)=>v===null||h(p+2*i)===v),
        lit=(p,r)=>{if(!fit(p,2)||h(p)>>>8!==(0x48|r))return null;
            const slot=((p+4)&~3)+4*(h(p)&255);return fit(slot,4)?{slot,value:w(slot)}:null;},
        call=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
            p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const p=dispatch-ROM,sw=require("./local-thumb-dispatch").inspect(b,p);
    if(sw?.stackOffset===undefined||sw.selectorReg!==7||sw.targets.length!==7||
        !eq(p-46,[0x6a75,0x2d00,0xd100,null,0x1e6b,0x17da,0x4698,0x2303,0x4013,0x465a,0x4443,
            0x320d,0x69b7,0x109b,0x0152,0x69f4,0x9201,0x425b]))return null;
    const arms=[];
    for(const x of sw.targets){
        const a=x-ROM;
        if(!eq(a,[null,null,0x009b,0x18d2,0x9b01,0x0158,null,0x6d11,0x469c,0x22c0,0x4460,0x0092]))return null;
        const table=lit(a,2),vram=lit(a+12,3),helper=call(a+24),group=h(a+2)&255;
        if(!table||!vram||(h(a+2)&0xff00)!==0x3300||vram.value!==0x06010000||!fit(helper,12)||
            (helper&3)||w(helper)!==0xe7fd4778||w(helper+4)!==0xe51ff004)return null;
        arms.push({table,vram,group,helper,read:x+14,link:(x+28)|1});
    }
    if(!arms.every(x=>x.helper===arms[0].helper&&x.table.value===arms[0].table.value)||
        [...new Set(arms.map(x=>x.group))].sort((a,b)=>a-b).join()!=="2,5,8,11,14")return null;
    const installed=w(arms[0].helper+8),entry=installed-56;
    if(!banks.some(bank=>{
        const off=entry-bank.dest,src=bank.source-ROM+off;
        if(off<0||(off&3)||off+4*COPY.length>bank.bytes||!fit(src,4*COPY.length))return false;
        const decoded=new Set(bank.instructions.filter(x=>!x.thumb&&x.width===4).map(x=>x.offset));
        return COPY.every((op,i)=>decoded.has(off+4*i)&&w(src+4*i)===op);
    }))return null;
    const base=arms[0].table.value,start=base-ROM+80,end=start+60,span=768;
    if((start&3)||!fit(start,60))return null;
    const pages=Array.from({length:15},(_,i)=>w(start+4*i)), sorted=pages.slice().sort((a,b)=>a-b);
    const blocked=[[start,60],[sw.table-ROM,28],[p-46,50],[arms[0].helper,12],
        ...arms.flatMap(x=>[[x.read-ROM-14,28],[x.table.slot,4],[x.vram.slot,4]]),
        ...banks.map(x=>[x.source-ROM,x.bytes])];
    if(blocked.slice(1).some(([q,n])=>start<q+n&&q<end)||
        sorted.some((page,i)=>{
            const q=page-ROM;
            return page!==sorted[0]+i*span||(page&3)||!fit(q,span)||blocked.some(([a,n])=>q<a+n&&a<q+span);
        }))return null;
    return {base,entry,span,pages,stackOffset:sw.stackOffset,switchBase:sw.table,arms:arms.map(({group,read,link})=>({group,read,link}))};
}
// Setup disarms a display layer, uploads two equal, adjacent OBJ pages,
// then publishes a single 16-color palette from immediately after them.
// The palette call is a structural witness only; this rule owns the pages.
function pairedObjPages(rom,fit,literal,call,entries,halves,banks){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),b=p=>rom.readUInt8(p),out=[];
    const pool=p=>((p+4)&~3)+4*(h(p)&255);
    const veneer=q=>fit(q,12)&&!(q&3)&&w(q)===0xe7fd4778&&w(q+4)===0xe51ff004?w(q+8):null;
    const found=rom.matchHalfwords?rom.matchHalfwords(0xffff,0x2280,0xcc,rom.length-1):
        (function*(){for(let p=0xcc;p+2<=rom.length;p+=2)if(h(p)===0x2280)yield p;})();
    for(const p of found){
        if(!fit(p-12,46)||h(p-12)!==0x2280||h(p-10)!==0x04d2||h(p-8)!==0x6813||
            h(p-4)!==0x400b||h(p-2)!==0x6013||h(p+12)!==0x2280||
            h(p+6)!==h(p+18)||(h(p+6)&0xf83f)!==0x0012||h(p+24)!==0x2220)continue;
        const mask=literal(p-6,1),bit=(~(mask??0))>>>0;
        if(mask===null||!(bit&0x1f00)||(bit&(bit-1)))continue;
        const n=128*2**((h(p+6)>>>6)&31),entry=(veneer(call(p+8))??0)-56,
            half=veneer(call(p+30)),dst=literal(p+4,0),src=literal(p+2,1),
            palette=literal(p+26,1),pram=literal(p+28,0),a=(src??0)-ROM;
        if(n<512||n>2048||!entries.has(entry)||call(p+20)!==call(p+8)||!halves.has(half)||
            src===null||(src&3)||!fit(a,2*n+32)||dst===null||dst<0x06010000||
            (dst&(n-1))||dst+2*n>0x06018000||literal(p+14,1)!==src+n||literal(p+16,0)!==dst+n||
            palette!==src+2*n||pram===null||pram<0x05000200||pram+32>0x05000400||(pram&31))continue;
        const protectedRanges=[[p-12,46],[call(p+8),12],[call(p+30),12],
            ...[p-6,p+2,p+4,p+14,p+16,p+26,p+28].map(q=>[pool(q),4]),
            ...banks.map(k=>[k.source-ROM,k.bytes])];
        if(protectedRanges.some(([q,m])=>a<q+m&&q<a+2*n+32))continue;
        let valid=true;
        const colors=new Set();
        for(let i=0;i<32;i+=2){
            const color=h(a+2*n+i);if(color&0x8000){valid=false;break;}colors.add(color);
        }
        if(!valid||colors.size<4)continue;
        const rows=[];
        for(let i=0;i<2;i++){
            const bytes=Array.from({length:n},(_,j)=>b(a+i*n+j)),ink=new Set(),tiles=new Set();
            for(const q of bytes){ink.add(q&15);ink.add(q>>>4);}
            for(let j=0;j<n;j+=32){
                const tile=bytes.slice(j,j+32);
                if(new Set(tile).size>=3)tiles.add(tile.join(","));
            }
            if(ink.size<4||tiles.size<8)break;
            rows.push({link:(ROM+p+12+12*i)|1,source:src+n*i,dst:dst+n*i,n,bytes});
        }
        if(rows.length!==2||rows[0].bytes.every((v,i)=>v===rows[1].bytes[i]))continue;
        // After the palette this scene may install two small, consecutive
        // BG character ranges. Both calls explicitly establish every
        // argument and invoke the same verified ARM word-copy veneer.
        const bgRows=[];
        if(fit(p+34,30)&&h(p+54)===0x2000&&fit(call(p+56),2)&&fit(call(p+60),2)){
            for(const q of [p+34,p+44]){
                const len=h(q)&255,from=literal(q+2,1),to=literal(q+4,0),off=(from??0)-ROM;
                if((h(q)&0xff00)!==0x2200||len<32||(len&31)||from===null||(from&3)||!fit(off,len)||
                    to===null||(to&31)||to<0x06000000||to+len>0x06010000||call(q+6)!==call(p+8)||
                    [[a,2*n+32],[p+34,30],...[p+36,p+38,p+46,p+48].map(x=>[pool(x),4]),...protectedRanges]
                        .some(([x,m])=>off<x+m&&x<off+len))break;
                const bytes=Array.from({length:len},(_,i)=>b(off+i));
                if(new Set(bytes).size<3)break;
                bgRows.push({link:(ROM+q+10)|1,source:from,dst:to,n:len,bytes});
            }
        }
        if(bgRows.length!==2||bgRows[0].dst+bgRows[0].n!==bgRows[1].dst||
            (bgRows[0].source<bgRows[1].source+bgRows[1].n&&bgRows[1].source<bgRows[0].source+bgRows[0].n))
            bgRows.length=0;
        out.push({entry,first:p,rows,bgRows});
        if(out.length===8)break;
    }
    return out;
}
// The list scene's descriptor-install loop ends in an exact two-tile
// OBJ upload. Width, destination and the actual ARM copy owner are proved.
function sceneObjPairs(rom,fit,literal,call,entries,banks){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const find=require("./halfword-candidates");
    const eq=(p,...ops)=>fit(p,2*ops.length)&&ops.every((x,i)=>h(p+2*i)===x),out=[];
    const pool=p=>((p+4)&~3)+4*(h(p)&255);
    for(const p of find(rom,0xffff,0x2240,0xc8,rom.length-32)){
        if(!eq(p-8,0x3703,0x3618,0x2b0f,0xd1c9)||!eq(p+6,0x9c04)||
            !eq(p+14,0x2284,0x003e,0x23cc,0x3e18,0x01d2,0x0039,0x61b2))continue;
        const q=call(p+8),source=literal(p+2,1),dst=literal(p+4,0),owner=literal(p+12,7),
            off=source-ROM,n=64;
        if(!fit(q,12)||(q&3)||w(q)!==0xe7fd4778||w(q+4)!==0xe51ff004||
            !entries.has(w(q+8)-56)||source===null||(source&3)||!fit(off,n)||
            dst===null||(dst&31)||dst<0x06010000||dst+n>0x06018000||
            owner===null||(owner&3)||owner<0x03000000||owner+16>0x03008000)continue;
        const protectedRanges=[[p-8,36],[q,12],...[p+2,p+4,p+12].map(a=>[pool(a),4]),
            ...banks.map(b=>[b.source-ROM,b.bytes])];
        if(protectedRanges.some(([a,len])=>off<a+len&&a<off+n))continue;
        const bytes=Array.from({length:n},(_,i)=>rom.readUInt8(off+i));
        if([0,32].some(i=>{
            const tile=bytes.slice(i,i+32),colors=new Set(tile.flatMap(x=>[x&15,x>>>4]));
            return new Set(tile).size<4||colors.size<3||!colors.has(0);
        })||bytes.slice(0,32).every((x,i)=>x===bytes[i+32]))continue;
        out.push({entry:w(q+8)-56,first:p,row:{link:(ROM+p+12)|1,source,dst,n,bytes}});
        if(out.length>8)return [];
    }
    return out;
}
// A staged option-list parent installs adjacent BG character bands.
// Both uploads have independently literal, nonoverlapping sources.
function optionListBgTiles(rom,fit,literal,call,entries,banks){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),out=[];
    const find=require("./halfword-candidates"),pool=p=>((p+4)&~3)+4*(h(p)&255);
    const eq=(p,...ops)=>fit(p,2*ops.length)&&ops.every((x,i)=>h(p+2*i)===x);
    for(const p of find(rom,0xffff,0x2260,0xcc,rom.length-34)){
        if(!eq(p-12,0xb5f0,0x46de,0x4657,0x464e,0x4645,0xb5e0,0x2260,0xb08b)||!eq(p+6,0x0006)||
            !eq(p+16,0x2240,0x0019)||!eq(p+22,0x9302)||!eq(p+30,0x077b,0xd000))continue;
        const q=call(p+10),owner=literal(p+28,7);
        if(call(p+24)!==q||!fit(q,12)||(q&3)||w(q)!==0xe7fd4778||w(q+4)!==0xe51ff004||
            !entries.has(w(q+8)-56)||owner===null||(owner&3)||owner<0x03000000||owner>0x03007ffc)continue;
        const rows=[],protectedRanges=[[p-12,48],[q,12],
            ...[p+4,p+8,p+14,p+20,p+28].map(a=>[pool(a),4]),...banks.map(b=>[b.source-ROM,b.bytes])];
        for(const [source,dst,n,link] of [[literal(p+4,1),literal(p+8,0),96,p+14],
            [literal(p+14,3),literal(p+20,0),64,p+28]]){
            const off=source-ROM;
            if(source===null||(source&3)||!fit(off,n)||dst===null||(dst&31)||dst<0x06000000||dst+n>0x06010000||
                protectedRanges.some(([a,len])=>off<a+len&&a<off+n))break;
            const bytes=Array.from({length:n},(_,i)=>rom.readUInt8(off+i));
            const paletteIndices=new Set(bytes.flatMap(v=>[v&15,v>>>4]));
            if(paletteIndices.size<3||!paletteIndices.has(0))break;
            protectedRanges.push([off,n]);rows.push({link:(ROM+link)|1,source,dst,n,bytes});
        }
        if(rows.length!==2||rows[0].dst+96!==rows[1].dst)continue;
        // A second element-setup loop loads the same pair through its
        // previously materialized stack source. Runtime still requires
        // the exact proved source, copy size, link and OBJ destination.
        const alt=p+0x2e2,altDest=fit(alt+4,2)?literal(alt+4,0):null;
        if(eq(alt-10,0x3603,0x3718,0x2b16,0xd1c7,0x9b03,0x2240,0x9902)&&
            eq(alt+6,0x4656,0x469a)&&call(alt+10)===q&&eq(alt+16,0x2284,0x003d,0x23aa,0x3d18)&&
            altDest!==null&&(altDest&31)===0&&altDest>=0x06010000&&altDest+64<=0x06018000)
            rows.push({...rows[1],link:(ROM+alt+14)|1,dst:altDest});
        out.push({entry:w(q+8)-56,first:p,rows});
        if(out.length>8)return [];
    }
    return out;
}
// An option-list initializer installs one OBJ tile and then updates
// a specific packed attribute lane. Keep the graphics exact and scoped.
function optionListObjTiles(rom,fit,literal,call,entries,banks){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),out=[];
    const find=require("./halfword-candidates"),pool=p=>((p+4)&~3)+4*(h(p)&255);
    const eq=(p,...ops)=>fit(p,2*ops.length)&&ops.every((x,i)=>h(p+2*i)===x);
    for(const p of find(rom,0xffff,0x2220,0xca,rom.length-48)){
        if(!eq(p-2,0xb570,0x2220,0x0004)||!eq(p+8,0xb086)||!eq(p+14,0x23ca)||
            !eq(p+18,0x005b,0x50e2,0x0013,0x2650,0x2180,0x3b50,0x5b9d)||
            !eq(p+34,0x0089,0x4005,0x430d,0x539d,0x0016,0x25cc,0x3608,0x006d,0x5166)||
            literal(p+32,0)!==0xfffffcff)continue;
        const source=literal(p+4,1),dst=literal(p+6,0),slot=literal(p+16,2),q=call(p+10),
            off=source-ROM,n=32;
        if(!fit(q,12)||(q&3)||w(q)!==0xe7fd4778||w(q+4)!==0xe51ff004||!entries.has(w(q+8)-56)||
            source===null||(source&3)||!fit(off,n)||dst===null||(dst&31)||dst<0x06010000||dst>0x06017fe0||
            slot===null||(slot&3)||slot<0x03000000||slot>0x03007ffc)continue;
        if([[p-2,56],[q,12],...[p+4,p+6,p+16,p+32].map(a=>[pool(a),4]),
            ...banks.map(b=>[b.source-ROM,b.bytes])].some(([a,len])=>off<a+len&&a<off+n))continue;
        const bytes=Array.from({length:n},(_,i)=>rom.readUInt8(off+i)),
            shades=new Set(bytes.flatMap(x=>[x&15,x>>>4]));
        if(shades.size<4||!shades.has(0))continue;
        out.push({entry:w(q+8)-56,first:p,row:{link:(ROM+p+14)|1,source,dst,n,bytes}});
        if(out.length>8)return [];
    }
    return out;
}
// The adjacent scene upload reads one tile selected by a closed skin
// switch. Recover its published assets, not arbitrary ROM pointers in RAM.
function sceneSkinTiles(rom,fit,literal,call,entries,banks){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),out=[],dialogs=[];
    const find=require("./halfword-candidates"),inspect=require("./local-thumb-dispatch").inspect;
    const eq=(p,...ops)=>fit(p,2*ops.length)&&ops.every((x,i)=>h(p+2*i)===x);
    const pool=p=>((p+4)&~3)+4*(h(p)&255);
    const branch=p=>(h(p)&0xf800)===0xe000?p+4+((h(p)<<21)>>20):-1;
    for(const p of find(rom,0xffff,0x6819,0xde,rom.length-8)){
        const first=eq(p-24,0x22d0,0x4699,0x50e7)&&literal(p-18,3)!==null&&
            eq(p-16,0x83b3,0x84b3)&&literal(p-12,3)!==null&&eq(p-10,0x6233)&&
            eq(p-6,0x3108,0x50a1)&&eq(p,0x6819,0x3ab0);
        const second=eq(p-26,0x22ac,0x005b,0x50f7)&&literal(p-20,3)!==null&&
            eq(p-18,0x83ab,0x84ab)&&literal(p-14,3)!==null&&eq(p-12,0x3108,0x622b,0x0052)&&
            eq(p-4,0x50b1,0x3a39,0x6819)&&eq(p+4,0x3aff)&&eq(p+10,0x003a,0x23a6,0x3a10,0x005b,0x50f2);
        // An overlay reuses the same published tile, but materializes
        // the count directly rather than sharing the adjacent arithmetic.
        const overlay=eq(p-8,0x683b,0x932d)&&eq(p-2,0x2220)&&
            eq(p+8,0x2280)&&literal(p+10,3)!==null&&eq(p+12,0x81b3,0x82b3)&&
            literal(p+16,3)!==null&&eq(p+18,0x6133);
        // The dialog variant reads the same published OBJ tile, then
        // calls a separate framed draw helper instead of updating OAM
        // inline. Preserve both continuations and the same 32-byte ABI.
        const dialogDraw=!first&&!second&&!overlay&&eq(p-6,0x2400)&&eq(p-2,0x2220)&&fit(p+8,18)&&
            eq(call(p+8),0xb5f0,0x4657,0x46de,0x464e,0x4645,0xb5e0)&&
            eq(p+12,0x2d00,0xd127,0x22a6)&&literal(p+18,3)===0x03000000&&
            eq(p+20,0x681b,0x0112,0x589a,0x2a04);
        // A second dialog consumer edits one attribute in the IWRAM
        // OAM shadow after the same tile copy. Its complete corridor
        // must prove the direct 32-byte count and the continuation.
        const shadow=literal(p+8,4),shadowMask=literal(p+10,3);
        const dialogShadow=!first&&!second&&!overlay&&!dialogDraw&&eq(p-12,0x6023,0x7013,0xab30,0x930e)&&
            eq(p-2,0x2220)&&shadow!==null&&!(shadow&3)&&shadow>=0x03000000&&shadow<=0x03007fec&&
            shadowMask===0xfffffcff&&eq(p+12,0x8922,0x401a,0x2380,0x009b,0x4313,0x8123,0xab32,0x9330);
        const dialog=dialogDraw||dialogShadow;
        if(!first&&!second&&!overlay&&!dialog)continue;
        const slot=literal(p-(first?8:second?6:4),3),dst=literal(p+(first?-2:2),0),
            callSite=p+(first||overlay||dialog?4:6),q=call(callSite);
        if(!fit(q,12)||(q&3)||
            w(q)!==0xe7fd4778||w(q+4)!==0xe51ff004||!entries.has(w(q+8)-56)||
            slot===null||(slot&3)||slot<0x03000000||slot>0x03007ffc||
            dst===null||(dst&31)||dst<0x06010000||dst>0x06017fe0)continue;
        const layouts=[];
        for(const jump of find(rom,0xffff,0x469f,0xd0,rom.length-1)){
            const sw=inspect(rom,jump-2);
            if(!sw||sw.targets.length<4||sw.targets.length>24||!sw.targets.includes(sw.fallback))continue;
            const targets=[...new Set(sw.targets)],selected=[];
            const fromArm=q0=>{
                // Either direct publication, or a bounded OBJ page loop
                // with its own linked copy before the shared tile store.
                if(eq(q0+2,0x4698)&&eq(q0+8,0x0028,0x2220,0xcf02,0x3520)&&
                    call(q0+16)===q&&eq(q0+20,0x4545,0xd1f7))q0+=24;
                if(literal(q0,3)!==slot)return null;
                let lp=null;
                if(eq(q0+2,0x469a,0x4652)&&eq(q0+8,0x6013))lp=q0+6;
                else if(eq(q0+2,0x469a)&&eq(q0+6,0x22c0,0x6019))lp=q0+4;
                else if(eq(q0+4,0x469a)&&eq(branch(q0+6),0x22c0,0x6019))lp=q0+2;
                if(lp===null)return null;
                const v=literal(lp,lp===q0+6?3:1);
                return v===null?null:{source:v,lp,lo:q0};
            };
            for(const t of targets){
                const at=t-ROM;
                if(!fit(at,38))break;
                const result=fromArm(at);
                if(!result)break;
                selected.push(result);
            }
            if(selected.length===targets.length&&selected.length>=4)layouts.push({selected,sw,jump});
            if(layouts.length>1)break;
        }
        if(layouts.length!==1)continue;
        const {selected,sw,jump}=layouts[0], rows=[];
        for(const {source,lp} of selected){
            const off=source-ROM;
            if(rows.some(r=>r.source===source))continue;
            const protectedRanges=[[p-26,46],[q,12],[pool(lp),4],[sw.table-ROM,sw.targets.length*4],
                [jump-16,20],...(overlay?[p-4,p+2,p+10,p+16].map(at=>[pool(at),4]):[]),
                ...(dialogDraw?[[p+20,8],[call(p+8),12],...[p-4,p+2,p+18].map(at=>[pool(at),4])]:[]),
                ...(dialogShadow?[[p+20,8],...[p-4,p+2,p+8,p+10].map(at=>[pool(at),4])]:[]),
                ...selected.map(x=>[x.lo,12]),...banks.map(b=>[b.source-ROM,b.bytes])];
            if((off&3)||!fit(off,32)||protectedRanges.some(([a,n])=>off<a+n&&a<off+32))break;
            const bytes=Array.from({length:32},(_,i)=>rom.readUInt8(off+i));
            rows.push({link:(ROM+callSite+4)|1,source,dst,n:32,bytes,live:{carrier:3,slot}});
        }
        if(rows.length===new Set(selected.map(r=>r.source)).size){
            const group={entry:w(q+8)-56,rows,first:p,dialog};
            if(dialog){if(dialogs.length<=8)dialogs.push(group);}
            else out.push(group);
        }
        if(out.length>8)return [];
    }
    return out.concat(dialogueCandidates());
    function dialogueCandidates(){return dialogs.length<=8?dialogs:[];}
}
// A stack-carried, 32-byte record of a connected 4x4 halfword grid. The
// neighboring indexed tables establish the record count, not a ROM title
// or the first plausible bytes at the effective address.
function boardSkinSelectors(rom,fit,literal,call,entries,banks){
    const find=require("./halfword-candidates"),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),sites=new Map(),rows=[];
    const eq=(p,...ops)=>fit(p,ops.length*2)&&ops.every((x,i)=>h(p+2*i)===x);
    const pool=p=>((p+4)&~3)+4*(h(p)&255);
    for(const p of find(rom,0xffff,0x5c52,0xec,rom.length-0xc4)){
        if(!eq(p-40,0xb5f0)||literal(p-38,1)!==0x03000000||
            !eq(p-36,0x46de,0x4657,0x464e,0x4645,0x6808,0x21a6,0xb5e0)||
            !eq(p-20,0x0109,0x68db,0x5841,0x6d1a,0xb085,0x290d,0xd05b,0x290a,0xd059)||
            !eq(p,0x5c52,0x9202,0x22fc,0x589b,0x2b00,0xd05c,0x2b02,0xd05e))continue;
        const addr=literal(p-2,1),off=(addr??0)-ROM;
        if(addr===null||(off&3)!==3||!fit(off,9)||off<p+16&&p-40<off+9||
            off<pool(p-2)+4&&pool(p-2)<off+9)continue;
        const vals=Array.from({length:6},(_,i)=>rom.readUInt8(off+i));
        if(vals[0]!==0||vals.some((v,i)=>i>0&&(v<=vals[i-1]||(v&1)||v>160))||
            [6,7,8].some(i=>rom.readUInt8(off+i)!==0))continue;
        function site(at,max){
            sites.set(ROM+at,{guard:`Program.NO_CARTRIDGE&&R[1]==${hex(addr)}&&R[2]>=0&&R[2]<=${max}`,
                assignment:`switch(R[2]){${vals.slice(0,max+1).map((v,i)=>`case ${i}:R[2]=${v};break;`).join("")}default:throw new AssertionError("skin index");}`});
        }
        site(p,5);
        if(eq(p+0xb2,0x2a03,0xdda3,0x2203)&&literal(p+0xb8,1)===addr&&
            eq(p+0xba,0x5c52,0x9202,0x22fc,0x589b,0x2b00,0xd1a2))site(p+0xba,3);
        const source=literal(p+16,3),dst=literal(p+30,0),hook=call(p+36),a=(source??0)-ROM;
        if(source===null||(source&3)||!fit(a,32)||dst===null||(dst&31)||dst<0x06010000||dst>0x06017fe0||
            !eq(p+18,0x001a,0x9301,0x2120,0x468c,0x4462,0x4693)||!eq(p+32,0x2220,0x4659)||
            !fit(hook,12)||(hook&3)||w(hook)!==0xe7fd4778||w(hook+4)!==0xe51ff004||!entries.has(w(hook+8)-56))continue;
        const from=source+32,f=a+32;
        if(!fit(f,32)||[[off,9],[p-40,80],[hook,12],...[p+16,p+30].map(x=>[pool(x),4]),...banks.map(b=>[b.source-ROM,b.bytes])]
             .some(([k,n])=>f<k+n&&k<f+32))continue;
        const bytes=Array.from({length:32},(_,i)=>rom.readUInt8(f+i)),ink=new Set(bytes.flatMap(v=>[v>>>4,v&15]));
        if(ink.size<2)continue;
        rows.push({entry:w(hook+8)-56,first:p,row:{source:from,dst,n:32,bytes,link:(ROM+p+40)|1}});
        const u=p+0x28;
        const base=fit(p+0x64,2)?literal(p+0x64,3):null,
            strip=fit(p+0x88,2)?literal(p+0x88,7):null,initial=fit(p+0x54,2)?literal(p+0x54,7):null;
        if(initial===dst+32&&initial+96<=0x06018000&&base!==null&&base>=0x06010000&&base+0x8000<=0x06018000&&!(base&0x7fff)&&strip!==null&&!(strip&31)&&
            strip>=0x06010000&&strip+128<=0x06018000&&call(p+0x70)===hook&&call(p+0x90)===hook&&
            eq(u,0x21e4,0x9b01,0x0089,0x001a,0x4689,0x000e,0x2160,0x3280,0x468c,0x9203,0x001a,
                0x4462,0x4690,0x2240,0x4694,0x2401,0x2500,0x4463,0x469a)&&
            eq(p+0x5e,0x4651,0x2403,0x0020)&&eq(p+0x66,0x469c,0x4448,0x0140,0x2220,0x4460)&&
            eq(p+0x74,0x3501,0x3604,0x2d04,0xd049,0x46b1,0x2d03,0xd000,0xe0fd,0x4641,0x2400)&&
            eq(p+0x8a,0x0038,0x2220,0x3401)&&eq(p+0x94,0x3720,0x2c04,0xd0ec)&&
            eq(p+0xa4,0x2d03,0xd102,0x9903,0x2b00,0xd1d9,0x9901,0xe7eb)){
            const guards=[[p-40,0xdc],[hook,12],[off,9],...[p+16,p+30,p+0x54,p+0x64,p+0x88].map(a=>[pool(a),4]),
                ...banks.map(b=>[b.source-ROM,b.bytes])];
            for(const [offset,relative,to,repeat,lane] of [
                [0x70,64,base+912*32,16,2],[0x70,128,base+912*32,16,5],
                [0x90,0,strip,4,1],[0x90,96,strip,4,1],[0x90,128,strip,4,1],
                [0x90,0,initial,3,3],
            ]){
                const q=a+relative;
                if(!fit(q,32)||guards.some(([x,n])=>q<x+n&&x<q+32))continue;
                const bytes=Array.from({length:32},(_,i)=>rom.readUInt8(q+i));
                rows.push({entry:w(hook+8)-56,first:p+offset,row:{source:source+relative,dst:to,n:32,bytes,
                    link:(ROM+p+offset+4)|1,repeat,skinLane:lane}});
            }
            const middle=p+0x280;
            if(fit(middle+12,2)&&literal(middle,3)===dst&&eq(middle+2,0x469c,0x01ef,0x2400,0x9901,0x4467,0xe6fd)&&
                fit(a,32)){
                const bytes=Array.from({length:32},(_,i)=>rom.readUInt8(a+i));
                rows.push({entry:w(hook+8)-56,first:middle,row:{source,dst,bytes,n:32,link:(ROM+p+0x94)|1,repeat:12,skinLane:4}});
            }
            const stripe=p+0x136,max=vals.at(-1)>>>3;
            if(max>=1&&max<=20&&fit(p+0x1c4,2)&&
                eq(stripe,0x9b02,0x10da,0x401d,0x2303,0x4692,0x2600,0x4698,0x2a00,0xd03e,0x9503,0x4643,
                    0x4033,0x009b,0x4699,0x10b4,0x343a,0x0127)&&literal(p+0x158,3)===base&&
                eq(p+0x15a,0x444f,0x017f,0x18fd,0x2e00,0xd000,0xe08a,0x0028,0x2220,0x4659)&&call(p+0x16c)===hook&&
                literal(p+0x170,3)===base+32&&eq(p+0x172,0x18fd,0x2701,0x2300,0x0032,0x2108,0x438a)&&
                eq(p+0x18a,0x0028,0x2220,0x9901)&&call(p+0x190)===hook&&eq(p+0x194,0x3701,0x3520,0x1efb,0x425a,0x4153)&&
                eq(p+0x1ac,0x9901,0x0028,0x2220,0x3701)&&call(p+0x1b4)===hook&&
                eq(p+0x1b8,0x3520,0x2f04,0xd1ec,0x3601,0x45b2,0xd1c2)){
                const froms=[[0x16c,32,6],[0x190,0,7],[0x1b4,0,8]];
                if(eq(p+0x256,0x9901,0x3160,0xe7a8))froms.push([0x1b4,96,8]);
                if(eq(p+0x1a6,0x9901,0x3140,0xe059)&&eq(p+0x25c,0x9901,0x3180)&&
                    literal(p+0x260,3)===base+96&&eq(p+0x262,0x469c,0x0120,0x4448,0x0140,0x2220,0x4460,0x3601)&&
                    call(p+0x270)===hook&&eq(p+0x274,0x45b2,0xd000,0xe767))
                    froms.push([0x270,64,9],[0x270,128,9]);
                const fence=[[p-40,0x2aa],[hook,12],[off,9],...[p+16,p+30,p+0x158,p+0x170,p+0x260].map(k=>[pool(k),4]),
                    ...banks.map(b=>[b.source-ROM,b.bytes])];
                for(const [offset,relative,lane] of froms){
                    const u=a+relative;
                    if(!fit(u,32)||fence.some(([k,n])=>u<k+n&&k<u+32))continue;
                    rows.push({entry:w(hook+8)-56,first:p+offset,row:{source:source+relative,dst:base+928*32,n:32,
                        bytes:Array.from({length:32},(_,i)=>rom.readUInt8(u+i)),repeat:lane===6?1:4*max,skinLane:lane,skinMax:max,
                        link:(ROM+p+offset+4)|1}});
                }
            }
        }

        if(rows.length>16||sites.size>32)return {sites:new Map(),rows:[]};
    }
    return {sites,rows};
}

// The board display selects one of seven bounded cell offsets using
// a one-based RAM field. The preceding default remains an actual code
// branch, and adjacent words are not part of this integer catalog.
function boardDisplaySelectors(rom,fit,literal){
    const find=require("./halfword-candidates"),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),out=new Map();
    const eq=(p,...ops)=>fit(p,ops.length*2)&&ops.every((x,i)=>h(p+2*i)===x);
    for(const p of find(rom,0xffff,0x6b53,0xde,rom.length-440)){
        if(!eq(p-22,0x4643,0x0019,0x2202,0x6a0b,0x3b01,0x4692,0x2b06,0xd804)||
            !eq(p-4,0x009b,0x18d2,0x6b53,0x469a,0x465b,0x2507,0x2238,0x5e9b)||
            !eq(p+0x1ac,0x4655,0x041b,0x0c1b,0x18ed,0x8015,0x464d,0x18ed,0x8055))continue;
        const addr=literal(p-6,2),q=(addr??0)-ROM+52;
        if(addr===null||!fit(q,28)||(q&3)||q<p+0x1bc&&p-22<q+28)continue;
        const values=Array.from({length:7},(_,i)=>w(q+4*i));
        if(values.some(v=>v>255)||new Set(values).size<4)continue;
        const delta=`(R[2]-${hex(addr)})`;
        const guard=`Program.NO_CARTRIDGE&&${delta}>=0&&${delta}<28&&(${delta}&3)==0&&R[3]==${delta}&&`+
            `(R[1]&3)==0&&(R[1]>=0x02000000&&R[1]<=0x0203ffdc||R[1]>=0x03000000&&R[1]<=0x03007fdc)&&`+
            `g.rw(R[1]+32)==(${delta}>>>2)+1`;
        out.set(ROM+p,{guard,assignment:`switch(${delta}>>>2){${values.map((v,i)=>`case ${i}:R[3]=${v};break;`).join("")}default:throw new AssertionError("display selector");}`});
        if(out.size>32)return new Map();
    }
    return out;
}

// This writer assembles a 4bpp tile from eight rows, each using four
// byte loads before its exact packed word store. Translate only those
// loads, retaining the destination stores and the later VRAM copy.
function stackTileAssembly(rom,fit,literal,call,entries,banks){
    const find=require("./halfword-candidates"),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),out=new Map();
    const eq=(p,ops)=>fit(p,ops.length*2)&&ops.every((x,i)=>h(p+2*i)===x);
    const byte=(reg,off)=>0x7818|off<<6|reg,pool=p=>((p+4)&~3)+4*(h(p)&255);
    for(const p of find(rom,0xffff,0x7f5a,0xc2,rom.length-194)){
        const base=p-2,source=literal(base,3),off=(source??0)-ROM,upload=call(base+0xba),dst=literal(base+0xb8,0);
        if(source===null||(source&3)||!fit(off,32)||!fit(upload,12)||(upload&3)||
            w(upload)!==0xe7fd4778||w(upload+4)!==0xe51ff004||!entries.has(w(upload+8)-56)||
            dst===null||(dst&31)||dst<0x06010000||dst>0x06017fe0||
            !eq(base+0xb2,[0x0001,0x61c3,0x2220])||
            [[base,0xbe],[upload,12],[pool(base),4],[pool(base+0xb8),4],...banks.map(b=>[b.source-ROM,b.bytes])]
                .some(([q,n])=>off<q+n&&q<off+32))continue;
        const rows=[],push=(q,offset,rd)=>rows.push([q,offset,rd]);
        let q=p,valid=true;
        for(let j=0;j<7;j++){
            const x=28-4*j,swap=j===6;
            if(!eq(q,[byte(swap?1:2,x+(swap?0:1)),byte(swap?2:1,x+(swap?1:0)),
                0x0212,0x430a,byte(1,x+2),0x0409,0x4311,byte(2,x+3)])){valid=false;break;}
            push(q,x+(swap?0:1),swap?1:2);push(q+2,x+(swap?1:0),swap?2:1);push(q+8,x+2,1);push(q+14,x+3,2);
            q+=16;
            if(j===1){if(!eq(q,[0x9800])){valid=false;break;}q+=2;}
            if(!eq(q,[0x0612,0x430a,j===0?0x9212:0x6002|(j<<6)])){valid=false;break;}
            q+=6;
        }
        if(!valid||!eq(q,[byte(1,1),byte(2,0),0x0209,0x4311,byte(2,2),byte(3,3),0x0412,0x430a,0x061b,0x4313]))continue;
        push(q,1,1);push(q+2,0,2);push(q+8,2,2);push(q+10,3,3);
        const ink=new Set(Array.from({length:32},(_,i)=>rom.readUInt8(off+i)).flatMap(x=>[x&15,x>>>4]));
        if(ink.size<3||!ink.has(0))continue;
        for(const [at,i,rd] of rows)out.set(ROM+at,{guard:`Program.NO_CARTRIDGE&&R[3]==${hex(source)}`,
            assignment:`R[${rd}]=${rom.readUInt8(off+i)};`});
        if(out.size>256)return new Map();
    }
    return out;
}

// A scene installs a strip of OBJ tile pages plus a separated border
// tile. Preserve the aliquot slices, destinations and original ARM copy
// instruction. The loop destination is carried through the counted
// four-tile inner and bounded outer progression, never an unbounded range.
function fastSceneTiles(rom,fit,literal,call,entries,banks){
    if(!entries.size)return [];
    const find=require("./halfword-candidates"),h=p=>rom.readUInt16LE(p),out=[];
    const eq=(p,...ops)=>fit(p,2*ops.length)&&ops.every((x,i)=>h(p+2*i)===x);
    const pool=p=>((p+4)&~3)+4*(h(p)&255);
    for(const p of find(rom,0xffff,0x2208,0xcc,rom.length-19)){
        if(!eq(p+2,0x0021)||!eq(p+6,0x9301)||!eq(call(p+8),0x4718)||
            !eq(p+12,0x2d00)||!eq(p+14,0xd001)&&!eq(p+14,0xd000))continue;
        const source=literal(p-4,4),entry=literal(p-2,3),dst=literal(p+4,0),off=(source??0)-ROM;
        if(!entries.has(entry)||source===null||(source&3)||!fit(off,32)||
            dst===null||(dst&31)||dst<0x06010000||dst>0x06017fe0||
            [[p-4,20],[call(p+8),2],...[p-4,p-2,p+4].map(a=>[pool(a),4]),...banks.map(b=>[b.source-ROM,b.bytes])]
                .some(([a,n])=>off<a+n&&a<off+32))continue;
        const bytes=Array.from({length:32},(_,i)=>rom.readUInt8(off+i)),ink=new Set(bytes.flatMap(x=>[x>>>4,x&15]));
        if(ink.size<3||!ink.has(0))continue;
        const rows=[{link:(ROM+p+12)|1,source,dst,n:32,bytes,fast:true}];
        const route=p+36,branch=route+4;
        if(eq(route,0x2f00,0xd100)&&fit(branch,2)&&(h(branch)&0xf800)===0xe000){
            const q=branch+4+((h(branch)<<21)>>20),to=fit(q+8,2)?literal(q+8,0):null,o=off+192;
            if(eq(q,0x0021,0x2208,0x31c0,0x9b01)&&call(q+10)===call(p+8)&&
                eq(q+14,0x23dc,0x4699,0x2313,0x469a)&&to!==null&&!(to&31)&&to>=0x06010000&&to<=0x06017fe0&&
                fit(o,32)&&![[p-4,44],[q,22],[pool(q+8),4],[call(q+10),2],...banks.map(b=>[b.source-ROM,b.bytes])]
                    .some(([a,n])=>o<a+n&&a<o+32)){
                const bytes=Array.from({length:32},(_,i)=>rom.readUInt8(o+i)),ink=new Set(bytes.flatMap(v=>[v&15,v>>>4]));
                if(ink.size>=3&&ink.has(0))rows.push({link:(ROM+q+14)|1,source:source+192,dst:to,n:32,bytes,fast:true});
                const fill=fit(q+0x56,2)?literal(q+0x56,3):null,
                    middle=fit(q+0x32,2)?literal(q+0x32,1):null,full=fit(q+0x16,2)?literal(q+0x16,3):null;
                if(fill!==null&&fill===literal(q+0x26,3)&&fill>=0x06010000&&fill+256*32<=0x06018000&&!(fill&0x3ff)&&
                    middle===source+32&&full===source+96&&eq(q+0x18,0x469b,0x9b01,0x2612,0x4698,0x9702,0xe00e)&&
                    eq(q+0x24,0x0020)&&eq(q+0x28,0x469c,0x4448,0x19c0,0x0140,0x2208)&&eq(q+0x34,0x4460)&&
                    eq(call(q+0x36),0x4740)&&eq(q+0x3a,0x3e01,0x2e00,0xd100)&&
                    eq(q+0x42,0x4653,0x2703,0x1b9b,0x109c,0x00a4,0x401f,0x42b5,0xdbe8,0xd033,0x0020)&&
                    eq(q+0x58,0x469c,0x4448,0x19c0,0x0140,0x2208,0x4659,0x4460)&&
                    call(q+0x66)===call(q+0x36)&&eq(q+0x6a,0xe7e6)){
                    const reserved=[[q,108],[p-4,44],[call(q+0x66),2],
                        ...[q+0x16,q+0x26,q+0x32,q+0x56].map(a=>[pool(a),4]),...banks.map(b=>[b.source-ROM,b.bytes])];
                    for(const [offset,src] of [[0x36,middle],[0x66,full]]){
                        const a=src-ROM;
                        if(!fit(a,32)||reserved.some(([p,n])=>a<p+n&&p<a+32))continue;
                        const bytes=Array.from({length:32},(_,i)=>rom.readUInt8(a+i)),ink=new Set(bytes.flatMap(v=>[v&15,v>>>4]));
                        if(ink.size<3)continue;
                        rows.push({link:(ROM+q+offset+4)|1,source:src,dst:fill+221*32,n:32,bytes,fast:true,
                            repeat:18,fastOwner:entry});
                    }
                }

            }
        }
        out.push({entry,first:p,rows});
        if(out.length>16)return [];
    }
    return out;
}

// A caller first uploads one tile, then takes a non-adjacent tile from
// the same literal producer into its own mutable stack buffer. The
// destination is never substituted with VRAM or replaced by the source.
function stackSceneTiles(rom,fit,literal,call,entries,banks,proofs){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),out=[];
    const eq=(p,...ops)=>fit(p,ops.length*2)&&ops.every((x,i)=>h(p+2*i)===x);
    const pool=p=>((p+4)&~3)+4*(h(p)&255);
    for(const x of proofs){
        const p=x.first+20,src=x.rows[0].source+256,off=src-ROM,veneer=call(p+12);
        if(!eq(p,0xab12,0x1c61,0x2220,0x0018,0x31ff,0x9300)||!fit(veneer,12)||(veneer&3)||
            w(veneer)!==0xe7fd4778||w(veneer+4)!==0xe51ff004||!entries.has(w(veneer+8)-56)||
            !eq(p+16,0x2f00,0xd100)||!fit(p+20,2)||(h(p+20)&0xf800)!==0xe000||
            !fit(off,32)||[[x.first-4,44],[veneer,12],[pool(x.first-4),4],...banks.map(b=>[b.source-ROM,b.bytes])]
                .some(([a,n])=>off<a+n&&a<off+32))continue;
        const bytes=Array.from({length:32},(_,i)=>rom.readUInt8(off+i)),ink=new Set(bytes.flatMap(x=>[x>>>4,x&15]));
        if(ink.size<3||!ink.has(0))continue;
        out.push({entry:w(veneer+8)-56,first:p,rows:[{link:(ROM+p+16)|1,source:src,dst:72,n:32,bytes,stack:true}]});
    }
    return out;
}

function sceneBoardTiles(rom,fit,literal,call,entries,banks){
    const find=require("./halfword-candidates"),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),out=[];
    const eq=(p,...ops)=>fit(p,ops.length*2)&&ops.every((x,i)=>x===null||h(p+i*2)===x);
    const pool=p=>((p+4)&~3)+4*(h(p)&255),overlap=(a,n,b,m)=>a<b+m&&b<a+n;
    const descriptors=[[0,10,512],[14,24,384],[28,34,128],[38,46,256],[50,58,256],[62,68,128],[72,80,384],[84,90,128]];
    for(const p of find(rom,0xffff,0x2280,0x104,rom.length-130)){
        if(!eq(p-0x44,0xb5f0,0x46de,0x4657,0x464e,0x4645,0xb5e0)||
            !eq(p-6,0xcd0f)||!fit(call(p-4),2)||!eq(p,0x2280,null,null,0x0029,0x0092)||
            !eq(p+14,0x22c0,0x0029,null,0x3580,0x0052)||
            !eq(p+28,0x2280,0x0029,null)||!eq(p+38,0x2280,0x0029,null,0x0052)||
            !eq(p+50,0x2280,0x0029,null,0x0052)||!eq(p+62,0x2280,0x0029,null)||
            !eq(p+72,0x22c0,0x0029,null,0x0052)||!eq(p+84,0x2280)||
            !eq(p+94,null,0x46a1,0x001c,null,null,0x0035,0x3d80,0x0028,0x2220,0x0021,0x3520)||
            !eq(p+120,0x42ae,0xd1f7,0x3680,0x42be,0xd1f2))continue;
        const hook=call(p+10);
        if(!fit(hook,12)||(hook&3)||w(hook)!==0xe7fd4778||w(hook+4)!==0xe51ff004||
            !entries.has(w(hook+8)-56)||descriptors.some(([,at])=>call(p+at)!==hook)||call(p+116)!==hook)continue;
        const source=literal(p+2,5),short=literal(p+86,1),border=literal(p+94,3),stop=literal(p+102,7),firstLimit=literal(p+100,6);
        if(source===null||short===null||border!==source-32||firstLimit===null||stop===null||
            (firstLimit&127)||(stop&127)||firstLimit<0x06010080||stop<=firstLimit||stop>0x06018000||
            stop-firstLimit>1280||overlap(source,512,short,128)||overlap(border,32,short,128))continue;
        const pi=[2,4,18,32,42,54,66,76,86,88,94,100,102],protect=[[p-0x44,0xc6],[hook,12],...pi.map(j=>[pool(p+j),4]),...banks.map(b=>[b.source-ROM,b.bytes])];
        const paint=(start,n)=>{
            const a=start-ROM;
            if((a&3)||!fit(a,n)||protect.some(([q,k])=>overlap(a,n,q,k)))return null;
            const bytes=Array.from({length:n},(_,j)=>rom.readUInt8(a+j)),colors=new Set(bytes.flatMap(x=>[x&15,x>>>4]));
            return colors.size>=3&&colors.has(0)?bytes:null;
        };
        const rows=[];
        for(let j=0;j<descriptors.length;j++){
            const [start,at,n]=descriptors[j],dst=literal(p+start+4,0),
                from=j<=1?source:j<7?source+128:short,bytes=paint(from,n);
            if(dst===null||(dst&31)||dst<0x06010000||dst+n>0x06018000||!bytes||
                (j>0&&j<7&&rows.at(-1).dst+rows.at(-1).n!==dst)||
                overlap(dst,n,firstLimit-128,stop-firstLimit))break;
            rows.push({link:(ROM+p+at+4)|1,source:from,dst,n,bytes});
        }
        if(rows.length!==descriptors.length||rows.slice(0,7).some(r=>overlap(r.dst,r.n,rows[7].dst,rows[7].n)))continue;
        const tile=paint(border,32);
        if(!tile)continue;
        rows.push({link:(ROM+p+120)|1,source:border,dst:firstLimit-128,n:32,bytes:tile,repeat:(stop-firstLimit)/32});
        const entry=w(hook+8)-56;
        out.push({entry,first:p,rows});
        const q=p+0x82;
        if(!eq(q,0x464c,0x2501,0x2703,null,0x003b,0x10a8,0x303c,0x402b,0x0080,0x18c0,null,0x469c,0x0140,
            0x2220,0x0031,0x4460,0x3501)||!eq(q+38,0x2d0b,0xd1ee,0x0031,0x2220,null,0x3120)||
            !eq(q+54,0x0031,0x2220,null,0x3140)||!eq(q+66,0x4643,0x68da,0x23e8,0x58d0)||!fit(call(q+74),2)||
            !eq(q+84,0x0028,0x2220,0xce02,0x3520)||!eq(q+96,0x42bd,0xd1f7,0x2280,null,0x0052)||
            [34,50,62,92,108].some(k=>call(q+k)!==hook))continue;
        const frame=literal(q+6,6),obj=literal(q+20,3),left=literal(q+46,0),right=literal(q+58,0),
            d0=literal(q+78,5),d1=literal(q+82,7),pointers=literal(q+80,6),texture=literal(q+102,1),dest=literal(q+106,0);
        const t=(pointers??0)-ROM,tc=(d1!==null&&d0!==null)?(d1-d0)/32:0,
            destFits=(d,n)=>d!==null&&!(d&31)&&d>=0x06010000&&d+n<=0x06018000;
        if(obj===null||(obj&0x3ff)||!destFits(obj,0x2000)||!destFits(left,384)||!destFits(d0,32*tc)||!destFits(dest,256)||
            left!==obj+32*240||right!==left+352||!Number.isInteger(tc)||tc<2||tc>16||(t&3)||!fit(t,4*tc)||
            [frame,texture].some(x=>x===null))continue;
        protect.push([q,112],...[6,20,46,58,78,80,82,102,106].map(j=>[pool(q+j),4]));
        if(protect.some(([a,n])=>overlap(t,4*tc,a,n)))continue;
        protect.push([t,4*tc]);
        const ptrs=Array.from({length:tc},(_,k)=>w(t+4*k));
        if(ptrs.some((src,k)=>src!==ptrs[0]+32*k))continue;
        const more=[
            {at:34,source:frame,dst:left+32,n:32,repeat:10},
            {at:50,source:frame+32,dst:left,n:32},
            {at:62,source:frame+64,dst:right,n:32},
            ...ptrs.map((source,k)=>({at:92,source,dst:d0+32*k,n:32})),
            {at:108,source:texture,dst:dest,n:256},
        ];
        const packed=paint(ptrs[0],32*tc);
        if(!packed||[[left,384],[d0,32*tc],[dest,256]].some(([a,n],i,all)=>all.slice(i+1).some(([b,m])=>overlap(a,n,b,m))))continue;
        for(const r of more){
            r.link=(ROM+q+r.at+4)|1;
            r.bytes=r.at===92?packed.slice(r.source-ptrs[0],r.source-ptrs[0]+32):paint(r.source,r.n);
        }
        if(more.some(r=>!r.bytes))continue;
        const optional=q+0xc6;
        if(eq(optional,0x234a,0x33ff,0x5ce3,0x2b00,0xd100)&&fit(optional+10,2)&&(h(optional+10)&0xf800)===0xe000&&
            eq(optional+16,0x682a,0x58d3,0x2780)&&eq(optional+24,0x00bf,0x6793)&&
            eq(optional+32,0x4690,0x003a)&&call(optional+36)===hook&&
            eq(optional+42,0xabff,0x33b8,0x6019)){
            const detail=literal(optional+28,1),finalDest=literal(optional+30,0),state=literal(optional+22,2),fixed=literal(optional+40,1),
                sourceRam=literal(optional+12,5),wordOffset=literal(optional+14,3);
            if(detail!==null&&destFits(finalDest,512)&&state!==null&&state>=0x03000000&&state<=0x03007ffc&&!(state&3)&&
                fixed!==null&&fixed>=0x03000000&&fixed<=0x03007ffc&&!(fixed&3)&&sourceRam===0x03000000&&
                wordOffset!==null&&wordOffset>=4&&wordOffset<=0x1ffc&&!(wordOffset&3)&&
                rows.concat(more).every(r=>!overlap(r.dst,r.n*(r.repeat??1),finalDest,512))){
                protect.push([optional,48],...[12,14,22,28,30,40].map(j=>[pool(optional+j),4]));
                const bytes=paint(detail,512);
                if(bytes)more.push({link:(ROM+optional+40)|1,source:detail,dst:finalDest,n:512,bytes});
            }
        }
        out.push({entry,first:q,rows:more,table:{entry,site:ROM+q+88,table:pointers,source:ptrs[0],destination:d0,tiles:tc,end:d1}});
        if(out.length>8)return [];
    }
    return out;
}
function indexedHalfwordGrids(rom,fit,literal,call,entries){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),plans=[];
    const at=rom.matchHalfwords?rom.matchHalfwords(0xffff,0x2220,0xc0,rom.length-1):
        (function*(){for(let p=0xc0;p+2<=rom.length;p+=2)if(h(p)===0x2220)yield p;})();
    for(const marker of at){
        const p=marker+2;
        if(!fit(p-102,136)||h(p-6)!==0x9901||h(p-4)!==0x4640||
           h(p-100)!==0x0164||h(p-52)!==0x1965||h(p-48)!==0x9501)continue;
        const v=call(p);
        if(!fit(v,12)||(v&3)||w(v)!==0xe7fd4778||w(v+4)!==0xe51ff004||!entries.has(w(v+8)-56))continue;
        // Four related catalog bases are each indexed by the same scaled R4.
        const siblings=[-102,-94,-88,-82].map((off,i)=>{
            const at=p+off,add=at+(i===0?4:2);
            return h(add)===0x18e3&&h(add+2)===0x9302+i?literal(at,3):null;
        });
        const source=literal(p-58,5);
        if(source===null||siblings.some(x=>x===null))continue;
        const sorted=siblings.concat(source).sort((a,b)=>a-b),stride=sorted[1]-sorted[0],count=stride/32;
        if(count<4||count>64||!Number.isInteger(count)||sorted.some((x,i)=>x!==sorted[0]+i*stride))continue;
        // The caller reloads its stack slot, allocates/forwards 32 bytes,
        // then walks halfwords from the copied buffer, not pixels in VRAM.
        if([0x2500,0x4483,0x465f,0x46ab,0x465b,0x003c,0x005d,0x4445,0x3c80,0x882b,0x2b00]
            .some((x,i)=>h(p+12+i*2)!==x))continue;
        function validGrid(base){
            const from=base-ROM;
            if((base&3)||!fit(from,stride)||!(from+stride<=p-102||from>=p+34))return false;
            for(let j=0;j<count;j++){
                let bits=0,occupied=0;
                for(let i=0;i<16;i++){
                    const x=h(from+j*32+i*2);
                    if(!x)continue;
                    if(x>0x01ff||(x&15)!==1)return false;
                    bits|=1<<i;occupied++;
                }
                if(occupied!==4)return false;
                let reached=bits&-bits;
                for(let i=0;i<3;i++)reached|=bits&((reached&0xeeee)>>>1|(reached&0x7777)<<1|reached>>>4|reached<<4);
                if(reached!==bits)return false;
            }
            return true;
        }
        if(!sorted.every(validGrid))continue;
        const add=(base,slot)=>{
            if(plans.length>=8)return;
            plans.push({source:base,count,slot,callSite:p,entry:w(v+8)-56,link:(ROM+p+4)|1,
                bytes:Array.from({length:stride},(_,i)=>rom.readUInt8(base-ROM+i))});
        };
        add(source,1);
        // Other grid sources share the copy only if the closed stack switch
        // actually leads to a slot-read trampoline and rejoins R0/R2 setup.
        const sw=require("./local-thumb-dispatch").inspect(rom,p-18);
        if(sw&&sw.targets.length===5&&sw.targets.includes(ROM+p-6)){
            const branches=new Map();
            for(const addr of sw.targets){
                const q=addr-ROM;
                if(q===p-6||!fit(q,4))continue;
                const load=h(q),jump=h(q+2),slot=(load&255);
                if((load&0xff00)!==0x9900||slot<2||slot>5||(jump&0xf800)!==0xe000||
                   q+6+((jump<<21)>>20)!==p-4)continue;
                branches.set(slot,siblings[slot-2]);
            }
            if(branches.size===4)for(const [slot,base] of branches)add(base,slot);
        }
        if(plans.length>=8)break;
    }
    return plans;
}
// The rotation is a two-bit selector and the shape is a remainder
// against a compiler-visible divisor. The same fixed width seed is
// allocated and loaded as a 4×4 table of tagged occupied cells.
function orientedCellCatalogs(rom,fit,literal,call,entries){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),plans=[];
    const find=require("./halfword-candidates");
    const eq=(p,...ops)=>fit(p,2*ops.length)&&ops.every((op,i)=>h(p+2*i)===op);
    const armBranch=p=>p+8+((w(p)<<8)>>6);
    for(const p of find(rom,0xffff,0x2220,0xc0,rom.length-8)){
        const b=p+4;
        if(!fit(b-44,54)||!eq(b-18,0x2303,0x00a1,0x403b,0x18c9)||!eq(b-8,0x0149,0x18c9,0x2220,0x0006)||
            !eq(b-34,0x000c,0x9100)||!eq(b-26,0x0007,0x2020)||!eq(b+4,0x9b02,0x2b00,0xd000)||
            !fit(call(b-44),2)||call(b-44)!==call(b-30))continue;
        const v=call(b),mod=call(b-38),alloc=call(b-22),op=h(b-40),count=op&255;
        if(op>>>8!==0x21||count<2||count>16||!fit(v,12)||(v&3)||
            w(v)!==0xe7fd4778||w(v+4)!==0xe51ff004||!entries.has(w(v+8)-56)||
            !fit(mod,8)||(mod&3)||w(mod)!==0xe7fd4778||w(mod+4)>>>24!==0xea||
            !eq(alloc,0xb510)||!fit(call(alloc+2),2)||!eq(alloc+6,0xbc10,0xbc02,0x4708))continue;
        const remainder=armBranch(mod+4);
        if(!fit(remainder,32)||[0xe3510000,null,0xe92d4003,null,0xe8bd4006,0xe0030092,0xe0411003,0xe12fff1e]
            .some((x,i)=>x!==null&&w(remainder+4*i)!==x)||w(remainder+4)>>>24!==0x0a||
            w(remainder+12)>>>24!==0xeb)continue;
        const division=armBranch(remainder+12);
        if(!fit(division,24)||[0xe2512001,0x012fff1e,null,0xe1500001,null,0xe1110002]
            .some((x,i)=>x!==null&&w(division+4*i)!==x))continue;
        const base=literal(b-10,3),start=base-ROM,size=count*4*32,records=[];
        const pool=((b-6)&~3)+4*(h(b-10)&255);
        if(base===null||(base&3)||!fit(start,size)||start<b+10&&b-44<start+size||
            start<pool+4&&pool<start+size)continue;
        for(let i=0;i<count*4;i++){
            let bits=0;const cells=[];
            for(let j=0;j<16;j++){
                const tag=h(start+32*i+2*j);
                if(tag!==0){
                    if(tag>0x01ff||(tag&15)!==1){cells.length=0;break;}
                    bits|=1<<j;cells.push((tag<<4)|j);
                }
            }
            if(cells.length!==4)break;
            let linked=bits&-bits;
            for(let j=0;j<3;j++)linked|=bits&((linked&0xeeee)>>>1|(linked&0x7777)<<1|linked>>>4|linked<<4);
            if(linked!==bits)break;
            records.push(cells);
        }
        if(records.length!==count*4)continue;
        plans.push({entry:w(v+8)-56,callSite:b,link:(ROM+b+4)|1,source:base,count,records});
        if(plans.length>8)return [];
    }
    return plans;
}
// A closed local switch consumes a connected-grid record, then each
// connected skin uses the same permutation from edge code to tile index.
function boundedPermutation(h,fit,off,limit){
    const indices=[],seen=new Set();
    let max=-1;
    for(let i=0;i<limit&&fit(off+2*i,2);i++){
        const x=h(off+2*i);
        if(x>=limit||seen.has(x))break;
        indices.push(x);seen.add(x);max=Math.max(max,x);
    }
    return max+1===indices.length?indices:[];
}
// Exact row walker: a published RAM row carries cell tags; its high
// bits select graphics IDs through a closed permutation. Only the
// single proven lookup uses the typed permutation, never the raw bus.
function taggedTileRows(rom,fit,literal){
    const h=p=>rom.readUInt16LE(p),out=[];
    const find=require("./halfword-candidates");
    for(const p of find(rom,0xffff,0x5a1b,0xe8,rom.length-82)){
        const a=[0x4699,null,0x00bf,0x4467,0x251e,0x469a,0x46a4,null,0x9700,0x002a,
            0x9900,0x3a1e,0xe00d,0x4648,0x091b,0x005b,0x5a1b,0x3380,0x19db,0x041b,
            0x0c1b,0x0050,0x3201,0x5383,0x3102,0x42aa,0xd016,0x880b,0x2b00,0xd0f6,
            0x4644,0x1e58,0x4020,0x4664,0x6aa4,0x0307,0x2c0a,0xdce6,0x3c07,0x2c01,
            0xd91b,0x3701,0x043b,0x0050,0x0c1b,0x3201,0x5383,0x3102,0x42aa,0xd1e8,
            0x9b00,0x3220,0x333c,0x0015,0x9300,0x4552,0xd1cf];
        const limit=literal(p-30,3);
        if(a.some((x,i)=>x!==null&&h(p-32+2*i)!==x)||
            limit===null||limit<62||limit>4096||((limit-30)&31)!==0||literal(p-18,6)===null)continue;
        const map=literal(p-34,3),off=map-ROM;
        if(map===null||(off&1)||!fit(off,18))continue;
        const indices=boundedPermutation(h,fit,off,32),size=2*indices.length;
        const pool=((p-30)&~3)+4*(h(p-34)&255);
        if(indices.length<8||indices.length>=32||!fit(off+size,2)||
            off<p+82&&p-34<off+size||off<pool+4&&pool<off+size)continue;
        out.push({lookupOnly:true,map,limit,indices,site:ROM+p});
        if(out.length>16)return [];
    }
    return out;
}
// Four artwork routes under a bounded switch share a tag permutation.
function switchedTileRows(rom,fit,literal,call,fastEntries,banks){
    const find=require("./halfword-candidates"),recognize=require("./local-thumb-dispatch").inspect,
        h=p=>rom.readUInt16LE(p),out=[];
    const eq=(p,...ops)=>fit(p,2*ops.length)&&ops.every((op,i)=>h(p+2*i)===op);
    const br=p=>fit(p,2)&&(h(p)&0xf800)===0xe000?p+4+((h(p)<<21)>>20):-1;
    for(const p of find(rom,0xffff,0x468f,0xd4,rom.length-0x39)){
        const sw=recognize(rom,p-2),test=p-24;
        if(sw?.highBaseReg===undefined||!eq(test,0x882b,0x2b00,0xd017,0x683a,0x6a92,0x3a07)||
            !eq(p+30,0x3502,0x3620,0x42ac,0xd1e0))continue;
        const arms=[];
        for(const target of new Set(sw.targets)){
            const q=target-ROM,map=literal(q,2);
            if(map===null||!eq(q+2,0x111b,0x005b,0x5a99)||!eq(q+10,0x0149)||
                literal(q+8,3)===null)continue;
            const join=br(q+12);
            if(join===-1&&!eq(q+12,0x18c9,0x2208,0x0030))continue;
            if(join!==-1&&!eq(join,0x18c9,0x2208,0x0030))continue;
            arms.push({q,map,asset:literal(q+8,3),join:join===-1?q+12:join});
        }
        if(arms.length<3||!arms.every(x=>x.map===arms[0].map&&x.join===arms[0].join)||
            literal(arms[0].join+6,3)===null||!fit(call(arms[0].join+8),2)||br(arms[0].join+12)!==p+30)continue;
        const {map}=arms[0],off=map-ROM,indices=boundedPermutation(h,fit,off,32),size=2*indices.length;
        if((off&1)||!fit(off,size)||indices.length<8||off<sw.table-ROM+sw.values.length*4&&off+size>sw.table-ROM)continue;
        const join=arms[0].join,hook=call(join+8),fastEntry=literal(join+6,3),span=indices.length*32;
        const sorted=arms.map(x=>x.asset-ROM).sort((a,b)=>a-b),blocked=[[off,size],[sw.table-ROM,4*sw.values.length],
            [test,Math.max(join,...arms.map(a=>a.q))+16-test],[hook,2],
            ...arms.flatMap(a=>[a.q,a.q+8]).concat(join+6).map(q=>[((q+4)&~3)+4*(h(q)&255),4]),
            ...banks.map(b=>[b.source-ROM,b.bytes])];
        const validFast=eq(hook,0x4718)&&fastEntries.has(fastEntry)&&sorted.every((from,i)=>
            !(from&3)&&fit(from,span)&&(!i||from>=sorted[i-1]+span)&&
            !blocked.some(([q,n])=>from<q+n&&q<from+span));
        for(const {q,asset} of arms){
            const row={switched:true,map,indices,site:ROM+q+6};
            if(validFast)Object.assign(row,{asset,fastEntry,link:(ROM+join+12)|1,
                bytes:Array.from({length:span},(_,i)=>rom.readUInt8(asset-ROM+i))});
            out.push(row);
        }
        if(out.length>32)return [];
    }
    return out;
}

// The second row walker uses LDRH #52 after adding the tag to a
// biased map base, once from the literal and once from its own stack.
function biasedTileRows(rom,fit,literal,call,fastEntries,banks){
    const h=p=>rom.readUInt16LE(p),find=require("./halfword-candidates"),out=[];
    const eq=(p,...ops)=>fit(p,2*ops.length)&&ops.every((v,i)=>h(p+2*i)===v);
    const br=p=>fit(p,2)&&(h(p)&0xf800)===0xe000?p+4+((h(p)<<21)>>20):-1;
    for(const p of find(rom,0xffff,0x882b,0xdc,rom.length-32)){
        if(!eq(p,0x882b,0x2b00,0xd00c,0x68fa,0x6b12,0x2a05,0xd100)||
           !eq(p+16,0x2a06,0xd100)||!eq(p+22,0x2208,0x0030,0x9901)||
           !eq(p+32,0x3620,0x3502,0x42b4,0xd1eb))continue;
        const literalArm=br(p+14),stackArm=br(p+20);
        if(!eq(literalArm+2,0x111b,0x005b,0x18d2,0x8e91)||
           !eq(literalArm+12,0x0149)||!eq(stackArm,0x9a02,0x4694,0x111b,0x005b,0x4463,0x8e99)||
           !eq(stackArm+14,0x0149,0x18c9,0x2208,0x0030)||br(literalArm+14)!==stackArm+16||
           br(stackArm+28)!==p+32)continue;
        const pub=p-26,biased=literal(literalArm,2);
        if(!eq(pub+4,0x9302,0x464b,0x46d9,0x46a3)||literal(pub,3)!==biased||biased===null)continue;
        const map=biased+52,off=map-ROM,indices=boundedPermutation(h,fit,off,32),span=indices.length*32,
            fastEntry=literal(stackArm+22,3),hook=call(stackArm+24);
        if((off&1)||!fit(off,indices.length*2)||indices.length<8||!eq(hook,0x4718)||!fastEntries.has(fastEntry))continue;
        const assets=[literal(stackArm+12,3),literal(literalArm+10,3)];
        if(assets.includes(null))continue;
        const sorted=assets.map(a=>a-ROM).sort((a,b)=>a-b),blocked=[[off,indices.length*2],
            [pub,Math.max(stackArm,literalArm)+32-pub],[hook,2],
            ...[pub,literalArm,stackArm+12,literalArm+10,stackArm+22].map(q=>[((q+4)&~3)+4*(h(q)&255),4]),
            ...banks.map(b=>[b.source-ROM,b.bytes])];
        if(sorted.some((a,i)=>(a&3)||!fit(a,span)||i&&a<sorted[0]+span||blocked.some(([q,n])=>a<q+n&&q<a+span)))continue;
        for(const [i,q,reg] of [[0,stackArm+10,3],[1,literalArm+8,2]]){
            const asset=assets[i];
            out.push({switched:true,biasedReg:reg,map,indices,site:ROM+q,asset,fastEntry,link:(ROM+stackArm+28)|1,
                bytes:Array.from({length:span},(_,i)=>rom.readUInt8(asset-ROM+i))});
        }
        if(out.length>16)return [];
    }
    return out;
}

// Exact tile-atlas fan-in: one temporary allocation, closed source arms,
// seven piece IDs and the same four-rotation walker. Tile bytes are never
// available to a generic cart load or a different image destination.
function pieceTileAtlases(rom,fit,literal,call,entries,banks){
    const find=require("./halfword-candidates"),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),out=[];
    const eq=(p,...ops)=>fit(p,2*ops.length)&&ops.every((x,i)=>h(p+2*i)===x);
    const pool=p=>((p+4)&~3)+4*(h(p)&255);
    const branch=p=>fit(p,2)&&(h(p)&0xf800)===0xe000?p+4+((h(p)<<21)>>20):-1;
    const tileCount=7*4,span=tileCount*32;
    for(const p of find(rom,0xffff,0x469a,0xdc,rom.length-280)){
        const entry=p-70,upload=p+50,tail=p+46;
        if(!eq(entry,0xb5f8,0x46de,0x4657,0x4645,0x464e,0xb5e0,0x0005,0x4681,0x2201)||
            !eq(p-2,0x2700,0x469a,0x464b,0x68db,0x469b,0x2020)||!fit(call(p+10),2)||
            !eq(p+14,0x465b,0x0099,0x4643,0x19c9,0x0006,0x0149,0x2b03,0xd100)||
            !eq(p+32,0xdc64,0x2b01,0xd067,0x2b02,0xd15e)||
            !eq(tail-2,0x18c9,0x2220,0x0030)||!eq(upload+4,0x0031,0x2300,0x01ba,0x444a,0x8808)||
            !eq(upload+0x92,0x2b04,0xd1ba,0x0030,0x3701)||!fit(call(upload+0x9a),2)||
            !eq(upload+0x9e,0x3404,0x3510,0x2f04,0xd194))continue;
        const first=literal(p-4,3),normal=literal(p+42,3),arms=[upload+0xbe,upload+0xc4,upload+0xca];
        if(first===null||normal===null||!eq(upload+0xb6,0x4451)||branch(upload+0xb8)!==tail||
            !eq(upload+0xba,0x2b04,0xd1fb)||arms.some(a=>!eq(a+2,0x18c9)||branch(a+4)!==tail))continue;
        const hook=call(upload),bases=[first,normal,...arms.map(a=>literal(a,3))];
        if(!fit(hook,12)||(hook&3)||w(hook)!==0xe7fd4778||w(hook+4)!==0xe51ff004||!entries.has(w(hook+8)-56)||
            bases.some(v=>v===null||(v&3)))continue;
        const order=bases.slice().sort((a,b)=>a-b);
        if(order.some((a,i)=>i>0&&a!==order[0]+span*i)||order.at(-1)!==first)continue;
        const deny=[[entry,upload+0xd0-entry],[hook,12],...[p-4,p+42,...arms].map(a=>[pool(a),4]),
            ...banks.map(b=>[b.source-ROM,b.bytes])];
        const tileAtlas=[];
        for(const a of bases){
            const off=a-ROM;
            if(!fit(off,span)||deny.some(([q,n])=>off<q+n&&q<off+span))break;
            const bytes=Array.from({length:span},(_,i)=>rom.readUInt8(off+i)),
                tiles=new Set(Array.from({length:tileCount},(_,i)=>bytes.slice(32*i,32*i+32).join(",")));
            if(tiles.size<7)break;
            tileAtlas.push(bytes);
        }
        if(tileAtlas.length!==bases.length)continue;
        const single=[],held=[];
        // A second, non-looping renderer selects the same five atlas
        // bases, then copies one indexed tile into its saved allocation.
        for(const q of find(rom,0xffff,0x00ad,0xdc,rom.length-46)){
            if(!eq(q-10,0xb083,0x2020,0x589e)||!fit(call(q-4),2)||
                !eq(q,0x00ad,0x19ed,0x9000,0x016d,0x2e03,0xd100)||
                !eq(q+14,0xdd00)||!eq(q+18,0x2e01,0xd100)||!eq(q+24,0x2e02,0xd100)||
                !eq(q+32,0x1869,0x9e00,0x2220,0x0030)||call(q+40)!==hook)continue;
            const join=q+34,high=branch(q+16),alts=[branch(q+12),branch(q+22),branch(q+28)];
            if(!eq(high,0x2e04,0xd000)||branch(high+4)!==q+30)continue;
            alts.push(high+6);
            if(alts.some(a=>!fit(a,6)||!eq(a+2,0x1869)||branch(a+4)!==join))continue;
            const selected=[literal(q+30,1),...alts.map(a=>literal(a,1))];
            if(new Set(selected).size!==bases.length||selected.some(b=>!bases.includes(b)))continue;
            single.push((ROM+q+44)|1);
            if(single.length>8)break;
        }
        for(const q of find(rom,0xffff,0x00ad,0xdc,rom.length-44)){
            if(!eq(q-8,0x2020,0x589e)||!fit(call(q-4),2)||
                !eq(q,0x00ad,0x4455,0x4680,0x016d,0x2e03,0xd100)||
                !eq(q+14,0xdd00)||!eq(q+18,0x2e01,0xd100)||!eq(q+24,0x2e02,0xd000)||
                !eq(q+32,0x1869,0x2220,0x4640)||call(q+38)!==hook)continue;
            const join=q+34,outer=branch(q+16),two=branch(q+28),
                alts=[branch(q+12),branch(q+22),two];
            if(!eq(outer,0x2e04)||(h(outer+2)&0xff00)!==0xd100||
                outer+6+((h(outer+2)<<24)>>23)!==two)continue;
            alts.push(outer+4);
            if(alts.some(a=>!fit(a,6)||!eq(a+2,0x1869)||branch(a+4)!==join))continue;
            const selected=[literal(q+30,1),...alts.map(a=>literal(a,1))];
            if(new Set(selected).size!==bases.length||selected.some(b=>!bases.includes(b)))continue;
            held.push((ROM+q+42)|1);
            if(held.length>8)break;
        }
        out.push({entry:w(hook+8)-56,link:(ROM+upload+4)|1,bases,tileAtlas,single:single.length<=8?single:[],held:held.length<=8?held:[]});
        if(out.length>8)return [];
    }
    return out;
}

function connectedTileAtlases(rom,gridPlans,fit,literal,call){
    const h=p=>rom.readUInt16LE(p),out=[],pointers=[];
    for(const grid of gridPlans){
        if(grid.slot!==1)continue;
        const owner=grid.callSite;
        if(h(owner-50)!==0x9307)continue;
        const stackMap=literal(owner-54,3);
        if(stackMap===null)continue;
        for(let p=owner+34;p<=owner+80&&fit(p,4);p+=2){
            if(h(p)!==0x5841||h(p-10)!==0x3a07)continue;
            const sw=require("./local-thumb-dispatch").inspect(rom,p);
            if(!sw||sw.targets.length!==8)continue;
            const targets=[...new Set(sw.targets)],arms=[];
            for(const absolute of targets){
                const a=absolute-ROM;
                if(!fit(a,24)||![0x091b,0x005b,0x5a99].every((x,i)=>h(a+2+i*2)===x))continue;
                const map=h(a)===0x9a07?stackMap:literal(a,2),asset=literal(a+8,3);
                if(map!==stackMap||asset===null||(asset&3)||
                   ![0x0149,0x2220,0x0020,0x18c9].every((x,i)=>h(a+10+i*2)===x)||
                   call(a+18)!==call(owner)||(h(a+22)&0xf800)!==0xe000)continue;
                const tail=a+26+((h(a+22)<<21)>>20);
                if(!fit(tail,8)||h(tail)!==0x3420||h(tail+2)!==0x3502)continue;
                arms.push({site:absolute+6,link:(absolute+22)|1,asset,tail});
            }
            if(arms.length<3||new Set(arms.map(x=>x.asset)).size!==arms.length||
               !arms.every(x=>x.tail===arms[0].tail))continue;
            // The next repeated/out-of-range ID terminates the permutation.
            const indices=boundedPermutation(h,fit,stackMap-ROM,64);
            if(indices.length<8)continue;
            const bytes=indices.length*32;
            const sorted=arms.map(a=>a.asset).sort((a,b)=>a-b);
            if(sorted.some((a,i)=>!fit(a-ROM,bytes)||(i>0&&a<sorted[i-1]+bytes)||
                (a<stackMap+indices.length*2&&a+bytes>stackMap)||
                (a<ROM+p+0x400&&a+bytes>ROM+owner-102)))continue;
            for(const arm of arms)out.push({...arm,map:stackMap,indices,entry:grid.entry,
                bytes:Array.from({length:bytes},(_,i)=>rom.readUInt8(arm.asset-ROM+i))});
            // Two selector arms share a second layout: an 8-wide pointer
            // row for each mode, and only the first seven columns can be
            // selected by the owner loop. Each pointer selects one 4bpp tile.
            if(h(owner-56)===0x9306){
                const pointerTable=literal(owner-60,3);
                for(const absolute of targets){
                    const a=absolute-ROM,ref=(pointerTable??0)-ROM;
                    if(!fit(a,20)||!fit(ref,64)||(ref&3)||
                        ![0x00d2,0x9b06,0x444a,0x0092,0x58d1,0x0020,0x2220].every((x,i)=>h(a+2*i)===x)||
                        call(a+14)!==call(owner)||a+18!==arms[0].tail)continue;
                    // R9 counts pieces; the same owner advances and tests it
                    // against seven before the loop is revisited.
                    const bump=a+18+66;
                    if(!fit(bump-6,12)||h(bump-6)!==0x44e1||h(bump)!==0x464b||h(bump+2)!==0x2b07||
                        (h(bump+4)&0xff00)!==0xd100)continue;
                    const ptrs=Array.from({length:16},(_,i)=>rom.readUInt32LE(ref+4*i));
                    const start=Math.min(...ptrs),size=16*32;
                    if(!fit(start-ROM,size)||(start&3)||new Set(ptrs).size!==16||
                       ptrs.some(x=>x<start||x>=start+size||((x-start)&31)!==0)||
                       (start<pointerTable+64&&start+size>pointerTable)||
                       (start<ROM+p+0x400&&start+size>ROM+owner-102))continue;
                    pointers.push({site:absolute+8,link:(absolute+18)|1,base:pointerTable,start,ptrs,entry:grid.entry,
                        bytes:Array.from({length:size},(_,i)=>rom.readUInt8(start-ROM+i))});
                    break;
                }
            }
            break;
        }
    }
    return {edges:out,pointers};
}
// The settings dispatcher has three literal tiles and one explicitly
// clearing arm. Prove the complete branch shape and both relocated callees.
function settingsTileChoices(rom,fit,literal,call,entries,fills){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),out=[];
    const found=rom.matchHalfwords?rom.matchHalfwords(0xffff,0x23d4,0xc0,rom.length-1):
        (function*(){for(let p=0xc0;p+2<=rom.length;p+=2)if(h(p)===0x23d4)yield p;})();
    for(const marker of found){
        const p=marker-4;
        if(!fit(p,96)||![0x681a,0x23d4,0x58d3,0xb510,0x2b01,0xd017,0x2b03,0xd00f,0x2b00,0xd007]
            .every((x,i)=>h(p+2+i*2)===x)||
           ![0xbc10,0xbc01,0x4700].every((x,i)=>h(p+32+i*2)===x))continue;
        const setting=literal(p,3),target=literal(p+26,0),v=call(p+28),clear=call(p+56);
        if(setting===null||!(setting>=0x02000000&&setting<=0x0203fffc||setting>=0x03000000&&setting<=0x03007ffc)||
           (setting&3)||target===null||target<0x06000000||target>0x06017fe0||(target&31)||
           !fit(v,12)||!fit(clear,12)||w(v)!==0xe7fd4778||w(v+4)!==0xe51ff004||
           w(clear)!==0xe7fd4778||w(clear+4)!==0xe51ff004||!fills.has(w(clear+8))||
           !entries.has(w(v+8)-56)||h(p+50)!==0x2200||h(p+52)!==0x2120||literal(p+54,0)!==target||
           h(p+48)!==0xe7f6||h(p+60)!==0xe7f0||h(p+72)!==0xe7ea)continue;
        const rows=[];
        for(const at of [22,38,62]){
            if(h(p+at)!==0x2220||literal(p+at+4,0)!==target||call(p+at+6)!==v)break;
            const source=literal(p+at+2,1),a=(source??0)-ROM;
            if(!fit(a,32)||(a&3)||a<p+96&&a+32>p)break;
            const bytes=Array.from({length:32},(_,i)=>rom.readUInt8(a+i));
            rows.push({link:(ROM+p+at+10)|1,source,dst:target,n:32,bytes});
        }
        if(rows.length===3&&new Set(rows.map(x=>x.source)).size===3&&rows.filter(x=>new Set(x.bytes).size>=2).length>=2)out.push({entry:w(v+8)-56,rows,first:p});
    }
    return out;
}
function selectedTilePages(rom,fit,literal,call,entries,banks){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),result=[];
    const branch=p=>(h(p)&0xf800)===0xe000?p+4+((h(p)<<21)>>20):-1;
    const pool=p=>((p+4)&~3)+4*(h(p)&255);
    const found=rom.matchHalfwords?rom.matchHalfwords(0xffff,0xd900,0xc2,rom.length-1):
        (function*(){for(let p=0xc2;p+2<=rom.length;p+=2)if(h(p)===0xd900)yield p;})();
    for(const yes of found){
        const p=yes-2;
        if(!fit(p,14)||(h(p)&0xf800)!==0x2800)continue;
        const fallback=branch(p+4);
        if(!fit(fallback,2)||fallback>=p&&fallback<p+14)continue;
        const index=(h(p)>>>8)&7,count=(h(p)&255)+1,tr=(h(p+6)>>>8)&7,t=(literal(p+6,tr)??0)-ROM;
        if(count<3||count>32||index===tr||!fit(t,4*count)||t&3||h(p+8)!==(0x0080|index<<3|index)||
           h(p+10)!==(0x5800|index<<6|tr<<3|index)||h(p+12)!==(0x4687|index<<3))continue;
        const targets=Array.from({length:count},(_,i)=>w(t+4*i)-ROM);
        if(targets.some(q=>!fit(q,2)||(q&1)))continue;
        const byTail=new Map();
        for(const q of targets){
            if(!fit(q,8)||(q&1))continue;
            const temp=h(q)>>>8&7,base=literal(q,temp),seed=literal(q+2,1),mov=h(q+4),tail=branch(q+6);
            if(temp<3||base===null||base&3||
                !(base>=0x02000000&&base<=0x0203fffc||base>=0x03000000&&base<=0x03007efc)||
                seed===null||tail<0||(mov&0xffc0)!==0x4680||((mov>>>3)&7)!==temp||(mov&7)>=5)continue;
            if(!byTail.has(tail))byTail.set(tail,[]);
            byTail.get(tail).push({q,temp,seed,slot:base,carrier:8+(mov&7)});
        }
        for(const [q,producers] of byTail){
            if(producers.length<2||!fit(q,16)||(h(q)>>>8)!==0x22||
                (h(q+4)>>>8)!==0x39||(h(q+8)>>>8)!==0x39||(h(q+10)&0xf83f)!==0x0012)continue;
            const n=(h(q)&255)*(1<<((h(q+10)>>>6)&31)),dst=literal(q+6,0),v=call(q+12);
            if(n<64||n>4096||(n&31)||dst===null||dst<0x06000000||dst+n>0x06010000||dst&31||
                !fit(v,12)||(v&3)||w(v)!==0xe7fd4778||w(v+4)!==0xe51ff004||!entries.has(w(v+8)-56))continue;
            const entry=w(v+8)-56,off=(h(q+4)&255)+(h(q+8)&255),rows=[],seen=new Set();
            const protectedRanges=[[p,14],[pool(p+6),4],[t,4*count],[q,16],[pool(q+6),4],[v,12],
                ...targets.map(at=>[at,2]),...producers.flatMap(({q:at})=>[[at,8],[pool(at),4],[pool(at+2),4]]),
                ...banks.map(k=>[k.source-ROM,k.bytes])];
            for(const pr of producers){
                const source=pr.seed-off,a=source-ROM;
                if(h(q+2)!==(0x6001|pr.temp<<3)||source&3||!fit(a,n)||
                    protectedRanges.some(([s,m])=>a<s+m&&s<a+n))break;
                if(seen.has(source))continue;
                seen.add(source);
                rows.push({link:(ROM+q+16)|1,source,dst,n,bytes:Array.from({length:n},(_,i)=>rom.readUInt8(a+i))});
            }
            if(rows.length>=2&&rows.length===producers.length){
                // Later callers can reuse one tile of the page, but only
                // through the same published RAM cell and live high register.
                const reuse=[];
                for(let at=q+16;at<=q+112&&fit(at,12)&&reuse.length<4;at+=2){
                    const mov=h(at),tmp=mov&7,carrier=(mov>>>3)&15,bdst=literal(at+6,0);
                    if((mov&0xffc0)!==0x4640||tmp<3||carrier<8||carrier>12||
                        h(at+2)!==0x2220||h(at+4)!==(0x6801|tmp<<3)||
                        call(at+8)!==v||bdst===null||bdst<0x06000000||bdst+32>0x06010000||bdst&31)continue;
                    const group=[];
                    for(const pr of producers){
                        const a=pr.seed-ROM;
                        if(pr.carrier!==carrier||(pr.seed&3)||off+32>n||
                            a<at+12&&a+32>at||a<pool(at+6)+4&&a+32>pool(at+6))continue;
                        group.push({link:(ROM+at+12)|1,source:pr.seed,dst:bdst,n:32,
                            live:{carrier,slot:pr.slot},bytes:Array.from({length:32},(_,i)=>rom.readUInt8(a+i))});
                    }
                    if(group.length===producers.length)reuse.push(group);
                }
                result.push({entry,first:p,rows,reuse});
                if(result.length>=8)return result;
            }
        }
    }
    return result;
}
// Each verified ARM copy instruction has its own small metadata class.
// A return-address search narrows the candidate group before checking the
// original R0/R1/R2 and the optional published pointer. No program state is
// changed by a match. Assets that are exact slices reuse the original data.
function emit(dir,dispatches,gridPlans=[],edgePlans=[],pointerPlans=[],pagePlans=[],neighborPlans=[]){
    const out=["package com.gba2apk.game;","final class NativeVramTiles {"];
    dispatches.forEach((pending,index)=>{
        const rows=pending.slice().sort((a,b)=>a.link-b.link||a.source-b.source||a.dst-b.dst),assets=[];
        for(const r of pending.slice().sort((a,b)=>b.n-a.n||a.source-b.source)){
            if(!assets.some(a=>r.source>=a.source&&r.source+r.n<=a.source+a.n))assets.push(r);
        }
        out.push(`static final class Site${index}{`,"private static final int[][] ROWS={");
        for(const r of rows){
            const a=assets.findIndex(a=>r.source>=a.source&&r.source+r.n<=a.source+a.n);
            out.push(`{${hex(r.link)},${hex(r.source)},${hex(r.dst)},${r.n},${r.live?.carrier??-1},${hex(r.live?.slot??0)},${a},${r.source-assets[a].source},${r.repeat??1},${r.fast?1:0},${r.stack?1:0},${hex(r.fastOwner??0)},${r.skinLane??0},${r.skinMax??0}},`);
        }
        out.push("};","private static final String[] ASSETS={");
        for(const a of assets)out.push('"'+a.bytes.map(x=>"\\u01"+x.toString(16).padStart(2,"0")).join("")+'",');
        out.push("};",`static int find(Game g){
    int[] r=g.R;
    int lo=0,hi=ROWS.length;
    while(lo<hi){int mid=(lo+hi)>>>1;if(ROWS[mid][0]<r[14])lo=mid+1;else hi=mid;}
    for(int i=lo;i<ROWS.length&&ROWS[i][0]==r[14];i++){
        int[] row=ROWS[i];int off=r[1]-row[1],dest=row[2];
        if(row[10]!=0){
            int sp=r[13],n=28+dest+row[3];
            if((sp&3)!=0||!(sp>=0x02000000&&sp<=0x02040000-n||sp>=0x03000000&&sp<=0x03008000-n)||
                g.rw(sp+28)!=sp+28+dest)continue;
            dest+=sp+28;
        }
        int spread=r[0]-dest-off;
        if(row[11]!=0){
            int sp=r[13],idx=19-r[6];
            if((sp&3)!=0||!(sp>=0x02000000&&sp<=0x0203ffdc||sp>=0x03000000&&sp<=0x03007fdc)||
                r[8]!=row[11]||g.rw(sp+32)!=row[11]||r[9]!=220||idx<1||idx>18||r[4]+r[7]!=idx||
                spread!=32*(idx-1))continue;
        }
        if(row[12]==1&&(r[7]!=r[0]||r[4]!=spread/32+1))continue;
        if(row[12]>=6&&row[12]<9){
            int col=row[12]==6?0:row[12]==7?r[7]:r[7]-1;
            if(r[6]<0||r[10]<1||r[10]>row[13]||r[6]>=r[10]||col<0||col>3||r[5]!=r[0]||
                spread!=32*(4*r[6]+col)||row[12]==6&&(r[6]!=0||r[11]!=row[1]))continue;
        }
        if(row[12]==9){
            int rowIndex=r[6]-1;
            if(rowIndex<0||r[10]<1||r[10]>row[13]||rowIndex>=r[10]||r[4]!=58+(rowIndex>>>2)||r[9]!=4*(rowIndex&3)||
                spread!=32*(4*rowIndex+3))continue;
        }
        if(row[12]==4&&(r[7]!=r[0]||r[5]<1||r[5]>2||r[4]<1||r[4]>4||spread!=128*r[5]+32*(r[4]-1)))continue;
        if(row[12]==3&&(r[7]!=r[0]||r[4]!=spread/32+2||r[5]!=0||r[9]!=912))continue;
        if(row[12]==5){
            int sp=r[13];
            if(r[5]!=3||r[9]!=924||(sp&3)!=0||
                !(sp>=0x02000000&&sp<=0x0203ffd4||sp>=0x03000000&&sp<=0x03007fd4)||g.rw(sp+40)!=row[1])continue;
        }
        if((row[12]==2||row[12]==5)&&(r[4]!=3||r[9]<912||r[9]>924||(r[9]&3)!=0||spread!=32*(r[9]-909)))continue;
        if(off>=0&&off<=row[3]-32&&(off&31)==0&&spread>=0&&spread<32*row[8]&&(spread&31)==0&&
            (row[9]!=0?r[12]==0&&r[2]==(row[3]-off)/32:r[2]==row[3]-32-off)&&
            (row[4]<0||r[row[4]]==row[5]&&g.rw(row[5])==row[1]))return i;
    }
    return -1;
}
static void apply(Game g){
    int[] r=g.R,row=ROWS[find(g)];
    int off=row[7]+r[1]-row[1];
    String data=ASSETS[row[6]];
    for(int i=3;i<=10;i++,off+=4)r[i]=
        (data.charAt(off)&255)|((data.charAt(off+1)&255)<<8)|((data.charAt(off+2)&255)<<16)|((data.charAt(off+3)&255)<<24);
    r[1]+=32;
}
}`);
    });
    gridPlans.forEach((plan,index)=>{
        if(plan.tileAtlas){
            out.push(`static final class Grid${index}{`,`private static final int[] BASE={${plan.bases.map(hex).join(",")}};`,
                "private static final String[] TILES={",...plan.tileAtlas.map(b=>'"'+b.map(x=>"\\u01"+x.toString(16).padStart(2,"0")).join("")+'",'),"};",
                `private static int variant(Game g){
    int[] r=g.R;
    if(r[2]!=0||(r[0]&3)!=0||
        !(r[0]>=0x02000000&&r[0]<=0x0203ffe0||r[0]>=0x03000000&&r[0]<=0x03007fe0))return -1;
    int offset;
    if(r[14]==${hex(plan.link)}){
        if(r[0]!=r[6]||r[10]!=BASE[0]||r[11]<0||r[11]>=7||r[7]<0||r[7]>=4)return -1;
        offset=32*(4*r[11]+r[7]);
    }${plan.single?.length?`else if(${plan.single.map(ret=>`r[14]==${hex(ret)}`).join("||")}){
        int sp=r[13];
        if((sp&3)!=0||!(sp>=0x02000000&&sp<=0x0203ffe0||sp>=0x03000000&&sp<=0x03007fe0)||
          r[0]!=r[6]||r[0]!=g.rw(sp+28)||r[7]<0||r[7]>=4||r[5]<0||r[5]>=896||(r[5]&127)!=32*r[7])return -1;
        offset=r[5];
    }`:""}${plan.held?.length?`else if(${plan.held.map(ret=>`r[14]==${hex(ret)}`).join("||")}){
        if(r[0]!=r[8]||r[10]<0||r[10]>=4||r[5]<0||r[5]>=896||(r[5]&127)!=32*r[10])return -1;
        offset=r[5];
    }`:""}else return -1;
    for(int i=0;i<BASE.length;i++)if(r[1]==BASE[i]+offset)return i;
    return -1;
}
static boolean matches(Game g){return variant(g)>=0;}
static void apply(Game g){
    int[] r=g.R;int k=variant(g),offset=r[1]-BASE[k];String data=TILES[k];
    for(int i=3;i<=10;i++,offset+=4)r[i]=(data.charAt(offset)&255)|((data.charAt(offset+1)&255)<<8)|
        ((data.charAt(offset+2)&255)<<16)|((data.charAt(offset+3)&255)<<24);
    r[1]+=32;
}
}`);
            return;
        }

        if(plan.records){
            out.push(`static final class Grid${index}{`,`private static final int[] CELLS={${plan.records.flat().join(",")}};`,
                `static boolean matches(Game g){
    int[] r=g.R;
    if(r[14]!=${hex(plan.link)}||r[2]!=0||r[0]!=r[6]||(r[0]&3)!=0||(r[13]&3)!=0)return false;
    if(!(r[0]>=0x02000000&&r[0]<=0x0203ffe0||r[0]>=0x03000000&&r[0]<=0x03007fe0))return false;
    if(!(r[13]>=0x02000000&&r[13]<=0x0203ffe4||r[13]>=0x03000000&&r[13]<=0x03007fe4))return false;
    int piece=g.rw(r[13]),turn=g.rw(r[13]+12)&3;
    return piece>=0&&piece<${plan.count}&&r[1]==${hex(plan.source)}+32*(4*piece+turn);
}
static void apply(Game g){
    int[] r=g.R;
    int i=(r[1]-${hex(plan.source)})>>>3;
    for(int k=3;k<=10;k++)r[k]=0;
    for(int k=i;k<i+4;k++){
        int cell=CELLS[k],position=cell&15;
        r[3+(position>>>1)]|=(cell>>>4)<<((position&1)*16);
    }
    r[1]+=32;
}
}`);
            return;
        }
        out.push(`static final class Grid${index}{`,
            'private static final String BYTES="'+plan.bytes.map(x=>"\\u01"+x.toString(16).padStart(2,"0")).join("")+'";',
            `static boolean matches(Game g){
    int[] r=g.R;
    if(r[14]!=${hex(plan.link)}||r[2]!=0||(r[0]&3)!=0||(r[13]&3)!=0)return false;
    if(!(r[0]>=0x02000000&&r[0]<=0x0203ffe0||r[0]>=0x03000000&&r[0]<=0x03007fe0))return false;
    int off=r[1]-${hex(plan.source)};
    return off>=0&&off<=BYTES.length()-32&&(off&31)==0&&
        (r[13]>=0x02000000&&r[13]<=${hex(0x02040000-32-4*plan.slot)}||r[13]>=0x03000000&&r[13]<=${hex(0x03008000-32-4*plan.slot)})&&
        g.rw(r[13]+${28+4*plan.slot})==r[1];
}
static void apply(Game g){
    int[] r=g.R;int off=r[1]-${hex(plan.source)};
    for(int i=3;i<=10;i++,off+=4)r[i]=(BYTES.charAt(off)&255)|((BYTES.charAt(off+1)&255)<<8)|
        ((BYTES.charAt(off+2)&255)<<16)|((BYTES.charAt(off+3)&255)<<24);
    r[1]+=32;
}
}`);
    });
    edgePlans.forEach((plan,index)=>{
        if(plan.switched){
            out.push(`static final class Edge${index}{private static final int[] INDICES={${plan.indices.join(",")}};`,
                "static int index(int i){return INDICES[i];}");
            if(plan.fastEntry)out.push(
                'private static final String TILES="'+plan.bytes.map(x=>"\\u01"+x.toString(16).padStart(2,"0")).join("")+'";',
                `static int fast(Game g){
    int[] r=g.R;
    if(r[14]!=${hex(plan.link)}||r[2]!=1||r[12]!=0||r[3]!=${hex(plan.fastEntry)}||
      r[0]!=r[6]||r[0]<0x06010000||r[0]>0x06017fe0||(r[0]&31)!=0||
      (r[5]&1)!=0||!(r[5]>=0x02000000&&r[5]<=0x0203fffe||r[5]>=0x03000000&&r[5]<=0x03007ffe)||
      ${plan.biasedReg===undefined?"r[4]-r[5]<=0||r[4]-r[5]>8":
        "(r[8]&3)!=0||r[5]-r[8]<0||r[5]-r[8]>=32||r[9]!=((r[5]-r[8])>>>3)*4||r[4]-r[0]!=128-16*((r[5]-r[8])&7)"})return -1;
    int tag=g.rh(r[5])>>>4;
    if(tag>=INDICES.length)return -1;
    int offset=32*INDICES[tag];
    return r[1]==${hex(plan.asset)}+offset?offset:-1;
}
static void apply(Game g){
    int[] r=g.R;int at=fast(g);
    for(int i=3;i<=10;i++,at+=4)r[i]=(TILES.charAt(at)&255)|((TILES.charAt(at+1)&255)<<8)|
        ((TILES.charAt(at+2)&255)<<16)|((TILES.charAt(at+3)&255)<<24);
    r[1]+=32;
}`);
            out.push("}");return;
        }
        if(plan.lookupOnly){
            out.push(`static final class Edge${index}{`,
                `private static final int[] INDICES={${plan.indices.join(",")}};`,
                `static int index(int i){return INDICES[i];}
static boolean matchesIndex(Game g){
    int[] r=g.R;
    int sp=r[13],end=r[5],row;
    if(r[10]!=${plan.limit}||end<30||end>=${plan.limit}||((end-30)&31)!=0||r[2]<end-30||r[2]>=end) return false;
    int col=r[2]-(end-30);
    if(r[0]!=${hex(plan.map)}||r[9]!=r[0]||r[3]<0||r[3]>=2*INDICES.length||(r[3]&1)!=0||
        col<0||col>=30||(sp&3)!=0||!(sp>=0x02000000&&sp<=0x0203fffc||sp>=0x03000000&&sp<=0x03007ffc))
        return false;
    row=g.rw(sp);
    return (row&1)==0&&(row>=0x02000000&&row<=0x0203ffc4||row>=0x03000000&&row<=0x03007fc4)&&
        r[1]==row+2*col&&2*(g.rh(r[1])>>>4)==r[3];
}
}`);
            return;
        }
        out.push(`static final class Edge${index}{`,
            'private static final String TILES="'+plan.bytes.map(x=>"\\u01"+x.toString(16).padStart(2,"0")).join("")+'";',
            `private static final int[] INDICES={${plan.indices.join(",")}};
static int index(int i){return INDICES[i];}
static boolean matches(Game g){
    int[] r=g.R;
    int off=r[1]-${hex(plan.asset)};
    return r[14]==${hex(plan.link)}&&r[2]==0&&r[0]==r[4]&&
        r[0]>=0x06010000&&r[0]<=0x06017fe0&&(r[0]&31)==0&&off>=0&&off<=TILES.length()-32&&(off&31)==0;
}
static void apply(Game g){
    int[] r=g.R;int off=r[1]-${hex(plan.asset)};
    for(int i=3;i<=10;i++,off+=4)r[i]=(TILES.charAt(off)&255)|((TILES.charAt(off+1)&255)<<8)|
        ((TILES.charAt(off+2)&255)<<16)|((TILES.charAt(off+3)&255)<<24);
    r[1]+=32;
}
}`);
    });
    pointerPlans.forEach((plan,index)=>{
        out.push(`static final class Pointer${index}{`,
            'private static final String TILES="'+plan.bytes.map(x=>"\\u01"+x.toString(16).padStart(2,"0")).join("")+'";',
            `private static final int[] PTRS={${plan.ptrs.map(hex).join(",")}};
static int pointer(int i){return PTRS[i];}
static boolean matches(Game g){
    int[] r=g.R;
    return r[14]==${hex(plan.link)}&&r[2]==0&&r[0]==r[4]&&
        r[0]>=0x06010000&&r[0]<=0x06017fe0&&(r[0]&31)==0&&r[9]>=0&&r[9]<7&&
        (r[1]==PTRS[r[9]]||r[1]==PTRS[r[9]+8]);
}
static void apply(Game g){
    int[] r=g.R;int off=r[1]-${hex(plan.start)};
    for(int i=3;i<=10;i++,off+=4)r[i]=(TILES.charAt(off)&255)|((TILES.charAt(off+1)&255)<<8)|
        ((TILES.charAt(off+2)&255)<<16)|((TILES.charAt(off+3)&255)<<24);
    r[1]+=32;
}
}`);
    });
    pagePlans.forEach((p,i)=>{
        const {base,switchBase,stackOffset,span,arms,pages,data}=p;
        out.push(`static final class Page${i}{`,
            `private static final int[] GROUP={${arms.map(x=>x.group).join(",")}},READ={${arms.map(x=>hex(x.read)).join(",")}},LINK={${arms.map(x=>hex(x.link)).join(",")}},PAGES={${pages.map(hex).join(",")}};`,
            "private static final String[] TILES={",
            ...data.map(row=>'"'+row.map(x=>"\\u01"+x.toString(16).padStart(2,"0")).join("")+'",'),"};",
            `
static boolean ram(int addr,int len){return (addr&3)==0&&
    (addr>=0x02000000&&addr<=0x02040000-len||addr>=0x03000000&&addr<=0x03008000-len);}
static int selected(Game g,int owner,int shape){
    if(!ram(owner,40)||shape<0||shape>=7||g.rw(owner+24)!=shape)return -1;
    int count=g.rw(owner+36);
    return count>=1&&count<=12?GROUP[shape]-((count-1)>>>2):-1;
}
static boolean tileSlot(int slot,int r11){
    return slot>=0&&slot<=1000&&(slot&31)==0&&r11>=-13&&r11<=18&&slot==32*(r11+13);
}
static int pointer(Game g,int pc){
    int[] r=g.R;int sp=r[13],shape=r[7],i=selected(g,r[6],shape);
    if(i<0||READ[shape]!=pc||!ram(sp,${stackOffset+4})||g.rw(sp+${stackOffset})!=${hex(switchBase)}||
       r[2]!=${hex(base)}+4*i||r[3]!=0x06010000)return -1;
    int slot=g.rw(sp+4);
    return tileSlot(slot,r[11])&&r[0]==32*slot?PAGES[i]:-1;
}
static int chunk(Game g){
    int[] r=g.R;int sp=r[13];
    if(!ram(sp,${stackOffset+32})||g.rw(sp+${stackOffset+28})!=${hex(switchBase)})return -1;
    int owner=g.rw(sp+8),shape=g.rw(sp+12),slot=g.rw(sp+32),i=selected(g,owner,shape);
    if(i<0||r[14]!=LINK[shape]||!tileSlot(slot,r[11]))return -1;
    int off=r[1]-PAGES[i];
    if(off<0||off>${span-32}||(off&31)!=0||r[2]!=${span-32}-off||
       r[0]!=0x06010000+32*slot+off||r[0]>0x06017fe0)return -1;
    return i*${span}+off;
}
static void apply(Game g){
    int[] r=g.R;int hit=chunk(g),off=hit%${span};String s=TILES[hit/${span}];
    for(int i=3;i<=10;i++,off+=4)r[i]=(s.charAt(off)&255)|((s.charAt(off+1)&255)<<8)|
        ((s.charAt(off+2)&255)<<16)|((s.charAt(off+3)&255)<<24);
    r[1]+=32;
}
}`);
    });
    neighborPlans.forEach((p,i)=>{
        out.push(`static final class Neighbor${i}{`,
            `private static final short[] CELLS={${p.entries.map(hex).join(",")}};`,
            `static int descriptor(Game g,int carrier){
    if(carrier!=8&&carrier!=9)return -1;
    int[] r=g.R; int address=r[5], off=address-${hex(p.base)};
    if(off<0||off>=64||(off&3)!=0||r[12]!=address||r[carrier]!=${hex(p.base)}||
       g.copyStackWord(64)!=${hex(p.base)})return -1;
    return CELLS[off>>>2];
}`,
            ...(p.idReads?.length?[`private static final short[] IDS={${p.ids.join(",")}};
static int mapTileId(int address,int base){return tileId(address,base);}
static int graphicsTileId(int address,int base){return tileId(address,base);}
private static int tileId(int address,int base){
    int i=address-base;
    return base==${hex(p.base)}&&i>=0&&i<48&&(i&1)==0?IDS[i>>>1]:-1;
}`]:[]),"}");
    });
    fs.writeFileSync(path.join(dir,"NativeVramTiles.java"),out.concat("}").join("\n")+"\n",{flag:"wx"});
}
module.exports={vramTileUploads,emit};

module.exports.inspectOwnedPages=inspectOwnedPages;
module.exports.ownedObjectPages=ownedObjectPages;

module.exports.neighborTilePlans=neighborTilePlans;

module.exports.neighborTileIds=neighborTileIds;
