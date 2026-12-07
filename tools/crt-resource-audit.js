"use strict";

// Diagnostic discovery only. Neither a byte pattern nor a discovered
// catalog grants permission to dispatch code or to materialize its bank.
const ROM=0x08000000;
const interworking=require("./copied-interworking-proof");
const {copyArguments,literal:thumbLiteral}=require("./thumb-provenance");
const candidateOffsets=require("./halfword-candidates");
const fits=(p,n,end)=>p>=0xc0&&p+n<=end;
const overlaps=(a,n,b,m)=>a<b+m&&b<a+n;
const sourceBytes=r=>r.role==="fill"?4:r.bytes;

function crtRegions(rom) {
    const limit=Math.min(rom.length,0x02000000), rows=[], seen=new Set();
    const w=p=>rom.readUInt32LE(p);
    if(limit<0xd4)return rows;
    const sites=typeof rom.matchWords==="function"?rom.matchWords(0xe8b40007,0xc4,limit-15,524288):[];
    if(typeof rom.matchWords!=="function")
        for(let p=0xc4;p+16<=limit;p+=4)if(w(p)===0xe8b40007){
            if(sites.length>=524288)return rows;
            sites.push(p);
        }
    for(const site of sites){
        const pc=site-4,adr=w(pc);
        if(![0xe24f4000,0xe28f4000].includes((adr&0xfffff000)>>>0)||
            w(pc+8)!==0xe3500000||
            w(pc+12)!==0x1f0b0000||w(pc+16)!==0x1afffffb)continue;
        const rotate=(adr>>>8&15)*2, imm=adr&255;
        const step=(imm>>>rotate|imm<<(32-rotate))>>>0;
        const table=pc+8+((adr&0x00800000)?step:-step);
        if((table&3)||!fits(table,12,limit)||seen.has(table))continue;
        const found=[];let terminated=false,valid=true;
        for(let i=0;i<24;i++){
            const off=table+i*12;
            if(!fits(off,12,limit)){valid=false;break;}
            const source=w(off),dest=w(off+4),control=w(off+8);
            if(source===0){terminated=dest===0&&control===0;break;}
            const bytes=(control&0x1fffff)*4, region=dest>>>24;
            const role=(control&0x01000000)?"fill":"copy";
            const length=role==="fill"?4:bytes;
            if(((control&0xfee00000)>>>0)!==0x84000000||((source|dest)&3)||
                (region!==2&&region!==3&&region!==6)||
                (region===2?dest<0x02000000||dest+bytes>0x02040000:
                 region===3?dest<0x03000000||dest+bytes>0x03007ffc:
                 dest<0x06000000||dest+bytes>0x06018000)||
                !fits(source-ROM,length,limit)){
                valid=false;break;
            }
            found.push({source,destination:dest,bytes,role,control,call:ROM+pc+12,
                table:ROM+table,tableRow:ROM+off});
        }
        if(!valid||!terminated||!found.length)continue;
        if(found.some((r,i)=>r.bytes&&found.slice(0,i).some(s=>s.bytes&&
            overlaps(r.destination,r.bytes,s.destination,s.bytes))))continue;
        seen.add(table);
        for(const row of found)rows.push(row);
        if(rows.length>=128)break;
    }
    return rows;
}

function inspectFramePattern(rom,regions,consumer) {
    const pc=(consumer&~1)-ROM, h=p=>rom.readUInt16LE(p), w=p=>rom.readUInt32LE(p);
    const inProvider=(p,n)=>regions.some(r=>overlaps(p,n,r.source,sourceBytes(r)));
    if(!(consumer&1)||!fits(pc,0x2a,rom.length)||inProvider(pc+ROM,0x2a))return null;
    const code=(off,op)=>h(pc+off)===op;
    if(!code(0,0xb5f8)||!code(6,0x6834)||!code(8,0x682b)||!code(10,0x429c)||
        !code(12,0xd100)||(h(pc+14)&0xf800)!==0xe000||
        (h(pc+16)&0xff00)!==0x2c00||(h(pc+18)&0xff00)!==0xd000||
        !code(22,0x00e1)||!code(24,0x58ca)||!code(26,0x185b)||!code(28,0x685f)||
        !code(32,0x6811)||!code(34,0x681b)||!code(36,0x18c9)||!code(40,0x7910))return null;
    const lit=(off,r)=>{
        const ins=h(pc+off);
        if((ins&0xff00)!==(0x4800|r<<8))return null;
        const at=((pc+off+4)&~3)+4*(ins&255);
        return at>=pc+0x2a&&fits(at,4,rom.length)&&!inProvider(at+ROM,4)?w(at):null;
    };
    const selected=lit(2,6),previous=lit(4,5),table=lit(20,3),clock=lit(30,3);
    const sentinel=h(pc+16)&255,count=sentinel-1, at=table-ROM;
    if([selected,previous,table,clock].some(x=>x===null)||(selected|previous|table|clock)&3||
        new Set([selected,previous,clock]).size!==3||count<2||count>64||!fits(at,8*count,rom.length)||
        overlaps(at,8*count,pc,0x2a)||inProvider(table,8*count))return null;
    const inside=(r,p,n)=>p>=r.destination&&p+n<=r.destination+r.bytes;
    const owners=regions.filter(r=>r.role==="copy"&&r.destination>>>24===3&&
        inside(r,selected,4)&&inside(r,previous,4)&&inside(r,clock,4));
    if(owners.length!==1)return null;
    const bank=owners[0],src=bank.source-ROM;
    if(!fits(src,bank.bytes,rom.length))return null;
    const before=address=>w(src+address-bank.destination);
    if([selected,previous].some(address=>before(address)!==sentinel&&before(address)>=count))return null;
    let last=null,end=null,total=0;
    const rows=[];
    for(let i=0;i<count;i++){
        const address=w(at+8*i),size=w(at+8*i+4),length=8*size;
        if((address&3)||size<1||size>64||!inside(bank,address,length)||
            address<Math.max(selected,previous,clock)+4||(last!==null&&address+length!==last)||
            total+size>1024||regions.some(r=>r!==bank&&overlaps(r.destination,r.bytes,address,length)))return null;
        if(i===0)end=address+length;
        last=address;total+=size;
        const parts=[];
        for(let j=0;j<size;j++){
            const duration=before(address+8*j),duty=before(address+8*j+4);
            if(duration<1||duration>255||duty>8)return null;
            parts.push({duration,duty});
        }
        rows.push({address,parts});
    }
    return {consumer,table,sentinel,selected,previous,clock,bank:bank.destination,
        source:bank.source,begin:last,end,total,rows};
}

function audit(rom) {
    const regions=crtRegions(rom), catalogs=[];
    if(regions.length)for(const pc of candidateOffsets(rom,0xffff,0xb5f8,0xc0,
            Math.max(0xc0,Math.min(rom.length,0x02000000)-0x29))){
        const hit=inspectFramePattern(rom,regions,ROM+pc+1);
        if(hit){
            const plan=Object.assign({},hit,{entries:hit.rows.length,parts:hit.total,status:"structurally-typed-not-emitted"});
            delete plan.rows;delete plan.total;
            catalogs.push(plan);
            if(catalogs.length===32)break;
        }
    }
    return {scope:"structural evidence only; reachability, runtime writers and game completeness not proved",
        regions,catalogs,ramCodeCandidates:inspectCrtRamCode(rom,regions)};
}

