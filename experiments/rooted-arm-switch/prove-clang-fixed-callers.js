"use strict";
// Test adapter for one closed synthetic image. Labels identify the domain of
// inspection; they do not authorize a caller in production code.
const fs=require("node:fs");
const ROM=0x08000000, RAM=0x02000000, RAM_END=0x02040000;
function prove(rom, sym){
    const fail=reason=>{throw Error(reason)};
    const word=at=>{
        if(!Number.isInteger(at)||(at&3)||at<ROM+0xc0||at+4>ROM+rom.length)fail("non-ARM-or-outside-image");
        return rom.readUInt32LE(at-ROM);
    };
    const mask=(n,m)=>(n&m)>>>0;
    const imm=op=>{const r=(op>>>8&15)*2,n=op&255;return (n>>>r|n<<(32-r))>>>0;};
    const br=(at,op)=>at+8+((op<<8)>>6);
    const address=(a,kind)=>{
        if((a&3)!==0)fail("unaligned-"+kind);
        if(a<RAM||a+4>RAM_END)fail(a>=RAM_END&&a<0x03000000?"mirrored-EWRAM-"+kind:"non-EWRAM-"+kind);
        return a;
    };
    if(!sym.boot||!sym.hang||!sym.jump||sym.boot>=sym.hang||sym.hang>=sym.jump)
        fail("missing-or-unordered-fixture-labels");
    const reset=rom.readUInt32LE(0);
    if(reset>>>24!==0xea||br(ROM,reset)!==sym.boot)fail("unattested-reset-vector");
    // No external entries, interrupts or observers are part of this
    // synthetic contract. Every boot instruction must belong to a terminal,
    // initialization-only corridor, or a direct attested call.
    const calls=[], duplicate=new Set(), incoming=new Map();
    let r3=null;
    for(let at=sym.boot;at<=sym.hang;at+=4){
        const op=word(at);
        if(at===sym.hang){
            if(op>>>24!==0xea||br(at,op)!==at)fail("unclosed-boot");
        }else if(op>>>24===0xeb){
            const publisher=br(at,op);
            if(publisher<=sym.hang||publisher>=sym.jump)fail("call-outside-wrapper-domain");
            let p=publisher;
            const mov=word(p);p+=4;
            let base, limit;
            if(mask(mov,0xfffff000)===0xe3a01000){
                base=imm(mov);
                const orr=word(p);
                if(mask(orr,0xfffff000)===0xe3811000){base=(base|imm(orr))>>>0;p+=4;}
                limit=p;
            }else if(mov===0xe59f1000){
                limit=p+4;
                base=word(limit); // immediate PC-relative data after tail B
                if(limit>=sym.jump)fail("caller-literal-outside-wrapper-domain");
            }else fail("unattested-caller-base");
            const edge=word(p);
            if(edge>>>24!==0xea||br(p,edge)!==sym.jump)fail("unattested-caller-edge");
            if(duplicate.has(publisher))fail("duplicate-caller-site");
            duplicate.add(publisher);
            for(let q=publisher;q<=limit;q+=4){
                if(incoming.has(q))fail("overlapping-caller-wrappers");
                incoming.set(q,at);
            }
            address(base,"base");
            if(calls.some(x=>x.base===base))fail("aliased-caller-base");
            calls.push({site:at,publisher,edge:p,base});
            r3=null; // A direct callee may clobber this register.
        }else if(mask(op,0xfffff000)===0xe3a03000){
            r3=imm(op);
        }else if(mask(op,0xfffff000)===0xe3a00000){
            imm(op);
        }else if(mask(op,0xfffff000)===0xe5830000||mask(op,0xfffff000)===0xe5832000){
            if(r3===null)fail("unattested-boot-store");
            address(r3+(op&4095),"boot-store");
        }else if(mask(op,0xfffff000)===0xe59f2000){
            const literal=at+8+(op&4095);
            if(literal!==sym.hang+4||word(literal)!==0x1928af34)fail("unattested-boot-literal");
        }else fail("unsupported-boot-control-flow");
    }
    if(calls.length<2||calls.length>4)fail("caller-limit");
    const start=sym.jump,cmp=word(start),guard=word(start+4),adr=word(start+8),init=word(start+12);
    if(mask(cmp,0xffffff00)!==0xe3500000||guard>>>24!==0x8a||
       mask(adr,0xfffff000)!==0xe28f3000||mask(init,0xfffff000)!==0xe3a02000||
       word(start+16)!==0xe7930100||word(start+20)!==0xe083f000)
        fail("unattested-switch-corridor");
    const count=(cmp&255)+1,table=start+16+imm(adr),end=table+4*count;
    if(count<2||count>16||table!==start+24||end>ROM+rom.length)fail("unknown-table-range");
    const expectedTail=[0xe5910000,0xe3100001,0x1222200c,0xe0820000,0xe5810000,0xe12fff1e];
    const rooms=new Map(),receipt=[];
    let tail=null;
    for(let slot=0;slot<count;slot++){
        const target=table+rom.readInt32LE(table-ROM+(slot<<2));
        if(target<end)fail("case-interior-or-before-table");
        let pc=target,delta=0,op=word(pc);
        if(mask(op,0xfffff000)===0xe2811000){
            delta=imm(op);
            if(delta>63)fail("unbounded-case-offset");
            rooms.set(pc,op);pc+=4;op=word(pc);
        }
        if(mask(op,0xfffff000)===0xe3a02000){
            rooms.set(pc,op);pc+=4;op=word(pc);
        }
        if(op>>>24===0xea){rooms.set(pc,op);pc=br(pc,op);}
        if(pc<end||expectedTail.some((op,i)=>word(pc+4*i)!==op))fail("unknown-shared-tail");
        if(tail!==null&&tail!==pc)fail("multiple-shared-tails");
        tail=pc;
        for(const c of calls)receipt.push({caller:c.site,selector:slot,read:address(c.base+delta,"read"),
            write:address(c.base+delta,"write")});
    }
    for(const [pc] of rooms)if(pc>=tail)fail("case-code-overlaps-tail");
    const outside=br(start+4,guard);
    if(outside!==tail+24||mask(word(outside),0xfffff000)!==0xe3a00000||
       word(outside+4)>>>24!==0xea||br(outside+4,word(outside+4))!==tail+16)
        fail("unproved-outside-arm");
    for(const c of calls)receipt.push({caller:c.site,selector:"unsigned-outside",
        write:address(c.base,"default-write")});
    const owner=new Map();
    for(const row of receipt){
        const a=row.write,prior=owner.get(a);
        if(prior!==undefined&&prior!==row.caller)fail("overlapping-physical-caller-footprint");
        owner.set(a,row.caller);
    }
    // Exhaustively accept only authorized wrappers, headers and table-owned
    // executable slots in the C region. No unseen alternate in the fixture.
    for(let at=sym.hang+8;at<start;at+=4)if(!incoming.has(at))fail("unknown-wrapper-bytes");
    for(let at=end;at<tail;at+=4)if(!rooms.has(at))fail("unknown-case-bytes");
    if(outside+8!==ROM+rom.length)fail("trailing-unowned-bytes");
    return {mode:"closed-synthetic-input-only",defaultReady:false,tail,callers:calls,receipt};
}
exports.prove=prove;
if(require.main===module){
    const [rom,nm]=process.argv.slice(2);
    const sym=Object.fromEntries(fs.readFileSync(nm,"utf8").trim().split(/\n/).map(l=>{
        const [key,_,value]=l.trim().split(/\s+/);return [key,parseInt(value,16)];
    }));
    try{console.log(JSON.stringify(prove(fs.readFileSync(rom),sym)));}
    catch(e){console.error(e.message);process.exitCode=1;}
}
