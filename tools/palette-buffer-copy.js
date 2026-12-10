"use strict";
const fs=require("fs"),path=require("path"),find=require("./halfword-candidates");
const ROM=0x08000000,HEADER=0xc0,EWRAM=0x02000000,END=0x02040000;
const hex=n=>"0x"+(n>>>0).toString(16);
const overlaps=(a,n,b,m)=>a<b+m&&b<a+n;
function prepare(rom,provedSpritePalettes=[]){
    const plans=[],sites=new Map(),peekSites=new Map(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const bounds=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const wrappers=new Map(),origins=new Map();
    if(!bounds(HEADER,48))return {plans,sites,peekSites};
    const shape=(p,ops)=>!(p&1)&&bounds(p,2*ops.length)&&ops.every((v,i)=>{
        const mask=(v&0xf800)===0x4800?0xff00:v===0xf000||v===0xf800?0xf800:0xffff;
        return (h(p+i*2)&mask)===v;
    });
    const literal=p=>{
        const slot=((p+4)&~3)+(h(p)&255)*4;
        return bounds(slot,4)?{slot,value:w(slot)}:null;
    };
    const target=p=>p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047);
    const core=[0xb570,0x1c06,0x1c0c,0x1c15,0x0424,0x042d,0x0be4,0x4900,0x1861,0x0c6d,0x1c2a,
        0xf000,0xf800,0x4800,0x1824,0x1c30,0x1c21,0x1c2a,0xf000,0xf800,0xbc70,0xbc01,0x4700];
    for(const p of find(rom,0xffff,0x0be4,HEADER+12,rom.length-33)){
        const start=p-12;
        if(!shape(start,core))continue;
        const first=literal(start+14),second=literal(start+26),swi=target(start+22);
        if(!first||!second||!bounds(swi,4)||swi!==target(start+36)||
            h(swi)!==0xdf0b||h(swi+2)!==0x4770)continue;
        const a=first.value,b=second.value;
        if(a<EWRAM||b+1024>END||b!==a+1024||(a&1)||
            [first.slot,second.slot].some(q=>overlaps(q,4,start,46)))continue;
        origins.set(start,{start,a,b,swi,links:[ROM+start+27,ROM+start+41],rows:new Map()});
    }
    if(!origins.size)return {plans,sites,peekSites};
    let entries=0;
    for(const p of find(rom,0xf800,0xf000,HEADER+6,rom.length-3)){
        if((h(p+2)&0xf800)!==0xf800)continue;
        const contract=origins.get(target(p));
        if(!contract)continue;
        // Look at the final arguments of a straight-line suffix. Temporary
        // registers may be reused, and setting R1/R2 can precede setting R0.
        const args=new Array(13).fill(null),written=new Set();
        let origin=Math.max(HEADER,p-16);
        for(let q=origin;q<p;q+=2){
            const ins=h(q),op=ins&0xf800;
            let dst=-1,value=null;
            if(op===0x4800){
                dst=(ins>>>8)&7;
                const ref=literal(q);
                if(ref)value={ref};
            }else if(op===0x2000){
                dst=(ins>>>8)&7;
                value={count:ins&255};
            }else if((ins&0xffc0)===0x1c00){
                dst=ins&7;
                value=args[(ins>>>3)&7];
            }else if((ins&0xff00)===0x4600){
                const src=(ins>>>3)&15,rd=(ins&7)|((ins>>>4)&8);
                if(src<13&&rd<13){dst=rd;value=args[src];}
            }else if(op===0){
                const shift=(ins>>>6)&31,src=args[(ins>>>3)&7];
                if(shift<=4){
                    dst=ins&7;
                    if(shift===0)value=src;
                    else if(src?.count!==undefined&&src.count<=(1024>>>shift))
                        value={count:src.count<<shift};
                }
            }
            if(dst<0){
                args.fill(null);written.clear();origin=q+2;
            }else{
                args[dst]=value;written.add(dst);
            }
        }
        const src=args[0]?.ref,bytes=args[2]?.count;
        if(!src||!written.has(1)||!Number.isInteger(bytes)||bytes<4||bytes>1024||(bytes&1))continue;
        const from=src.value-ROM;
        if((from&1)||!bounds(from,bytes)||overlaps(from,bytes,origin,p+4-origin)||
            overlaps(from,bytes,src.slot,4)||overlaps(from,bytes,contract.start,46)||
            overlaps(from,bytes,contract.swi,4))continue;
        const colors=[],span=Array.from({length:bytes/2},(_,i)=>h(from+2*i));
        const rgb=k=>((k&31)<<3)|((k&31)>>>2);
        const firstHigh=span.findIndex(x=>x>=0x8000);
        if(firstHigh>=0){
            // A whole-palette transfer can extend into the following
            // aligned compression stream. Prove its header and complete
            // syntax independently; do not accept an untyped high-bit
            // word as the start or extend the lowered read past its count.
            let proven=false;
            for(let d=32;d<=2*firstHigh&&d<bytes;d+=32){
                if(!bounds(from+d,4)||rom.readUInt8(from+d)!==0x10)continue;
                const lz=require("./bios-visual-lowering").decodeLz77(rom,src.value+d);
                if(lz&&lz.end>=from+bytes){proven=true;break;}
            }
            if(!proven)continue;
        }
        for(const v of span)colors.push(((v&0x8000)<<16)|(rgb(v)<<16)|(rgb(v>>>5)<<8)|rgb(v>>>10));
        const key=src.value+":"+bytes;
        if(contract.rows.has(key))continue;
        contract.rows.set(key,{source:src.value,bytes,colors});
        if(++entries>128)return {plans:[],sites:new Map(),peekSites:new Map()};
    }
    // Dispatch-based palette selectors return a pointer to one of the
    // consecutive 16-color banks. Validate every target, its common return
    // and the consumer's actual 32-byte count before admitting its sources.
    const localSwitch=require("./local-thumb-dispatch").inspect,selected=[];
    function bankGetter(q){
        if(!shape(q,[0xb500,0x0600,0x0e00])||!bounds(q+16,4))return null;
        const proof=localSwitch(rom,q+16);
        if(!proof||proof.rd!==0||proof.targets.length<2||proof.targets.length>8||
            !proof.targets.includes(proof.fallback))return null;
        const next=[];
        for(let j=0;j<proof.targets.length;j++){
            const v=proof.targets[j]-ROM;
            if(!shape(v,[0x2000|16*j])||!bounds(v+2,2))return null;
            const op=h(v+2);
            next.push((op&0xf800)===0xe000?v+6+((op<<21)>>20):v+2);
        }
        if(next.some(x=>x!==next[0]))return null;
        const root=next[0],count=next.length;
        if(!shape(root,[0x0040,0x4900,0x1840,0xbc02,0x4708]))return null;
        const source=literal(root+2);
        if(!source||(source.value&1)||!bounds(source.value-ROM,count*32)||
            overlaps(source.value-ROM,count*32,root,10))return null;
        return {source,root,count,proof};
    }

    for(const p of find(rom,0xf800,0xf000,HEADER+12,rom.length-3)){
        if((h(p+2)&0xf800)!==0xf800||!origins.has(target(p)))continue;
        const dest=h(p-4),len=h(p-2),before=h(p-6),hasOffset=(before&0xff00)===0x3000;
        const offset=hasOffset?before&255:0,bytes=len&255,invoke=p-(hasOffset?10:8);
        if((dest&0xffc7)!==0x1c01&&(dest&0xff00)!==0x2100||(len&0xff00)!==0x2200||
            bytes<2||(bytes&1)||(offset&1)||offset+bytes>32||
            (h(invoke)&0xf800)!==0xf000||(h(invoke+2)&0xf800)!==0xf800)continue;
        const getter=bankGetter(target(invoke)),helper=ROM+target(p);
        if(!getter)continue;
        for(let j=0;j<getter.count;j++)selected.push({helper,source:getter.source.value+32*j+offset,bytes});
    }
    // A tag search and a mirrored sixteen-color upload independently
    // identify pointer/tag records. The actual zero row ends the catalog;
    // the search's comparison constant is not taken as a storage bound.
    const tagPatches=new Map(),tagUploaders=new Map();
    for(const p of find(rom,0xffff,0x0d40,HEADER+20,rom.length-34)){
        const f=p-20;
        if(!shape(f,[0xb510,0x1c0c,0x0400,0x0c00,0x0624,0x0e24,0xf000,0xf800,0x0600,0x4900,
            0x0d40,0x1840,0x6800,0x0521,0x2280,0x0452,0x1889,0x0c09,0x2220,0xf000,0xf800,
            0x1c20,0xf000,0xf800,0xbc10,0xbc01,0x4700]))continue;
        const lookup=target(f+12),helper=target(f+38);
        if(!origins.has(helper)||
            !shape(lookup,[0xb570,0x0400,0x0c05,0x2200,0x4800,0x8881,0x4b00,0x1c04,0x4299,0xd015,
                0x1c26,0x1c19,0x00d0,0x1980,0x8880,0x42a8,0xd106,0x1c10,0xe00d])||
            !shape(lookup+48,[0x1c50,0x0600,0x0e02,0x00d0,0x1900,0x8880,0x4288,0xd1eb,
                0x20ff,0xbc70,0xbc02,0x4708]))continue;
        const ref=literal(f+18),again=literal(lookup+8),stop=literal(lookup+12);
        if(!ref||!again||ref.value!==again.value||!stop||stop.value===0||stop.value>65535)continue;
        const base=ref.value,at=base-ROM,rows=[],tags=new Set();
        let ended=false;
        if((at&3)||!bounds(at,16))continue;
        for(let j=0;j<=48&&bounds(at+8*j,8);j++){
            const a=at+8*j,src=w(a),tag=h(a+4),pad=h(a+6);
            if(!src&&!tag&&!pad){ended=j>=2;break;}
            const from=src-ROM;
            if(j===48||pad||!tag||tag===stop.value||tags.has(tag)||(from&1)||!bounds(from,32)||
                overlaps(from,32,f,54)||overlaps(from,32,lookup,72)||
                Array.from({length:16},(_,k)=>h(from+2*k)).some(v=>v&0x8000))break;
            tags.add(tag);rows.push({src,tag});
        }
        if(!ended||overlaps(at,8*(rows.length+1),f,54)||overlaps(at,8*(rows.length+1),lookup,72)||
            rows.some(({src})=>overlaps(src-ROM,32,at,8*(rows.length+1))))continue;
        for(const r of rows)selected.push({helper:ROM+helper,source:r.src,bytes:32});
        tagUploaders.set(f,{stop:stop.value,sourceTags:tags});
        const typed=(a,reg,field)=>rows.reduceRight((z,r,i)=>
            `R[${a}]==${hex(base+8*i)}?${hex(r[field])}:${z}`,
            reg===4?`g.ldrh(R[${a}]+4)`:`g.rw(R[${a}])`);
        tagPatches.set(ROM+f+24,`R[0]=${typed(0,0,"src")};`);
        for(const [off,dst] of [[10,1],[28,0],[58,0]])
            tagPatches.set(ROM+lookup+off,`R[${dst}]=${typed(0,4,"tag")};`);
    }
    // An upload may substitute a palette tag according to a state byte.
    // The checked loop binds the record type and sentinel; the adjacent
    // variant vectors and the same RAM selector bind the parallel tables.
    const variants=new Map();
    const branch=p=>p+4+((h(p)<<24)>>23);
    for(const p of find(rom,0xffff,0x8808,HEADER+30,rom.length-63)){
        if(!shape(p-12,[0x1c20,0x1c29,0xf000,0xf800,0x2300,0x4900,0x8808,0x4a00,0x4290])||
            !shape(p+8,[0x4800,0x182d,0x1c16,0x00da,0x1850,0x8800,0x42a0])||
            !shape(p+24,[0x3104,0x1851,0x4800,0x7800,0x6809,0x0040,0x1840,0x8800,0x7829,0xf000,0xf800]))continue;
        const upload=tagUploaders.get(target(p-8));
        if(!upload||target(p+42)!==target(p-8))continue;
        const tail=branch(p+22);
        if(![p+66,p+70].includes(tail)||!bounds(tail,22)||
            !shape(tail,[0x1c58,0x0600,0x0e03,0x00d8,0x1840,0x8800,0x42b0])||
            (h(tail+14)&0xff00)!==0xd100||branch(tail+14)!==p+14||
            !shape(tail+16,[0xbc70,0xbc01,0x4700])||
            (h(p+6)&0xff00)!==0xd000||branch(p+6)!==tail+16||
            (h(p+22)&0xff00)!==0xd100||(h(p+46)&0xf800)!==0xe000||
            p+50+((h(p+46)<<21)>>20)!==tail+16)continue;
        const table=literal(p-2),end=literal(p+2),slots=literal(p+8),state=literal(p+28);
        if(!table||!end||!slots||!state||end.value!==upload.stop||
            state.value<EWRAM||state.value>=END||table.value&3)continue;
        const rows=new Map(),keys=new Set(),sources=new Set(),k=table.value-ROM;
        const normal=v=>v!==upload.stop&&(v>>>8)===(upload.stop>>>8);
        let endRow=-1;
        for(let i=0;i<33&&bounds(k+8*i,8);i++){
            const q=k+8*i,key=h(q),src=w(q+4);
            if(key===upload.stop&&h(q+2)===0&&src===0){endRow=q;rows.set(ROM+q,{key,src});break;}
            if(i===32||!normal(key)||h(q+2)!==0||keys.has(key)||(src&1)||src>=table.value||
                !bounds(src-ROM,4))break;
            rows.set(ROM+q,{key,src});keys.add(key);sources.add(src);
        }
        const n=(table.value-Math.max(...sources))/2;
        if(endRow<0||keys.size<2||sources.size<2||!Number.isInteger(n)||n<2||n>8||
            overlaps(k,endRow-k+8,p-12,tail+22-(p-12)))continue;
        const values=new Map();
        for(const src of sources){
            if((table.value-src)%(2*n)||overlaps(src-ROM,2*n,p-12,tail+22-(p-12)))break;
            for(let j=0;j<n;j++){
                const a=src+2*j,v=h(a-ROM);
                if(!normal(v))break;
                values.set(a,v);
            }
        }
        if(values.size!==sources.size*n||![...values.values()].some(k=>upload.sourceTags.has(k)))continue;
        const off=slots.value-ROM,bytes=[];
        if(!bounds(off,4))continue;
        for(let i=0;i<32&&bounds(off+i,2);i++){
            const x=rom.readUInt8(off+i);
            if(x>15)break;
            bytes.push([slots.value+i,x]);
        }
        if(bytes.length<2||bytes.length>=32||!bounds(off+bytes.length,2)||h(off+bytes.length)!==65535||
            overlaps(off,bytes.length+2,k,endRow-k+8))continue;
        const group=variants.get(state.value)??[];
        group.push({p,tail,n,rows,bytes,values,table:table.value,upload:target(p-8)});variants.set(state.value,group);
    }
    const inline=(map,addr,otherwise)=>[...map].reduceRight((z,[k,v])=>`(${addr}==${hex(k)}?${hex(v)}:${z})`,otherwise);
    for(const group of variants.values()){
        if(group.length!==2||group[0].table===group[1].table||group[0].n!==group[1].n||
            group[0].upload!==group[1].upload||group[0].bytes[0][0]!==group[1].bytes[0][0])continue;
        for(const {p,tail,rows,bytes,values} of group){
            const half=(site,reg,out,map)=>tagPatches.set(ROM+site,`R[${out}]=${inline(map,`R[${reg}]`,`g.ldrh(R[${reg}])`)};`);
            const keys=[...rows].map(([a,v])=>[a,v.key]),vectors=[...rows].map(([a,v])=>[a+4,v.src]);
            half(p,1,0,keys);half(p+18,0,0,keys);half(tail+10,0,0,keys);
            half(p+38,0,0,values);
            tagPatches.set(ROM+p+32,`R[1]=${inline(vectors,"R[1]","g.rw(R[1])")};`);
            tagPatches.set(ROM+p+40,`R[1]=${inline(bytes,"R[5]","g.rb(R[5])")};`);
        }
    }
    for(const [a,body] of tagPatches)peekSites.set(a,body);
    // Keep small color-only dual views in a separate budget. They must
    // never exhaust the existing palette plans and disable their callers.
    const allowColorViews=new Set(provedSpritePalettes.filter(row=>row.verifiedColors)
        .map(row=>row.helper+":"+row.source+":"+row.bytes)).size<=16;
    for(const row of [...provedSpritePalettes,...selected]){
        if(row.verifiedColors&&!allowColorViews)continue;
        const contract=origins.get(row.helper-ROM),colorView=row.verifiedColors,
            from=(colorView?row.source&~1:row.source)-ROM,bytes=row.bytes;
        if(!contract||bytes<2||bytes>1024||(bytes&1)||(from&1)||!bounds(from,bytes))continue;
        const key=row.source+":"+bytes;
        if(contract.rows.has(key))continue;
        if(colorView){
            const packed=x=>((x>>>19)&31)|(((x>>>11)&31)<<5)|(((x>>>3)&31)<<10)|((x>>>16)&0x8000);
            if(!(row.source&1)||bytes!==32||colorView.length!==16||
                colorView.some((x,i)=>!Number.isInteger(x)||packed(x)!==h(from+2*i)))continue;
            contract.rows.set(key,{source:row.source,bytes,colors:colorView.slice()});
            continue;
        }
        const rgb=k=>((k&31)<<3)|((k&31)>>>2),colors=[],typed=row.typedWords;
        if(typed&&((from&3)||bytes!==32||typed.length!==8||
            typed.some((word,i)=>!Number.isInteger(word)||word!==w(from+4*i))))continue;
        for(let d=0;d<bytes;d+=2){
            const v=typed?(typed[d>>>2]>>>((d&2)*8))&65535:h(from+d);
            if(!typed&&(v&0x8000))break;
            colors.push(((v&0x8000)<<16)|(rgb(v)<<16)|(rgb(v>>>5)<<8)|rgb(v>>>10));
        }
        if(colors.length!==bytes/2)continue;
        contract.rows.set(key,{source:row.source,bytes,colors});
        if(++entries>256)return {plans:[],sites:new Map(),peekSites:new Map()};
    }
    // A single OBJ shadow slot may be initialized immediately after
    // allocating its tag, rather than through the paired copy routine.
    // Prove the allocator's bounded slot search and the same shadow's
    // upper half before admitting this independently scoped transfer.
    for(const p of find(rom,0xffff,0x0169,HEADER+16,rom.length-14)){
        const f=p-16;
        if(!bounds(f,34)||(h(f)&0xff00)!==0x2000||
            !shape(f+2,[0x0140,0xf000,0xf800,0x1c05,0x062d,0x0e2d,0x4800,0x0169,0x4a00,0x1889,
                0x4a00,0xf000,0xf800,0x1c28,0xf000,0xf800]))continue;
        const alloc=target(f+4),swi=target(f+24);
        if(!shape(alloc,[0xb510,0x0400,0x0c04,0x4800,0xf000,0xf800,0x0600,0x0e02,0x2aff,0xd009,
            0x4900,0x0050,0x1840,0x8004,0x1c10,0xe004])||
            !shape(alloc+40,[0x20ff,0xbc10,0xbc02,0x4708])||literal(alloc+6)?.value!==65535)continue;
        const finder=target(alloc+8);
        if(!shape(finder,[0xb500,0x0400,0x0c02,0x4800,0x7801,0x290f,0xd811,0x4b00,0x0048,0x18c0,0x8800,0x4290,
            0xd106,0x1c08,0xe00a])||!shape(finder+46,[0x290f,0xd9ee,0x20ff,0xbc02,0x4708])||
            literal(finder+14)?.value!==literal(alloc+20)?.value)continue;
        const src=literal(f+14),dst=literal(f+18),ctrl=literal(f+22),from=src?.value-ROM;
        const shadow=[...origins.values()].find(o=>o.swi===swi&&dst?.value===o.a+512);
        if(!shadow||!src||ctrl?.value!==0x04000008||(from&3)||!bounds(from,32)||
            overlaps(from,32,f,34)||overlaps(from,32,alloc,48)||overlaps(from,32,finder,56)||
            [src,dst,ctrl].some(r=>overlaps(from,32,r.slot,4)))continue;
        const colors=[],rgb=k=>((k&31)<<3)|((k&31)>>>2);
        for(let j=0;j<16;j++){
            const x=h(from+2*j);
            if(x&0x8000)break;
            colors.push((rgb(x)<<16)|(rgb(x>>>5)<<8)|rgb(x>>>10));
        }
        if(colors.length!==16)continue;
        const key=src.value+":32";
        if(!shadow.rows.has(key)){shadow.rows.set(key,{source:src.value,bytes:32,colors});entries++;}
        if(entries>256)return {plans:[],sites:new Map(),peekSites:new Map()};
        shadow.allocations??=new Map();
        shadow.allocations.set(ROM+f+29,{key,source:src.value,dest:dst.value});
    }
    // A short literal-only CpuSet call can write a complete bank directly
    // into a shadow proven independently by the mirrored palette wrapper.
    // Keep this inventory separate from the existing wrapper budget.
    const direct=[];
    for(const p of find(rom,0xffff,0x2210,HEADER+4,rom.length-5)){
        if(!shape(p-4,[0x4800,0x4900,0x2210,0xf000,0xf800]))continue;
        const src=literal(p-4),dst=literal(p-2),swi=target(p+2),from=(src?.value??0)-ROM;
        if(!src||!dst||(from&1)||!bounds(from,32)||src.slot===dst.slot||
            overlaps(from,32,p-4,10)||overlaps(from,32,swi,4)||
            [src.slot,dst.slot].some(q=>q<p+6||overlaps(from,32,q,4)))continue;
        const contracts=[...origins.values()].filter(c=>c.swi===swi&&[c.a,c.b].some(base=>
            dst.value>=base&&dst.value<=base+992&&((dst.value-base)&31)===0));
        if(contracts.length!==1)continue;
        const c=contracts[0],halfwords=Array.from({length:16},(_,i)=>h(from+2*i));
        if(halfwords.some(v=>v&0x8000)||overlaps(from,32,c.start,46))continue;
        const rgb=x=>((x&31)<<3)|((x&31)>>>2),colors=halfwords.map(v=>rgb(v)<<16|rgb(v>>>5)<<8|rgb(v>>>10));
        direct.push({c,link:ROM+p+7,source:src.value,dest:dst.value,colors});
    }
    if(direct.length<=16)for(const {c,link,source,dest,colors} of direct){
        const key=source+':32';
        if(!c.rows.has(key))c.rows.set(key,{source,bytes:32,colors});
        (c.directCopies??=new Map()).set(link,{key,source,dest});
    }
    // A literal selector may obtain one bank from that same verified
    // finite getter before calling CpuSet directly. It does not grant
    // reads of any unselected bank or any mirrored-wrapper path.
    const directGetter=[];
    for(const p of find(rom,0xffff,0x2210,HEADER+8,rom.length-5)){
        if(!bounds(p-8,14)||(h(p-8)&0xff00)!==0x2000||
            !shape(p-6,[0xf000,0xf800,0x4900,0x2210,0xf000,0xf800]))continue;
        const q=target(p-6),getter=bankGetter(q),dst=literal(p-2),swi=target(p+2),index=h(p-8)&255;
        if(!getter||!dst||index>=getter.count||getter.root<q||getter.proof.unprovedTransferEntry)
            continue;
        const {source,root,proof}=getter,from=source.value-ROM+32*index,bytes=32;
        if(dst.slot<p+6||overlaps(from,bytes,p-8,14)||overlaps(from,bytes,swi,4)||
            overlaps(from,bytes,q,root+10-q)||[dst.slot,source.slot].some(s=>overlaps(from,bytes,s,4))||
            proof.targets.some(t=>t<ROM+q||t>=ROM+root)||
            overlaps(from,bytes,proof.table-ROM,4*getter.count))continue;
        const contracts=[...origins.values()].filter(c=>c.swi===swi&&[c.a,c.b].some(base=>
            dst.value>=base&&dst.value<=base+992&&((dst.value-base)&31)===0));
        if(contracts.length!==1)continue;
        const c=contracts[0],halfwords=Array.from({length:16},(_,i)=>h(from+2*i));
        if(halfwords.some(v=>v&0x8000)||overlaps(from,bytes,c.start,46))continue;
        const rgb=x=>((x&31)<<3)|((x&31)>>>2),colors=halfwords.map(v=>rgb(v)<<16|rgb(v>>>5)<<8|rgb(v>>>10));
        directGetter.push({c,link:ROM+p+7,source:ROM+from,dest:dst.value,colors,bytes});
    }
    if(directGetter.length<=16)for(const {c,link,source,dest,colors,bytes} of directGetter){
        const key=source+":"+bytes;
        (c.directCopies??=new Map()).set(link,{key,source,dest,colors,bytes});
    }
    for(const c of origins.values())if(c.rows.size||c.directCopies?.size){
        if(!wrappers.has(c.swi))wrappers.set(c.swi,[]);
        wrappers.get(c.swi).push(c);
    }
    for(const [pc,variants] of wrappers){
        const id=plans.push(variants)-1;
        sites.set(ROM+pc,`NativePaletteBufferCopy.transfer${id}(g)`);
    }
    for(const start of find(rom,0xffff,0x1809,HEADER+14,rom.length-34)){
        let origin,baseReg;
        if(shape(start-10,[0x4a00,0x4c00,0x4900,0x20f1,0x0040,0x1809,0x1812,0x2304,
            0x89a0,0x8010,0x89a0,0x8008,0x3102,0x3202,0x3b01,0x2b00,0xdaf6])){
            origin=[start-10,start-8,start-6];baseReg=12;
        }else if(shape(start-14,[0x2300,0x4a00,0x4800,0x4900,0x1c84,0x20f1,0x0040,0x1809,0x1812,
            0x8820,0x8010,0x8820,0x8008,0x3402,0x3102,0x3202,0x3301,0x2b04,0xddf5])){
            origin=[start-14+2,start-14+4,start-14+6];baseReg=0;
        }else continue;
        const [dst,src,backup]=origin.map(literal);
        if(!dst||!src||!backup)continue;
        for(const [i,variants] of plans.entries()){
            const match=variants.find(v=>v.a===dst.value&&v.b===backup.value&&
                [...v.rows.values()].some(r=>r.source===src.value&&r.bytes>=16));
            if(!match)continue;
            if(!match.peeks)match.peeks=new Set();
            match.peeks.add(src.value);
            const first=start+(baseReg===12?6:4);
            for(const offset of [0,4])peekSites.set(ROM+first+offset,
                `R[0]=NativePaletteBufferCopy.peek${i}(g,R[4]+${baseReg},${hex(src.value)},R[2],R[1]);`);
            break;
        }
    }
    return {plans,sites,peekSites};
}