// The release planner has stricter limits than the diagnostic. Report why a
// large linker section is not ready instead of treating it as either opaque
// data or an executable image. Never use these findings as dispatch seeds.
function inspectCrtRamCode(rom,regions){
    const classify=require("./cpuset-bank-audit").classify;
    const candidates=[];
    let diagnosedBytes=0,scans=0;
    for(const row of regions){
        const memoryRegion=row.destination>>>24;
        if(row.role!=="copy"||!row.bytes||(memoryRegion!==2&&memoryRegion!==3))continue;
        const {source,destination,bytes,control,tableRow}=row;
        const result={tableRow,source,destination,bytes};
        candidates.push(result);
        if(bytes>0x8000||diagnosedBytes+bytes>0x40000){
            result.status="diagnostic-budget-exceeded";continue;
        }
        diagnosedBytes+=bytes;
        let zero=true;
        for(let p=source-ROM;p<source-ROM+bytes;p+=4)
            if(rom.readUInt32LE(p)!==0){zero=false;break;}
        if(zero){result.status="zero-filled-copy";continue;}
        if(scans>=24){result.status="diagnostic-budget-exceeded";continue;}
        scans++;
        const entryPoints=exportedRamEntries(rom,source,destination,bytes);
        if(!entryPoints.length){result.status="no-recognized-control-flow-anchors";continue;}
        const code=classify(rom,{source,dest:destination,bytes,control,entryPoints});
        result.status=code.findings.length?"candidate-with-unresolved-control-flow":"candidate-with-decoded-control-flow";
        result.anchors=entryPoints.map(target=>({address:(target&~1)>>>0,isa:target&1?"Thumb":"ARM"}));
        result.codeBytes=code.reachableCodeBytes;
        result.literalBytes=code.literalBytes;
        result.unclassifiedBytes=code.unclassifiedBytes;
        result.findings=code.findings;
        result.unresolved=code.unresolved.sort((a,b)=>a-b);
        if(code.nonReturningCalls.length)result.nonReturningCalls=code.nonReturningCalls;
        result.withinTranslationSizeLimit=bytes>=16&&bytes<=0x2000;
    }
    return candidates;
}
// A row is recognized only if its semantics can be reconstructed. The
// diagnostic closed plan still rejects any unknown row. Detached execution
// may preserve known rows, but stops at the first unclassified copy.
// A boot copy can carry library reentrancy metadata alongside other
// initialized records. Require independent wrappers loading the same slot,
// and verify that its standard stream objects point into a real zero-fill.
function reentrancySlots(rom){
    const slots=new Map(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    for(const p of candidateOffsets(rom,0xffff,0x0001,0xc4,rom.length-13)){
        const lit=h(p-2),hi=h(p+4),lo=h(p+6);
        if(h(p-4)!==0xb510||(lit&0xff00)!==0x4b00||h(p+2)!==0x6818||
            (hi&0xf800)!==0xf000||(lo&0xf800)!==0xf800||
            h(p+8)!==0xbc10||![0xbc01,0xbc02].includes(h(p+10))||
            h(p+12)!==(h(p+10)===0xbc01?0x4700:0x4708))continue;
        const pool=((p+2)&~3)+4*(lit&255),target=p+8+((hi<<21)>>9)+2*(lo&2047);
        if(pool<p+14||pool+4>rom.length||target<0xc0||target+2>rom.length||
            (h(target)&0xff00)!==0xb500)continue;
        const address=w(pool);
        if((address&3)||!((address>=0x02000000&&address+20<=0x02040000)||
            (address>=0x03000000&&address+20<=0x03008000)))continue;
        const set=slots.get(address)||new Set();
        set.add(target);slots.set(address,set);
    }
    return [...slots].filter(([,targets])=>targets.size>=2).map(([address])=>address);
}

// A nullable pointer slot is an initialized data word, not an instruction
// or arbitrary RAM prefix. Prove the stack-spilled address, exact load,
// null branch, and the guarded pointer's indexed field use.
// xoshiro128++ state is four writable guest words. The Thumb routine
// loads/stores them through the same base; ARM7TDMI aligns each word
// transfer down without normalizing the register/writeback itself.
function xoshiroStartupStates(rom,row){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const head=[0xb4f0,0x4e09,0xce1e,0x1908,0x2719,0x41f8,0x1840,0x0255,
        0x404b,0x4054,0x405a,0x4061,0x406b,0x2715,0x41fc,0x3e10,0xc61e,0xbcf0,0x4770];
    const source=row.source-ROM,start=row.destination,end=start+row.bytes,result=new Set();
    if((start&3)||start<0x03000000||end>0x03007ffc)return result;
    const candidates=rom.matchHalfwords?rom.matchHalfwords(0xffff,head[0],0xc0,rom.length-45):
        (function*(){for(let p=0xc0;p+46<=rom.length;p+=2)if(h(p)===head[0])yield p;})();
    for(const p of candidates){
        if(p+46>rom.length||p<source+row.bytes&&source<p+46||!head.every((op,i)=>h(p+2*i)===op))continue;
        const pool=((p+6)&~3)+4*(h(p+2)&255), base=(w(pool)&~3)>>>0;
        if(pool<p+38||pool+4>p+46||base<start||base+16>end)continue;
        result.add(base);
        if(result.size>16)return new Set();
    }
    const sorted=[...result].sort((a,b)=>a-b);
    return sorted.some((x,i)=>i&&x<sorted[i-1]+16)?new Set():result;
}
// Mixed .data copies may initialize a mutable keypad-repeat record.
// Prove the hardware input, previous/current key state, mask, decrement,
// reload and output stores as one corridor; only its two words are typed.
function keyRepeatStartupRecords(rom,row,compact=false){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),b=p=>rom.readUInt8(p);
    const start=row.destination,end=start+row.bytes,src=row.source-ROM,result=new Set();
    if((start&3)||start<0x03000000||end>0x03007ffc)return result;
    const shape=compact
        ?[0xb510,null,0x8811,null,0x8051,0x881b,0x43db,0x2000,0x059b,0x0d9b,0x8013,
            null,0x8010,0x7950,0x2800,0xd00d,0x8854,0x4059,0x4221,0xd10c,0x7911,0x3901,0x0609,
            0x0e09,0x7111,0xd103,0x7991,0x4023,0x7111,0x8013,0xbc10,0xbc01,0x4700,0x7110,0x8013,0xe7f9]
        :[null,null,0x8811,0xb510,0x8019,null,0x881b,0x43db,0x2000,0x059b,0x0d9b,0x8013,
            null,0x8010,0x7950,0x2800,0xd00d,0x8854,0x4059,0x4221,0xd10c,0x7911,0x3901,0x0609,
            0x0e09,0x7111,0xd103,0x7991,0x401c,0x7111,0x8014,0xbc10,0xbc01,0x4700,0x8013,0x7110,0xe7f9];
    const rd=new Map(compact?[[1,2],[3,3],[11,2]]:[[0,2],[1,3],[5,3],[12,2]]);
    const size=2*shape.length;
    const halfRam=a=>a!==null&&!(a&1)&&(a>=0x02000000&&a<=0x0203fffe||a>=0x03000000&&a<=0x03007ffa);
    const anchor=compact?26:28;
    for(const read of candidateOffsets(rom,0xffff,0x7950,0xc0+anchor,rom.length-(size-anchor)+1)){
        const p=read-anchor;
        if(overlaps(src,row.bytes,p,size)||!shape.every((op,i)=>op===null?
            h(p+2*i)>>>8===(0x48|rd.get(i)):h(p+2*i)===op))continue;
        const literal=i=>{
            const pc=p+2*i,pool=((pc+4)&~3)+4*(h(pc)&255);
            return pool>=p+size&&pool+4<=rom.length&&!overlaps(src,row.bytes,pool,4)?w(pool):null;
        };
        const cur=literal(compact?1:0),prev=compact?cur+2:literal(1),base=literal(compact?11:12);
        if(literal(compact?3:5)!==0x04000130||base===null||(base&3)||base<start||base+8>end||
            !halfRam(cur)||!halfRam(prev)||cur===prev||overlaps(cur,2,base,8)||overlaps(prev,2,base,8))continue;
        if(compact){
            // This libtonc form places the read and both setters after
            // key_wait; all three must resolve to the same record.
            const setter=(q,ops)=>{
                if(!fits(q,2+2*ops.length,rom.length)||overlaps(src,row.bytes,q,2+2*ops.length))return false;
                const word=h(q),pool=((q+4)&~3)+4*(word&255);
                return word>>>8===0x4b&&pool>=q+2+2*ops.length&&pool+4<=rom.length&&
                    !overlaps(src,row.bytes,pool,4)&&w(pool)===base&&ops.every((op,i)=>h(q+2+2*i)===op);
            };
            if(!setter(p+0x78,[0x881b,0x4018,0x4770])||
                !setter(p+0x84,[0x0580,0x0d80,0x8058,0x4770])||
                !setter(p+0x94,[0x0600,0x0e00,0x7158,0x7199,0x7118,0x4770]))continue;
        }
        const a=src+(base-start),mask=h(a+2),counter=b(a+4),gate=b(a+5),reload=b(a+6);
        if(h(a)!==0||(mask&~0x3ff)!==0||!gate||!reload||counter>Math.max(gate,reload)||b(a+7)!==0)continue;
        result.add(base);
        if(result.size>16)return new Set();
    }
    const xs=[...result].sort((a,b)=>a-b);
    return xs.some((x,i)=>i&&x<xs[i-1]+8)?new Set():result;
}
// Opt-in companion to keyRepeatStartupRecords, not a broader default.
// The packed setter writes countdown+initial delay as a halfword and a
// distinct reload byte. Only the canonical 8-byte initialization is modeled.
function packedKeyRepeatStartupRecords(rom,row){
    const result=new Set(),start=row.destination,src=row.source-ROM,n=row.bytes,end=start+n;
    if(![start,src,n].every(Number.isInteger)||((start|src)&3)||start<0x03000000||
        end>0x03007ffc||n<8||src<0xc0+74||src>0x200000||n>rom.length-src)return result;
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const before=(p,n)=>fits(p,n,src);
    const seq=(p,ops)=>before(p,ops.length*2)&&ops.every((op,i)=>h(p+i*2)===op);
    const literal=(pc,r)=>{
        if(!before(pc,2)||h(pc)>>>8!==(0x48|r))return null;
        const pool=((pc+4)&~3)+4*(h(pc)&255);
        return before(pool,4)?w(pool):null;
    };
    const prefix=[0x8051,0x881b,0x43db,0x2000,0x059b,0x0d9b,0x8013];
    const sampler=[0x8010,0x7950,0x2800,0xd00e,0x8854,0x4059,0x4221,0xd10d,
        0x7911,0x3901,0x0609,0x0e09,0x7111,0xd104,0x7991,0x7111,0x0021,0x4019,0x8011,
        0xbc10,0xbc01,0x4700,0x8013,0x7110,0xe7f9];
    const matches=typeof rom.matchHalfwords==="function"
        ?rom.matchHalfwords(0xffff,0x7950,0xda,src-47):
         (function*(){for(let q=0xda;q<src-47;q+=2)if(h(q)===0x7950)yield q;})();
    let scanned=0,ownerCount=0;
    for(const q of matches){
        if(++scanned>1024)return new Set();
        const p=q-26;
        if(!before(p,74)||!seq(p,[0xb510])||!seq(p+4,[0x8811])||
            !seq(p+8,prefix)||!seq(p+24,sampler)||literal(p+6,3)!==0x04000130)continue;
        const cur=literal(p+2,2),base=literal(p+22,2);
        if(cur===null||(cur&1)||![[0x02000000,0x02040000],[0x03000000,0x03007ffc]].some(
            ([lo,hi])=>cur>=lo&&cur+4<=hi)||base===null||(base&3)||base<start||base+8>end||
            overlaps(cur,4,start,n))continue;
        // Match all three independent consumers in a bounded local window.
        // Ambiguous alternatives never license a record.
        let get=0,mask=0,delay=0;
        for(let s=Math.max(0xc0,p-0x100);s<Math.min(src,p+0x100);s+=2){
            if(literal(s,3)===base){
                if(seq(s+2,[0x881b,0x4018,0x4770]))get++;
                if(seq(s+2,[0x0580,0x0d80,0x8058,0x4770]))mask++;
            }
            if(seq(s,[0x0600])&&literal(s+2,3)===base&&
                seq(s+4,[0x0c02,0x0e00,0x4310,0x7199,0x8098,0x4770]))delay++;
        }
        if(get!==1||mask!==1||delay!==1)continue;
        const a=src+base-start;
        if(w(a)!==0x03ff0000||w(a+4)!==0x001e3c3c)continue;
        if(++ownerCount>1)return new Set();
        result.add(base);
    }
    return result;
}
// A writable last-selection ID compares an incoming ID to its saved
// word and has an independent reset-to-minus-one producer. Only the
// shared literal target is typed, never adjacent sentinel-valued words.
function lastSelectionStartupSlots(rom,row){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),fit=(p,n)=>p>=0xc0&&p+n<=rom.length;
    const source=row.source-ROM,start=row.destination,end=start+row.bytes,read=new Set(),reset=new Set();
    if((start&3)||start<0x03000000||end>0x03007ffc)return [];
    const candidates=(opcode)=>rom.matchHalfwords?rom.matchHalfwords(0xffff,opcode,0xc0,rom.length-1):
        (function*(){for(let p=0xc0;p+2<=rom.length;p+=2)if(h(p)===opcode)yield p;})();
    const literal=(p)=>{
        const op=h(p),q=((p+4)&~3)+4*(op&255);
        if((op&0xff00)!==0x4b00||!fit(q,4)||overlaps(source,row.bytes,q,4))return null;
        const addr=w(q);
        return (addr&3)===0&&addr>=start&&addr+4<=end?addr:null;
    };
    for(const p of candidates(0x4699)){
        const from=p-2;
        if(!fit(from,108)||overlaps(source,row.bytes,from,108)||
           ![0x464a,0x6812,0x4291,0xd00d].every((op,i)=>h(from+52+2*i)===op)||
           ![0x464a,0x201f,0x6811,0x17ca,0x4002,0x1852,0x1152].every((op,i)=>h(from+94+2*i)===op))continue;
        const addr=literal(from);
        let clobber=false;
        for(let q=from+4;q<from+52;q+=2){
            const op=h(q);
            if((op&0xf800)===0xf000&&(h(q+2)&0xf800)===0xf800){q+=2;continue;}
            const kind=(op>>>8)&3,rd=(op&7)|((op>>>4)&8);
            if((op&0xfc00)===0x4400&&rd===9&&(kind===0||kind===2)){clobber=true;break;}
        }
        if(!clobber&&addr!==null)read.add(addr);
    }
    if(!read.size)return [];
    for(const p of candidates(0x4252)){
        if(!fit(p-4,8)||overlaps(source,row.bytes,p-4,8)||h(p-4)!==0x2201||h(p+2)!==0x601a)continue;
        const addr=literal(p-2);
        if(read.has(addr))reset.add(addr);
    }
    return [...reset].filter(addr=>w(source+addr-start)===0xffffffff);
}
// A writable startup setting is the shift count of a fixed-point
// smoothing loop. Follow the fall-through setup to the first ASR and an
// independent reset guarded by the countdown reaching zero. Only that word
// is initialized; later writes still go through normal IWRAM accesses.
function smoothingShiftStartupSlots(rom,row){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),source=row.source-ROM,start=row.destination,end=start+row.bytes;
    if((start&3)||start<0x03000000||end>0x03007ffc)return [];
    const clean=(p,n)=>p>=0xc0&&p+n<=rom.length&&!overlaps(source,row.bytes,p,n);
    const eq=(p,ops)=>clean(p,2*ops.length)&&ops.every((x,i)=>h(p+2*i)===x);
    const literal=(p,r)=>{
        if(!clean(p,2)||(h(p)>>>8)!==(0x48+r))return null;
        const q=((p+4)&~3)+4*(h(p)&255);
        return clean(q,4)?w(q):null;
    };
    const writers=new Set(),wanted=new Map();
    for(const p of candidateOffsets(rom,0xffff,0x689d,0xc4,rom.length-0xa8)){
        // The exact fall-through path cannot replace the callee-saved
        // count before it is used, including the direct forward loop edge.
        if(!eq(p+2,[0x6a83,0xb095,0x9306,0x6a43,0x9304,0x6d43,0x9301,0x6a03,0x9307,0x6d03,0x4699,
            0x69c3,0x9309,0x6cc3,0x4698,0x6983,0x9308,0x6c83,0x469c,0x6943,0x9305,0x6c43,0x930b,
            0x6903,0x930a,0x68c3,0x469b,0x6d84,0x6883,0x4659,0x469a,0x46a3,0x464c,0x6b83,0x6c07,
            0x6bc6,0x9300,0x6b43,0x6842,0x9303,0x9402,0x46b1,0x4654])||
            literal(p+0x58,3)===null||!eq(p+0x5a,[0x46ba,0x3030,0x4647,0xe00e])||
            !eq(p+0x80,[0x6b46,0x46b0,0x960c,0x6806,0x4442,0x46b0,0x9e00,0x4442,0x46b0,0x4442,0x0fd6,
                0x46b0,0x4442,0x1052,0x4690,0x4646,0x681a,0x1ab2,0x0016,0x412e,0x1b92,0x601a]))continue;
        const anchor=literal(p-2,3),slot=anchor+8;
        if(anchor===null||(anchor&3)||anchor<start||slot+4>end)continue;
        const value=w(source+slot-start);
        if(value>31)continue;
        wanted.set(slot,value);
        if(wanted.size>16)return [];
    }
    if(!wanted.size)return [];
    for(const p of candidateOffsets(rom,0xffff,0x601a,0xd4,rom.length-2)){
        const counter=literal(p-20,2),target=literal(p-2,3);
        if(!wanted.has(target)||counter===null||counter===target||(counter&3)||
            !(counter>=0x02000000&&counter<=0x0203fffc||counter>=0x03000000&&counter<=0x03007ffc)||
            !eq(p-18,[0x6813,0x2b00,0xd006,0x3b01,0x6013,0x2b00,0xd102,0x2200|wanted.get(target)]))continue;
        writers.add(target);
    }
    return [...writers];
}
function nullableStartupSlots(rom){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),slots=new Set();
    const literal=(p,r)=>{
        const x=h(p),pool=((p+4)&~3)+4*(x&255);
        return x>>>8===0x48+r&&fits(pool,4,rom.length)?w(pool):null;
    };
    for(const p of candidateOffsets(rom,0xf800,0x9800,0xc4,rom.length-13)){
        const r=h(p)>>>8&7,stack=h(p)&255,index=h(p+8)>>>8&7,dst=h(p+12)&7,
            nullExit=p+10+2*((h(p+6)<<24)>>24);
        if(h(p+2)!==(0x6800|r<<3|r)||h(p+4)!==(0x2800|r<<8)||
            h(p+6)>>>8!==0xd0||nullExit<p+14||!fits(nullExit,2,rom.length)||
            index===r||h(p+10)>>>8!==0x20||index===0||r===0||
            h(p+12)!==(0x5800|index<<6|r<<3|dst))continue;
        const field=literal(p+8,index);
        if(field===null||field<4||field>0x1000||field&3)continue;
        for(let q=p-2;q>=Math.max(0xc2,p-48);q-=2){
            const x=h(q);
            if(x>>>11===0x12){
                if((x&255)!==stack)continue;
                const reg=x>>>8&7,slot=literal(q-2,reg);
                if(slot!==null&&!(slot&3)&&(slot>=0x02000000&&slot<=0x0203fffc||
                    slot>=0x03000000&&slot<=0x03007efc)){
                    slots.add(slot);
                    if(slots.size>128)return new Set();
                }
                break;
            }
            // Only low-register arithmetic, safe high MOV and literal
            // loads may intervene. No SP adjust, stores via aliases, BL
            // or alternate entry/return is allowed in this local proof.
            if(x>>>11===9||(x&0xe000)===0||(x&0xf800)===0x2000||
                (x&0xfc00)===0x4000||((x&0xff00)===0x4600&&((x&7)|((x>>>4)&8))<13))continue;
            break;
        }
    }
    return slots;
}
function installNullableSlots(rom,bank,slots){
    const nullableOffsets=[];
    for(const address of slots){
        const offset=address-bank.dest;
        if(offset<0||offset+4>bank.bytes||rom.readUInt32LE(bank.source-ROM+offset)!==0||
            bank.literals.some(q=>overlaps(offset,4,q,4))||
            bank.instructions.some(i=>overlaps(offset,4,i.offset,i.width)))continue;
        nullableOffsets.push(offset);
    }
    return nullableOffsets.length?{...bank,nullableOffsets}:bank;
}

// Explicit runtime boolean use justifies one mutable startup byte, not the
// other lanes of its containing word. Use only installed Thumb instructions
// and a retained literal pool within the same already proved CRT plan.
function admitBooleanByteLanes(rom,rows){
    const pending=new Map();
    for(const code of rows){
        const bank=code.bank;
        if(!bank||bank.dest<0x03000000||bank.dest+bank.bytes>0x03008000)continue;
        const thumb=new Set(bank.instructions.filter(i=>i.thumb&&i.width===2).map(i=>i.offset));
        const entries=new Set([...(bank.entries??[]),...(bank.entryPoints??[])]);
        const slots=new Map(bank.literals.map((p,i)=>[p,bank.values[i]]));
        const source=bank.source-ROM,h=p=>rom.readUInt16LE(source+p);
        for(const p of thumb){
            if(![2,4,6,8].every(d=>thumb.has(p+d))||[2,4,6].some(d=>entries.has((bank.dest+p+d)|1)))continue;
            const literal=h(p),load=h(p+2),cmp=h(p+4),branch=h(p+6);
            if((literal&0xf800)!==0x4800||(load&0xf800)!==0x7800||
                (load>>>3&7)!==(literal>>>8&7)||cmp!==(0x2800|((load&7)<<8))||
                ![0xd000,0xd100].includes(branch&0xff00))continue;
            const target=p+10+2*((branch<<24)>>24);
            if(target===p+8||!thumb.has(target))continue;
            const pool=((bank.dest+p+4)&~3)-bank.dest+4*(literal&255);
            const pointer=slots.get(pool);
            if(pointer===undefined)continue;
            const address=pointer+(load>>>6&31);
            const owners=rows.filter(row=>row.partialData&&row.role==="copy"&&
                row.destination>=0x03000000&&row.destination+row.bytes<=0x03008000&&
                address>=row.destination&&address<row.destination+row.bytes);
            if(owners.length!==1)continue;
            const row=owners[0], offset=address-row.destination;
            if(row.offsets.includes(offset&~3))continue;
            const bytes=pending.get(row)??new Map();
            // This is initialization only; all subsequent guest writers and
            // guest loads still run. Do not specialize for a value or a title.
            bytes.set(offset,rom.readUInt8(row.source-ROM+offset));
            pending.set(row,bytes);
        }
    }
    for(const [row,bytes] of pending)row.booleanBytes=[...bytes].sort(([a],[b])=>a-b);
}

