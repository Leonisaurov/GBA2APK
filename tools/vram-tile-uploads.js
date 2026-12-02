"use strict";
const fs=require("node:fs"),path=require("node:path");
const MAX_ROWS_PER_COPY=128,MAX_BYTES_PER_COPY=0x40000,MAX_ROWS_TOTAL=512;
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
const PALETTE_COPY=[0xe2522002,0xa0d130b2,0xa0c030b2,0xcafffffb,0x012fff1e,
    0xe2922002,0x15d13000,0x15c03000,0xe12fff1e];
function vramTileUploads(rom,banks){
    const sites=new Map(),tableSites=new Map(),plans=[],tablePlans=[],atlasPlans=[],result={sites,plans,tableSites,tablePlans,atlasPlans,dispatches:[],gridPlans:[],gridSites:new Map(),edgePlans:[],edgeSites:new Map(),edgeLookupSites:new Map(),pointerPlans:[],pointerSites:new Map(),pointerLookupSites:new Map()},size=rom.length,
        h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),b=p=>rom.readUInt8(p),fit=(p,n)=>p>=0xc0&&p<=size-n;
    const entries=new Set(),fills=new Set(),halves=new Set(),scopes=new Map();
    let totalRows=0;
    for(const bank of banks||[]){
        const a=bank.source-ROM;
        if(!fit(a,bank.bytes))continue;
        const code=new Set(bank.instructions.filter(i=>!i.thumb&&i.width===4).map(i=>i.offset));
        for(const at of code){
            if(at+PALETTE_COPY.length*4<=bank.bytes&&w(a+at)===PALETTE_COPY[0]&&
                PALETTE_COPY.every((x,j)=>code.has(at+4*j)&&w(a+at+4*j)===x))halves.add(bank.dest+at);
            if(at+FILL.length*4<=bank.bytes&&w(a+at)===FILL[0]&&
                FILL.every((x,j)=>code.has(at+4*j)&&w(a+at+4*j)===x))fills.add(bank.dest+at);
            const k=at-56;
            if(k>=0&&k+37*4<=bank.bytes&&COPY.slice(14,37).every((x,j)=>code.has(at+4*j)&&w(a+at+4*j)===x))
                entries.add(bank.dest+k);
        }
    }
    if(!entries.size)return result;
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
        const entry=w(v+8)-56,group=[];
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
            q=next+4;
        }
        if(group.filter(x=>x.varied).length<3||group.some(x=>x.source-ROM<q&&x.source-ROM+x.n>p-12))continue;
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
    for(const {entry,rows,first} of sceneSkinTiles(rom,fit,literal,call,entries,banks||[])){
        if(addCases(entry,rows))plans.push({entry,first:ROM+first,copies:rows.map(({link,source,dst,n})=>({link,source,dst,n}))});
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
        .concat(orientedCellCatalogs(rom,fit,literal,call,entries));
    result.gridPlans.forEach((plan,i)=>{
        const key=plan.entry+72,rows=result.gridSites.get(key)||[];
        rows.push({guard:`Program.NO_CARTRIDGE&&g.cond(10)&&NativeVramTiles.Grid${i}.matches(g)`,
                   assignment:`NativeVramTiles.Grid${i}.apply(g);`});
        result.gridSites.set(key,rows);
    });
    const connected=connectedTileAtlases(rom,result.gridPlans,fit,literal,call);
    result.edgePlans=connected.edges.concat(taggedTileRows(rom,fit,literal));result.pointerPlans=connected.pointers;
    result.edgePlans.forEach((plan,i)=>{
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
    for(const [entry,rows] of scopes){
        const i=result.dispatches.length;
        result.dispatches.push(rows);
        sites.set(entry+72,{
            guard:`Program.NO_CARTRIDGE&&Program.ROM_LENGTH==${size}&&g.cond(10)&&NativeVramTiles.Site${i}.find(g)>=0`,
            assignment:`NativeVramTiles.Site${i}.apply(g);`,
        });
    }
    return result;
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
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),out=[];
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
        if(!first&&!second)continue;
        const slot=literal(p-(first?8:6),3),dst=literal(p+(first?-2:2),0),callSite=p+(first?4:6),q=call(callSite);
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
                [jump-16,20],...selected.map(x=>[x.lo,12]),...banks.map(b=>[b.source-ROM,b.bytes])];
            if((off&3)||!fit(off,32)||protectedRanges.some(([a,n])=>off<a+n&&a<off+32))break;
            const bytes=Array.from({length:32},(_,i)=>rom.readUInt8(off+i));
            rows.push({link:(ROM+callSite+4)|1,source,dst,n:32,bytes,live:{carrier:3,slot}});
        }
        if(rows.length===new Set(selected.map(r=>r.source)).size)out.push({entry:w(q+8)-56,rows,first:p});
        if(out.length>8)return [];
    }
    return out;
}
// A stack-carried, 32-byte record of a connected 4x4 halfword grid. The
// neighboring indexed tables establish the record count, not a ROM title
// or the first plausible bytes at the effective address.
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
function emit(dir,dispatches,gridPlans=[],edgePlans=[],pointerPlans=[]){
    const out=["package com.gba2apk.game;","final class NativeVramTiles {"];
    dispatches.forEach((pending,index)=>{
        const rows=pending.slice().sort((a,b)=>a.link-b.link||a.source-b.source||a.dst-b.dst),assets=[];
        for(const r of pending.slice().sort((a,b)=>b.n-a.n||a.source-b.source)){
            if(!assets.some(a=>r.source>=a.source&&r.source+r.n<=a.source+a.n))assets.push(r);
        }
        out.push(`static final class Site${index}{`,"private static final int[][] ROWS={");
        for(const r of rows){
            const a=assets.findIndex(a=>r.source>=a.source&&r.source+r.n<=a.source+a.n);
            out.push(`{${hex(r.link)},${hex(r.source)},${hex(r.dst)},${r.n},${r.live?.carrier??-1},${hex(r.live?.slot??0)},${a},${r.source-assets[a].source}},`);
        }
        out.push("};","private static final String[] ASSETS={");
        for(const a of assets)out.push('"'+a.bytes.map(x=>"\\u01"+x.toString(16).padStart(2,"0")).join("")+'",');
        out.push("};",`static int find(Game g){
    int[] r=g.R;
    int lo=0,hi=ROWS.length;
    while(lo<hi){int mid=(lo+hi)>>>1;if(ROWS[mid][0]<r[14])lo=mid+1;else hi=mid;}
    for(int i=lo;i<ROWS.length&&ROWS[i][0]==r[14];i++){
        int[] row=ROWS[i];int off=r[1]-row[1];
        if(off>=0&&off<=row[3]-32&&(off&31)==0&&r[2]==row[3]-32-off&&r[0]==row[2]+off&&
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
    fs.writeFileSync(path.join(dir,"NativeVramTiles.java"),out.concat("}").join("\n")+"\n",{flag:"wx"});
}
module.exports={vramTileUploads,emit};