// SDK luminance effects may quantize an already-clamped RGB15 gray value.
// Recompute only the recognized six level mapping, never arbitrary bytes.
function prepareGray(rom){
    const sites=new Map(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),fits=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const prefix=[0xb5f0,0x1c04,0x0409,0x0c09,0x2900,0xd023,0x261f,0x4f00,0x1c0d,0x8821,0x221f,0x400a,
        0x0409,0x0d4b,0x4033,0x0e89,0x4031,0x204c,0x4342,0x2097,0x4358,0x1812,0x00c8,0x1a40,0x0080,0x1840,
        0x1812,0x1212,0x2a1f,0xd900,0x221f,0x19d0,0x7802,0x0290,0x0151,0x4308,0x4310,0x8020,0x3402,0x3d01,
        0x2d00,0xd1de,0xbcf0,0xbc01,0x4700];
    if(!fits(HEADER,90))return sites;
    for(const q of find(rom,0xffff,0x19d0,HEADER+62,rom.length-28+1)){
        const p=q-62;
        if(!fits(p,90)||prefix.some((v,i)=>(h(p+2*i)&(i===7?0xff00:0xffff))!==v))continue;
        const ptr=((p+18)&~3)+4*(h(p+14)&255);
        if(!fits(ptr,4)||overlaps(ptr,4,p,90))continue;
        const base=w(ptr),off=base-ROM,expected=i=>Math.min(31,Math.floor((32*Math.floor(i/5)+3)/6));
        if(!fits(off,32)||overlaps(off,32,p,90)||overlaps(off,32,ptr,4))continue;
        if(!Array.from({length:32},(_,i)=>rom.readUInt8(off+i)===expected(i)).every(Boolean))continue;
        sites.set(ROM+q+2,`R[2]=g.quantizedLuma(R[0],${hex(base)});`);
    }
    return sites;
}