function closedPlans(rom,allowPartial=false,booleanBytes=false){
    const regions=crtRegions(rom), plans=[];
    if(!regions.length)return plans;
    const candidates=[];
    let nullableSlots=null;
    for(const pc of candidateOffsets(rom,0xffff,0xb5f8,0xc0,
            Math.max(0xc0,Math.min(rom.length,0x02000000)-0x29))){
        const c=inspectFramePattern(rom,regions,ROM+pc+1);
        if(c)candidates.push(c);
        if(candidates.length>32)return [];
    }
    const w=p=>rom.readUInt32LE(p),reentrancy=reentrancySlots(rom);
    for(const boot of new Set(regions.map(r=>r.call))){
        const group=regions.filter(r=>r.call===boot);
        if(!group.length||regions.some(r=>r.call!==boot&&group.some(s=>s.bytes&&r.bytes&&
            overlaps(r.destination,r.bytes,s.destination,s.bytes))))continue;
        const rows=[];let valid=true;
        const unresolved=row=>{valid=false;rows.push(Object.assign({},row,{unresolved:true}));};
        for(const row of group){
            if(!row.bytes){rows.push(Object.assign({},row,{offsets:[],values:[]}));continue;}
            if(row.role==="fill"){
                if(row.bytes>0x40000){valid=false;break;}
                // Bit 24 makes the source one scalar, independent of count.
                // Embed that integer rather than a raw span of the cartridge.
                rows.push(Object.assign({},row,{offsets:[],values:[],fillValue:w(row.source-ROM)}));continue;
            }
            // Linkers can emit initialized all-zero .data as a copy instead of
            // a fill. Only synthesize zeros if every word of that span agrees.
            if(row.bytes<=0x40000){
                let nonzero=false;
                const start=row.source-ROM,end=start+row.bytes;
                for(let p=start;p<end;p+=4)
                    if(w(p)!==0){nonzero=true;break;}
                if(!nonzero){rows.push(Object.assign({},row,{offsets:[],values:[]}));continue;}
            }
            const bridge=interworking.inspect(rom,row,regions);
            if(bridge){rows.push(Object.assign({},row,{forwarders:bridge.forwarders}));continue;}
            if(row.destination>=0x02000000&&row.destination<0x04000000&&row.bytes>=16&&
                row.bytes<=(allowPartial?0x8000:0x2000)){
                const irq=crtHashedIrqEntry(rom,row),irqEntry=irq?.entry??null;
                const vblank=irq&&crtVblankPrefix(rom,row,irq);
                const entryPoints=exportedRamEntries(rom,row.source,row.destination,row.bytes);
                if(irqEntry!==null&&!entryPoints.includes(irqEntry))entryPoints.push(irqEntry);
                if(vblank&&!entryPoints.includes(vblank.entry))entryPoints.push(vblank.entry);
                if(vblank?.audio&&!entryPoints.includes(vblank.audio.mixer))entryPoints.push(vblank.audio.mixer);
                if(vblank?.auxAudio&&!entryPoints.includes(vblank.auxAudio.entry))entryPoints.push(vblank.auxAudio.entry);
                if(entryPoints.length){
                    const input={source:row.source,dest:row.destination,bytes:row.bytes,control:row.control,entryPoints,crtTable:true,irqEntry,vblank};
                    const bank=(row.bytes<=0x2000?proveExecutableBank(rom,input):null)||
                        (allowPartial?proveIsolatedEntries(rom,input):null);
                    if(bank){
                        if(nullableSlots===null)nullableSlots=nullableStartupSlots(rom);
                        rows.push(Object.assign({},row,{bank:installNullableSlots(rom,bank,nullableSlots)}));continue;
                    }
                }
            }
            const choices=candidates.filter(c=>c.source===row.source&&c.bank===row.destination);
            if(row.bytes>4096){if(!allowPartial){valid=false;break;}unresolved(row);continue;}
            const data=new Map(),add=(a,v)=>data.set(a-row.destination,v),at=a=>w(row.source-ROM+a-row.destination);
            if(choices.length===1){
                const c=choices[0];
                for(const address of [c.selected,c.previous,c.clock])add(address,at(address));
                for(const slab of c.rows)for(const [i,part] of slab.parts.entries()){
                    add(slab.address+8*i,part.duration);
                    add(slab.address+8*i+4,part.duty);
                }
            }
            for(const base of xoshiroStartupStates(rom,row))for(let i=0;i<16;i+=4)add(base+i,at(base+i));
            for(const slot of lastSelectionStartupSlots(rom,row))add(slot,at(slot));
            for(const slot of smoothingShiftStartupSlots(rom,row))add(slot,at(slot));
            for(const base of keyRepeatStartupRecords(rom,row)){
                add(base,at(base));add(base+4,at(base+4));
            }
            for(const slot of reentrancy){
                if(slot<row.destination||slot+20>row.destination+row.bytes||at(slot)!==slot+4||at(slot+4)!==0)continue;
                const input=at(slot+8),output=at(slot+12),error=at(slot+16),stride=output-input;
                if((input&3)||(stride&3)||stride<32||stride>256||error-output!==stride||
                    !group.some(r=>r.role==="fill"&&w(r.source-ROM)===0&&input>=r.destination&&
                        error+stride<=r.destination+r.bytes))continue;
                for(let i=0;i<20;i+=4)add(slot+i,at(slot+i));
            }
            if(!data.size){if(!allowPartial){valid=false;break;}unresolved(row);continue;}
            let matches=true;
            for(let i=0;i<row.bytes;i+=4)if(w(row.source-ROM+i)!==(data.get(i)||0)){matches=false;break;}
            if(!matches&&!allowPartial){valid=false;break;}
            const entries=[];
            // Proven zeros are writable fields too. In a mixed row
            // nothing outside the modeled fields is silently zeroed.
            data.forEach((v,k)=>{if(!matches||v!==0)entries.push([k,v]);});
            entries.sort((a,b)=>a[0]-b[0]);
            rows.push(Object.assign({},row,{offsets:entries.map(x=>x[0]),values:entries.map(x=>x[1]),
                ...(!matches?{partialData:true}:{})}));
        }
        if((valid||allowPartial&&rows.length===group.length)&&rows.some(r=>r.bytes&&!r.unresolved)){
            if(booleanBytes)admitBooleanByteLanes(rom,rows);
            plans.push({call:boot,table:group[0].table,rows});
        }
    }
    return plans;
}

// Some startup routines materialize host memory allocators as numbered
// empty descriptors followed by range-provider pairs. Validate both
// getters, derive the actual nonoverlapping hardware ranges, and rebuild
// the rows in EWRAM. No arbitrary source read is enabled.
function initializeRanges(rom){
    const w=p=>rom.readUInt32LE(p),h=p=>rom.readUInt16LE(p),fit=(p,n)=>fits(p,n,rom.length),plans=[];
    if(rom.length<0x110||(w(0)>>>24)!==0xea)return plans;
    const entry=8+4*((w(0)<<8)>>8);
    if(!fit(entry,20))return plans;
    const ramRegions=[[0x02000000,0x02040000],[0x03000000,0x03008000],[0x05000000,0x05000400],[0x06000000,0x06018000]];
    const literal=(p,v)=>{
        if(((v&0xff7f0000)>>>0)!==0xe51f0000||(v>>>12&15)===15)return null;
        const q=p+8+((v&0x800000)?1:-1)*(v&4095);
        return !(q&3)&&fit(q,4)?{at:q,value:w(q)}:null;
    };
    const region=(func,lo,len)=>{
        const p=func-ROM-1;
        if(!(func&1)||!fit(p,6)||overlaps(p,6,lo,len))return null;
        const op=h(p);
        if((op&0xff00)===0x4800&&h(p+2)===0x4770){
            const pos=((p+4)&~3)+4*(op&255);
            if(fit(pos,4)&&!overlaps(pos,4,lo,len))return w(pos);
        }
        if((op&0xff00)===0x2000&&(h(p+2)&0xf83f)===0&&h(p+4)===0x4770)
            return ((op&255)<<((h(p+2)>>>6)&31))>>>0;
        return null;
    };
    for(let p=entry+12;p<entry+44&&fit(p,4);p+=4){
        if(w(p)!==0xef0b0000)continue;
        // The final three producers can be scheduled in any order. Decode
        // only unconditional literal loads or rotated MOV immediates, indexed
        // by destination register rather than their syntactic order.
        const supplied=new Map(),pools=new Set();
        let straight=true;
        for(let q=entry;q<p;q+=4){
            const op=w(q),rd=op>>>12&15,lit=literal(q,op),mov=(op&0xffff0000)>>>0===0xe3a00000;
            if(lit){pools.add(lit.at);}
            if(q<p-12){
                if(!lit&&!(mov&&rd!==15)&&((op&0xfff00000)>>>0)!==0xe5800000){straight=false;break;}
                continue;
            }
            if(rd>2||supplied.has(rd)||!lit&&!mov){straight=false;break;}
            const r=(op>>>8&15)*2,x=op&255;
            supplied.set(rd,lit?lit.value:((x>>>r)|(x<<(32-r)))>>>0);
        }
        if(!straight||[...pools].some(q=>overlaps(q,4,entry,p+4-entry)))continue;
        const [src,dst,ctrl]=[0,1,2].map(r=>supplied.get(r));
        if((src|dst)&3||((ctrl&0xffe00000)>>>0)!==0&&
                ((ctrl&0xffe00000)>>>0)!==0x04000000)continue;
        const bytes=(ctrl&0x1fffff)*((ctrl&0x04000000)?4:2),base=src-ROM;
        if(bytes<68||bytes>4096||(bytes&3)||!fit(base,bytes)||dst<0x02000000||dst+bytes>0x02040000||
            overlaps(base,bytes,entry,p+4-entry)||[...pools].some(q=>overlaps(q,4,base,bytes)))continue;
        let n=0,at=base;
        while(n<64&&at+12<=base+bytes&&w(at)===0&&w(at+4)===0&&w(at+8)===n){n++;at+=12;}
        if(n<3||(base+bytes-at)%16)continue;
        const records=[];
        for(;at<base+bytes&&records.length<32;at+=16){
            const startGetter=w(at),endGetter=w(at+4),start=region(startGetter,base,bytes),end=region(endGetter,base,bytes);
            if(start===null||end===null||((start|end)&3)||start>=end||w(at+8)||w(at+12)||
                !ramRegions.some(([a,z])=>start>=a&&end<=z)||
                records.some(r=>start<r.end&&r.start<end))break;
            records.push({startGetter,endGetter,start,end});
        }
        if(at===base+bytes&&records.length>=2)plans.push({site:ROM+p,src,dst,ctrl,n,records});
    }
    return plans;
}

// The DMA address register retains its original bus address. Only use this
// single, non-wrapping WRAM interval for ownership and canonical code roots.
function dmaCodeDestination(address,bytes){
    const region=address>>>24;
    if(region!==2&&region!==3)return null;
    const limit=region===2?0x40000:0x7ffc,mask=region===2?0x3ffff:0x7fff;
    const offset=address&mask;
    return (address&3)||bytes<4||bytes>0x2000||(bytes&3)||
        offset+bytes>limit?null:(region<<24)|offset;
}

// A BIOS copy reads via the original Game Pak wait-state window and
// writes via the original WRAM bus address. The immutable file interval
// and executable owner are physical; don't grant a raw read or dispatch
// at an alias. Leave WS2's upper half out (EEPROM aperture).
function cpuCodeIntervals(rom,src,dst,bytes){
    if((src|dst)&3||bytes<32||bytes>0x2000||(bytes&3))return null;
    const window=src>>>24, offset=src&0x01ffffff;
    if(window<8||window>12||offset+bytes>(window===12?0x01000000:0x02000000)||
        !fits(offset,bytes,rom.length))return null;
    const dest=dmaCodeDestination(dst,bytes);
    return dest===null?null:{source:ROM+offset,dest,
        ...(src!==ROM+offset?{cpuSource:src}:{}),...(dst!==dest?{cpuDest:dst}:{})};
}

