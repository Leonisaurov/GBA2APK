"use strict";
const fs=require("fs"),path=require("path"),find=require("./halfword-candidates"),
    {translateThumb}=require("./arm.js");
const ROM=0x08000000,HEADER=0xc0;
const hex=n=>"0x"+(n>>>0).toString(16),overlap=(a,n,b,m)=>a<b+m&&b<a+n;
function prepare(rom,compressedPlans=[],pairedLayouts=new Map(),animationFrames=new Map(),animationPointers=new Map(),effectSelectors=[],indexedTaskCatalog=new Map(),stackPairs=[]){
    const catalogTermination={canonicalSentinelLists:0,verifiedPayloadRowsBeforeSentinel:0,
        nonSentinelTypedPrefixes:0,verifiedRowsBeforeNonSentinel:0,companionCountedSheetRows:0};
    const catalogBoundaries={boundedPrefixes:0,crossTypeUnlowered:0,unclassifiedAfterPrefix:0,
        interiorSameKeyAliasesLowered:0,crossTypeBoundaryAliasesLowered:0,interiorPaletteAliasesLowered:0,animationBoundaryAliasesLowered:0,animationPointerSourcesLowered:0,selectorBoundaryAliasesLowered:0,callbackFieldAliasesLowered:0,callbackPaletteViewsLowered:0,crossTypeSourceClasses:{unmappedHigh:0,low:0,mapped:0}};
    const plans=[],sites=new Map(),sources=[],tagPairs=[],loaders=new Map(),lists=new Map(),
        h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const valid=(p,n)=>p>=HEADER&&p+n<=rom.length;
    if(!valid(HEADER,78))return {plans,sites,sources,tagPairs,catalogBoundaries,catalogTermination};
    // Reconstruct fields from the separately proved AnimCmd type, never
    // take a raw 32-byte window through another resource.
    const animWord=addr=>{
        const f=animationFrames.get(addr);
        if(!f||f.offset!==addr)return null;
        const lo=f.type===0?f.v:f.type===1?65533:f.type===2?65534:f.type===3?65535:null;
        const hi=f.type===0?f.flags:f.v;
        if(lo===null||!Number.isInteger(lo)||lo<0||lo>65535||!Number.isInteger(hi)||hi<0||hi>65535||
            !valid(addr-ROM,4))return null;
        const word=(lo|(hi<<16))>>>0;
        return w(addr-ROM)===word?word:null;
    };
    const selectors=new Map(effectSelectors.filter(x=>x.selectors?.length===12).map(x=>[x.base,x.selectors]));
    const callbackTables=new Map();
    for(const plan of indexedTaskCatalog.values()){
        if(callbackTables.has(plan.base))callbackTables.set(plan.base,null);
        else callbackTables.set(plan.base,plan.targets);
    }
    const animationPointer=addr=>{
        const target=animationPointers.get(addr);
        return Number.isInteger(target)&&valid(addr-ROM,4)&&w(addr-ROM)===target&&animWord(target)!==null?target:null;
    };
    // A callback can have a second, data-only use as color input. Admit a
    // 16-halfword view only from a separately proved callback entry, with
    // sixteen decoded straight-line Thumb operations and no embedded pool.
    // Return colors (plus the CPU-visible top bit), not a code byte table.
    const callbackColors=source=>{
        const from=(source&~1)-ROM;
        if(!(source&1)||!valid(from,32)||(h(from)&0xff00)!==0xb500)return null;
        const colors=[],rgb=k=>((k&31)<<3)|((k&31)>>>2);
        for(let p=from;p<from+32;p+=2){
            const op=h(p), allowed=(op&0xe000)===0|| // low register shifts and ALU add/sub
                (op&0xf800)===0x4800|| // read-only PC literal, separately bounded below
                (op&0xf800)===0x8800|| // halfword load
                (op&0xfe00)===0xb400|| // PUSH, optional LR
                (op&0xff00)===0xb000|| // SP arithmetic
                ((op&0xff00)===0x4400||(op&0xff00)===0x4600)&&
                    ((op&7)|((op>>>4)&8))!==15; // no high-register PC writes
            if(!allowed||translateThumb(op,ROM+p,0)===null)return null;
            if((op&0xf800)===0x4800){
                const slot=((p+4)&~3)+4*(op&255);
                if(!valid(slot,4)||overlap(slot,4,from,32))return null;
            }
            colors.push(((op&0x8000)<<16)|(rgb(op)<<16)|(rgb(op>>>5)<<8)|rgb(op>>>10));
        }
        return colors;
    };
    const shape=(p,a)=>!(p&1)&&valid(p,2*a.length)&&a.every((v,i)=>{
        const mask=(v&0xf800)===0x4800?0xff00:v===0xf000||v===0xf800?0xf800:0xffff;
        return (h(p+2*i)&mask)===v;
    });
    const lit=p=>{
        const at=((p+4)&~3)+4*(h(p)&255);
        return valid(at,4)?{at,addr:w(at)}:null;
    };
    const bl=p=>p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047);
    for(const p of find(rom,0xffff,0x88a8,HEADER+4,rom.length-72)){
        const fn=p-4;
        if(!shape(fn,[0xb530,0x1c05,0x88a8,0xf000,0xf800,0x0600,0x0e04,0x2cff,0xd001,0x1c20,0xe017,
            0x4800,0xf000,0xf800,0x0600,0x0e04,0x2cff,0xd00f,0x4900,0x0060,0x1840,0x88a9,0x8001,0x6828,
            0x0121,0xf000,0xf800,0x1c20,0xe005])||!shape(fn+68,[0x20ff,0xbc30,0xbc02,0x4708]))continue;
        const finder=bl(fn+6),leaf=bl(fn+50);
        if(!valid(finder,2)||finder!==bl(fn+24)||
            !shape(leaf,[0xb500,0x0409,0x2280,0x0452,0x1889,0x0c09,0x2220,0xf000,0xf800,0xbc01,0x4700]))continue;
        const tag=lit(fn+22),ram=lit(fn+36);
        if(!tag||tag.addr!==65535||!ram||ram.addr<0x03000000||ram.addr>0x03007fdc||(ram.addr&1))continue;
        loaders.set(fn,{fn,helper:ROM+bl(leaf+14),rows:new Map(),lists:new Set(),leaf});
    }
    if(!loaders.size)return {plans,sites,sources,tagPairs,catalogBoundaries,catalogTermination};
    for(const p of stackPairs){
        const loader=loaders.get(p.palette);
        if(!loader||!valid(p.paletteDesc-ROM,8)||!valid(p.colors-ROM,32)||
            w(p.paletteDesc-ROM)!==p.colors||h(p.paletteDesc-ROM+4)!==p.tag||h(p.paletteDesc-ROM+6)!==0)continue;
        loader.rows.set(p.paletteDesc,{addr:p.paletteDesc,data:p.colors,tag:p.tag});
        sources.push({helper:loader.helper,source:p.colors,bytes:32});
    }
    const calls=[];
    for(const p of find(rom,0xf800,0xf000,HEADER+2,rom.length-3))
        if((h(p+2)&0xf800)===0xf800)calls.push({p,dest:bl(p)});
    for(const {p,dest} of calls){
        const loader=loaders.get(dest),fn=p-26;
        if(loader&&shape(fn,[0xb530,0x1c05,0x2400,0xe002,0x1c60,0x0600,0x0e04,0x00e0,0x1941,0x6808,0x2800,
            0xd006,0x1c08,0xf000,0xf800,0x0600,0x0e00,0x28ff,0xd1f0,0xbc30,0xbc01,0x4700])){
            lists.set(fn,loader);loader.lists.add(fn);
        }
    }
    for(const {p,dest} of calls){
        const direct=loaders.get(dest),list=lists.get(dest),loader=direct||list;
        if(!loader||(h(p-2)&0xff00)!==0x4800)continue;
        const ref=lit(p-2);
        if(!ref||ref.addr&3)continue;
        const base=ref.addr-ROM,rows=[];
        for(let i=0;i<(list?32:1);i++){
            const at=base+8*i;if(!valid(at,8))break;
            const data=w(at),tag=h(at+4);
            if(data===0&&w(at+4)===0&&list){rows.push({addr:ROM+at,data:0,tag:0});break;}
            if(!valid(data-ROM,32)||(data&1)||tag===65535||h(at+6)!==0||
                overlap(data-ROM,32,at,8)||overlap(data-ROM,32,loader.fn,76)||
                overlap(data-ROM,32,loader.leaf,22)||overlap(data-ROM,32,p-2,6))break;
            if(Array.from({length:16},(_,i)=>h(data-ROM+2*i)).some(q=>(q&0x8000)!==0))break;
            rows.push({addr:ROM+at,data,tag});
        }
        if(!rows.length||(list?rows[rows.length-1].data!==0:rows.length!==1))continue;
        // The caller's descriptor literal and the whole list (including
        // its terminal row) have distinct roles from any RGB555 payload.
        // Exact sharing between payloads remains permitted.
        if(rows.some(({data})=>data!==0&&(
            overlap(data-ROM,32,base,8*rows.length)||overlap(data-ROM,32,ref.at,4)||
            (list&&overlap(data-ROM,32,dest,44)))))continue;
        if(list){
            catalogTermination.canonicalSentinelLists++;
            catalogTermination.verifiedPayloadRowsBeforeSentinel+=rows.length-1;
        }
        for(const r of rows){
            loader.rows.set(r.addr,r);
            if(r.data)sources.push({helper:loader.helper,source:r.data,bytes:32});
        }
        if(sources.length>512)return {plans:[],sites:new Map(),sources:[]};
    }
    // A proved compressed-sheet setup can place an unterminated palette
    // catalog directly after its own counted descriptors. Admit just the
    // well-typed rows. The following data remains an ordinary access; it
    // is never represented as a fabricated zero pointer or sentinel.
    const sheetLoaders=new Map(compressedPlans.filter(p=>!p.palette&&!p.split).map(p=>[p.start,p]));
    const typedTriplets=new Set();
    if(pairedLayouts.size)for(const first of find(rom,0xffff,0x5608,HEADER+8,rom.length-54)){
        const f=first-8;
        if(!shape(f,[0x4800,0x00b9,0x1809,0x2000,0x5608,0x8c32,0x1880,0x8668,0x2001,
            0x5608,0x8c72,0x1880,0x86e8,0x2002,0x5608,0x8728,0x1c28,0xf000,0xf800,0x4454,
            0x4800,0x6020,0x4800,0x7901,0x1c28,0xf000,0xf800,0x3701,0x2f02,0xd9ce])||
            !shape(f-50,[0x2700,0x4a00,0x4691,0x201c,0x4448,0x4682,0x2220,0x5eb1,
                0x2022,0x5e32,0x4800,0x4643,0xf000,0xf800,0x0600,0x0e00,0x2840,0xd021,
                0x0104,0x1824,0x00a4,0x464a,0x18a5,0x2018,0x85e8])||
            !valid(bl(f-26),2)||
            [f+34,f+50].some(p=>!valid(bl(p),2)))continue;
        // MOV r7,0 / ADD r7,1 / CMP r7,2 / BLS back into the iteration:
        // the independent signed-byte consumer proves three 4-byte rows.
        const ref=lit(f);
        if(!ref||!valid(ref.addr-ROM,12)||ref.addr&3||!pairedLayouts.has(ref.addr+12)||
            overlap(ref.addr-ROM,12,f-50,110)||overlap(ref.addr-ROM,12,ref.at,4))continue;
        if([3,7,11].some(i=>rom.readUInt8(ref.addr-ROM+i)!==0))continue;
        typedTriplets.add(ref.addr);
    }
    for(const {p,dest} of calls){
        const loader=lists.get(dest);
        if(!loader||!shape(p-22,[0xb530,0x2500,0x4c00,0x1c20,0xf000,0xf800,0x3408,0x3501])||
            (h(p-6)&0xff00)!==0x2d00||h(p-4)!==0xd9f8||(h(p-2)&0xff00)!==0x4800||
            !shape(p+4,[0xbc30,0xbc01,0x4700]))continue;
        const sheet=sheetLoaders.get(bl(p-14)),front=lit(p-18),pal=lit(p-2),count=1+(h(p-6)&255);
        if(!sheet||!front||!pal||count<3||count>32||front.addr+count*8!==pal.addr||(front.addr&3))continue;
        const tagSet=new Set();
        for(let i=0;i<count;i++){
            const r=sheet.rows.get(front.addr+8*i);
            if(!r||tagSet.has(r.tag))break;
            tagSet.add(r.tag);
        }
        if(tagSet.size!==count)continue;
        const rows=[],seen=new Set(),base=pal.addr-ROM;
        const code=[[p-22,32],[front.at,4],[pal.at,4],[loader.fn,76],[loader.leaf,22],[dest,44]];
        let closed=false;
        for(let i=0;i<=count&&valid(base+8*i,8);i++){
            const at=base+8*i,data=w(at),tag=h(at+4),pad=h(at+6),from=data-ROM;
            // Genuine zero terminators belong to the existing terminated
            // recognizer. A damaged typed row must not shorten the prefix.
            if(i>=2&&!valid(from,32)&&data!==0&&pad!==0){
                closed=true;break;
            }
            if(i===count||!valid(from,32)||(data&1)||pad||!tagSet.has(tag)||seen.has(tag)||
                code.some(([a,n])=>overlap(from,32,a,n)||overlap(at,8,a,n))||
                Array.from({length:16},(_,j)=>h(from+2*j)).some(q=>(q&0x8000)!==0))break;
            seen.add(tag);
            rows.push({addr:ROM+at,data,tag});
        }
        if(!closed||rows.some(r=>overlap(r.data-ROM,32,front.addr-ROM,8*(count+rows.length+1)))||
            sources.length+rows.length>512)continue;
        // The caller's immediate counts only the preceding sheets. The
        // separate palette callee checks a null pointer, or stops if the
        // allocator returns 0xff. This is an observed non-null boundary at
        // the first untyped row, not proof of a missing sentinel everywhere.
        catalogTermination.nonSentinelTypedPrefixes++;
        catalogTermination.verifiedRowsBeforeNonSentinel+=rows.length;
        catalogTermination.companionCountedSheetRows+=count;
        // Preserve the original two low-source misreads only when both
        // operands project from independently proven neighboring types.
        // The first reads one padded signed triplet and a second triplet's
        // X/Y halfword; the second uses the last triplet and the low
        // halfword of the first typed sheet's pointer. CpuSet handles the
        // low sources; the guest still performs its tag writes and loops.
        const next=pal.addr+8*rows.length, layout=pairedLayouts.get(next+12);
        const first=layout?.tiles.get(next+12);
        catalogBoundaries.boundedPrefixes++;
        let crossType=false,boundaryRow=null;
        if(typedTriplets.has(next)&&first&&layout.count>=2&&
            Array.from({length:layout.count},(_,i)=>
                layout.tiles.has(layout.base+8*i)&&layout.palettes.has(layout.paletteBase+8*i)).every(Boolean)){
            // Classify only the two independently typed edges of the
            // same would-be descriptor. The read straddles a tile size/tag
            // word and the beginning of the next (palette) pointer. Never
            // report the guest's pointer, tag, bytes, or inferred execution.
            const lastAddr=layout.base+(layout.count-1)*8,last=layout.tiles.get(lastAddr),
                head=layout.palettes.get(layout.paletteBase);
            if(layout.paletteBase===lastAddr+8&&last?.ptr===lastAddr&&head?.ptr===layout.paletteBase&&
                valid(lastAddr-ROM,12)&&Number.isInteger(last.bytes)&&last.bytes>=32&&last.bytes<=32768&&
                (last.bytes&31)===0&&Number.isInteger(last.tag)&&last.tag>=0&&last.tag<65535&&
                valid(head.data-ROM,4)&&w(layout.paletteBase-ROM)===head.data){
                const projected=((last.tag<<16)|last.bytes)>>>0;
                if(w(lastAddr+4-ROM)===projected){
                    crossType=true;catalogBoundaries.crossTypeUnlowered++;
                    const key=projected>>>24;
                    catalogBoundaries.crossTypeSourceClasses[key>=16?"unmappedHigh":key<2?"low":"mapped"]++;
                    const tag=head.data&65535;
                    if(key>=16&&tag!==65535)
                        boundaryRow={addr:lastAddr+4,data:projected,tag};
                }
            }
            const defs=[[next,w(next-ROM),h(next-ROM+4)],[next+8,w(next-ROM+8),first.data&65535]];
            const tags=new Set([...seen,...defs.map(r=>r[2])]);
            if(tags.size===rows.length+2&&defs.every(([,data,tag])=>data!==0&&(data>>>24)<2&&tag!==65535)){
                for(const [addr,data,tag] of defs)loader.rows.set(addr,{addr,data,tag});
                // The scan is four bytes out of phase with the counted
                // compressed sheets. Its next source is the sheet's
                // size/tag word and its next key comes from the following
                // sheet's pointer. Only project the leading same-key run
                // inside one typed table. The guest still runs the original
                // tag lookup; if it actually requests a BIOS copy from a
                // high source, the runtime rejects the unmodeled bus.
                let interior=0;
                for(let i=0;i+1<layout.count;i++){
                    const addr=layout.base+8*i, sheet=layout.tiles.get(addr), after=layout.tiles.get(addr+8);
                    if(sheet?.ptr!==addr||after?.ptr!==addr+8||
                        !Number.isInteger(sheet.tag)||sheet.tag<0||sheet.tag>=65535||
                        !Number.isInteger(sheet.bytes)||sheet.bytes<32||sheet.bytes>32768||
                        (sheet.bytes&31)||!valid(after.data-ROM,4))break;
                    const data=((sheet.tag<<16)|sheet.bytes)>>>0, tag=after.data&65535;
                    if((data>>>24)<0x10||tag!==defs[1][2]||loader.rows.has(addr+4))break;
                    loader.rows.set(addr+4,{addr:addr+4,data,tag});
                    catalogBoundaries.interiorSameKeyAliasesLowered++;
                    interior++;
                }
                // The last packed sheet word can be read in the same
                // scanner, paired with the first proved palette pointer.
                // Keep the actual high value; this proves only those two
                // scalar fields, not an asset or a BIOS/open-bus response.
                if(boundaryRow&&interior===layout.count-1&&!loader.rows.has(boundaryRow.addr)){
                    loader.rows.set(boundaryRow.addr,boundaryRow);
                    catalogBoundaries.crossTypeBoundaryAliasesLowered++;
                    catalogBoundaries.crossTypeUnlowered--;
                    // Once in the palette segment, the same scanner views
                    // nonzero tag+padding as a low source, and the next
                    // typed palette pointer as the tag. Do not supply the
                    // last row's successor from outside the typed table.
                    let paletteInterior=0;
                    for(let i=0;i+1<layout.count;i++){
                        const at=layout.paletteBase+i*8,cur=layout.palettes.get(at),next=layout.palettes.get(at+8);
                        if(cur?.ptr!==at||next?.ptr!==at+8||cur.bytes!==32||next.bytes!==32||
                            !Number.isInteger(cur.tag)||cur.tag<=0||cur.tag>=65535||
                            !valid(at-ROM,12)||w(at-ROM+4)!==cur.tag||w(at-ROM)!==cur.data||
                            !valid(next.data-ROM,4)||w(at-ROM+8)!==next.data||loader.rows.has(at+4))break;
                        const tag=next.data&65535;
                        if(tag===65535)break;
                        loader.rows.set(at+4,{addr:at+4,data:cur.tag,tag});
                        catalogBoundaries.interiorPaletteAliasesLowered++;
                        paletteInterior++;
                    }
                    if(paletteInterior===layout.count-1){
                        const at=layout.paletteBase+8*(layout.count-1),cur=layout.palettes.get(at),first=animWord(at+8);
                        if(cur?.ptr===at&&cur.bytes===32&&Number.isInteger(cur.tag)&&cur.tag>0&&cur.tag<65535&&
                            valid(at-ROM,12)&&w(at-ROM+4)===cur.tag&&w(at-ROM)===cur.data&&
                            first!==null&&!loader.rows.has(at+4)){
                            loader.rows.set(at+4,{addr:at+4,data:cur.tag,tag:first&65535});
                            catalogBoundaries.animationBoundaryAliasesLowered++;
                            // The scanner is still displaced one word.
                            // Keep only full frame pairs whose CPUSet
                            // source falls below EWRAM, not a ROM pointer.
                            for(let q=at+12,n=0;n<32;q+=8,n++){
                                const data=animWord(q),next=animWord(q+4);
                                if(data===null||data===0||data>=0x02000000||loader.rows.has(q))break;
                                if(next!==null){
                                    loader.rows.set(q,{addr:q,data,tag:next&65535});
                                    catalogBoundaries.animationBoundaryAliasesLowered++;
                                    continue;
                                }
                                // Only an actual terminal command can
                                // bridge to the proved pointer table.
                                const tableHead=animationPointer(q+4);
                                if(animationFrames.get(q)?.type!==3||tableHead!==at+8)break;
                                loader.rows.set(q,{addr:q,data,tag:tableHead&65535});
                                catalogBoundaries.animationBoundaryAliasesLowered++;
                                for(let p=q+8,i=0;i<16;p+=8,i++){
                                    const source=animationPointer(p),tag=animationPointer(p+4);
                                    if(source===null||loader.rows.has(p)||sources.length>=512)break;
                                    if(tag===null){
                                        // At the end of the pointer list, the
                                        // next owner is a separately proved
                                        // selector, not another animation.
                                        const start=p+4,bytes=selectors.get(start);
                                        if(i>=2&&bytes&&valid(start-ROM,12)&&bytes.every((v,j)=>
                                            Number.isInteger(v)&&v>=0&&v<=255&&rom.readUInt8(start-ROM+j)===v)){
                                            loader.rows.set(p,{addr:p,data:source,tag:bytes[0]|bytes[1]<<8});
                                            catalogBoundaries.selectorBoundaryAliasesLowered++;
                                            const addr=p+8,data=(bytes[4]|bytes[5]<<8|bytes[6]<<16|bytes[7]<<24)>>>0;
                                            // Preserve the actual IWRAM read;
                                            // never supply a cached payload.
                                            if(data>>>24===3&&!loader.rows.has(addr)){
                                                loader.rows.set(addr,{addr,data,tag:bytes[8]|bytes[9]<<8});
                                                catalogBoundaries.selectorBoundaryAliasesLowered++;
                                                const base=start+12,targets=callbackTables.get(base);
                                                if(targets&&targets.length>=2&&targets.length<=32&&!(targets.length&1)&&
                                                    valid(base-ROM,4*targets.length)&&targets.every((target,j)=>
                                                        (target&1)&&valid((target&~1)-ROM,2)&&w(base-ROM+4*j)===target)&&
                                                    targets.every((_,j)=>(j&1)||!loader.rows.has(base+4*j))){
                                                    // Project addresses only. This does
                                                    // not prove any read of code as data.
                                                    for(let j=0;j<targets.length;j+=2){
                                                        const addr=base+4*j;
                                                        loader.rows.set(addr,{addr,data:targets[j],tag:targets[j+1]&65535});
                                                        catalogBoundaries.callbackFieldAliasesLowered++;
                                                        const verifiedColors=callbackColors(targets[j]);
                                                        if(verifiedColors&&sources.length<512){
                                                            sources.push({helper:loader.helper,source:targets[j],bytes:32,verifiedColors});
                                                            catalogBoundaries.callbackPaletteViewsLowered++;
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                        break;
                                    }
                                    // Not a palette asset by location. The
                                    // actual halfword copy is typed only
                                    // if all 32 bytes can be reconstructed
                                    // as independently decoded commands or the
                                    // exact table head on the last word.
                                    const packed=Array.from({length:8},(_,j)=>{
                                        const addr=source+4*j;
                                        // A view ending at the proved
                                        // first pointer may include it.
                                        return j===7&&addr===q+4?tableHead:animWord(addr);
                                    });
                                    if(packed.some(x=>x===null))break;
                                    loader.rows.set(p,{addr:p,data:source,tag:tag&65535});
                                    sources.push({helper:loader.helper,source,bytes:32,typedWords:packed});
                                    catalogBoundaries.animationPointerSourcesLowered++;
                                }
                                break;
                            }
                        }
                    }
                }
            }
        }
        if(!crossType)catalogBoundaries.unclassifiedAfterPrefix++;
        for(const row of rows){
            if(!loader.rows.has(row.addr))sources.push({helper:loader.helper,source:row.data,bytes:32});
            loader.rows.set(row.addr,row);
        }
    }
    // A tag finder can return an index into a static palette catalog.
    // Prove that the subsequent load consumes exactly that same catalog
    // and reaches the regular, independently verified palette loader.
    for(const {p,dest:lookup} of calls){
        const f=p-6;
        if(!shape(f,[0xb500,0x0400,0x0c00,0xf000,0xf800,0x0600,0x0e01,0x4800,0x4281,0xd004,0x00c8,
            0x4900,0x1840,0xf000,0xf800,0xbc01,0x4700])||
            !shape(lookup,[0xb570,0x0400,0x0c05,0x2200,0x4800,0x8881,0x4b00,0x1c04,0x4299,0xd015,
                0x1c26,0x1c19,0x00d0,0x1980,0x8880,0x42a8,0xd106,0x1c10,0xe00d])||
            !shape(lookup+48,[0x1c50,0x0600,0x0e02,0x00d0,0x1900,0x8880,0x4288,0xd1eb,0x20ff,
                0xbc70,0xbc02,0x4708]))continue;
        const take=bl(f+26);
        if(!shape(take,[0xb510,0x1c04,0x88a0,0xf000,0xf800,0x0600,0x0e00,0x28ff,0xd105,0x1c20,
            0xf000,0xf800,0x0600,0x0e00,0xe000,0x20ff,0xbc10,0xbc02,0x4708]))continue;
        const loader=loaders.get(bl(take+20)),source=lit(f+22),read=lit(lookup+8),
            fb=lit(f+14),endTag=lit(lookup+12),base=source?.addr-ROM;
        if(!loader||!source||!read||!fb||!endTag||source.addr!==read.addr||fb.addr!==endTag.addr||
            !valid(base,24)||(base&3)||bl(take+6)!==bl(loader.fn+6))continue;
        const rows=[],tags=new Set();let stop=false;
        for(let i=0;i<64&&valid(base+8*i,8);i++){
            const q=base+8*i,data=w(q),tag=h(q+4),s=data-ROM;
            if(!data&&w(q+4)===0){stop=true;break;}
            if(!valid(s,32)||(data&3)||w(q+4)!==tag||tags.has(tag)||tag===endTag.addr||
                overlap(s,32,f,36)||overlap(s,32,lookup,72)||
                Array.from({length:16},(_,n)=>h(s+2*n)).some(x=>x>32767))break;
            tags.add(tag);rows.push({addr:ROM+q,data,tag});
        }
        if(!stop||rows.length<2||rows.some(r=>overlap(r.data-ROM,32,base,8*(1+rows.length)))||
            sources.length+rows.length>512)continue;
        loader.lookups??=new Set();
        loader.lookups.add(lookup);
        loader.takes??=new Set();loader.takes.add(take);
        for(const r of rows){
            if(!loader.rows.has(r.addr))sources.push({helper:loader.helper,source:r.data,bytes:32});
            loader.rows.set(r.addr,r);
        }
    }
    // This initializer applies matched palette and tile tags to one
    // sprite. The two consumers prove which halfwords are tags; their
    // adjacent arrays and consistent pairing provide the shared bound.
    const palFinders=new Set([...loaders.keys()].map(f=>bl(f+6)));
    for(const p of find(rom,0xffff,0x8800,HEADER+22,rom.length-42)){
        const f=p-22;
        if(!shape(f,[0xb570,0x4646,0xb440,0x1c05,0x1c0e,0x4690,0x062d,0x0e2d,0x4800,0x006c,0x1820,
            0x8800,0xf000,0xf800,0x0100,0x4641,0x794a,0x210f,0x4011,0x4301,0x4640,0x7141,0x4800,0x1824,
            0x8820,0xf000,0xf800,0x1c31,0x3140,0x8008])||!palFinders.has(bl(f+24)))continue;
        const lookup=bl(f+50),a=lit(f+16),b=lit(f+44);
        if(!shape(lookup,[0xb500,0x0400,0x0c00,0xf000,0xf800,0x0600,0x0e01,0x29ff,0xd006,
            0x4800,0x0089,0x1809,0x8808,0xe002])||
            !shape(bl(lookup+6),[0xb500,0x0400,0x0c02,0x2100,0x4b00,0x0048,0x18c0,0x8800,0x4290,0xd103]))continue;
        const count=(b?.addr-a?.addr)/2,base=a?.addr-ROM;
        if(!Number.isInteger(count)||count<2||count>16||(base&1)||!valid(base,4*count)||
            overlap(base,4*count,f,60)||overlap(base,4*count,a.at,4)||overlap(base,4*count,b.at,4)||tagPairs.length>=16)continue;
        const left=Array.from({length:count},(_,i)=>h(base+2*i)),right=Array.from({length:count},(_,i)=>h(base+2*(count+i)));
        const delta=right[0]-left[0];
        if(!delta||new Set(left).size!==count||left.some((v,i)=>v===65535||right[i]===65535||right[i]-v!==delta))continue;
        const j=tagPairs.push({base:a.addr,left,right})-1;
        sites.set(ROM+p,`R[0]=NativeSpritePaletteCatalog.tag${j}(g,R[0],false);`);
        sites.set(ROM+f+48,`R[0]=NativeSpritePaletteCatalog.tag${j}(g,R[4],true);`);
    }
    for(const p of loaders.values())if(p.rows.size){
        const i=plans.push(p)-1;
        for(const [off,rd,field] of [[4,0,true],[42,1,true],[46,0,false]])
            sites.set(ROM+p.fn+off,`R[${rd}]=NativeSpritePaletteCatalog.field${i}(g,R[5],${field});`);
        for(const l of p.lists)sites.set(ROM+l+18,`R[0]=NativeSpritePaletteCatalog.field${i}(g,R[1],false);`);
        for(const f of p.takes??[])sites.set(ROM+f+4,`R[0]=NativeSpritePaletteCatalog.field${i}(g,R[4],true);`);
        for(const f of p.lookups??[])for(const [off,r] of [[10,1],[28,0],[58,0]])
            sites.set(ROM+f+off,`R[${r}]=NativeSpritePaletteCatalog.field${i}(g,R[0],true);`);
    }
    return {plans,sites,sources,tagPairs,catalogBoundaries,catalogTermination};
}
function emit(dir,plans,tagPairs=[]){
    const out=["package com.gba2apk.game;","final class NativeSpritePaletteCatalog {"];
    for(const [i,p] of plans.entries()){
        out.push(`    static int field${i}(Game g,int address,boolean tag){`,"        switch(address){");
        for(const r of p.rows.values())out.push(`            case ${hex(r.addr)}:return tag?${r.tag}:${hex(r.data)};`);
        out.push("        } return tag?g.ldrh(address+4):g.rw(address);","    }");
    }
    for(const [i,t] of tagPairs.entries()){
        out.push(`    private static final int[] TAG${i}={${t.left.concat(t.right).join(",")}};`,
            `    static int tag${i}(Game g,int p,boolean tiles){int d=p-${hex(t.base)}-(tiles?${2*t.left.length}:0);`,
            `        if(d>=0&&d<${2*t.left.length}&&(d&1)==0)return TAG${i}[d/2+(tiles?${t.left.length}:0)];`,
            "        return g.ldrh(p);","    }");
    }
    out.push("}");
    fs.writeFileSync(path.join(dir,"NativeSpritePaletteCatalog.java"),out.join("\n")+"\n",{flag:"wx"});
}
module.exports={prepare,emit};