// Some palette selectors compute a pointer from a bounded Thumb switch and
// use just the last RGB555 color as the fade target. Lower that member, not
// the whole palette bank, after linking the accessor to the blend routine.
function prepareFadeColors(rom){
    const sites=new Map(),colors=new Map(),dispatch=require("./local-thumb-dispatch").inspect,
        h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),good=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const shape=(p,a)=>!(p&1)&&good(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>good(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=p=>{
        const q=((p+4)&~3)+4*(h(p)&255);
        return good(q,4)?w(q):null;
    };
    for(const p of find(rom,0xffff,0x8bc2,HEADER+6,rom.length-20)){
        const f=bl(p-4),blend=bl(p+14);
        if(!shape(p-6,[0x2002])||(h(p+2)&0xff00)!==0x4800||
            !shape(p+4,[0x2101,0x4249,0x9200])||
            !(shape(p+10,[0x2200,0x2310])||shape(p+10,[0x2210,0x2300]))||
            !shape(blend,[0xb5f0,0x4647,0xb480,0x1c04,0x9806,0x0609,0x0e0e,0x0612,0x0e12,0x4694,0x061b,0x0e1f])||
            !shape(f,[0xb500,0x0600,0x0e00,0x2804]))continue;
        const sw=dispatch(rom,f+16);
        if(!sw||sw.targets.length!==5||sw.rd!==0||!(sw.fallback>=sw.targets[0]))continue;
        const t=sw.targets.map(x=>x-ROM),tail=t[4]+2;
        if(!shape(tail,[0x0040])||!good(tail+2,2)||(h(tail+2)&0xff00)!==0x4900||
            !shape(tail+4,[0x1840,0xbc02,0x4708]))continue;
        if(t.some((q,i)=>!shape(q,[0x2000+16*i])||(i<4&&(!good(q+2,2)||(h(q+2)&0xf800)!==0xe000||
            q+6+((h(q+2)<<21)>>20)!==tail))))continue;
        const base=lit(tail+2),start=base-ROM;
        if((base&3)||!good(start,160)||colors.size>=128)continue;
        const bank=Array.from({length:80},(_,i)=>h(start+2*i));
        if(bank.some(x=>x>32767)||!bank.some(Boolean))continue;
        for(let i=0;i<5;i++)colors.set(base+32*i+30,bank[16*i+15]);
        sites.set(ROM+p,"R[2]=NativePaletteBufferCopy.fadeColor(g,R[0]);");
    }
    return {sites,colors};
}

// Direct color selectors differ from whole-palette fade selectors: they
// read one halfword and pass it to a verified RGB15 channel blend. Only
// lower the productive prefix of a corroborated color table; the black or
// non-RGB15 boundary and every unrecognized address retain the normal read.
function prepareIndexedFadeColors(rom){
    const sites=new Map(),plans=[],groups=new Map(),cores=new Map(),
        h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,a)=>ok(p,a.length*2)&&a.every((x,i)=>h(p+2*i)===x);
    const bl=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const ram=p=>p>=EWRAM&&p+1024<=END&&(p&1)===0;
    const lit=(p,r)=>ok(p,2)&&(h(p)&0xff00)===(0x4800|(r<<8))?((p+4)&~3)+4*(h(p)&255):-1;
    function verified(p){
        if(cores.has(p))return cores.get(p);
        const a=lit(p+38,0),b=lit(p+42,1);
        const valid=eq(p,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb081,0x0400,0x0c00,0x4680,
            0x0409,0x0c09,0x468c,0x0612,0x0e17,0x4668,0x8003,0x2600,0x4566])&&
            eq(p+46,[0x4640,0x1835,0x042d,0x0bed,0x4651,0x1868,0x6803,0x06dc,0x059a,0x045b,
            0x444d,0x0ee4,0x9900,0x06c8,0x0ec0,0x1b00,0x4378,0x1100,0x1824,0x0ed2,0x0588,0x0ec0,
            0x1a80,0x4378,0x1100,0x1812,0x0152,0x4314,0x0edb,0x0449,0x0ec9,0x1ac9,0x1c08,
            0x4378,0x1100,0x181b,0x029b,0x431c,0x802c,0x1c70,0x0400,0x0c06,0x4566,0xd3d3,
            0xb001,0xbc38,0x4698,0x46a1,0x46aa,0xbcf0,0xbc01,0x4700])&&
            eq(p+36,[0xd22f])&&eq(p+40,[0x4682])&&eq(p+44,[0x4689])&&ok(a,4)&&ok(b,4)&&
            !overlaps(a,4,p,150)&&!overlaps(b,4,p,150)&&ram(w(a))&&ram(w(b))&&w(b)===w(a)+1024;
        cores.set(p,valid);
        return valid;
    }
    for(const p of find(rom,0xffff,0x880b,HEADER+8,rom.length-11)){
        if(!eq(p+2,[0x2110]))continue;
        let style=-1,reg,at;
        if(eq(p-2,[0x1889])&&(h(p-4)&0xffc7)===0x0041&&
            (eq(p+4,[0x2200])||eq(p+4,[0x2210]))){
            at=lit(p-6,2);style=h(p+4)&255;reg=2;
        }else if(eq(p-2,[0x18c9])&&(h(p-4)&0xffc7)===0x0041&&(h(p-8)&0xffc7)===0x7a02){
            at=lit(p-6,3);style=32;reg=3;
        }else continue;
        const dest=bl(p+(reg===2?6:4));
        if(!ok(at,4)||overlaps(at,4,p-8,18)||!verified(dest))continue;
        const base=w(at)-ROM;
        if((base&1)||!ok(base,8)||overlaps(base,8,at,4)||overlaps(base,8,p-8,18)||overlaps(base,8,dest,150))continue;
        if(!groups.has(base))groups.set(base,[]);
        groups.get(base).push({p,at,style,dest});
    }
    for(const [base,readers] of groups){
        if(plans.length>=16||![0,16,32].every(style=>readers.some(x=>x.style===style)))continue;
        const data=[];
        for(let i=0;i<=32&&ok(base+2*i,2);i++){
            const value=h(base+2*i);
            if(!value||value>=0x8000){
                if(i<3||readers.some(r=>overlaps(base,2*i,r.at,4)||overlaps(base,2*i,r.p-8,18)||
                    overlaps(base,2*i,r.dest,150)))break;
                const j=plans.push({base:ROM+base,data})-1;
                for(const r of readers)sites.set(ROM+r.p,`R[3]=NativePaletteBufferCopy.indexedFade${j}(g,R[1]);`);
                break;
            }
            if(i===32)break;
            data.push(value);
        }
    }
    return {sites,plans};
}