// Associate a direct startup CpuSet/CpuFastSet bank (including a proven second
// stage) with the veneers that export its RAM entry points. A candidate
// is not dispatched until its reachable code and literal roles are proved.
function discoverArmStartupBanks(rom,initializers=initializeRanges(rom)){
    const w=p=>rom.readUInt32LE(p),fit=(p,n)=>fits(p,n,rom.length),result=[];
    const ldr=(p,rd)=>{
        if(!fit(p,4))return null;
        const op=w(p);
        if(((op&0xff7ff000)>>>0)!==((0xe51f0000|(rd<<12))>>>0))return null;
        const q=p+8+((op&0x800000)?1:-1)*(op&4095);
        return !(q&3)&&fit(q,4)?w(q):null;
    };
    if(!fit(0xc0,4)||(w(0)>>>24)!==0xea)return result;
    const boot=8+4*((w(0)<<8)>>8),entryPoints=new Set();
    if(!(boot&3)&&fit(boot,24))entryPoints.add(boot);
    for(const init of initializers){
        const at=init.site-ROM+4;
        if(!fit(at,8)||(w(at+4)&0xfffffff0)!==(0xe12fff10|0))continue;
        const reg=w(at+4)&15,entry=ldr(at,reg)-ROM;
        if(!(entry&3)&&fit(entry,24))entryPoints.add(entry);
    }
    for(const entry of entryPoints){
        for(let p=entry+12;p<=entry+32&&fit(p,4);p+=4){
            const op=w(p),fast=op===0xef0c0000;
            if(!fast&&op!==0xef0b0000)continue;
            const rawSource=ldr(p-12,0),rawDest=ldr(p-8,1),control=ldr(p-4,2);
            if(rawSource===null||rawDest===null||control===null||
                ((control&0xffe00000)>>>0)!==0&&((control&0xffe00000)>>>0)!==0x04000000)continue;
            const count=control&0x1fffff;
            // FastSet transfers groups of eight words. Reject a rounded
            // partial span instead of translating from a guessed size.
            if(fast&&(count&7))continue;
            const bytes=count*(fast||(control&0x04000000)?4:2),interval=cpuCodeIntervals(rom,rawSource,rawDest,bytes);
            if(!interval||overlaps(interval.source-ROM,bytes,entry,p+4-entry))continue;
            const entryPoints=exportedRamEntries(rom,interval.source,interval.dest,bytes);
            if(!entryPoints.length)continue;
            const bank={...interval,bytes,control,site:ROM+p,entryPoints,mechanism:fast?"CpuFastSet":"CpuSet"};
            result.push(bank);
        }
    }
    // A Thumb routine may install a bank later, after an input/state
    // transition. A bounded constant slice and exported bank roots
    // provide the same proof independently of placement in the ROM.
    const h=p=>rom.readUInt16LE(p);
    for(const service of [0xdf0b,0xdf0c])for(const p of candidateOffsets(rom,0xffff,service,0xc6,rom.length-1)){
        const fast=service===0xdf0c,{source:argumentsFrom,choices}=copyArguments(rom,p,[0,1,2]);
        const atSite=[];
        for(const proof of choices){
            const [rawSource,rawDest,control]=proof.args;
            if(((control&0xffe00000)>>>0)!==0&&((control&0xffe00000)>>>0)!==0x04000000)break;
            const count=control&0x1fffff;
            if(fast&&(count&7))break;
            const bytes=count*(fast||(control&0x04000000)?4:2),interval=cpuCodeIntervals(rom,rawSource,rawDest,bytes);
            if(!interval||overlaps(interval.source-ROM,bytes,proof.start,p+2-proof.start)||
                proof.pools.some(at=>overlaps(interval.source-ROM,bytes,at,4)))break;
            const roots=exportedRamEntries(rom,interval.source,interval.dest,bytes);
            if(!roots.length)break;
            atSite.push({...interval,bytes,control,site:ROM+p,entryPoints:roots,thumb:true,
                mechanism:fast?"CpuFastSet":"CpuSet",argumentsFrom});
        }
        if(atSite.length===choices.length)
            for(const p of atSite)if(!result.some(q=>q.site===p.site&&q.source===p.source&&q.dest===p.dest&&
                q.cpuSource===p.cpuSource&&q.cpuDest===p.cpuDest&&q.control===p.control))
                result.push(p);
        if(result.length>64)return [];
    }
    // Immediate DMA3 may also install known code well after startup.
    // Preserve the control-store width: the final STRH observes an already
    // programmed count, whereas STR writes count and enable in one operation.
    // STMIA programs all three words in ascending register order and writes
    // back the base after the same successful transfer.
    for(const [mask,trigger,back,kind] of [[0xffc0,0x6080,4,"word"],
        [0xffc0,0x8140,6,"half"],[0xf800,0xc000,0,"stm"]]){
        const half=kind==="half",stm=kind==="stm";
        for(const p of candidateOffsets(rom,mask,trigger,0xc8+back,rom.length-1)){
            const op=h(p),value=op&7;
            const base=(op>>>(stm?8:3))&7;
            let regs,dma;
            if(stm){
                const list=op&255;
                // Exclude base in list: writeback and base-store semantics
                // then depend on order and cannot use this simple proof.
                if(list&(1<<base))continue;
                const stored=[];
                for(let r=0;r<8;r++)if(list&(1<<r))stored.push(r);
                if(stored.length!==3)continue;
                regs=[base,...stored];
                dma={base,stm:stored,writeback:true};
            }else{
                const srcOp=h(p-back),dstOp=h(p-back+2),srcReg=srcOp&7,dstReg=dstOp&7;
                const countOp=half?h(p-2):0,countReg=countOp&7;
                regs=[base,srcReg,dstReg,value,...(half?[countReg]:[])];
                if(srcOp!==(0x6000|(base<<3)|srcReg)||dstOp!==(0x6040|(base<<3)|dstReg)||
                    half&&countOp!==(0x8100|(base<<3)|countReg)||new Set(regs).size!==regs.length)continue;
                dma={base,value,...(half?{half:true}:{})};
            }
            const {source:argumentsFrom,choices}=copyArguments(rom,p-back,regs);
            const atSite=[];
            for(const proof of choices){
                const [port,source,dmaDest,written,count]=proof.args;
                const control=half?(((written&65535)<<16)|(count&65535))>>>0:written,mode=control>>>16;
                if(port!==0x040000d4||mode!==0x8000&&mode!==0x8400||(source&3))break;
                const bytes=(control&65535)*(mode===0x8400?4:2),dest=dmaCodeDestination(dmaDest,bytes);
                if(dest===null||!fit(source-ROM,bytes)||
                    overlaps(source-ROM,bytes,proof.start,p+2-proof.start)||
                    proof.pools.some(at=>overlaps(source-ROM,bytes,at,4)||overlaps(at,4,p-back,back+2)))break;
                const roots=exportedRamEntries(rom,source,dest,bytes);
                if(!roots.length)break;
                atSite.push({source,dest,bytes,control,site:ROM+p,entryPoints:roots,thumb:true,
                    ...(dmaDest!==dest?{dmaDest}:{}),dma,mechanism:"DMA3",argumentsFrom});
            }
            if(atSite.length===choices.length)
                for(const p of atSite)if(!result.some(q=>q.site===p.site&&q.source===p.source&&
                    q.dest===p.dest&&q.dmaDest===p.dmaDest&&q.control===p.control))
                    result.push(p);
            if(result.length>64)return [];
        }
    }
    // ARM compilers can place SAD, DAD and CNT with one STMIA. Use the
    // register-list order, not the order of the four literal producers.
    const armSites=(mask,value,start)=>{
        if(!fit(start,4))return [];
        const hostFilter=typeof rom.matchMaskedWords==="function",
            sites=hostFilter?rom.matchMaskedWords(mask,value,start,rom.length-3,65536):[];
        if(!hostFilter)for(let p=start;fit(p,4);p+=4)if(((w(p)&mask)>>>0)===value){
            sites.push(p);
            if(sites.length>65536)return [];
        }
        return sites.length<=65536?sites:[];
    };
    const armDmaPlan=(p,start,pools,source,dmaDest,control,dma,argumentsFrom)=>{
        const mode=control>>>16;
        if(mode!==0x8000&&mode!==0x8400||(source&3))return null;
        const bytes=(control&65535)*(mode===0x8400?4:2),dest=dmaCodeDestination(dmaDest,bytes);
        if(dest===null||!fit(source-ROM,bytes)||
            overlaps(source-ROM,bytes,start,p+4-start)||
            pools.some(pool=>overlaps(source-ROM,bytes,pool,4)||overlaps(start,p+4-start,pool,4)))return null;
        const entryPoints=exportedRamEntries(rom,source,dest,bytes);
        return entryPoints.length?{source,dest,bytes,control,site:ROM+p,entryPoints,
            ...(dmaDest!==dest?{dmaDest}:{}),dma,mechanism:"DMA3",argumentsFrom}:null;
    };
    for(const p of armSites(0xffd00000,0xe8800000,0xd0)){
        const op=w(p),base=op>>>16&15,writeback=(op&0x200000)!==0,regs=[];
        if(base>12||(op&0xe000)||(op&(1<<base)))continue;
        for(let r=0;r<=12;r++)if(op&(1<<r))regs.push(r);
        if(regs.length!==3)continue;
        const args=new Map(),pools=[];
        for(let q=p-16;q<p;q+=4){
            const ins=w(q),r=ins>>>12&15;
            if(args.has(r)||!regs.includes(r)&&r!==base)break;
            const v=ldr(q,r),pool=q+8+((ins&0x800000)?1:-1)*(ins&4095);
            if(v===null||overlaps(pool,4,p-16,20))break;
            args.set(r,v);pools.push(pool);
        }
        if(args.size!==4)continue;
        const [port,source,dest,control]=[base,...regs].map(r=>args.get(r));
        if(port!==0x040000d4)continue;
        const plan=armDmaPlan(p,p-16,pools,source,dest,control,{base,stm:regs,writeback},"arm-stm-literals");
        if(plan)result.push(plan);
        if(result.length>64)return [];
    }
    // Separate ARM stores need not keep all three values live at once.
    // Trace operands backwards at their individual use, so a compiler can
    // reuse a scratch register or move a constant through an alias.
    // CNT can be programmed as a word or as a count followed by a
    // width-preserving STRH to the enable/control register.
    const wordControl=armSites(0xfff00fff,0xe5800008,0xd0),
        halfControl=armSites(0xfff00fff,0xe1c000ba,0xd8);
    for(const p of [...wordControl,...halfControl]){
        const op=w(p),base=op>>>16&15,value=op>>>12&15,half=(op&4095)===0xba;
        if(base>12||value>12)continue;
        const pending=new Map(),resolved=new Map(),stores=new Set(),pools=[];
        const need=(r,claims)=>pending.set(r,(pending.get(r)||[]).concat(claims));
        const claim=(role,halfword=false)=>({role,eval:v=>halfword?v&65535:v>>>0});
        function assign(r,constant){
            const claims=pending.get(r)||[];
            for(const {role,eval:read} of claims){
                const v=read(constant);
                if(role==="port"&&v!==0x040000d4||resolved.has(role)&&resolved.get(role)!==v)return false;
                resolved.set(role,v);
            }
            pending.delete(r);
            return true;
        }
        need(base,[claim("port")]);need(value,[claim("control",half)]);
        for(let q=p-4;q>=Math.max(0xc0,p-48);q-=4){
            const ins=w(q),r=ins>>>12&15,n=ins>>>16&15,delta=ins&4095;
            if(((ins&0xfff00000)>>>0)===0xe5800000&&n<=12&&r<=12&&(delta===0||delta===4)&&!stores.has(delta)){
                stores.add(delta);
                need(n,[claim("port")]);need(r,[claim(delta===0?"source":"dest")]);
            }else if(half&&((ins&0xfff00fff)>>>0)===0xe1c000b8&&n<=12&&r<=12&&!stores.has(8)){
                stores.add(8);
                need(n,[claim("port")]);need(r,[claim("count",true)]);
            }else if(((ins&0xffff0ff0)>>>0)===0xe1a00000&&r<=12&&(ins&15)<=12){
                if(pending.has(r)){const roles=pending.get(r);pending.delete(r);need(ins&15,roles);}
            }else if(((ins&0xfe100000)>>>0)===0xe2000000&&r<=12&&n<=12){
                const kind=ins>>>21&15,rot=(delta>>>8)*2,low=delta&255,
                    constant=(low>>>rot|low<<((32-rot)&31))>>>0;
                if(kind===13&&n===0){
                    if(!assign(r,constant))break;
                }else if([2,4,12,14].includes(kind)){
                    if(pending.has(r)){
                        const claims=pending.get(r);pending.delete(r);
                        const apply=v=>(kind===2?v-constant:kind===4?v+constant:
                            kind===12?v|constant:v&~constant)>>>0;
                        need(n,claims.map(c=>({role:c.role,eval:v=>c.eval(apply(v))})));
                    }
                }else break;
            }else{
                const constant=r<=12?ldr(q,r):null;
                if(constant===null)break;
                if(pending.has(r)){
                    if(!assign(r,constant))break;
                    pools.push(q+8+((ins&0x800000)?1:-1)*(ins&4095));
                }
            }
            if(!pending.size&&stores.size===(half?3:2)){
                const control=half?(resolved.get("control")<<16|resolved.get("count"))>>>0:resolved.get("control");
                const plan=armDmaPlan(p,q,pools,resolved.get("source"),resolved.get("dest"),control,
                    {base,value,half},half?"arm-strh-slice":"arm-str-slice");
                if(plan)result.push(plan);
                if(result.length>64)return [];
                break;
            }
        }
    }
    // Word-copy CRT helpers used by toolchains that do not invoke BIOS.
    // Roots come from an exact Thumb BL/BX veneer or a bounded IRQ
    // vector installer, not arbitrary words resembling RAM addresses.
    const start=0xc0,stop=Math.min(rom.length,0x1000),copies=[],launchers=[];
    const linked=(p)=>{
        const hi=h(p),lo=h(p+2);
        if((hi&0xf800)!==0xf000||(lo&0xf800)!==0xf800)return null;
        const q=p+4+((hi<<21)>>9)+2*(lo&2047);
        return fit(q,2)?q:null;
    };
    const loadThumb=(p,r)=>thumbLiteral(rom,p,r)?.value??null;
    const loop=[0x1aa3,0x2003,0x181b,0x4383,0xd003,0xc901,0xc201,0x3b04,0xd1fb,0x4770];
    for(let p=start;p+10<=stop;p+=2){
        const target=linked(p+6);
        if(target!==null&&fit(target,20)&&loop.every((op,i)=>h(target+2*i)===op)){
            const source=loadThumb(p,1),dest=loadThumb(p+2,2),end=loadThumb(p+4,4);
            if(source!==null&&dest!==null&&end!==null&&!((source|dest|end)&3)&&end>dest&&end-dest<=0x2000&&
                fit(source-ROM,end-dest)&&!overlaps(source-ROM,end-dest,p,10)&&!overlaps(source-ROM,end-dest,target,20)&&
                (dest>=0x02000000&&end<=0x02040000||dest>=0x03000000&&end<=0x03007ffc))
                copies.push({source,dest,bytes:end-dest,site:ROM+target+10,link:ROM+p+11,at:p,thumb:true,mechanism:"word-copy"});
        }
        const veneer=linked(p+2);
        if(veneer!==null&&h(veneer)===0x4718){
            const address=loadThumb(p,3);
            if(address!==null&&address>=0x02000000&&address<0x03008000)launchers.push({at:p,address,veneer});
        }
    }
    const registrations=copies.length?thumbIrqRegistrations(rom):[];
    for(const p of copies){
        const entryPoints=[...new Set(launchers.filter(q=>q.at>p.at&&
            (q.address&~1)>=p.dest&&(q.address&~1)<p.dest+p.bytes&&(q.address&3)!==2&&
            !overlaps(p.source-ROM,p.bytes,q.at,6)&&!overlaps(p.source-ROM,p.bytes,q.veneer,2))
            .map(q=>q.address).concat(registrations.filter(r=>r.handler>=p.dest&&r.handler+4<=p.dest+p.bytes&&
                usableIrqRegistration(r,p.source-ROM,p.bytes)).map(r=>r.handler)))];
        if(entryPoints.length&&entryPoints.length<=32)result.push({...p,entryPoints,wordLoop:true,
            irqExport:registrations.some(r=>entryPoints.includes(r.handler)&&usableIrqRegistration(r,p.source-ROM,p.bytes))});
        if(result.length>64)return [];
    }
    return result;
}