// An unrolled loop alone does not prove the extent of its palette. Follow
// its spilled destination and limit back to their constant producers.
function prepareUnrolledRows(rom){
    const sites=new Map(),rows=new Map(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,a)=>ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const lastStore=(p,slot,floor)=>{
        const stop=floor??Math.max(HEADER,p-4096);
        for(let q=p-2;q>=stop;q-=2){
            const op=h(q);
            if((op&0xf8ff)===(0x9000|slot))return {at:q,reg:op>>>8&7};
            if((op&0xff00)===0xb500)return null;
        }
        return null;
    };
    function largeFrame(p){
        // The alternate allocation can use a larger stack frame with
        // constants spilled near entry. Recognize the literal negative frame
        // allocation specifically. Its slots are still rechecked live.
        for(let q=p-8;q>=Math.max(HEADER,p-0x4000);q-=2){
            if((h(q)&0xff00)!==0xb500)continue;
            if(!eq(q+2,[0xaf03])||(h(q+4)&0xf800)!==0x4800)return null;
            const r=h(q+4)>>>8&7;
            if(!eq(q+6,[0x4485|(r<<3)]))return null;
            const ref=((q+8)&~3)+4*(h(q+4)&255);
            if(!ok(ref,4)||overlaps(ref,4,q,8))return null;
            const delta=w(ref)|0;
            return delta<=-1024&&delta>=-0x4000&&(delta&3)===0?{start:q,ref}:null;
        }
        return null;
    }
    const mov=(p,r)=>ok(p,2)&&(h(p)&0xff00)===(0x2000|(r<<8))?h(p)&255:null;
    function limitAt(p,floor){
        const slot=h(p)&255,limit=lastStore(p,slot,floor);
        if(!limit)return null;
        const {at,reg}=limit,n=mov(at-2,reg);
        if(n!==null)return n;
        // SUBS immediate applied to a spilled (MOVS imm << 3) value.
        if(reg!==0||!ok(at-4,4)||(h(at-2)&0xff00)!==0x3800||(h(at-4)&0xff00)!==0x9800)return null;
        const base=lastStore(at-4,h(at-4)&255,floor);
        if(!base||base.reg!==1)return null;
        // Only cross stack traffic and arithmetic that cannot clobber r1,
        // SP or control flow. Distances and local stack slots may vary.
        const preservesR1=op=>{
            if((op&0xf800)===0x4800||(op&0xf800)===0x9800)return (op>>>8&7)!==1;
            if((op&0xf800)===0x9000)return true;
            if((op&0xe000)===0x0000)return (op&7)!==1;
            return false;
        };
        let shift=base.at-2;
        const bound=Math.max(HEADER,shift-96);
        for(;shift>=bound&&!eq(shift,[0x00c1]);shift-=2)if(!preservesR1(h(shift)))return null;
        if(shift<bound||!ok(shift-2,4)||(h(shift-2)&0xff00)!==0x9800)return null;
        const producer=lastStore(shift-2,h(shift-2)&255,floor);
        if(!producer||producer.reg!==0)return null;
        const operand=mov(producer.at-2,0);
        return operand===null?null:(operand<<3)-(h(at-2)&255);
    }
    for(const [first,row,limit] of [[0x5b60,5,6],[0x5ba0,6,5]])
    for(const p of find(rom,0xffff,first,HEADER+6,rom.length-76)){
        if((h(p-6)&0xff00)!==0x9b00||(h(p-4)&0xff00)!==0x4c00||(h(p-2)&0xff00)!==(0x9800|(limit<<8))||
            !eq(p+2,[0x5218|(row<<6),0x1818|(row<<6),0x1821|(row<<6)])||
            !eq(p+68,[0x3020|(row<<8),0x4280|(row<<3)|limit,0xd1da]))continue;
        const members=[];
        for(let i=1;i<16;i++){
            const reg=i===15?1:2,at=p+4+4*i;
            if(!eq(at,[0x8808|(i<<6)|reg,0x8000|(i<<6)|reg]))break;
            members.push({at,reg,i});
        }
        if(members.length!==15)continue;
        const slot=((p+0)&~3)+4*(h(p-4)&255),data=ok(slot,4)?w(slot):null,off=data-ROM;
        const frame=row===6?largeFrame(p):null,floor=frame?frame.start+8:null;
        const bytes=limitAt(p-2,floor),dst=lastStore(p-6,h(p-6)&255,floor);
        if(!dst||dst.reg!==0||!eq(dst.at-2,[0x0600]))continue;
        const destMov=dst.at-4-((h(dst.at-4)&0xff00)===0x9000?2:0);
        if(mov(destMov,0)!==5)continue;
        if(data===null||(data&1)||!bytes||(bytes&31)||bytes>512||bytes<32||!ok(off,bytes)||
            overlaps(off,bytes,frame?frame.start:p-6,p+76-(frame?frame.start:p-6))||
            (frame&&overlaps(off,bytes,frame.ref,4))||overlaps(off,bytes,slot,4)||rows.size>=64)continue;
        const asset=Array.from({length:bytes/2},(_,i)=>h(off+2*i));
        if(asset.some(v=>v>32767)||rows.has(data)&&rows.get(data).length!==asset.length)continue;
        rows.set(data,asset);
        const emitRead=(reg,address)=>`R[${reg}]=NativePaletteBufferCopy.unrolledColor(g,${address},R[3],R[4],R[${row}],R[${limit}]);`;
        sites.set(ROM+p,emitRead(0,`R[4]+R[${row}]`));
        for(const v of members)sites.set(ROM+v.at,emitRead(v.reg,`R[1]+${v.i*2}`));
    }
    return {sites,rows};
}