function thumbIrqRegistrations(rom){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),fit=(p,n)=>fits(p,n,rom.length),out=[];
    let irqScanned=0;
    for(const q of candidateOffsets(rom,0xffff,0x4770,0xc6,rom.length-1)){
        if(++irqScanned>65536)return [];
        const p=q-6;
        if(!fit(p,8))continue;
        const a=h(p),b=h(p+2),store=h(p+4);
        if((a&0xf800)!==0x4800||(b&0xf800)!==0x4800||(store&0xffc0)!==0x6000)continue;
        const r0=(a>>>8)&7,r1=(b>>>8)&7,base=(store>>>3)&7,value=store&7;
        if(r0===r1||!(r0===base&&r1===value||r1===base&&r0===value))continue;
        const la=((p+4)&~3)+4*(a&255),lb=((p+6)&~3)+4*(b&255);
        if([la,lb].some(at=>!fit(at,4)||overlaps(p,8,at,4)))continue;
        if(w(base===r0?la:lb)!==0x03007ffc)continue;
        const handler=w(value===r0?la:lb);
        if((handler&3)===0)out.push({handler,site:p,literalSlots:[la,lb]});
        if(out.length>128)return [];
    }
    return out;
}
function usableIrqRegistration(r,source,bytes){
    return !overlaps(source,bytes,r.site,8)&&!r.literalSlots.some(at=>overlaps(source,bytes,at,4));
}
// ARM IRQ dispatcher whose sixteen mutable callback slots are cleared by
// the same publisher that installs its address in the BIOS vector. The
// hash/ACK/exception shape is part of the proof; callback contents are not.
function crtHashedIrqEntry(rom,row){
    const {source,destination:dest,bytes}=row, start=source-ROM;
    const w=p=>rom.readUInt32LE(p),h=p=>rom.readUInt16LE(p),fit=(p,n)=>p>=0xc0&&p+n<=rom.length;
    const body=[
        0xe3a00301,0xe5b01200,0xe0011821,0xe2612000,0xe0011002,0xe1c010b2,
        0xe5302208,0xe1822001,0xe0c020b8,0xe3a00409,0xe38008af,0xe0020190,
        0xe1a02e22,0xe28f3030,0xe7933102,0xe3530000,0x012fff1e,0xe14f2000,
        0xe321f09f,0xe92d4004,0xe1a00001,0xe1a0e00f,0xe12fff13,0xe8bd4004,
        0xe321f092,0xe169f002,0xe12fff1e,
    ];
    if(dest<0x03000000||dest+bytes>0x03007ffc||!fit(start,bytes)||((start|dest)&3))return null;
    const entries=new Set();
    for(let p=0;p+body.length*4+64<=bytes;p+=4){
        if(!body.every((op,i)=>w(start+p+4*i)===op)||
           !Array.from({length:16},(_,i)=>w(start+p+body.length*4+4*i)).every(x=>x===0))continue;
        entries.add(dest+p);
    }
    if(entries.size!==1)return null;
    const [entry]=entries, table=entry+body.length*4;
    const literal=(p,r)=>{
        const op=h(p);
        if((op&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(op&255);
        return fit(at,4)&&!overlaps(start,bytes,at,4)?w(at):null;
    };
    for(let store=0xc0+60;fit(store,2);store+=2){
        if(h(store)!==0x6013||overlaps(start,bytes,store-60,62))continue;
        const v=literal(store-2,2);
        if(v!==0x03007ffc&&v!==0x03fffffc||literal(store-4,3)!==entry)continue;
        const clear=store-60;
        if(h(clear)!==0x2300||literal(clear+2,2)!==table||
           literal(clear+4,1)!==0x04000208||h(clear+6)!==0x800b)continue;
        if(Array.from({length:16},(_,i)=>h(clear+8+2*i)===(0x6013|i<<6)).every(Boolean))return {entry,table,store};
    }
    return null;
}
// Identify the registered callback, then give the ordinary bank classifier
// only a deliberately bounded portion. Boundary PCs remain unprepared;
// all emitted loads/stores/branches are still the original instructions.
function crtVblankPrefix(rom,row,irq){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),start=row.source-ROM;
    const {store,table}=irq, call=store+28;
    const fit=(p,n)=>p>=0xc0&&p+n<=rom.length;
    if(!fit(store,32)||h(call-6)!==0x0020)return null; // r0 supplied independently by startup
    const lit=(p,r)=>{
        const op=h(p),at=((p+4)&~3)+4*(op&255);
        return (op&0xff00)===(0x4800|(r<<8))&&fit(at,4)?w(at):null;
    };
    const link=h(call),tail=h(call+2), entry=lit(call-4,1);
    if((link&0xf800)!==0xf000||(tail&0xf800)!==0xf800||entry===null||!(entry&1))return null;
    const setter=call+4+((link<<21)>>9)+2*(tail&2047);
    const setterHead=[0x2800,0xd008,0x1e43,0x4218,0xd105,0x4b03,0x4343,0x4a03,0x0f1b,0x009b,0x5099,0x4770];
    if(!fit(setter,32)||!setterHead.every((x,i)=>h(setter+2*i)===x)||
       lit(setter+10,3)!==0x09af0000||lit(setter+14,2)!==table)return null;
    const base=(entry&~1)-row.destination, at=start+base;
    if(base<0||base+0x226>row.bytes||!fit(at,0x226)||
       ![0xb5f8,0x46de,0x4657,0x464e,0x4645].every((x,i)=>h(at+2*i)===x)||
       ![0x7a23,0xb5e0,0x2b00,0xd00e].every((x,i)=>h(at+12+2*i)===x))return null;
    // Only the exact dual-channel halfword control and DMA0 control word
    // may be materialized from otherwise opaque pools.
    const scalar=(d,r,value)=>{
        const p=at+d,op=h(p),pool=((p+4)&~3)+4*(op&255);
        return lit(p,r)===value&&pool>=start&&pool+4<=start+row.bytes?pool-start:null;
    };
    const half=scalar(0x2c,2,0xffffb600), word=scalar(0x84,2,0xa2600001);
    if(half===null||word===null||
       lit(at+0x22,1)!==0x040000c6||lit(at+0x24,3)!==0x040000d2||
       h(at+0x2e)!==0x800a||h(at+0x30)!==0x801a||
       lit(at+0x76,3)!==0x040000b0||h(at+0x86)!==0x609a)return null;
    let ownerCall=null;
    const owner=lit(at+0xa,4), ptr=lit(call-8,3), pub=call-10;
    if(owner!==null&&owner>=0x03000000&&owner+24<=0x03007ffc&&!(owner&3)&&
       ptr!==null&&(ptr&1)&&fit((ptr&~1)-ROM,2)&&
       !overlaps(start,row.bytes,(ptr&~1)-ROM,2)&&h(pub)===0x465a&&h(call-2)===0x6153&&
       [0x6963,0x2b00,0xd001].every((x,i)=>h(at+0x32+2*i)===x)){
        const bl=h(at+0x38),second=h(at+0x3a),callee=0x3c+((bl<<21)>>9)+2*(second&2047);
        const owners=[];
        for(let p=Math.max(0xc0,pub-512);p+4<=pub;p+=2)
            if(h(p+2)===0x4693&&lit(p,2)===owner)owners.push(p);
        if(owners.length===1&&(bl&0xf800)===0xf000&&(second&0xf800)===0xf800&&
           callee===0x224&&h(at+callee)===0x4718)
            ownerCall={site:0x38,veneer:callee,target:ptr};
    }
    let setupCall=null;
    if(ownerCall&&h(at+0x48)===0xd100&&h(at+0x4a)===0xe0bd&&h(at+0x1cc)===0xe73e){
        // Cold path branches to BL and resumes by branching back into the
        // validated prefix. The linker veneer has a complete immutable
        // Thumb→ARM→Thumb shape, unlike the dynamic object callback.
        const bl=h(at+0x1c8),second=h(at+0x1ca),
            veneer=0x1cc+((bl<<21)>>9)+2*(second&2047), q=at+veneer;
        if((bl&0xf800)===0xf000&&(second&0xf800)===0xf800&&
           veneer>=0x226&&base+veneer+16<=row.bytes&&(q&3)===0&&
           w(q)===0xe7fd4778&&w(q+4)===0xe59fc000&&w(q+8)===0xe12fff1c){
            const target=w(q+12);
            if((target&1)&&fit((target&~1)-ROM,2)&&!overlaps(start,row.bytes,(target&~1)-ROM,2))
                setupCall={site:0x1c8,veneer};
        }
    }
    // Validate the complete local 16-slot queue loop. Both progress
    // edges converge at the same real STR; the audio phase is separate.
    const queueBody=[
        0x6a63,0x4699,0x6aa3,0x0022,0x4698,0x2101,0x2300,0x468b,0x469c,0x6a25,
        0x322c,0xe00b,0x2000,0x00f9,0x1bc9,0x0089,0x4441,0x7448,0x75c8,0x8010,
        0x3301,0x3202,0x2b10,0xd014,0x4659,0x4099,0x420d,0xd0f7,0x7817,0x3f01,
        0xd3f4,0x013e,0x46b2,0x464e,0x4650,0x5980,0x2800,0xdbe5,0x4660,0x3301,
        0x4308,0x4684,0x3202,0x2b10,0xd1ea,0x4663,0x6223,
    ];
    const queueLoop=!!setupCall&&h(at+0xa6)===0x7f23&&h(at+0xa8)===0x2b00&&
        h(at+0xaa)===0xd10a&&queueBody.every((op,i)=>h(at+0xc2+2*i)===op);
    let audio=null;
    const epilogue=[0xbcf0,0x46bb,0x46b2,0x46a9,0x46a0,0xbcf8,0xbc01,0x4700];
    if(queueLoop&&
       [0x344c,0x79a3].every((x,i)=>h(at+0x120+2*i)===x)&&
       (h(at+0x124)&0xff00)===0x4d00&&h(at+0x126)===0x2b00&&h(at+0x128)===0xd051&&
       (h(at+0x1ce)&0xff00)===0x4e00&&h(at+0x1d0)===0xe7c0&&
       h(at+0x168)===0x2b00&&h(at+0x16a)===0xd01c&&h(at+0x1ac)===0xe77e&&
       epilogue.every((x,i)=>h(at+0xac+2*i)===x)){
        const sites=[0x186,0x1a8], targets=sites.map(p=>{
            const first=h(at+p),second=h(at+p+2);
            return (first&0xf800)===0xf000&&(second&0xf800)===0xf800?
                p+4+((first<<21)>>9)+2*(second&2047):null;
        });
        const off=targets[0],q=at+(off??0);
        if(off!==null&&off===targets[1]&&off>=0x226&&base+off+8<=row.bytes&&!(q&3)&&
           w(q)===0xe7fd4778&&(w(q+4)>>>24)===0xea){
            const arm=base+off+12+((w(q+4)<<8)>>6);
            const mixer=row.destination+base+off+1;
            if(arm>=0&&arm+4<=row.bytes&&!(arm&3)&&
               proveExecutableBank(rom,{source:row.source,dest:row.destination,bytes:row.bytes,entryPoints:[mixer],crtTable:true}))
                audio={sites,veneer:off,mixer,returnBx:0xba};
        }
    }
    const auxAudio=audio?crtAudioAux(rom,row,irq,at,base):null;
    let sceneCall=null;
    if(ownerCall&&[0x781a,0x2a00,0xd006,0x2200,0x69a0,0x701a,0x6803,0x681b]
        .every((op,i)=>h(at+0x8a+2*i)===op)){
        const site=0x9a,hi=h(at+site),lo=h(at+site+2),
            veneer=site+4+((hi<<21)>>9)+2*(lo&2047);
        if((hi&0xf800)===0xf000&&(lo&0xf800)===0xf800&&veneer===ownerCall.veneer){
            const proven=require("./thumb-scene-methods").prepare(rom).tables;
            const targets=[...new Set([...proven.values()].map(x=>x.irq))];
            if(targets.length)sceneCall={site,veneer,targets};
        }
    }
    return {entry,base,scalars:[half,word],scalarLoads:[base+0x2c,base+0x84],ownerCall,setupCall,queueLoop,audio,auxAudio,sceneCall,
        boundaries:[...(ownerCall?[]:[0x38]),...(sceneCall?[]:[0x9a]),...(audio?[0x12a,...(auxAudio?[]:[0x18a])]:[0xac,queueLoop?0x120:0xc2]),
            ...(setupCall?[]:[0x1c8])]};
}
function crtAudioAux(rom,row,irq,at,base){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),start=row.source-ROM,
        fit=(p,n)=>p>=0xc0&&p+n<=rom.length, inside=(p,n)=>p>=start&&p+n<=start+row.bytes;
    const bl=p=>{
        if(!fit(p,4))return null;
        const hi=h(p),lo=h(p+2);
        return (hi&0xf800)===0xf000&&(lo&0xf800)===0xf800?p+4+((hi<<21)>>9)+2*(lo&2047):null;
    };
    const literal=(p,rd)=>{
        if(!fit(p,2))return null;
        const op=h(p),pool=((p+4)&~3)+4*(op&255);
        return (op&0xff00)===(0x4800|rd<<8)&&fit(pool,4)?{pool,value:w(pool)}:null;
    };
    const publish=irq.store-66;
    if(!fit(publish,6)||h(publish)!==0x9e03||h(publish+4)!==0x64b3)return null;
    const callback=literal(publish+2,3)?.value;
    if(callback===undefined||!(callback&1)||!fit((callback&~1)-ROM,2))return null;
    const from=bl(at+0x18a);
    if(from===null||!inside(from,0x3e8)||
       ![0xb5f0,0x46de,0x4657,0x464e,0x4645,0xb5e0].every((x,i)=>h(from+2*i)===x))return null;
    const published=[];
    for(let q=Math.max(0xc0,publish-512);q+4<=publish;q+=2){
        const o=literal(q,3)?.value;
        if(o!==undefined&&o>=0x03000000&&o+76<=0x03007ffc&&!(o&3)&&h(q+2)===0x9303)published.push(o+72);
    }
    const branchBases=[from+0x32,from+0x382],sites=branchBases.map(p=>p+14);
    const slots=branchBases.map(p=>{
        if(![0x681b,0x2b00,0xd004].every((x,i)=>h(p+2+2*i)===x)||
           (h(p+8)&0xff00)!==0x4a00||h(p+10)!==0x202c||h(p+12)!==0x7811)return null;
        return literal(p,3)?.value;
    });
    const veneer=bl(sites[0]);
    if(!slots[0]||slots[0]!==slots[1]||!published.includes(slots[0])||
       veneer===null||veneer!==bl(sites[1])||!inside(veneer,2)||h(veneer)!==0x4718)return null;
    const loads=[from+0x11a,from+0x14c],a=literal(loads[0],2),b=literal(loads[1],1);
    if(!a||!b||a.pool!==b.pool||a.value!==0x7fffffff||
       ![0x8903,0x188a,0x045b,0x0052,0x0c5b,0x1882,0x5cd3].every((x,i)=>h(loads[0]+2+2*i)===x)||
       ![0x468c,0x79eb,0x8902,0x4463,0x0452,0x005b,0x0c52,0x18c3].every((x,i)=>h(loads[1]+2+2*i)===x))return null;
    // This separate ARM reader scales an already selected record index.
    // Match its literal, multiply, base addition and terminal typed byte
    // access; no unmodeled cart data or dereference is admitted here.
    const stride=[];
    for(let p=start;p+16<=start+row.bytes;p+=4){
        if(w(p)!==0xe59fe020||w(p+4)!==0xe000009e||w(p+8)!==0xe0833122||w(p+12)!==0xe5d332c5||
           !inside(p+40,4)||w(p+40)!==0x00020ab0)continue;
        stride.push({load:p-start,pool:p+40-start});
    }
    if(stride.length!==1||!inside(a.pool,4))return null;
    const aux={entry:row.destination+from-start+1,sites:sites.map(p=>p-start),veneer:veneer-start,target:callback,
        reads:[{pool:a.pool-start,loads:loads.map(p=>p-start)}, {pool:stride[0].pool,loads:[stride[0].load]}]};
    return proveExecutableBank(rom,{source:row.source,dest:row.destination,bytes:row.bytes,entryPoints:[aux.entry],crtTable:true,auxAudio:aux})?aux:null;
}
function exportedRamEntries(rom,source,dest,bytes){
    const w=p=>rom.readUInt32LE(p),fit=(p,n)=>fits(p,n,rom.length),o=source-ROM,roots=new Set();
    const within=v=>{
        if(v===null)return false;
        const a=v&~1,thumb=v&1;
        return a>=dest&&a+(thumb?2:4)<=dest+bytes&&(thumb||!(a&3));
    };
    const literal=(p,r)=>{
        if(!fit(p,4))return null;
        const op=w(p);
        if(((op&0xff7ff000)>>>0)!==((0xe51f0000|(r<<12))>>>0))return null;
        const q=p+8+((op&0x800000)?1:-1)*(op&4095);
        return !(q&3)&&fit(q,4)?w(q):null;
    };
    const boot=8+4*((w(0)<<8)>>8);
    if(fit(boot,12)&&literal(boot+4,1)===0x03007ffc&&w(boot+8)===0xe5810000&&within(literal(boot,0)))
        roots.add(literal(boot,0));
    const anchors=[0xe7fd4778,0x46c04778],positions=[];
    if(typeof rom.matchWords==="function"){
        for(const word of anchors)for(const q of rom.matchWords(word,0xc0,rom.length-11)){
            if(positions.length>=65536)return [];
            positions.push(q);
        }
    }else for(let q=0xc0;q+12<=rom.length;q+=4)if(anchors.includes(w(q))){
        if(positions.length>=65536)return [];
        positions.push(q);
    }
    for(const q of positions){
        let t=null;
        if(w(q+4)===0xe51ff004&&!overlaps(o,bytes,q,12)&&!(w(q+8)&1))t=w(q+8);
        if(q+16<=rom.length&&w(q+4)===0xe59fc000&&w(q+8)===0xe12fff1c&&!overlaps(o,bytes,q,16))t=w(q+12);
        if(within(t))roots.add(t);
        if(roots.size>128)return [];
    }
    // Explicit address-consuming call/tail-call veneers. A numeric RAM
    // pointer by itself is not an executable root.
    const arms=typeof rom.matchWords==="function"?rom.matchWords(0xe1a0e00f,0xc4,rom.length-7):[];
    if(typeof rom.matchWords!=="function")for(let q=0xc4;q+8<=rom.length;q+=4){
        if(w(q)!==0xe1a0e00f)continue;
        if(arms.length>=65536)return [];
        arms.push(q);
    }
    let armScanned=0;
    for(const q of arms){
        if(++armScanned>65536)return [];
        if(!fit(q-4,12)||overlaps(o,bytes,q-4,12))continue;
        const ins=w(q+4),reg=ins&15;
        if(reg>12||((ins&0xfffffff0)>>>0)!==0xe12fff10)continue;
        const p=q-4,op=w(p),pool=p+8+((op&0x800000)?1:-1)*(op&4095),value=literal(p,reg);
        if(!overlaps(o,bytes,pool,4)&&!overlaps(p,12,pool,4)&&within(value))roots.add(value);
        if(roots.size>128)return [];
    }
    const h=p=>rom.readUInt16LE(p);
    let scanned=0;
    for(const q of candidateOffsets(rom,0xffc7,0x4700,0xc2,rom.length-1)){
        if(++scanned>65536)return [];
        if(!fit(q-2,4)||overlaps(o,bytes,q-2,4))continue;
        const reg=(h(q)>>>3)&7,op=h(q-2),pool=((q+2)&~3)+4*(op&255);
        if((op&0xff00)!==(0x4800|(reg<<8))||!fit(pool,4)||
            overlaps(o,bytes,pool,4)||overlaps(q-2,4,pool,4))continue;
        const value=w(pool);
        if(within(value))roots.add(value);
        if(roots.size>128)return [];
    }
    // A Thumb call often uses a one-instruction BX veneer instead of
    // branching directly to the RAM pointer. Resolve the register from its
    // literal producer through at most three register-only instructions.
    const preservesThunkArgument=(op,reg)=>{
        if(op===0x46c0)return true;
        if(op<0x1800)return (op&7)!==reg; // shifts, including MOVS
        if(op<0x2000)return (op&7)!==reg; // ADD/SUB register or imm3
        if(op<0x4000)return (op&0xf800)===0x2800||((op>>>8)&7)!==reg;
        if((op&0xfc00)!==0x4400)return false;
        const kind=(op>>>8)&3,src=(op>>>3)&15,dst=(op&7)|((op>>>4)&8);
        return (kind===0||kind===2)&&src<15&&dst<13&&dst!==reg;
    };
    let callScanned=0;
    for(const p of candidateOffsets(rom,0xf800,0xf000,0xc2,rom.length-3)){
        if(++callScanned>65536)return [];
        if(!fit(p,4))continue;
        const hi=h(p),lo=h(p+2);
        if((lo&0xf800)!==0xf800)continue;
        const thunk=p+4+((hi<<21)>>9)+2*(lo&2047);
        if(!fit(thunk,2))continue;
        const bx=h(thunk),reg=(bx>>>3)&7;
        if((bx&0xffc7)!==0x4700)continue;
        let prod=p-2;
        for(let gap=0;gap<3&&fit(prod,2)&&preservesThunkArgument(h(prod),reg);gap++)prod-=2;
        if(!fit(prod,2)||overlaps(prod,p+4-prod,thunk,2)||
            overlaps(o,bytes,prod,p+4-prod)||overlaps(o,bytes,thunk,2))continue;
        const op=h(prod),pool=((prod+4)&~3)+4*(op&255);
        if((op&0xff00)!==(0x4800|(reg<<8))||!fit(pool,4)||overlaps(o,bytes,pool,4)||
            overlaps(prod,p+4-prod,pool,4)||overlaps(thunk,2,pool,4))continue;
        const target=w(pool);
        if(within(target))roots.add(target);
        if(roots.size>128)return [];
    }
    for(const registration of thumbIrqRegistrations(rom)){
        if(usableIrqRegistration(registration,o,bytes)&&within(registration.handler))roots.add(registration.handler);
        if(roots.size>128)return [];
    }
    return [...roots].sort((a,b)=>a-b);
}
function greenSwapDmaPrefix(rom,bank,code){
    // A boolean DMA data prefix can share a startup copy with an IRQ
    // routine. Prove the device destination and exact transfer width/count,
    // and classify only the two on/off halfword values (not an opaque copy).
    const w=p=>rom.readUInt32LE(p),h=p=>rom.readUInt16LE(p),fit=(p,n)=>fits(p,n,rom.length);
    const prefix=code.unclassifiedBytes,start=bank.source-ROM;
    if(prefix<4||prefix>2048||(prefix&3)||code.instructions.some(x=>x.offset<prefix)||
        code.literals.some(x=>x<prefix))return null;
    const literal=(p,reg)=>{
        const op=w(p);
        if(((op&0xff7ff000)>>>0)!==((0xe51f0000|(reg<<12))>>>0))return null;
        const at=p+8+((op&0x800000)?1:-1)*(op&4095);
        return (at&3)===0&&fit(at,4)&&!overlaps(start,bank.bytes,at,4)?w(at):null;
    };
    const from=code.externalTargets.filter(target=>{
        if(target&1)return false;
        const p=target-ROM;
        return fit(p,32)&&!overlaps(start,bank.bytes,p,32)&&
            w(p)===0xe3a03301&&w(p+4)===0xe3a01381&&
            literal(p+8,0)===bank.dest&&w(p+16)===0xe58300b0&&w(p+20)===0xe58310b4&&
            w(p+24)===0xe58320b8&&w(p+28)===0xe12fff1e&&literal(p+12,2)!==null;
    });
    if(from.length!==1)return null;
    const control=literal(from[0]-ROM+12,2),count=control&65535,length=count*2;
    if(control>>>16!==0xa040||count<1||((length+3)&~3)!==prefix)return null;
    const values=[];
    for(let off=0;off<prefix;off+=2){
        const word=h(start+off);
        if(word!==0&&word!==65535)return null;
        if((off&3)===0)values.push(word===0?0:65535);
        else if(word!==0)values[values.length-1]=(values[values.length-1]|0xffff0000)>>>0;
    }
    return values;
}
// A packed-channel arithmetic loop uses a literal as a rounding scalar
// and constructs its lane mask with RSB. Recognize the full ARM producer,
// consumers and saved-LR restore; an opaque word is not carte blanche for
// other consumers in the same plan. Neither the scalar nor its address is
// part of the signature.
function packedLaneScalar(rom,bank,code,literal){
    if(!bank.crtTable)return false;
    const start=bank.source-ROM, w=p=>rom.readUInt32LE(start+p);
    const operations=new Map(code.instructions.filter(i=>!i.thumb&&i.width===4).map(i=>[i.offset,w(i.offset)]));
    const references=[];
    for(const i of code.instructions){
        const p=i.offset;
        if(i.thumb){
            const op=rom.readUInt16LE(start+p);
            if((op&0xf800)===0x4800&&(((p+4)&~3)+4*(op&255))===literal)return false;
            continue;
        }
        const op=operations.get(p);
        if(op!==undefined&&(op&0x0f7f0000)===0x051f0000&&
            p+8+((op&0x00800000)?1:-1)*(op&4095)===literal)references.push(p);
    }
    if(references.length!==1)return false;
    const p=references[0];
    if(((operations.get(p)&0xff7ff000)>>>0)!==0xe51fe000)return false;
    if(operations.get(p-4)!==0xe92d47f0)return false; // LR saved before scalar load.
    const arithmetic=[
        0xe06e728e, // RSB r7,lr,lr,LSL #5 (derive lane mask)
        0xe1a06287,0xe1811801,0xe0079861,0xe0071001,
        0xe4908004,0xe0064288,0xe04152a4,0xe0244c95,0xe084420e,
        0xe007a2a4,0xe00645e8,0xe04952a4,0xe0244c95,0xe084420e,
        0xe00742a4,0xe18aa864,0xe482a004,0xe2533001,0xcafffff0,
        0xe8bd47f0,0xe12fff1e, // restore LR; return without treating scalar as target
    ];
    return arithmetic.every((instruction,i)=>operations.get(p+4+4*i)===instruction);
}
function proveExecutableBank(rom,bank){
    if(bank.wordLoop&&bank.irqExport){
        const irqRegistrations=require("./irq-table-lowering").collectRegistrations(rom);
        bank={...bank,irqRegistrations:irqRegistrations.filter(r=>(r.target&~1)<bank.source||
            (r.target&~1)>=bank.source+bank.bytes)};
    }
    const code=require("./cpuset-bank-audit").classify(rom,bank,true);
    if(code.findings.length||code.unclassifiedBytes<0||!code.instructions.length)return null;
    const literals=code.literals.slice().sort((a,b)=>a-b),values=literals.map(p=>rom.readUInt32LE(bank.source-ROM+p));
    const valid=v=>v<=65535||v>=ROM&&v-ROM<rom.length||v>=0x02000000&&v<=0x02040000||
        v>=0x03000000&&v<=0x03008000||v>=0x04000000&&v<0x04000400||v===((v&255)*0x01010101)>>>0||
        bank.wordLoop&&(v>=0x05000000&&v<0x05000400||v>=0x06000000&&v<0x06018000||
            v>=0x07000000&&v<0x07000400||((v>>>29)===5&&(v&65535)>0&&(v&65535)<=0x4000&&!(v&0x18000000)));
    if(bank.partialVblank){
        const start=bank.source-ROM,{scalars,scalarLoads}=bank.partialVblank;
        const safeScalars=new Set();
        for(const {offset,thumb} of code.instructions){
            if(!thumb){
                const {setupCall,base}=bank.partialVblank;
                if(!setupCall||![4,8].some(delta=>offset===base+setupCall.veneer+delta))return null;
                // The veneer reads only its own distinct checked ROM target literal.
                if(scalars.includes(base+setupCall.veneer+12))return null;
                continue;
            }
            const op=rom.readUInt16LE(start+offset);
            if((op&0xf800)!==0x4800)continue;
            const pool=((offset+4)&~3)+4*(op&255),index=scalars.indexOf(pool);
            if(index>=0){
                if(offset!==scalarLoads[index])return null;
                safeScalars.add(pool);
            }
        }
        if(safeScalars.size!==scalars.length)return null;
    }
    if(bank.clippedText?.vram){
        const {vram,vramLoads}=bank.clippedText,start=bank.source-ROM,used=new Set();
        const expected=vramLoads.map(x=>Array.isArray(x)?x:[x]);
        for(const {offset,thumb} of code.instructions){
            if(!thumb)continue; // the three exact veneers use separate ROM-function literals
            const op=rom.readUInt16LE(start+offset);
            if((op&0xf800)!==0x4800)continue;
            const pool=((offset+4)&~3)+4*(op&255),index=vram.indexOf(pool);
            if(index>=0){
                if(!expected[index].includes(offset))return null;
                used.add(offset);
            }
        }
        if(used.size!==expected.reduce((n,x)=>n+x.length,0))return null;
    }
    if(bank.auxAudio){
        const start=bank.source-ROM;
        for(const {pool,loads} of bank.auxAudio.reads){
            const actual=code.instructions.filter(({offset,thumb})=>{
                if(thumb){
                    const op=rom.readUInt16LE(start+offset);
                    return (op&0xf800)===0x4800&&((offset+4)&~3)+4*(op&255)===pool;
                }
                const op=rom.readUInt32LE(start+offset);
                return (op&0x0f7f0000)===0x051f0000&&offset+8+((op&0x800000)?1:-1)*(op&4095)===pool;
            }).map(x=>x.offset);
            if(actual.length!==loads.length||!loads.every(x=>actual.includes(x)))return null;
        }
    }
    if(values.some((v,i)=>!valid(v)&&!packedLaneScalar(rom,bank,code,literals[i])&&
        !bank.partialVblank?.scalars.includes(literals[i])&&!bank.clippedText?.vram?.includes(literals[i])&&
        !bank.auxAudio?.reads.some(x=>x.pool===literals[i])))return null;
    const spans=[];
    for(const ins of code.instructions.slice().sort((a,b)=>a.offset-b.offset)){
        if(spans.length&&spans[spans.length-1]===ins.offset)spans[spans.length-1]+=ins.width;
        else spans.push(ins.offset,ins.offset+ins.width);
    }
    if(bank.wordLoop&&(literals[literals.length-1]!==bank.bytes-4||spans.some(x=>x&3)))return null;
    // The final r0 must remain the actual last loaded word. Typed prefix
    // words are inserted in address order before the proven literal pool.
    let typedDmaWords=0;
    if(bank.wordLoop&&code.unclassifiedBytes!==0){
        const prefix=greenSwapDmaPrefix(rom,bank,code);
        if(prefix===null)return null;
        typedDmaWords=prefix.length;
        values.unshift(...prefix);literals.unshift(...prefix.map((_,i)=>4*i));
    }
    return {...bank,spans,literals,values,typedDmaWords,instructions:code.instructions,externalTargets:code.externalTargets,guardedCalls:code.guardedCalls};
}
// A linker can copy independent functions and unclassified data in a
// single row. Install only closed exported components. Conflicting
// interpretations invalidate both proofs; unknown bytes remain protected
// at runtime and are not served by a raw copy or an instruction decoder.
// Admit only the finite first corridor of a copied text/bitmap owner.
// External veneers are separately decoded and guarded; neither glyph
// resource data nor later branches/returns are guessed here.
function clippedTextPrefix(rom,bank,entry){
    if(!bank.crtTable||!(entry&1))return null;
    const base=(entry&~1)-bank.dest,start=bank.source-ROM,at=start+base,
        h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),fit=(p,n)=>p>=0xc0&&p+n<=rom.length;
    const body=[
        0xb5f0,0x46de,0x4657,0x4645,0x464e,0xb5e0,0xb08f,0x6843,0x9106,0x6801,
        0x9303,0x4680,0x0017,0xa808,0x18ca,0xac0a,0x2300,0x9408,null,null,
        0xa808,null,null,0x9808,0x42a0,0xd003,0x990a,0x3101,null,null,
        0x9b03,0x2200,0x2b00,0xdd77,null,0x9307,null,0x9304,0xe004,0x9b03,
        0x3201,0x3706,0x4293,0xd06d,0x4643,0x685b,0x4293,0xd200,0xe166,0x4643,
        0x681b,0x5c9b,0x0019,0x3920,0x2b20,0xd0ee,0x9807,0x4684,0x9804,0x0049,
    ];
    const bytes=2*body.length;
    if(base<0||base+bytes>bank.bytes||!fit(at,bytes)||!body.every((op,i)=>op===null||h(at+2*i)===op))return null;
    for(const delta of [68,72]){
        const p=at+delta,op=h(p),pool=((p+4)&~3)+4*(op&255);
        if((op&0xff00)!==0x4b00||pool<at+bytes||pool+4>start+bank.bytes||
           !fit((w(pool)>>>0)-ROM,2))return null;
    }
    const calls=[];
    for(const site of [36,42,56]){
        const p=at+site,hi=h(p),lo=h(p+2),q=p+4+((hi<<21)>>9)+2*(lo&2047);
        if((hi&0xf800)!==0xf000||(lo&0xf800)!==0xf800||q<at+bytes||q+16>start+bank.bytes||(q&3)||
           w(q)!==0xe7fd4778||w(q+4)!==0xe59fc000||w(q+8)!==0xe12fff1c) return null;
        const target=w(q+12),off=(target&~1)-ROM;
        if(!(target&1)||!fit(off,2)||overlaps(start,bank.bytes,off,2)||
           calls.some(c=>overlaps(q-start,16,c.veneer,16)))return null;
        calls.push({site:base+site,veneer:q-start});
    }
    let normal=null;
    // The normal rendering loop closes at the saved-frame tail. Verify the
    // two packed tile destination constructions and leave the assertion
    // edge outside even when its bytes look like valid Thumb instructions.
    const load=(delta,reg)=>{
        const p=at+delta,op=h(p),pool=((p+4)&~3)+4*(op&255);
        return (op&0xff00)===(0x4800|reg<<8)&&pool>=at+0x330&&pool+4<=start+bank.bytes?pool:null;
    };
    const known=(offset,ops)=>ops.every((op,i)=>h(at+offset+2*i)===op);
    if(base+0x330<=bank.bytes&&
        known(0x11e,[0x9904,0x468c,0x9b05,0x4463,0x785b,0x3301,0x18ff,0x9b03,0x3201,0x4293,0xd191,
            0xb00f,0xbcf0,0x46bb,0x46b2,0x46a9,0x46a0,0xbcf0,0xbc01,0x4700])&&
        known(0x90,[0x4461,0x46b3,0x0149,0x00a6,0x9600,0x1808])&&
        known(0xa8,[0x6804,0x4321,0x6001])&&
        known(0x16e,[0x40b5,0x46a1,0x681c,0x3d01,0x4449])&&
        known(0x1a6,[0x680c,0x46a2,0x464c,0x4655,0x432c,0x600c])&&h(at+0x32e)===0xe6f6){
        const left=load(0x8e,0),right=load(0x16c,4);
        if(left!==null&&right!==null&&left!==right){
            const dst=w(left);
            if(dst>=0x06010000&&dst<=0x06017fc0&&!(dst&31)&&w(right)===dst+32)
                normal={bytes:0x330,vram:[left-start,right-start],vramLoads:[base+0x8e,base+0x16c]};
        }
    }
    return {base,bytes,calls,normal};
}
// Packed-font compositor with a four-high-register frame and repeated
// adjacent-pixel blends. The assertion entry is not part of the copied
// typed renderer. The normal exit uses the real restored Thumb link.
function clippedPackedGlyphFrame(rom,bank,entry){
    if(!bank.crtTable||!(entry&1))return null;
    const base=(entry&~1)-bank.dest,start=bank.source-ROM,at=start+base,bytes=0x596,
        h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    if(base<0||base+0x5a8>bank.bytes||at<0xc0||at+0x5a8>rom.length)return null;
    const groups=[
        [0,[0xb5f0,0x4657,0x46de,0x464e,0x4645,0xb5e0,0x4b0a,0x681b,0xb08b,0x0004,0x469a,
            0x9108,0x2b00,0xd100,0xe2ad,0x6841,0x2900,0xdc00,0xe2a9,0x4d05,0x2300,0x9509,0x2000,0x2507,
            0x4656,0x46a1,0x4694,0xe290]],
        [0x40,[0x9909,0x3a20,0x0052,0x5a52,0x6874,0x68f1,0x1b09,0x3101,0x9101]],
        [0xe0,[0x402c,0x1a64,0x4443,0x49f2,0x00db,0x468a,0x191b,0x2402,0x9902,0x408c]],
        [0x4a4,[0x9902,0x408c,0x4641,0x46a2,0x009b,0xe001]],
        [0x544,[0x4917,0x009b,0x585a,0x4322,0x505a,0x464b,0x6859,0x9b07]],
        [0x576,[0x4288,0xdbef,0xb00b,0xbcf0,0x46bb,0x46b2,0x46a9,0x46a0,0xbcf0,0xbc01,0x4700,
            0x2308,0x4698,0x2300,0x44c4,0xe7de]],
        [bytes,[0x4b04,0x4a04,0x4805,0x4905]],
    ];
    if(!groups.every(([q,ops])=>ops.every((x,i)=>h(at+q+2*i)===x)))return null;
    const state=w(at+0x38),atlas=w(at+0x3c);
    if((state&3)||state<0x03000000||state>0x03007ffc||atlas<ROM+0xc0||(atlas&1)||
        atlas-ROM+2>rom.length||overlaps(start,bank.bytes,atlas-ROM,2))return null;
    const pools=[0x4b0,0x5a4],loads=[
        [0xe6,0x134,0x182,0x1d4,0x228,0x27c,0x2c8,0x318,0x368,0x3b4,0x404,0x454,0x4a0],
        [0x4f4,0x544],
    ];
    if(pools.some((q,i)=>{
        const value=w(at+q);
        return value<0x06000000||value>0x0600ffe0||(value&31)||value!==w(at+pools[0])||
            loads[i].some(pc=>{
                const op=h(at+pc);
                return (op&0xff00)!==0x4900||(((base+pc+4)&~3)+4*(op&255))!==base+q;
            });
    }))return null;
    return {base,bytes,calls:[],frameBounds:true,vram:pools.map(q=>base+q),
        vramLoads:loads.map(lanes=>lanes.map(q=>base+q))};
}
// One unsigned 16-bit monochrome mask per printable ASCII character.
// Space and newline never reach this load; unsupported codes are not admitted.
function clippedPackedGlyphRows(rom,banks){
    const sites=new Map(),blocked=new Set();
    const indexer=[0x464a,0x6812,0x5c12,0x2a0a,0xd011,0x1d1c,0x9407,0x2a20,0xd000,0xe566];
    for(const bank of banks){
        const start=bank.source-ROM;
        const thumb=new Set((bank.instructions??[]).filter(x=>x.thumb&&x.width===2).map(x=>x.offset));
        const literals=new Set(bank.literals??[]);
        for(const entry of bank.entryPoints??[]){
            const frame=clippedPackedGlyphFrame(rom,bank,entry);
            if(!frame)continue;
            const b=frame.base,off=b+0x46,at=start+b;
            if(![0,0x26,0x2a,0x40,0x42,0x44,0x46].every(p=>thumb.has(b+p))||
                !literals.has(b+0x3c)||
                !indexer.every((op,i)=>thumb.has(b+0x55e+2*i)&&rom.readUInt16LE(at+0x55e+2*i)===op))continue;
            const atlas=rom.readUInt32LE(at+0x3c),q=atlas-ROM,n=95;
            if(q+2*n>rom.length||rom.readUInt16LE(q)!==0||
                banks.some(other=>overlaps(other.source-ROM,other.bytes,q,2*n)))continue;
            // Store the masks as four alphabetic nibbles apiece; no ROM byte
            // backing, no Java Unicode-escape hazards, no per-load array.
            let masks="";
            for(let i=1;i<n;i++){
                const word=rom.readUInt16LE(q+2*i);
                for(let shift=12;shift>=0;shift-=4)masks+=String.fromCharCode(97+((word>>>shift)&15));
            }
            const key=bank.source+":"+bank.dest+":"+off;
            if(sites.has(key)||blocked.has(key)){sites.delete(key);blocked.add(key);continue;}
            const address="0x"+atlas.toString(16)+"u";
            sites.set(key,{
                guard:`Program.NO_CARTRIDGE&&R[1]==${address}&&R[2]>=2&&R[2]<=188&&(R[2]&1)==0&&(R[13]&3)==0&&((R[13]>=0x03000000u&&R[13]<=0x03007fd8u)||(R[13]>=0x02000000u&&R[13]<=0x0203ffd8u))&&g.rw(R[13]+36)==${address}`,
                assignment:`String glyphMasks="${masks}";int glyphAt=(R[2]-2)*2;R[2]=((glyphMasks.charAt(glyphAt)-97)<<12)|((glyphMasks.charAt(glyphAt+1)-97)<<8)|((glyphMasks.charAt(glyphAt+2)-97)<<4)|(glyphMasks.charAt(glyphAt+3)-97);`,
            });
        }
    }
    return sites;
}
function proveIsolatedEntries(rom,bank){
    const limit=24;
    if(bank.entryPoints.length<2||bank.entryPoints.length>limit)return null;
    const marks=plan=>{
        const map=new Map(),guards=new Map();
        for(const call of plan.guardedCalls)guards.set(call.offset,JSON.stringify(call));
        for(const {offset,thumb,width} of plan.instructions){
            const tag=`code:${offset}:${thumb}:${width}:${guards.get(offset)??""}`;
            for(let j=0;j<width;j++)map.set(offset+j,tag);
        }
        for(const off of plan.literals)for(let j=0;j<4;j++)map.set(off+j,"word:"+off);
        return map;
    };
    const parts=[];
    for(const entry of bank.entryPoints){
        const input={...bank,entryPoints:[entry]};
        let plan=proveExecutableBank(rom,input)||
            (entry===bank.vblank?.auxAudio?.entry?proveExecutableBank(rom,{...input,auxAudio:bank.vblank.auxAudio}):null)||
            (entry===bank.vblank?.entry?proveExecutableBank(rom,{...input,partialVblank:bank.vblank}):null);
        if(!plan){
            const clippedText=clippedTextPrefix(rom,bank,entry);
            if(clippedText){
                if(clippedText.normal)plan=proveExecutableBank(rom,{...input,clippedText:{...clippedText,...clippedText.normal}});
                if(!plan)plan=proveExecutableBank(rom,{...input,clippedText});
            }
            if(!plan){
                const packedFrame=clippedPackedGlyphFrame(rom,bank,entry);
                if(packedFrame)plan=proveExecutableBank(rom,{...input,clippedText:packedFrame});
            }
        }
        if(plan)parts.push({entry,plan,marks:marks(plan),conflict:false});
    }
    for(const [i,first] of parts.entries())for(const second of parts.slice(i+1)){
        const [small,large]=first.marks.size<=second.marks.size?[first.marks,second.marks]:[second.marks,first.marks];
        if([...small].some(([k,v])=>large.has(k)&&large.get(k)!==v))
            first.conflict=second.conflict=true;
    }
    const accepted=parts.filter(x=>!x.conflict);
    if(!accepted.length)return null;
    const instructions=new Map(),literals=new Set(),targets=new Set(),guards=new Map();
    for(const {plan} of accepted){
        for(const ins of plan.instructions)instructions.set(ins.offset,ins);
        for(const off of plan.literals)literals.add(off);
        for(const t of plan.externalTargets)targets.add(t);
        for(const call of plan.guardedCalls)guards.set(call.offset,call);
    }
    const code=[...instructions.values()].sort((a,b)=>a.offset-b.offset),spans=[];
    for(const {offset,width} of code){
        if(spans.length&&spans.at(-1)===offset)spans[spans.length-1]+=width;
        else spans.push(offset,offset+width);
    }
    const offsets=[...literals].sort((a,b)=>a-b),entryPoints=accepted.map(p=>p.entry),
        ignored=bank.entryPoints.filter(p=>!entryPoints.includes(p));
    return {...bank,spans,literals:offsets,values:offsets.map(p=>rom.readUInt32LE(bank.source-ROM+p)),
        instructions:code,externalTargets:[...targets],guardedCalls:[...guards.values()],
        entryPoints,ignored,partial:true};
}
function executableBankKey(bank){return `${bank.source}:${bank.dest}:${bank.bytes}`;}
function proveArmStartupBanks(rom,initializers){
    const candidates=discoverArmStartupBanks(rom,initializers),groups=new Map(),result=[];
    for(const bank of candidates){
        const key=executableBankKey(bank),group=groups.get(key);
        if(group)group.push(bank);else groups.set(key,[bank]);
    }
    for(const [key,group] of groups){
        const bank=group[0];
        if([...groups].some(([otherKey,[other]])=>otherKey!==key&&overlaps(other.dest,other.bytes,bank.dest,bank.bytes)))
            continue; // A single address cannot dispatch two different proven code images.
        const entries=[...new Set(group.flatMap(p=>p.entryPoints))];
        const code=proveExecutableBank(rom,{...bank,entryPoints:entries,wordLoop:group.some(p=>p.wordLoop)});
        if(!code)continue;
        for(const install of group)result.push({...code,...install,wordLoop:!!install.wordLoop,bankKey:key});
    }
    return result;
}


// Read-only admission frontier for a literal-free ARM leaf behind a Thumb
// word-copy installer. The caller supplies *already decoded*, forward
// instruction starts from its control-flow analysis; this function does not
// scan every halfword for a convincing-looking literal or registration.
// Neither the classified bytes nor the caller evidence authorize dispatch
// or allow replacement of the copied terminal R0.
function diagnoseLiteralFreeArmWordBanks(rom,{installers=[],launchers=[]}={}){
    const limit=Math.min(rom.length,0x02000000),fit=(p,n)=>fits(p,n,limit);
    if(!Array.isArray(installers)||!Array.isArray(launchers)||
        installers.length>64||launchers.length>256)return [];
    const h=p=>rom.readUInt16LE(p);
    const at=a=>Number.isInteger(a)&&!(a&1)&&fit(a-ROM,2)?a-ROM:-1;
    const bl=p=>{
        if(!fit(p,4))return -1;
        const hi=h(p),lo=h(p+2);
        if((hi&0xf800)!==0xf000||(lo&0xf800)!==0xf800)return -1;
        const q=p+4+((hi<<21)>>9)+2*(lo&2047);
        return fit(q,2)?q:-1;
    };
    const loop=[0x1aa3,0x2003,0x181b,0x4383,0xd003,0xc901,0xc201,0x3b04,0xd1fb,0x4770];
    const literal=(p,r)=>fit(p,2)?thumbLiteral(rom,p,r):null;
    const install=[];
    for(const start of new Set(installers)){
        const p=at(start),q=bl(p+6);
        if(p<0||p>=0x1000||!fit(p,10)||!fit(q,20)||!loop.every((op,i)=>h(q+2*i)===op))continue;
        const src=literal(p,1),dst=literal(p+2,2),end=literal(p+4,4);
        if(!src||!dst||!end)continue;
        const source=src.value,dest=dst.value,n=end.value-dest;
        if(((source|dest|n)&3)||n<4||n>0x2000||
            dest<0x03000000||dest+n>0x03007ffc||!fit(source-ROM,n))continue;
        const excluded=[[p,10],[q,20],...([src,dst,end].map(x=>[x.pool,4]))];
        if(excluded.some(([x,w])=>!fit(x,w)||overlaps(source-ROM,n,x,w))||
            [src,dst,end].some(x=>overlaps(x.pool,4,p,10)||overlaps(x.pool,4,q,20)))continue;
        install.push({source,dest,bytes:n,link:start+11,site:ROM+q+10,
            copyCaller:start,copyReturn:start+10});
    }
    const result=[];
    for(const bank of install){
        if(install.some(other=>other!==bank&&overlaps(other.dest,other.bytes,bank.dest,bank.bytes)))continue;
        const witnesses=[];
        for(const start of new Set(launchers)){
            const p=at(start);
            if(p<0||p<=bank.copyCaller-ROM||!fit(p,6))continue;
            const target=literal(p,3);
            if(!target||target.value!==bank.dest)continue;
            // Optional Thumb LSLS to prepare an argument without changing
            // the target in r3. No store, call, condition, or clobber allowed.
            const prep=h(p+2),skip=(prep&0xf800)===0&&(prep&7)!==3?2:0;
            const call=p+2+skip,q=bl(call);
            if(!fit(q,2)||h(q)!==0x4718)continue;
            const excluded=[[p,call+4-p],[q,2],[target.pool,4]];
            if(excluded.some(([x,w])=>!fit(x,w)||overlaps(bank.source-ROM,bank.bytes,x,w))||
                overlaps(p,call+4-p,target.pool,4)||overlaps(q,2,target.pool,4)||overlaps(p,call+4-p,q,2))continue;
            witnesses.push({load:start,call:ROM+call,veneer:ROM+q,returnAddress:(ROM+call+4)|1});
        }
        if(!witnesses.length)continue;
        const code=require("./cpuset-bank-audit").classify(rom,{...bank,entryPoints:[bank.dest]},true);
        if(code.findings.length||code.unresolved.length||code.unclassifiedBytes!==0||
            code.reachableCodeBytes!==bank.bytes||code.literals.length||code.externalTargets.length||
            code.guardedCalls.length||code.exceptionReturns.length||
            code.instructions.length*4!==bank.bytes||code.instructions.some(i=>i.thumb||i.width!==4))continue;
        const w=offset=>rom.readUInt32LE(bank.source-ROM+offset);
        const leafOp=v=>{
            if(v===0xe12fff1e)return true;
            if((v>>>28)===15)return false;
            // Local B (not BL), ordinary register block transfers, and
            // ALU operations from the copied leaf only. No hidden returns,
            // services, PC register operands, or coprocessor side exits.
            if((v&0x0e000000)===0x0a000000)return (v&0x01000000)===0;
            if((v&0x0e000000)===0x08000000)
                return (v&0x00408000)===0&&((v>>>16)&15)!==15;
            if((v&0x0c000000)!==0||((v>>>12)&15)===15||((v>>>16)&15)===15)return false;
            if((v&0x02000000)!==0)return true;
            return (v&0x00000090)!==0x90&&(v&15)!==15&&
                ((v&0x10)===0||((v>>>8)&15)!==15)&&(v&0x0ffffff0)!==0x012fff10;
        };
        if(w(bank.bytes-4)!==0xe12fff1e||code.instructions.some(i=>!leafOp(w(i.offset))))continue;
        // The observable value of R0 is the final source word after the
        // copy, not zero. Neither put that word in generated data nor
        // admit the bank until its lifetime/observers can be proved.
        result.push({...bank,witnesses,armInstructions:code.instructions.length,
            terminalR0:"requires-observability-proof",admitted:false});
    }
    return result;
}