function emit(dir,plans,fadeColors=new Map(),unrolled=new Map(),indexedFade=[]){
    const lines=["package com.gba2apk.game;","final class NativePaletteBufferCopy {"];
    for(const [i,p] of plans.entries()){
        const rows=new Map();
        for(const variant of p)for(const [key,row] of [...variant.rows,
            ...[...(variant.directCopies?.values()??[])].filter(x=>x.colors).map(x=>[x.key,x])]){
            if(rows.has(key))continue;
            const index=rows.size;
            rows.set(key,{row,index});
            lines.push(`    private static final int[] RGB${i}_${index}=colors${i}_${index}();`,
                `    private static int[] colors${i}_${index}(){return new int[]{${row.colors.map(hex).join(",")}};}`);
        }
        if(p.some(v=>v.peeks&&v.peeks.size)){
            lines.push(`    static int peek${i}(Game g,int p,int source,int a,int b){int d=p-source;`,
                "        if((d&1)!=0||d<0||(a&1)!=0||b!=a+1024)return g.ldrh(p);");
            for(const variant of p)for(const source of variant.peeks||[]){
                const match=[...variant.rows.values()].filter(x=>x.source===source).sort((a,b)=>b.bytes-a.bytes)[0],
                    index=rows.get(source+":"+match.bytes).index;
                lines.push(`        if(source==${hex(source)}&&d<${match.bytes}&&a>=${hex(variant.a)}&&a<${hex(variant.a+1024)}){`,
                    `            int x=RGB${i}_${index}[d>>>1];return ((x>>>19)&31)|(((x>>>11)&31)<<5)|(((x>>>3)&31)<<10)|((x>>>16)&0x8000);}`);
            }
            lines.push("        return g.ldrh(p);","    }");
        }
        lines.push(`    static boolean transfer${i}(Game g){`,"        int[] r=g.R;");
        for(const variant of p)for(const [link,row] of variant.directCopies??[]){
            lines.push(`        if(r[14]==${hex(link)}&&r[0]==${hex(row.source)}&&r[1]==${hex(row.dest)}&&r[2]==16){`,
                `            writeProvedColors(g,r[0],r[1],RGB${i}_${rows.get(row.key).index});return true;}`);
        }
        for(const variant of p)for(const [link,row] of variant.allocations??[]){
            lines.push(`        if(r[14]==${hex(link)}&&r[0]==${hex(row.source)}&&r[2]==0x04000008&&`,
                `           r[5]>=0&&r[5]<16&&r[1]==${hex(row.dest)}+32*r[5]){`,
                `            writeColors(g,r[1],RGB${i}_${rows.get(row.key).index});return true;}`);
        }
        lines.push("        if(r[0]!=r[6]||r[2]!=r[5]||r[2]<1||r[2]>512||(r[1]&1)!=0)return false;",
            "        int start;","        switch(r[14]){");
        for(const variant of p)for(const [j,link] of variant.links.entries()){
            const base=hex(j?variant.b:variant.a);
            lines.push(`        case ${hex(link)}:start=${base};`,
                `            if(r[1]!=${j?"r[4]":"start+r[4]"})return false;`,"            break;");
        }
        lines.push("        default:return false;","        }",
            "        if(r[1]<start||r[1]>start+1024-2*r[2])return false;",
            "        int[] rgb=null;");
        for(const variant of p)for(const [key,row] of variant.rows){
            lines.push(`        if((r[14]==${hex(variant.links[0])}||r[14]==${hex(variant.links[1])})&&`,
                `            r[0]==${hex(row.source)}&&r[2]==${row.bytes/2})rgb=RGB${i}_${rows.get(key).index};`);
        }
        lines.push("        if(rgb==null)return false;",
            "        writeColors(g,r[1],rgb);return true;","    }");
    }
    if(plans.some(p=>p.some(v=>v.directCopies?.size)))lines.push(
        "    private static void writeProvedColors(Game g,int source,int dest,int[] colors){",
        "        for(int n=0;n<colors.length;n++){int x=colors[n];",
        "            int packed=((x>>>19)&31)|(((x>>>11)&31)<<5)|(((x>>>3)&31)<<10)|((x>>>16)&0x8000);",
        "            g.wh(dest+2*n,g.readProvedCartHalf(source+2*n,packed));",
        "        }","    }");
    if(plans.length)lines.push("    private static void writeColors(Game g,int dest,int[] colors){",
        "        for(int n=0;n<colors.length;n++){int x=colors[n];",
        "            int packed=((x>>>19)&31)|(((x>>>11)&31)<<5)|(((x>>>3)&31)<<10)|((x>>>16)&0x8000);",
        "            g.wh(dest+2*n,packed);","        }","    }");
    if(fadeColors.size){
        lines.push("    static int fadeColor(Game g,int p){switch(p){");
        for(const [address,color] of fadeColors)lines.push(`        case ${hex(address-30)}:return ${hex(color)};`);
        lines.push("        }return g.ldrh(p+30);","    }");
    }
    for(const [i,t] of indexedFade.entries()){
        lines.push(`    private static final int[] INDEXED_FADE${i}={${t.data.map(hex).join(",")}};`,
            `    static int indexedFade${i}(Game g,int p){int offset=p-${hex(t.base)};`,
            `        if(offset>=0&&(offset&1)==0&&offset<${2*t.data.length})return INDEXED_FADE${i}[offset/2];`,
            "        return g.ldrh(p);","    }");
    }
    if(unrolled.size){
        lines.push("    static int unrolledColor(Game g,int p,int d,int base,int row,int bytes){if(d==0x05000000&&(p&1)==0&&(row&31)==0&&row>=0&&row<bytes){");
        for(const [a,r] of unrolled)
            lines.push(`        if(base==${hex(a)}&&bytes==${r.length*2}&&p>=base+row&&p<base+row+32)return ROW${a}[(p-base)/2];`);
        lines.push("        }return g.ldrh(p);","    }");
        for(const [a,r] of unrolled)lines.push(`    private static final int[] ROW${a}={${r.map(hex).join(",")}};`);
    }
    lines.push("}");
    fs.writeFileSync(path.join(dir,"NativePaletteBufferCopy.java"),lines.join("\n")+"\n",{flag:"wx"});
}
module.exports={prepare,prepareGray,prepareFadeColors,prepareIndexedFadeColors,prepareUnrolledRows,emit};