function emitJava(dir,plans,initializers=[],armBanks=[]){
    const fs=require("node:fs"),path=require("node:path"),out=["package com.gba2apk.game;","final class NativeCrtData {"],
        hex=v=>"0x"+(v>>>0).toString(16), methods=[];
    for(const [i,p] of plans.entries()){
        out.push(`static void row${i}(Game g){switch(g.R[4]){`);
        for(const row of p.rows)out.push(`case ${hex(row.tableRow)}:g.R[0]=${hex(row.source)};g.R[1]=${hex(row.destination)};g.R[2]=${hex(row.control)};break;`);
        out.push(`case ${hex(p.table+12*p.rows.length)}:g.R[0]=g.R[1]=g.R[2]=0;break;`,
            'default:g.unsupported("fila CRT fuera del catálogo traducido");return;}g.R[4]+=12;}');
        out.push(`static void copy${i}(Game g){switch(g.R[4]-12){`);
        for(const [j,row] of p.rows.entries()){
            if(row.unresolved){
                out.push(`case ${hex(row.tableRow)}:g.unsupported("copia CRT no traducida: fuente ${hex(row.source)}, destino ${hex(row.destination)}, ${row.bytes} bytes");return;`);
                continue;
            }
            out.push(`case ${hex(row.tableRow)}:copy${i}_${j}(g);return;`);
            if(row.fillValue!==undefined){
                methods.push(`private static void copy${i}_${j}(Game g){g.fillTypedCrtWords(${hex(row.source)},${hex(row.destination)},${hex(row.control)},${row.bytes},${hex(row.fillValue)});}`);
                continue;
            }
            if(row.bank){
                const b=row.bank;
                const offsets=b.literals.concat(b.nullableOffsets??[]),values=b.values.concat((b.nullableOffsets??[]).map(()=>0));
                methods.push(`private static void copy${i}_${j}(Game g){g.installTypedCrtBank(${hex(row.source)},${hex(row.destination)},${hex(row.control)},${row.bytes},new int[]{${b.spans.join(",")}},new int[]{${offsets.join(",")}},new int[]{${values.map(hex).join(",")}});}`);
                continue;
            }
            if(row.forwarders){
                const targets=row.forwarders.map(x=>hex(x.destination)).join(",");
                methods.push(`private static void copy${i}_${j}(Game g){g.installTypedCrtForwarders(${hex(row.source)},${hex(row.destination)},${hex(row.control)},new int[]{${targets}});}`);
                continue;
            }
            const chunks=[];
            for(let k=0;k<row.offsets.length;k+=96){
                const name=`part${i}_${j}_${k/96}`;
                chunks.push(`${name}(g);`);
                methods.push(`private static void ${name}(Game g){g.putTypedCrtWords(${hex(row.destination)},new int[]{${row.offsets.slice(k,k+96).join(",")}},new int[]{${row.values.slice(k,k+96).map(hex).join(",")}});}`);
            }
            for(const [offset,value] of row.booleanBytes??[])
                chunks.push(`g.wb(${hex(row.destination+offset)},(byte)${hex(value)});`);
            methods.push(`private static void copy${i}_${j}(Game g){g.${row.partialData?"beginPartialTypedCrtCopy":"beginTypedCrtCopy"}(${hex(row.source)},${hex(row.destination)},${hex(row.control)},${row.bytes});${chunks.join("")}}`);
        }
        out.push('default:g.unsupported("copia CRT fuera del catálogo traducido");}}');
    }
    for(const [i,p] of initializers.entries()){
        out.push(`static boolean initialize${i}(Game g){int[] r=g.R;`,
            `if(r[0]!=${hex(p.src)}||r[1]!=${hex(p.dst)}||r[2]!=${hex(p.ctrl)})return false;`,
            `int p=${hex(p.dst)};for(int n=0;n<${p.n};n++,p+=12){initialWord(g,p,0);initialWord(g,p+4,0);initialWord(g,p+8,n);}`);
        for(const r of p.records)out.push(
            `initialWord(g,p,${hex(r.startGetter)});initialWord(g,p+4,${hex(r.endGetter)});initialWord(g,p+8,0);initialWord(g,p+12,0);p+=16;`);
        out.push("return true;}");
    }
    for(const [i,p] of armBanks.entries()){
        if(p.wordLoop){
            out.push(`private static final int[] OFF${i}={${p.literals.join(",")}}, VAL${i}={${p.values.map(hex).join(",")}};`,
                `static boolean armBank${i}(Game g,boolean store){int[] r=g.R;`,
                `int n=r[2]-${hex(p.dest)};`,
                `if(r[14]!=${hex(p.link)}||n<0||n>=${p.bytes}||(n&3)!=0||r[3]!=${p.bytes}-n||`,
                `r[4]!=${hex(p.dest+p.bytes)}||r[1]!=${hex(p.source)}+n+(store?4:0)||!g.crtCopyQuiescent())return false;`,
                `int k=java.util.Arrays.binarySearch(OFF${i},n);`,
                "if(store){",
                `    if(k<0)g.writeProvenRamCodeWord(r[2]);else g.ww(r[2],VAL${i}[k]);r[2]+=4;`,
                "}else{",
                `    r[0]=k<0?0:VAL${i}[k];r[1]+=4;`,
                "}return true;}");
            continue;
        }
        if(p.dma){
            const {base,value,stm,writeback,half}=p.dma;
            const data=`${hex(p.source)},${hex(p.dmaDest??p.dest)},${hex(p.control)},new int[]{${p.spans.join(",")}},new int[]{${p.literals.join(",")}},new int[]{${p.values.map(hex).join(",")}}`;
            if(stm)out.push(`static boolean armBank${i}(Game g){return g.writeProvenDmaRamStm(${base},${stm.join(",")},${writeback},${data});}`);
            else out.push(`static boolean armBank${i}(Game g){return g.${half?"writeProvenDmaRamHalf":"writeProvenDmaRamBank"}(g.R[${base}]+${half?10:8},g.R[${value}],${data});}`);
            continue;
        }
        out.push(`static boolean armBank${i}(Game g){int[] r=g.R;`,
            `if(r[0]!=${hex(p.cpuSource??p.source)}||r[1]!=${hex(p.cpuDest??p.dest)}||r[2]!=${hex(p.control)})return false;`,
            `g.installTypedRamBank(${hex(p.dest)},${p.bytes},new int[]{${p.spans.join(",")}},new int[]{${p.literals.join(",")}},new int[]{${p.values.map(hex).join(",")}});`,
            "return true;}");
    }
    if(initializers.length)out.push("static void initialWord(Game g,int p,int v){g.wh(p,v);g.wh(p+2,v>>>16);}");
    for(const method of methods)out.push(method);
    out.push("}");
    fs.writeFileSync(path.join(dir,"NativeCrtData.java"),out.join("\n")+"\n",{flag:"wx"});
}
// The immutable cartridge image keeps its boot word in all ordinary read
// modes. A detector can compare it before and after command writes without
// exposing a general cartridge read. Match the complete detector (including
// alternate hardware exits) only inside already-proved relocated Thumb code.
function normalGamePakProbe(rom,banks){
    const sites=new Map(),plans=[];
    if(rom.length<0xc4)return {sites,plans};
    const boot=rom.readUInt32LE(0);
    if((boot>>>24)!==0xea)return {sites,plans}; // unconditional ARM B
    const entry=8+((boot<<8)>>6);
    if(entry<0xc0||entry+4>rom.length||(entry&3))return {sites,plans};
    const reads=[[0x12,4],[0x1e,6],[0x72,6],[0x94,0]];
    const constants=[[0,7,0x04000200],[0x28,4,0x08000058],[0x32,5,0x080000b2],
                     [0x5c,0,0x08000aaa],[0x62,1,0x08000554]];
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const cc=(at,to,c)=>0xd000|c<<8|((to-at-4)>>1&255),
          b=(at,to)=>0xe000|((to-at-4)>>1&2047);
    const branch=new Map([
        [0x26,cc(0x26,0x52,0)],[0x42,cc(0x42,-12,0)],[0x46,b(0x46,-12)],
        [0x50,b(0x50,-12)],[0x7a,cc(0x7a,0xa4,1)],[0x9e,cc(0x9e,0x4e,0)],
        [0xa2,b(0xa2,-12)],[0xa8,b(0xa8,-12)]
    ]);
    const groups=[
        // Save IE and mask only VBlank. Compare the array word with the
        // value after the short reset/ID protocol.
        [0x02,[0x883a,0x2001,0x0013,0x4383,0x803b,0x2380,0x21ff,0x051b]],
        [0x12,[0x681c,0x8019,0x46c0,0x2590,0x801d,0x46c0,0x681e,0x8019,0x46c0,0x42b4]],
        // Alternate first response: read header marker, restore IE and
        // report result. It remains unmodified and is not a detached ROM capability.
        [0x2a,[0x3d4e,0x8025,0x46c0,0x2696]],
        [0x34,[0x782d,0x8026,0x46c0,0x8019,0x46c0,0x803a,0x42b5]],
        [0x44,[0x3003]],[0x4e,[0x2000]],
        // Two longer unlock sequences must only branch on the same word
        // equality. Neither may export raw chip IDs as a typed resource.
        [0x52,[0x21f0,0x4689,0x8019,0x46c0,0x26a9]],
        [0x5e,[0x8006,0x46c0]],
        [0x64,[0x3e53,0x4688,0x800e,0x46c0,0x8005,0x46c0,0x4649,0x681e,0x8019,0x46c0,0x42b4]],
        [0x7c,[0x8019,0x46c0,0x26aa,0x8006,0x46c0,0x4641,0x3e55,0x800e,0x46c0,0x8005,0x46c0,0x4649,
               0x6818,0x8019,0x46c0,0x803a,0x4284]],
        [0xa0,[0x2003]],[0xa4,[0x2002,0x803a]],
        // Shared return: restore both low/high callee-saved registers and
        // use the saved link. In the immutable case MOV R0,#0 precedes it.
        [-12,[0xbcc0,0x46b9,0x46b0,0xbcf8,0xbc02,0x4708]]
    ];
    const opcodes=new Map(branch);
    for(const [p,ops] of groups)ops.forEach((op,i)=>opcodes.set(p+2*i,op));
    for(const bank of banks){
        if(!bank.instructions?.length||!bank.literals?.length)continue;
        const start=bank.source-ROM,end=start+bank.bytes;
        if(start<0xc0||end>rom.length)continue;
        const thumb=new Set(bank.instructions.filter(i=>i.thumb&&i.width===2).map(i=>i.offset)),
            literals=new Set(bank.literals);
        for(const offset of thumb){
            const p=start+offset;
            if(offset<12||p+0xaa>end||(h(p)&0xff00)!==0x4f00||
                ![...opcodes].every(([j,value])=>thumb.has(offset+j)&&h(p+j)===value))continue;
            let valid=true;
            for(const [j,r,value] of constants){
                const ins=h(p+j),at=(((offset+j+4)&~3)+4*(ins&255));
                if(!thumb.has(offset+j)||(ins&0xff00)!==(0x4800|r<<8)||at<offset+0xaa||at+4>bank.bytes||
                    !literals.has(at)||w(start+at)!==value){valid=false;break;}
            }
            if(!valid||reads.some(([j])=>sites.has(bank.dest+offset+j)))continue;
            const lift=reads.map(([j,r])=>{
                const address=bank.dest+offset+j;
                sites.set(address,{
                    guard:`Program.NO_CARTRIDGE&&Program.ENTRY==0x${(ROM+entry).toString(16)}u&&R[3]==0x08000000u`,
                    // Reconstruct from the compiler's semantic boot entry,
                    // not from arbitrary copied ROM or opcode bytes.
                    assignment:`R[${r}]=0xea000000u|(((Program.ENTRY-0x08000008u)>>2)&0x00ffffffu);`
                });
                return address;
            });
            plans.push({address:bank.dest+offset,boot:ROM+entry,reads:lift,model:"immutable"});
        }
    }
    return {sites,plans};
}

// A special-cart save import can test fixed end slots for one of two
// version markers. For the exact immutable-cartridge geometry, expose
// verified erased words and ordinary undriven-bus words only at those
// compared loads. Never substitute a marker or claim an import occurred.
function classicErasedSlotProbe(rom){
    const sites=new Map(),plans=[],size=rom.length,fit=(p,n)=>p>=0xc0&&p+n<=size;
    if(![0x400000,0x800000,0x1000000,0x2000000].includes(size))return {sites,plans};
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),
        exact=(p,ops)=>fit(p,2*ops.length)&&ops.every((v,i)=>h(p+2*i)===v),
        hex=n=>"0x"+(n>>>0).toString(16)+"u";
    let tail;
    const erasedStart=()=>{
        if(tail!==undefined)return tail;
        if(typeof rom.gbaErasedTailStart==="function")return tail=rom.gbaErasedTailStart();
        tail=size;while(tail>0xc0&&rom.readUInt8(tail-1)===255)tail--;
        return tail;
    };
    const jump=p=>{
        if(!fit(p,2)||(h(p)&0xf800)!==0xe000)return null;
        const at=p+4+((h(p)<<21)>>20);
        return fit(at,2)?at:null;
    };
    const literal=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,value:w(at)}:null;
    };
    const outside=(p,n,q,m)=>!overlaps(p,n,q,m);
    for(const near of candidateOffsets(rom,0xffff,0x6811,0xc4,Math.min(size-73,0x2000000))){
        const p=near-4,n=76;
        if(!fit(p,n)||!exact(p+4,[0x6811,0x4299,0xd100])||h(p+12)!==0x6811||
            !exact(p+16,[0x4291,0xd100]))continue;
        const first=literal(p,2),a=literal(p+2,3),b=literal(p+14,2),t0=jump(p+10);
        if(!first||!a||!b||t0===null||jump(p+20)!==t0||a.value===0||
            a.value===0xffffffff||b.value!==a.value+1)continue;
        const reserve=ROM+0x400000-first.value;
        if(reserve<0x1000||reserve>0x100000||(reserve&(reserve-1)))continue;
        const destinations=[t0],addresses=[first.value],refs=[first.at,a.at,b.at],
            reads=[{site:p+4,base:2,rd:1,index:0},{site:p+12,base:2,rd:1,index:0}];
        let ok=true;
        for(let i=1,q=p+22;i<4;i++,q+=18){
            const l=literal(q,1),t=jump(q+8),last=i===3;
            if(!l||l.value!==ROM+(0x400000<<i)-reserve||t===null||jump(q+16)!==t||
                !exact(q+2,[0x6808,0x4298,0xd100])||
                !exact(q+10,last?[0x680b,0x4293,0xd100]:[0x6809,0x4291,0xd100])){
                ok=false;break;
            }
            refs.push(l.at);addresses.push(l.value);destinations.push(t);
            reads.push({site:q+2,base:1,rd:0,index:i},{site:q+10,base:1,rd:last?3:1,index:i});
        }
        if(!ok||new Set(destinations).size!==4)continue;
        const consumer=t0+4,next=jump(consumer+4);
        if(next===null||!outside(next,2,p,n)||!exact(consumer,[0x4653,0x6459]))continue;
        for(const [i,t] of destinations.entries()){
            if(!fit(t,6)||!outside(t,i?6:10,p,n)||(h(t)&0xff00)!==0x2100||
                (h(t+2)&0xf83f)!==0x0009||((h(t)&255)*2**(h(t+2)>>>6&31))!==addresses[i]-ROM||
                i&&jump(t+4)!==consumer){
                ok=false;break;
            }
        }
        if(!ok||refs.some(q=>!outside(q,4,p,n)||destinations.some((t,i)=>!outside(q,4,t,i?6:10)))||
            reads.some(r=>sites.has(ROM+r.site))||erasedStart()>first.value-ROM)continue;
        // mGBA GBALoad32's normal cartridge model first uses the 32 MiB
        // Game Pak window, not modulo the input size. Outside installed
        // ROM memory, the two 16-bit lanes retain address-derived data.
        // https://github.com/mgba-emu/mgba/blob/master/src/gba/memory.c#L399-L409
        const values=addresses.map(x=>(x-ROM)+4<=size?0xffffffff:
            (((x>>>1)&65535)|((((x+2)>>>1)&65535)<<16))>>>0);
        if(values.some(v=>v===a.value||v===b.value))continue;
        for(const {site,base,rd,index} of reads){
            const liveTags=index? `&&R[3]==${hex(a.value)}&&R[2]==${hex(b.value)}`:`&&R[3]==${hex(a.value)}`;
            sites.set(ROM+site,{guard:`Program.NO_CARTRIDGE&&Program.ROM_LENGTH==${size}&&R[${base}]==${hex(addresses[index])}${liveTags}`,
                assignment:`R[${rd}]=${hex(values[index])};`});
        }
        plans.push({address:ROM+p,reads:reads.map(r=>ROM+r.site),reservedBytes:reserve,romBytes:size,offsets:addresses.map(x=>x-ROM)});
        if(plans.length>=32)break;
    }
    return {sites,plans};
}

// Mode-select write/readback compiled for the immutable ordinary Game Pak.
// This is not a SuperCard or flashcart protocol implementation: the actual
// guest writes stay unchanged and are ignored by the read-only cart bus.
function ordinaryCartModeProbe(rom){
    const sites=new Map(),plans=[],result={sites,plans},size=rom.length,ROM=0x08000000;
    if(![0x400000,0x800000,0x1000000,0x2000000].includes(size))return result;
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),fit=(p,n)=>p>=0xc0&&p<=size-n;
    const refs=new Map([[10,[3,0x04000052]],[12,[2,0x051f]],[16,[3,0x09fffffe]],
        [18,[2,0xffffa55a]],[28,[1,null]],[50,[3,0x04000204]],[52,[2,0x4317]]]);
    const ops=[
        0x2380,0x2240,0x2105,0x04db,0x601a,0,0,0x801a,0,0,0x801a,0x801a,0x8019,0x8019,
        0,0x700c,0x801a,0x801a,0x224c,0x801c,0x801c,0x780b,0x54b3,0x2b00,0xd102,
        0,0,0x801a,
    ];
    const hex=v=>"0x"+(v>>>0).toString(16),width=2*ops.length;
    const examined=rom.matchHalfwords?rom.matchHalfwords(0xffff,ops[0],0xc0,size-1):
        (function*(){for(let p=0xc0;p+2<=size;p+=2)if(h(p)===ops[0])yield p;})();
    for(const p of examined){
        if(!fit(p,width+2)||!ops.every((v,i)=>!v||h(p+2*i)===v))continue;
        const pools=[];
        let slot=0,valid=true;
        for(const [offset,[r,expected]] of refs){
            const at=p+offset,x=h(at),ref=((at+4)&~3)+4*(x&255);
            if(x>>>8!==0x48+r||ref<p+width||!fit(ref,4)){valid=false;break;}
            const word=w(ref);
            if(expected===null)slot=word;
            else if(word!==expected){valid=false;break;}
            pools.push(ref);
        }
        const target=slot-ROM;
        if(!valid||!fit(target,2)||(target&3)||target>=p&&target<p+width||
            pools.some(q=>target>=q&&target<q+4)||rom.readUInt8(target)!==0)continue;
        // R4 must be the verified nonzero marker, so already-active boot
        // variants/data don't get treated as this immutable zero result.
        const scope=`Program.NO_CARTRIDGE&&Program.ROM_LENGTH==${size}&&R[1]==${hex(slot)}&&R[2]==76&&R[3]==0x09fffffe&&R[4]==1&&`+
            "((R[6]>=0x02000000&&R[6]<=0x0203ffb3)||(R[6]>=0x03000000&&R[6]<=0x03007fb3))";
        const read=ROM+p+42;
        sites.set(read,{guard:scope,assignment:"R[3]=0;"});
        plans.push({address:ROM+p,read,target:slot,romBytes:size,mode:"ordinary-immutable"});
        if(plans.length===32)break;
    }
    return result;
}

module.exports={keyRepeatStartupRecords,packedKeyRepeatStartupRecords,crtRegions,inspectFramePattern,audit,closedPlans,initializeRanges,discoverArmStartupBanks,proveArmStartupBanks,diagnoseLiteralFreeArmWordBanks,normalGamePakProbe,clippedPackedGlyphRows,classicErasedSlotProbe,ordinaryCartModeProbe,emitJava};
