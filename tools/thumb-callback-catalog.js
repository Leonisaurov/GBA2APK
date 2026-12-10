"use strict";
const fs=require("fs"),path=require("path"),{translateThumb}=require("./arm.js");
const find=require("./halfword-candidates");
const BASE=0x08000000,HEADER=0xc0,MAX_PLANS=64;
const overlaps=(a,n,b,m)=>a<b+m&&b<a+n;
const hex=n=>"0x"+n.toString(16);

function inspect(rom,load){
    // Thumb callback loader: save LR in IP, load count and source, then
    // read/validate/store one word per iteration. Preserve both the BL and the
    // stores; only lower the typed ROM read at this site.
    if(!Number.isInteger(load)||(load&1)||load<HEADER+6||load+16>rom.length)return null;
    const h=p=>rom.readUInt16LE(p), w=p=>rom.readUInt32LE(p);
    const count=h(load-4)&255, src=h(load-2);
    if(h(load-6)!==0x46f4||(h(load-4)&0xff00)!==0x2100||(src&0xff00)!==0x4a00||count<2||count>64||
        h(load)!==0x6813||(h(load+2)&0xf800)!==0xf000||(h(load+4)&0xf800)!==0xf800||
        h(load+6)!==0xc008||h(load+8)!==0x3204||h(load+10)!==0x3901||
        h(load+12)!==0xdcf8||h(load+14)!==0x4760)return null;
    const validate=load+6+((h(load+2)<<21)>>9)+2*(h(load+4)&2047);
    if(validate<HEADER||validate+22>rom.length||overlaps(validate,22,load-6,22))return null;
    // Pure sanitizer with fixed branches: preserves R0–R2 and IP, either leaves
    // R3 alone or zeros it depending on the address. Prove its actual code and
    // both literal sources, not just a compiler signature or arbitrary callee.
    const fixed=[[0,0xb401],[2,0x0e50],[4,0xd105],[8,0x4282],[10,0xd301],
        [12,0x0b90],[14,0xd000],[16,0x2300],[18,0xbc01],[20,0x4770]];
    const validatorLiteral=h(validate+6);
    if((validatorLiteral&0xff00)!==0x4800||fixed.some(([d,op])=>h(validate+d)!==op))return null;
    const refA=((load+2)&~3)+4*(src&255),refB=((validate+10)&~3)+4*(validatorLiteral&255);
    const code=[[load-6,22],[validate,22]];
    const disjoint=(p,n)=>code.every(([a,l])=>!overlaps(p,n,a,l));
    if(![refA,refB].every(r=>r>=HEADER&&r+4<=rom.length&&disjoint(r,4)))return null;
    const base=w(refA)-BASE;
    if(base<HEADER||(base&3)||base+4*count>rom.length||w(refB)!==BASE+base||
        !disjoint(base,4*count)||[refA,refB].some(r=>overlaps(r,4,base,4*count)))return null;
    const targets=[];
    for(let i=0;i<count;i++){
        const ptr=w(base+4*i),off=(ptr&~1)-BASE;
        if(!(ptr&1)||off<HEADER||off+6>rom.length||!disjoint(off,6)||
            overlaps(off,6,base,4*count)||[refA,refB].some(r=>overlaps(r,4,off,6)))return null;
        const first=h(off);
        // Entries must look like code starts, and not middle halves of BL,
        // data, table fields, or arbitrary unmapped offsets.
        const move=(first&0xff00)===0x4600&&((first&7)|((first>>>4)&8))!==15&&((first>>>3)&15)!==15;
        if(first!==0x4770&&!move&&(first&0xfe00)!==0xb400&&
            (first&0xf000)!==0x6000&&(first&0xf800)!==0x7800&&(first&0xf800)!==0x2000)return null;
        if(translateThumb(first,BASE+off,h(off+2))===null)return null;
        targets.push(ptr);
    }
    return {load:BASE+load,base:BASE+base,targets};
}

// The selected row is passed to the ordinary BX r1 interworking veneer.
// Derive the bound either from a one-hot aligned mask or from extracting
// exactly one flag bit then scaling it to a pointer-sized index.
function inspectFlagDispatch(rom,load){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),fits=(p,n)=>p>=HEADER&&p+n<=rom.length;
    if((load&1)||!fits(load-16,24))return null;
    const ldr=h(load),addr=(ldr>>>3)&7;
    if(ldr!==(0x6801|(addr<<3))||(h(load+2)&0xffc7)!==0x1c00||
        (h(load+4)&0xf800)!==0xf000||(h(load+6)&0xf800)!==0xf800)return null;
    const branch=load+8+((h(load+4)<<21)>>9)+2*(h(load+6)&2047);
    if(!fits(branch,2)||h(branch)!==0x4708||overlaps(branch,2,load-16,24))return null;
    const b=h(load-2),left=(b>>>3)&7,right=(b>>>6)&7;
    if((b&0xfe07)!==(0x1800|addr)||left===right)return null;
    const isByte=op=>(op&0xf800)===0x7800;
    const isLiteral=(p,r)=>(h(p)&0xff00)===(0x4800|(r<<8));
    let literal=-1,bitStride=0;
    // LDR literal; MOV tmp,sprite; ADD tmp,#disp; LDRB flags;
    // MOV mask,#bit; AND mask,flags; ADD address,mask,table.
    const maskOp=h(load-4),mov=h(load-6),m=(mov>>>8)&7,read=h(load-8),flag=read&7,
        t=left===m?right:left,disp=h(load-10),copy=h(load-12),temp=(read>>>3)&7;
    if((mov&0xf800)===0x2000&&m!==flag&&m!==t&&t!==temp&&t!==flag&&
       (left===m||right===m)&&maskOp===(0x4000|(flag<<3)|m)&&isByte(read)&&
       (disp&0xff00)===(0x3000|(temp<<8))&&(copy&0xffc7)===(0x1c00|temp)&&
       isLiteral(load-14,t)){
        const bit=mov&255;
        if(bit===4){literal=load-14;bitStride=bit;}
    }
    // LDR literal; LDRB flags; LSL high; LSR #31; LSL #2; ADD.
    const shift=h(load-4),i=shift&7,table=left===i?right:left,bitRead=h(load-10),
        flagReg=bitRead&7,upper=h(load-8),hi=upper&7,lsr=h(load-6),middle=lsr&7;
    if(literal<0&&(left===i||right===i)&&isLiteral(load-12,table)&&isByte(bitRead)&&flagReg!==table&&
        shift===(0x0080|(middle<<3)|i)&&lsr===(0x0fc0|(hi<<3)|middle)&&
        (upper&0xf800)===0&&((upper>>>3)&7)===flagReg&&((upper>>>6)&31)>=24&&
        hi!==table&&middle!==table){
        literal=load-12;bitStride=4;
    }
    if(literal<0||bitStride!==4)return null;
    const pool=((literal+4)&~3)+4*(h(literal)&255);
    if(!fits(pool,4)||overlaps(pool,4,literal,load+8-literal)||overlaps(pool,4,branch,2))return null;
    const base=w(pool)-BASE;
    if((base&3)||!fits(base,8)||overlaps(base,8,branch,2)||
        overlaps(base,8,literal,load+8-literal)||overlaps(base,8,pool,4))return null;
    const targets=[];
    for(let i=0;i<2;i++){
        const target=w(base+4*i),off=(target&~1)-BASE;
        if(!(target&1)||!fits(off,4)||overlaps(off,4,base,8)||overlaps(off,4,pool,4)||
            overlaps(off,4,literal,load+8-literal)||overlaps(off,4,branch,2))return null;
        const first=h(off);
        if(first!==0x4770&&(first&0xfe00)!==0xb400&&
            (first&0xf800)!==0x2000&&(first&0xffc0)!==0x1c00)return null;
        if(translateThumb(first,BASE+off,h(off+2))===null)return null;
        targets.push(target);
    }
    return {load:BASE+load,base:BASE+base,targets,address:addr};
}

// Some consumers choose one of N negative opcodes, with a final nonnegative
// row. Prove both arms' arithmetic and keep the real veneer and call intact.
function inspectSignedDispatch(rom,load){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),fits=(p,n)=>p>=HEADER&&p+n<=rom.length;
    if((load&1)||!fits(load-24,32))return null;
    const start=load-24,limit=h(start)&255,literal=load-8;
    if(limit<1||limit>15||
        ![0x2200|limit,0x2300,0x5ec8,0x2800,0xda02,0x3000|limit,0x0400,0x0c02].every((x,i)=>h(start+2*i)===x)||
        (h(literal)&0xff00)!==0x4800||
        ![0x0411,0x1389,0x1809,0x6809].every((x,i)=>h(load-6+2*i)===x)||
        (h(load+2)&0xffc7)!==0x1c00||(h(load+4)&0xf800)!==0xf000||(h(load+6)&0xf800)!==0xf800)return null;
    const veneer=load+8+((h(load+4)<<21)>>9)+2*(h(load+6)&2047),pool=((literal+4)&~3)+4*(h(literal)&255);
    if(!fits(veneer,2)||h(veneer)!==0x4708||!fits(pool,4)||
        overlaps(pool,4,start,32)||overlaps(veneer,2,start,32)||overlaps(pool,4,veneer,2))return null;
    const base=w(pool)-BASE,n=4*(limit+1),targets=[];
    if((base&3)||!fits(base,n)||overlaps(base,n,start,32)||overlaps(base,n,pool,4)||overlaps(base,n,veneer,2))return null;
    for(let i=0;i<=limit;i++){
        const dst=w(base+4*i),a=(dst&~1)-BASE;
        if(!(dst&1)||!fits(a,4)||overlaps(a,4,base,n)||overlaps(a,4,pool,4)||
            overlaps(a,4,start,32)||overlaps(a,4,veneer,2))return null;
        const first=h(a);
        if(first!==0x4770&&(first&0xfe00)!==0xb400&&
           (first&0xffc0)!==0x1c00&&(first&0xf800)!==0x2000)return null;
        if(translateThumb(first,BASE+a,h(a+2))===null)return null;
        targets.push(dst);
    }
    return {load:BASE+load,base:BASE+base,targets,address:1};
}

// State machines can use a signed struct member as an index. Unlike a
// compiler-generated switch, the code does not supply its own bound.
// Accept only a terminated, local list of typed Thumb function entries.
function inspectStateDispatch(rom,load){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),fits=(p,n)=>p>=HEADER&&p+n<=rom.length;
    if((load&1)||!fits(load-10,24))return null;
    const literal=load-10,start=literal;
    if((h(start)&0xff00)!==0x4800||![0x2200,0x5ea1,0x0089,0x1809,0x6809,0x1c20]
        .every((x,i)=>h(start+2+2*i)===x)||(h(load+4)&0xf800)!==0xf000||
        (h(load+6)&0xf800)!==0xf800||h(load+8)!==0xbc10||h(load+10)!==0xbc01||h(load+12)!==0x4700)return null;
    const veneer=load+8+((h(load+4)<<21)>>9)+2*(h(load+6)&2047),pool=((literal+4)&~3)+4*(h(literal)&255);
    if(!fits(veneer,2)||h(veneer)!==0x4708||!fits(pool,4)||
        overlaps(pool,4,start,24)||overlaps(veneer,2,start,24)||overlaps(pool,4,veneer,2))return null;
    const base=w(pool)-BASE,targets=[];
    if((base&3)||!fits(base,12)||overlaps(base,8,veneer,2)||overlaps(base,8,start,24)||overlaps(base,8,pool,4))return null;
    const readEntry=(r)=>{
        if(!fits(r,4)||overlaps(r,4,veneer,2)||overlaps(r,4,start,24)||overlaps(r,4,pool,4))return null;
        const dst=w(r),a=(dst&~1)-BASE;
        if(!(dst&1)||!fits(a,4)||Math.abs(a-start)>0x12000||overlaps(a,4,base,68)||
            overlaps(a,4,start,24)||overlaps(a,4,pool,4)||overlaps(a,4,veneer,2))return null;
        if((h(a)&0xff00)!==0xb500&&h(a)!==0x4770)return null;
        return translateThumb(h(a),BASE+a,h(a+2))===null?null:dst;
    };
    for(let i=0;i<=16;i++){
        const dst=readEntry(base+4*i);
        if(dst===null){
            if(i<2||!fits(base+4*i,4)||(w(base+4*i)&1)!==0)return null;
            return {load:BASE+load,base:BASE+base,targets,address:1};
        }
        if(i===16)return null;
        targets.push(dst);
    }
    return null;
}

// A sprite state can immediately schedule the next state by returning
// a nonzero byte. Verify the back edge and that each iteration reloads
// the signed field from the original object argument.
function inspectLoopedStateDispatch(rom,load){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,a)=>ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v),f=load-14;
    if((load&1)||!ok(f,34)||!eq(f,[0xb530,0x1c04])||
        (h(f+4)&0xff00)!==0x4d00||(h(f+6)&0xff00)!==0x2100||(h(f+6)&1)||(h(f+6)&255)>64||
        !eq(f+8,[0x5e60,0x0080,0x1940,0x6801,0x1c20])||
        (h(f+18)&0xf800)!==0xf000||(h(f+20)&0xf800)!==0xf800||
        !eq(f+22,[0x0600,0x2800,0xd1f4,0xbc30,0xbc01,0x4700]))return null;
    const thunk=f+22+((h(f+18)<<21)>>9)+2*(h(f+20)&2047),pool=((f+8)&~3)+4*(h(f+4)&255);
    if(!eq(thunk,[0x4708])||!ok(pool,4)||overlaps(pool,4,f,34))return null;
    const base=w(pool)-BASE;if((base&3)||!ok(base,12))return null;
    const targets=[];
    for(let n=0;n<=16;n++){
        const p=base+n*4;
        if(!ok(p,4))return null;
        const ptr=w(p),q=ptr-BASE-1;
        if(ptr<BASE){
            const size=(n+1)*4;
            if(n<2||overlaps(base,size,f,34)||overlaps(base,size,pool,4)||overlaps(base,size,thunk,2)||
                targets.some(a=>overlaps(base,size,a-BASE-1,4)))return null;
            return {load:BASE+load,base:BASE+base,targets,address:0};
        }
        if(n===16||!(ptr&1)||!ok(q,4)||Math.abs(q-f)>0x12000||overlaps(q,4,f,34)||overlaps(q,4,pool,4)||
            (h(q)&0xff00)!==0xb500&&!eq(q,[0x2000,0x4770]))return null;
        targets.push(ptr);
    }
    return null;
}

// A task callback dispatches a signed state field from its own arena.
// The catalog is terminated, and the independent scheduler still owns
// the task ID, slot, and indirect veneer; do not guess through RAM.
function inspectTaskStateDispatch(rom,load,writers){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,a)=>ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const f=load-28;
    if((load&1)||!ok(f,38)||!eq(f,[0xb500,0x1c01,0x0609,0x0e09])||
        (h(f+8)&0xff00)!==0x4b00||(h(f+10)&0xff00)!==0x4a00||
        !eq(f+12,[0x0088,0x1840,0x00c0,0x1880])||(h(f+20)&0xff00)!==0x2200||
        (h(f+20)&255)<8||(h(f+20)&255)>38||(h(f+20)&1)||
        !eq(f+22,[0x5e81,0x0089,0x18c9,0x6809])||
        (h(f+30)&0xf800)!==0xf000||(h(f+32)&0xf800)!==0xf800||!eq(f+34,[0xbc01,0x4700]))return null;
    const thunk=f+34+((h(f+30)<<21)>>9)+2*(h(f+32)&2047);
    const pool=p=>((p+4)&~3)+4*(h(p)&255);
    const source=pool(f+8),slot=pool(f+10);
    if(!eq(thunk,[0x4708])||!ok(source,4)||!ok(slot,4)||slot===source||overlaps(source,4,f,38)||
        overlaps(slot,4,f,38)||![...writers.values()].includes(w(slot)))return null;
    const base=w(source)-BASE,targets=[];
    if((base&3)||!ok(base,12))return null;
    for(let i=0;i<=16;i++){
        const pos=base+4*i;
        if(!ok(pos,4))return null;
        const v=w(pos),a=(v&~1)-BASE;
        if(!v){
            if(i<2||overlaps(base,4*(i+1),f,38)||overlaps(base,4*(i+1),source,4)||
                overlaps(base,4*(i+1),slot,4)||overlaps(base,4*(i+1),thunk,2)||
                targets.some(t=>overlaps(base,4*(i+1),(t&~1)-BASE,6)))return null;
            return {load:BASE+load,base:BASE+base,targets,address:1};
        }
        if(i===16||!(v&1)||!ok(a,6)||Math.abs(a-f)>0x10000||overlaps(a,6,f,38)||
            overlaps(a,6,source,4)||overlaps(a,6,slot,4))return null;
        if((h(a)&0xff00)!==0xb500&&h(a)!==0x4770&&
            ((h(a)&0xff00)!==0x2100||(h(a+2)&0xf83f)!==0x8001||h(a+4)!==0x4770))return null;
        targets.push(v);
    }
    return null;
}

// A single selector reaches both the typed asset loader and a task
// table. Bound the table by the paired assets and by the first non-entry.
// A byte selector returned by a local task accessor indexes a companion
// table. Its end is proved by the independently translated state catalog
// for the same task, not by guessing where runs of Thumb pointers stop.
function inspectCompanionTaskDispatch(rom,load,writers){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,a)=>ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const lit=p=>{const q=((p+4)&~3)+4*(h(p)&255);return ok(q,4)?w(q):null;};
    const bl=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const f=load-50;
    if((load&1)||!ok(f,80)||!eq(f,[0xb530])||!eq(f+6,[0x0600,0x0e04,0x1c25])||
        !eq(f+16,[0x0600,0x0e00])||!eq(f+22,[0xd102])||!eq(f+28,[0xe00d])||
        !eq(f+32,[0xd102])||!eq(f+38,[0xe00f])||
        (h(f+20)&0xff00)!==0x2c00||(h(f+30)&0xff00)!==0x2c00||
        ![f+12,f+24,f+34,load+18].every(p=>ok(bl(p),2))||
        (h(load-10)&0xff00)!==0x2d00||h(load-8)!==0xd00b||(h(load-6)&0xff00)!==0x4900||
        !eq(load-4,[0x0080,0x1840,0x6801,0x1c28])||
        !eq(load+8,[0x0600,0x0e00,0xe004])||!eq(load+22,[0x2000,0xbc30,0xbc02,0x4708]))return null;
    const getter=bl(f+2),veneer=bl(load+4),base=lit(load-6)-BASE;
    if(!ok(getter,28)||!eq(getter,[0xb500])||(h(getter+2)&0xff00)!==0x4800||bl(getter+4)<HEADER||
        !eq(getter+8,[0x0600,0x0e00])||(h(getter+12)&0xff00)!==0x4a00||
        !eq(getter+14,[0x0081,0x1809,0x00c9,0x1889])||(h(getter+22)&0xf83f)!==0x7808||
        !eq(getter+24,[0xbc02,0x4708])||!eq(veneer,[0x4708])||(base&3)||!ok(base,12))return null;
    const callback=lit(getter+2),arena=lit(getter+12),lookup=bl(getter+4);
    if(callback===null||!(callback&1)||![...writers.values()].includes(arena)||
        !eq(lookup,[0xb500,0x1c03,0x2200])||!ok(lookup,46)||(h(lookup+6)&0xff00)!==0x4900||
        lit(lookup+6)!==arena||!eq(lookup+8,[0x7908,0x2801,0xd108,0x6808,0x4298,0xd105,0x0610,0x0e00,0xe007])||
        !eq(lookup+32,[0x3128,0x3201,0x2a0f,0xddef,0x20ff,0xbc02,0x4708]))return null;
    const q=(callback&~1)-BASE,plan=inspectTaskStateDispatch(rom,q+28,writers);
    if(!plan||lit(q+10)!==arena||bl(q+30)!==veneer)return null;
    const count=(plan.base-BASE-base)/4;
    if(count<2||count>16||!Number.isInteger(count)||!ok(base,4*count))return null;
    const avoid=[[f,80],[getter,28],[q,38],[veneer,2],[base,4*(count+plan.targets.length+1)]];
    if(avoid.slice(0,-1).some(([p,n])=>overlaps(base,4*count,p,n)))return null;
    const targets=Array.from({length:count},(_,i)=>w(base+4*i));
    if(targets.some(v=>{
        const a=(v&~1)-BASE;
        return !(v&1)||!ok(a,4)||Math.abs(a-f)>0x10000||
            avoid.some(([p,n])=>overlaps(a,4,p,n))||
            (h(a)&0xff00)!==0xb500&&h(a)!==0x4770;
    }))return null;
    return {load:BASE+load,base:BASE+base,targets,address:0};
}

function inspectIndexedTask(rom,load,pairs,writers){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),fits=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,a)=>fits(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>fits(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const pool=(p,r)=>fits(p,2)&&(h(p)&0xff00)===(0x4800|(r<<8))?((p+4)&~3)+4*(h(p)&255):-1;
    if((load&1)||!fits(load-16,22)||!eq(load,[0x6800])||(h(load+2)&0xff00)!==0x2100)return null;
    const selector=h(load-12)>>>3&7,table=h(load-6)>>>8&7;
    const count=pairs.get(bl(load-10)),arena=writers.get(bl(load+4));
    if(!Number.isInteger(count)||count<2||count>32||arena===undefined||selector<4||!table||table===selector||
        !eq(load-16,[0x0600|(selector<<3)|selector,0x0e00|(selector<<3)|selector,0x1c00|(selector<<3)])||
        !eq(load-4,[0x0080|(selector<<3),0x1800|(table<<6)]))return null;
    const suffix=load+8,arenaPool=pool(suffix+6,1),tablePool=pool(load-6,table);
    if(!eq(suffix,[0x1c04,0x0624,0x0e24])||!eq(suffix+8,[0x00a0,0x1900,0x00c0,0x1840])||
        !fits(arenaPool,4)||!fits(tablePool,4)||w(arenaPool)!==arena)return null;
    const start=load-16,code=40,base=w(tablePool)-BASE,n=count*4;
    const noncode=(a,len)=>!overlaps(a,len,start,code)&&!overlaps(a,len,arenaPool,4)&&!overlaps(a,len,tablePool,4);
    if((base&3)||!fits(base,n+4)||!noncode(base,n+4)||overlaps(tablePool,4,start,code)||
        overlaps(arenaPool,4,start,code)||overlaps(tablePool,4,arenaPool,4))return null;
    const targets=[];
    for(let i=0;i<count;i++){
        const v=w(base+i*4),a=(v&~1)-BASE;
        if(!(v&1)||!fits(a,4)||!noncode(a,4)||overlaps(a,4,base,n+4)||
            (h(a)&0xff00)!==0xb500||translateThumb(h(a),BASE+a,h(a+2))===null)return null;
        targets.push(v);
    }
    const after=w(base+n);
    if(after>=BASE+HEADER&&after<BASE+rom.length)return null;
    return {load:BASE+load,base:BASE+base,targets,address:0,result:0};
}

// Compiler-generated unsigned dispatch with an explicit default and a
// value returned in r0. The branch, scale and indirect veneer prove the
// exact table extent. Both ordinary functions and leaf getters are valid.
function inspectBoundedValueDispatch(rom,load){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,a)=>ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const pool=p=>((p+4)&~3)+4*(h(p)&255);
    const f=load-12;
    if((load&1)||!ok(f,30)||!eq(f,[0xb500])||(h(f+2)&0xff00)!==0x2800||
        !eq(f+4,[0xd808])||(h(f+6)&0xff00)!==0x4900||!eq(f+8,[0x0080,0x1840,0x6800])||
        (h(f+14)&0xf800)!==0xf000||(h(f+16)&0xf800)!==0xf800||!eq(f+18,[0xe002])||
        (h(f+24)&0xff00)!==0x4800||!eq(f+26,[0xbc02,0x4708]))return null;
    const ret=f+18+((h(f+14)<<21)>>9)+2*(h(f+16)&2047),n=(h(f+2)&255)+1,
        lit=pool(f+6),fallback=pool(f+24);
    if(!eq(ret,[0x4700])||overlaps(ret,2,f,30)||n<2||n>32||!ok(lit,4)||!ok(fallback,4)||
        lit!==f+20||overlaps(fallback,4,f,30)||overlaps(fallback,4,ret,2))return null;
    const base=w(lit)-BASE;
    if((base&3)||!ok(base,4*n)||overlaps(base,4*n,f,30)||
        overlaps(base,4*n,ret,2)||overlaps(base,4*n,fallback,4))return null;
    const targets=[];
    const validData=v=>v>=BASE+HEADER&&v<BASE+rom.length||
        v>=0x02000000&&v<0x02040000||v>=0x03000000&&v<0x03008000;
    if(!validData(w(fallback)))return null;
    const disjoint=(p,k)=>ok(p,k)&&!overlaps(p,k,f,30)&&!overlaps(p,k,base,4*n)&&!overlaps(p,k,fallback,4)&&!overlaps(p,k,ret,2);
    for(let i=0;i<n;i++){
        const addr=w(base+4*i),q=addr-BASE-1;
        if(!(addr&1)||!disjoint(q,4))return null;
        if((h(q)&0xff00)===0x4800){
            const a=pool(q);
            if(!disjoint(a,4)||overlaps(a,4,q,4)||!validData(w(a))||
                !eq(q+2,[0x4770])&&(!eq(q+2,[0x6800,0x4770])||(w(a)&3)))return null;
        }else if((h(q)&0xff00)!==0xb500||translateThumb(h(q),BASE+q,h(q+2))===null)return null;
        targets.push(addr);
    }
    return {load:BASE+load,base:BASE+base,targets,address:0,result:0};
}

// A zero-initialized stack counter dispatches predicate functions until
// one accepts the input or the original signed loop limit is reached.
// Bound the bank from the induction variable, not the next ROM word:
// another unrelated callback bank can immediately follow this one.
function inspectStackPredicateLoop(rom,load){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,a)=>ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const f=load-42,inc=load+62,tail=inc+20,pool=load+58;
    if((load&1)||!ok(f,144)||!eq(f,[0xb5f0,0x464f,0x4646,0xb4c0,0xb081,0x1c05,0x7fa8,
        0x4680,0x2100,0x4668,0x8001,0x2601])||(h(f+24)&0xff00)!==0x4900||
        ((f+28)&~3)+4*(h(f+24)&255)!==pool||
        !eq(f+26,[0x4689,0x466c,0x466f,0x3702,0x2100,0x5e60,0x0080,0x4448,0x6801,0x4640])||
        !eq(bl(load+4),[0x4708])||
        !eq(load+8,[0x0600,0x2800,0xd017,0x7e28,0x0900,0x4286,0xd113,0x8a28,0x8020,0x8a68,0x8038,
            0x1c30,0x4669,0x1c3a])||!ok(bl(load+36),2)||
        !eq(load+40,[0x7ee8,0x2100,0x5e62,0x2100,0x5e7b,0x1c31])||
        !ok(bl(load+52),2)||!eq(load+56,[0xe00e])||
        !eq(inc,[0x8821,0x3101,0x8021,0x1c70,0x0600,0x0e06,0x0409,0x1409])||
        (h(inc+16)&0xff00)!==0x2900||!eq(inc+18,[0xddd2])||!eq(tail,[0x7ee8])||
        !ok(bl(tail+2),2)||!eq(tail+6,[0xb001,0xbc18,0x4698,0x46a1,0xbcf0,0xbc01,0x4700]))return null;
    const n=(h(inc+16)&255)+1,base=w(pool)-BASE,targets=[],cases=new Set();
    if(n<2||n>16||(base&3)||!ok(base,n*4)||overlaps(base,n*4,f,144))return null;
    for(let i=0;i<n;i++){
        const v=w(base+4*i),q=v-BASE-1;
        if(!(v&1)||!ok(q,20)||overlaps(q,20,base,4*n)||overlaps(q,20,f,144)||
            !eq(q,[0xb500,0x0600,0x0e00])||(h(q+6)&0xff00)!==0x2800||
            !eq(q+8,[0xd001,0x2000,0xe000,0x2001,0xbc02,0x4708])||cases.has(h(q+6)))return null;
        cases.add(h(q+6));targets.push(v);
    }
    return {load:BASE+load,base:BASE+base,targets,address:0};
}

// Prove all exits of a short Thumb selector that returns local constants.
// Unknown conditions fork; calls kill r0; unsupported instructions, loops
// and unbalanced/unknown returns invalidate rather than widen the proof.
function boundedSelectorReturns(rom,start){
    const h=p=>rom.readUInt16LE(p),ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    if(!ok(start,4)||(h(start)&0xff00)!==0xb500)return null;
    const saved=h(start)&255,work=[[start+2,-1]],seen=new Set(),values=new Set();
    if(saved&15)return null;
    for(let i=0;i<work.length;i++){
        const [p,v]=work[i],key=p+":"+v;
        if(seen.has(key))continue;
        if(seen.size>=96||!ok(p,2)||p<=start||p>start+160)return null;
        seen.add(key);
        const op=h(p),kind=op&0xf800;
        const branch=(q,value=v)=>{
            if(q<=p)return false;
            work.push([q,value]);return true;
        };
        // POP callee-saved registers, then the ordinary Thumb-1 return
        // address veneer, or the combined POP of the saved registers/PC.
        const pop=saved?2:0;
        if((op===0xbd00+saved)||(!saved||op===0xbc00+saved)&&ok(p+pop,4)&&
            [[0xbc02,0x4708],[0xbc04,0x4710],[0xbc08,0x4718]].some(([a,b])=>h(p+pop)===a&&h(p+pop+2)===b)){
            if(v<0||v>15)return null;
            values.add(v);continue;
        }
        if((op&0xf000)===0xd000&&(op&0x0f00)<0x0e00){
            if(!branch(p+4+((op<<24)>>23)))return null;
            branch(p+2);continue;
        }
        if(kind===0xe000){if(!branch(p+4+((op<<21)>>20)))return null;continue;}
        if(kind===0xf000){
            if(!ok(p,4)||(h(p+2)&0xf800)!==0xf800||
                !ok(p+4+((op<<21)>>9)+2*(h(p+2)&2047),2))return null;
            branch(p+4,-1);continue;
        }
        // Shifts and immediate loads are the only value-producing
        // instructions admitted here. A load into r0 is unknown.
        if(kind===0x2000){branch(p+2,(op>>>8&7)===0?op&255:v);continue;}
        if(kind<=0x1000||kind===0x7800){branch(p+2,(op&7)===0?-1:v);continue;}
        if(kind===0x4800){
            if(!ok(((p+4)&~3)+4*(op&255),4))return null;
            branch(p+2,(op>>>8&7)===0?-1:v);continue;
        }
        if(kind===0x2800||(op&0xffc0)===0x4280||kind===0x7000||op===0x46c0){
            branch(p+2);continue;
        }
        return null;
    }
    if(values.size<2||!Array.from({length:values.size},(_,i)=>i).every(v=>values.has(v)))return null;
    return values.size;
}

function inspectSelectorReturnDispatch(rom,load){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,a)=>ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const p=load-14;
    if(!ok(p-2,34)||(h(p)&0xf800)!==0x4800||h(load)!==0x6802)return null;
    const r=h(p)>>>8&7,a=h(p+2)>>>3&7,b=h(load+4)>>>3&7;
    if(new Set([r,a,b]).size!==3||Math.min(r,a,b)<4||
        !eq(p+2,[0x1c00|a<<3])||!eq(load-6,[0x0600,0x0d80,0x1800|r<<6])||
        !eq(load+2,[0x1c00|a<<3,0x1c01|b<<3])||!eq(bl(load+6),[0x4710])||
        !eq(load+10,[0xbc00|(1<<r)|(1<<a)|(1<<b),0xbc01,0x4700]))return null;
    const getter=bl(p+4),n=boundedSelectorReturns(rom,getter),pool=((p+4)&~3)+4*(h(p)&255);
    if(n===null||!ok(pool,4)||overlaps(pool,4,p,30))return null;
    const base=w(pool)-BASE,targets=[];
    if((base&3)||!ok(base,4*n)||overlaps(base,4*n,p,30)||overlaps(base,4*n,pool,4))return null;
    for(let i=0;i<n;i++){
        const v=w(base+4*i),q=v-BASE-1;
        if(!(v&1)||!ok(q,4)||overlaps(q,4,base,4*n)||overlaps(q,4,p,30)||overlaps(q,4,pool,4)||
            (h(q)&0xff00)!==0xb500&&!eq(q,[0x4770]))return null;
        targets.push(v);
    }
    return {load:BASE+load,base:BASE+base,targets,address:0,result:2};
}

// A one-based direction offset is retained across two independent
// coordinate queries. The adjacent vectors are permutations of the same
// distinct local classifiers, not one unbounded stream of code pointers.
function inspectPairedDirections(rom,load){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,a)=>ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const first=h(load)===0x6809,f=load-(first?22:54);
    if(!ok(f,88)||!eq(f,[0xb5f0,0x0409,0x0c0e,0x0412,0x0c17,0x061b])||
        (h(f+12)&0xff00)!==0x4900||(h(f+34)&0xff00)!==0x4c00||
        !eq(f+14,[0x0d9b,0x1f1d,0x1869,0x7f80,0x6809])||
        !eq(f+28,[0x0600,0x2800,0xd10f])||
        !eq(f+36,[0x192c,0x0430,0x1400,0x0439,0x1409])||!ok(bl(f+46),2)||
        !eq(f+50,[0x0600,0x0e00,0x6821])||!eq(bl(f+24),[0x4708])||bl(f+56)!==bl(f+24)||
        !eq(f+60,[0x0600,0x2800,0xd006,0x2001,0xe005])||!eq(f+80,[0x2000,0xbcf0,0xbc02,0x4708]))return null;
    const p=((f+16)&~3)+4*(h(f+12)&255),q=((f+38)&~3)+4*(h(f+34)&255);
    if(!ok(p,4)||!ok(q,4)||p===q)return null;
    const a=w(p)-BASE,b=w(q)-BASE,n=(b-a)/4;
    if((a|b)&3||n<2||n>8||!Number.isInteger(n)||!ok(a,n*8)||overlaps(a,n*8,f,88))return null;
    const read=x=>Array.from({length:n},(_,i)=>w(x+4*i)),one=read(a),two=read(b),keys=new Set(one);
    if(keys.size!==n||new Set(two).size!==n||two.some(t=>!keys.has(t))||
        !one.some((t,i)=>t!==two[i]))return null;
    for(const t of one){
        const q=t-BASE-1;
        if(!(t&1)||!ok(q,26)||overlaps(q,26,a,8*n)||
            !eq(q,[0xb500,0x0600,0x0e00])||
            ![6,10,14].every(k=>(h(q+k)&0xff00)===0x2800)||
            h(q+8)!==0xd003||h(q+12)!==0xd001||
            !eq(q+16,[0xd101,0x2001,0xe000,0x2000,0xbc02,0x4708]))return null;
    }
    return {load:BASE+load,base:BASE+(first?a:b),targets:first?one:two,address:first?1:4};
}

// Two halves of a direction domain fold onto the same scalar
// classifier bank. The fold limit is encoded in the control flow.
function inspectFoldedDirections(rom,load){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,a)=>ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const f=load-56;
    if(!ok(f,92)||!eq(f,[0xb510,0x0400,0x0c03,0x0409,0x0c09,0x0612,0x0e14,0x2c00,0xd019])||
        (h(f+18)&0xff00)!==0x2c00||!eq(f+20,[0xd902])||
        (h(f+22)&0xfe3f)!==0x1e20||
        !eq(f+24,[0x0600,0x0e04,0x1e60,0x0600,0x0e04,0x0418,0x1400,0x0409,0x1409])||
        !ok(bl(f+42),2)||!eq(f+46,[0x0600,0x0e00])||(h(f+50)&0xff00)!==0x4a00||
        !eq(f+52,[0x00a1,0x1889,0x6809])||!eq(bl(f+58),[0x4708])||
        !eq(f+62,[0x0600,0x0e00,0x2801,0xd004,0x2000,0xe005])||
        !eq(f+80,[0x1c60,0x0600,0x0e00,0xbc10,0xbc02,0x4708]))return null;
    const n=h(f+18)&255,p=((f+54)&~3)+4*(h(f+50)&255);
    if(n<2||n>7||(h(f+22)>>>6&7)!==n||!ok(p,4))return null;
    const base=w(p)-BASE,targets=[],keys=new Set();
    if((base&3)||!ok(base,4*n)||overlaps(base,4*n,f,92))return null;
    for(let i=0;i<n;i++){
        const t=w(base+4*i),q=t-BASE-1;
        if(!(t&1)||!ok(q,20)||overlaps(q,20,base,4*n)||!eq(q,[0xb500,0x0600,0x0e00])||
            (h(q+6)&0xff00)!==0x2800||keys.has(h(q+6))||
            !eq(q+8,[0xd001,0x2000,0xe000,0x2001,0xbc02,0x4708]))return null;
        keys.add(h(q+6));targets.push(t);
    }
    return {load:BASE+load,base:BASE+base,targets,address:1};
}

function indexedTaskCatalog(rom,pairs,writers){
    const out=new Map();
    if(!pairs?.size||!writers?.size)return out;
    for(const p of find(rom,0xffff,0x6800,HEADER+16,rom.length-24)){
        const plan=inspectIndexedTask(rom,p,pairs,writers);
        if(plan)out.set(plan.load,plan);
        if(out.size>MAX_PLANS)return new Map();
    }
    return out;
}

// A U8 argument guarded by an unsigned count calls a Thumb bank through
// an interworking veneer. Register choice is not part of the ABI proof.
function inspectGuardedCall(rom,p){
    const h=q=>rom.readUInt16LE(q),w=q=>rom.readUInt32LE(q),ok=(q,n)=>q>=HEADER&&q+n<=rom.length;
    const f=p-16;
    if(!ok(f,26)||h(f)!==0xb500||h(f+2)!==0x0600||(h(f+4)&0xfff8)!==0x0e00)return null;
    const idx=h(f+4)&7,cmp=h(f+6),count=(cmp&255)+1,lit=h(f+10),table=lit>>>8&7;
    if(idx===table||(cmp&0xff00)!==(0x2800|idx<<8)||count<2||count>32||
        h(f+8)!==0xd805||(lit&0xf800)!==0x4800||h(f+12)!==(0x0080|idx<<3|idx))return null;
    const add=h(f+14),address=add&7,left=add>>>3&7,right=add>>>6&7,result=h(p)&7;
    if((add&0xfe00)!==0x1800||!((left===idx&&right===table)||(left===table&&right===idx))||
        h(p)!==(0x6800|address<<3|result)||(h(p+2)&0xf800)!==0xf000||(h(p+4)&0xf800)!==0xf800||
        h(p+6)!==0xbc01||h(p+8)!==0x4700)return null;
    const veneer=p+6+((h(p+2)<<21)>>9)+2*(h(p+4)&2047);
    if(!ok(veneer,2)||h(veneer)!==(0x4700|result<<3))return null;
    const pool=((f+14)&~3)+4*(lit&255);
    if(!ok(pool,4)||overlaps(pool,4,f,26))return null;
    const base=w(pool)-BASE,len=count*4;
    if(base&3||!ok(base,len)||[ [f,26],[pool,4],[veneer,2] ].some(([a,l])=>overlaps(base,len,a,l)))return null;
    const targets=Array.from({length:count},(_,i)=>w(base+4*i));
    if(new Set(targets).size<2||targets.some(t=>{
        const q=t-BASE-1;
        return !(t&1)||!ok(q,4)||overlaps(q,4,base,len)||overlaps(q,4,f,26)||overlaps(q,4,pool,4)||
            (h(q)&0xff00)!==0xb500||translateThumb(h(q),t-1,h(q+2))===null;
    }))return null;
    return {load:BASE+p,base:BASE+base,targets,address,result};
}
// A bitmask drives every callback row once. Derive the table length
// from the unsigned loop limit and prove the exact indirect-call veneer.
function inspectActorEventDispatch(rom,p){
    const h=q=>rom.readUInt16LE(q),w=q=>rom.readUInt32LE(q),ok=(q,n)=>q>=HEADER&&q+n<=rom.length;
    const eq=(q,a)=>ok(q,a.length*2)&&a.every((v,i)=>h(q+2*i)===v);
    const lit=(q,r)=>{
        if(!ok(q,2)||(h(q)&0xff00)!==(0x4800|(r<<8)))return null;
        const slot=((q+4)&~3)+4*(h(q)&255);return ok(slot,4)?{slot,value:w(slot)}:null;
    };
    const f=p-40;
    if(!ok(f,70)||!eq(f,[0xb530])||!eq(f+4,[0x7844,0x2c00,0xd01a,0x2500,0x2001,0x4020,0x2800,0xd00c])||
        !eq(p-18,[0x00aa,0x1812])||!eq(p-12,[0x7941,0x00c8,0x1840,0x0080])||!eq(p-2,[0x1840,0x6811])||
        (h(p+2)&0xf800)!==0xf000||(h(p+4)&0xf800)!==0xf800||
        !eq(p+6,[0x1c68,0x0600,0x0e05,0x0864])||
        (h(p+14)&0xff00)!==0x2d00||!eq(p+16,[0xd9e8])||
        !eq(p+20,[0x2000,0x7048,0xbc30,0xbc01,0x4700]))return null;
    const thunk=p+6+((h(p+2)<<21)>>9)+2*(h(p+4)&2047);
    const table=lit(p-20,0),state=lit(f+2,0),objects=lit(p-4,1),count=(h(p+14)&255)+1;
    if(!eq(thunk,[0x4708])||!table||!state||!objects||count<2||count>8||
        lit(p-14,0)?.value!==state.value||lit(p+18,1)?.value!==state.value||
        ![state.value,objects.value].every(v=>v>=0x02000000&&v<0x0203fff0))return null;
    const base=table.value-BASE,len=4*count;
    if(base&3||!ok(base,len)||overlaps(base,len,f,70)||overlaps(base,len,table.slot,4)||overlaps(base,len,thunk,2))return null;
    const targets=Array.from({length:count},(_,i)=>w(base+4*i));
    if(new Set(targets).size<2||targets.some(t=>{
        const at=t-BASE-1;
        if(!(t&1)||!ok(at,4)||overlaps(at,4,base,len)||overlaps(at,4,f,70))return true;
        const x=h(at);
        return !(x===0x4770||(x&0xff00)===0xb500||(x&0xf800)===0x4800)||
            translateThumb(x,t-1,h(at+2))===null;
    }))return null;
    return {load:BASE+p,base:table.value,targets,address:2};
}
// An actor's movement byte selects a callback both on construction and on
// reset. Two consumers prove the table is code, and two adjacent, separately
// consumed byte columns prove the exact number of rows (including null slots).
function publishedActorCatalog(rom){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),fit=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,a)=>fit(p,2*a.length)&&a.every((x,i)=>h(p+2*i)===x);
    const lit=(p,reg)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|(reg<<8)))return null;
        const q=((p+4)&~3)+4*(h(p)&255);return fit(q,4)?{q,off:w(q)-BASE}:null;
    };
    const bl=p=>{
        if(!fit(p,4)||(h(p)&0xf800)!==0xf000||(h(p+2)&0xf800)!==0xf800)return -1;
        return p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047);
    };
    const constructors=new Map(),resets=new Map(),properties=[],sites=new Map(),columns=new Map(),propertyReads=new Map();
    for(const p of find(rom,0xffff,0x6809,HEADER+14,rom.length-24)){
        if(eq(p-14,[0xb510,0x0400,0x0c00,0x0409])&&eq(p-4,[0x0b89,0x1909])&&eq(p+6,[0xbc10,0xbc01,0x4700])){
            const ptr=lit(p-6,4),f=bl(p+2);
            // R1 is preserved in callee-saved R6 until its conditional store
            // at actor+20. The other path stores a separately loaded default.
            if(ptr&&fit(f,88)&&eq(f,[0xb5f0,0x1c0e,0x1c14,0x1c1f,0x0600,0x0e00])&&
                fit(bl(f+12),2)&&eq(f+16,[0x1c05,0x8828,0x8020,0x8868,0x8060,0x6928,0x6060,
                    0x69a8,0x60a0,0x69e8,0x60e0,0x6a28,0x6120])&&fit(bl(f+42),2)&&
                eq(f+46,[0x0600,0x0e00,0x2801,0xd00a])&&fit(bl(f+54),2)&&
                eq(f+58,[0x0600,0x0e00,0x2801,0xd104])&&lit(f+66,0)&&
                eq(f+68,[0x6160,0xe002,0x24e5,0x0811,0x6166,0x6968,0x6038,0xbcf0,0xbc01,0x4700])){
                const entries=constructors.get(ptr.off)??[];
                entries.push({p,pool:ptr.q,spans:[[p-14,26],[f,88]]});constructors.set(ptr.off,entries);
            }
        }
        if(eq(p-22,[0x4660,0x7902,0x0110,0x1880,0x0080,0x1c22,0x321c,0x1880])&&
            eq(p-4,[0x0089,0x1889])&&eq(p+2,[0x6001,0x4660,0x7901,0x0108,0x1840,0x0080,
                0x1900,0x8603,0xbc10,0xbc01,0x4700])){
            const ptr=lit(p-6,2),arena=lit(p-24,4);
            if(ptr&&arena&&[2,3].includes((arena.off+BASE)>>>24)){
                const entries=resets.get(ptr.off)??[];
                entries.push({p,pool:ptr.q,spans:[[p-24,48]]});resets.set(ptr.off,entries);
            }
        }
    }
    for(const p of find(rom,0xffff,0x7800,HEADER+34,rom.length-6)){
        if(!eq(p-4,[0x79a0,0x1840])||!eq(p+2,[0x2800,0xd019])||
            !eq(p-32,[0x7a68,0x1840,0x7801,0x1c20,0x3020])||!eq(p-12,[0x1c20])||!fit(bl(p-10),2))continue;
        const yes=lit(p-6,1),value=lit(p-34,1);
        if(yes&&value&&value.off>yes.off)properties.push({yes,value,p});
    }
    for(const [base,ctors] of constructors){
        if(ctors.length!==1||resets.get(base)?.length!==1||base&3)continue;
        const reset=resets.get(base)[0],ctor=ctors[0],candidates=[];
        for(const {yes,value,p} of properties){
            const n=value.off-yes.off;
            if(n<4||n>256||yes.off!==base+4*n||!fit(base,6*n))continue;
            const a=Array.from({length:n},(_,i)=>rom.readUInt8(yes.off+i)),
                b=Array.from({length:n},(_,i)=>rom.readUInt8(value.off+i));
            if(!a.includes(0)||!a.includes(1)||a.some(x=>x>1)||!b.some(x=>x>1)||b.some(x=>x>15))continue;
            const spans=[...ctor.spans,...reset.spans,[ctor.pool,4],[reset.pool,4],[yes.q,4],[value.q,4],[p-34,40]];
            if(spans.some(([s,l])=>overlaps(s,l,base,6*n)))continue;
            const targets=Array.from({length:n},(_,i)=>w(base+4*i));
            if(!targets[0]||!targets[n-1]||new Set(targets.filter(Boolean)).size<3||targets.some(t=>{
                if(!t)return false;
                const q=t-BASE-1;
                return !(t&1)||!fit(q,4)||overlaps(q,4,base,6*n)||spans.some(([s,l])=>overlaps(q,4,s,l))||
                    (h(q)&0xff00)!==0xb500||translateThumb(h(q),t-1,h(q+2))===null;
            }))continue;
            candidates.push({targets,columns:[[yes.off,a],[value.off,b]]});
        }
        if(candidates.length!==1||columns.size>=32)continue;
        const match=candidates[0];
        if(match.columns.some(([off])=>columns.has(BASE+off)))continue;
        for(const [off,data] of match.columns)columns.set(BASE+off,data);
        for(const {p} of [ctor,reset])sites.set(BASE+p,{load:BASE+p,base:BASE+base,targets:match.targets,address:1});
    }
    // Close over all readers sharing the proved columns. Requiring the
    // immediate byte selector, same two input registers at ADD, and byte
    // result prevents promoting adjacent constants or word loads.
    if(columns.size)for(const p of find(rom,0xf800,0x4800,HEADER,rom.length-8)){
        const table=h(p)>>>8&7,src=lit(p,table),base=src?.off+BASE;
        if(!columns.has(base))continue;
        const read=h(p+2),add=h(p+4),last=h(p+6),idx=read&7,address=add&7;
        if((read&0xf800)!==0x7800||idx===table||(add&0xfe00)!==0x1800||
            ![(idx<<3)|(table<<6),(table<<3)|(idx<<6)].includes(add&0x01f8)||
            (last&0xfff8)!==(0x7800|(address<<3)))continue;
        propertyReads.set(BASE+p+6,{base,address,dest:last&7});
    }
    return {sites,columns,propertyReads};
}

// A transition scheduler consumes four handlers per mode. Establish
// the stride from both stages and the end from a separately published,
// immediately adjacent palette input.
// A movement coordinator holds its third argument in a nonvolatile
// register while updating the actor, then calls that same register.
// Some sprite dispatchers materialize their callback vector on the
// stack. The paired register-list copy and stack allocation define its
// exact size; preserve the original indexing and real BX veneer.
function stackCallbackCopies(rom){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,a)=>ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const jump=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const sites=new Map(),targets=new Set();
    for(const p of find(rom,0xff00,0xc900,HEADER+8,rom.length-25)){
        const f=p-8,m=h(p)&255,regs=[];
        if(m&7)continue;
        for(let r=3;r<8;r++)if(m&1<<r)regs.push(r);
        const n=regs.length,saved=m&0xf0;
        if(n<2||n>5||!eq(f,[0xb500|saved,0xb080|n,0x466a])||(h(f+6)&0xff00)!==0x4900||
            !eq(p+2,[0xc200|m])||(h(p+4)&0xff00)!==0x2200||(h(p+4)&255)<8||(h(p+4)&1)||
            !eq(p+6,[0x5e81,0x0089,0x4469,0x6809])||!eq(jump(p+14),[0x4708])||
            !eq(p+18,[0xb000|n,0xbc00|saved,0xbc01,0x4700]))continue;
        const pool=((p+2)&~3)+4*(h(f+6)&255);
        if(!ok(pool,4)||overlaps(pool,4,f,34))continue;
        const source=w(pool),off=source-BASE;
        if(source&3||!ok(off,n*4)||overlaps(off,n*4,f,34)||overlaps(off,n*4,pool,4))continue;
        const rows=regs.map((reg,i)=>({reg,t:w(off+4*i)}));
        if(new Set(rows.map(r=>r.t)).size<2||rows.some(({t})=>{
            const a=t-BASE-1;
            return !(t&1)||!ok(a,4)||overlaps(a,4,off,n*4)||overlaps(a,4,f,34)||
                ![0xb500,0x4700].includes(h(a)&0xff00)||translateThumb(h(a),t-1,h(a+2))===null;
        }))continue;
        sites.set(BASE+p,{source,rows});
        for(const {t} of rows)targets.add(t);
        if(sites.size>=32)break;
    }
    // The compiler may split a vector into multiple LDM/STM pairs.
    // Prove the common SP destination, exact reserved local size, and
    // indirect return path, then lower each load at its original address.
    for(const p of find(rom,0xff00,0xc800,HEADER+26,rom.length-66)){
        const f=p-26,lo=h(p)&255,hi=h(p+4)&255;
        if(!lo||!hi||(lo|hi)&0x37||(h(f+6)&0xff80)!==0xb080||
            !eq(f,[0xb5f0,0x4647,0xb480])||
            !eq(f+8,[0x1c05,0x4688,0x1c1c,0x0612,0x0e12,0x0624,0x0e24,0x4669])||
            (h(f+24)&0xff00)!==0x4800||!eq(p+2,[0xc100|lo,0xc800|hi,0xc100|hi])||
            !eq(p+8,[0x1c28,0x4641,0x1c23])||!ok(jump(p+14),2)||
            !eq(p+18,[0x00a4,0x466f,0x1939,0x7e28,0x0700,0x0f00,0x6809])||
            !eq(jump(p+32),[0x4708])||!eq(p+36,[0x1c02,0x0612,0x0e12,0x1c28,0x4641])||
            !ok(jump(p+46),2))continue;
        const bits=m=>Array.from({length:8},(_,i)=>i).filter(i=>m&1<<i),segments=[bits(lo),bits(hi)];
        const n=segments[0].length+segments[1].length;
        if(n<3||n>6||h(f+6)!==(0xb080|n)||!eq(p+50,[0xb000|n,0xbc08,0x4698,0xbcf0,0xbc01,0x4700]))continue;
        const pool=((p+2)&~3)+4*(h(f+24)&255);
        if(!ok(pool,4)||overlaps(pool,4,f,87))continue;
        const src=w(pool),off=src-BASE,rows=[];
        if((off&3)||!ok(off,n*4)||overlaps(off,n*4,f,87)||overlaps(off,n*4,pool,4))continue;
        for(let i=0;i<n;i++){
            const t=w(off+4*i),a=t-BASE-1;
            if(!(t&1)||!ok(a,12)||overlaps(a,12,off,n*4)||overlaps(a,12,f,87)||
                !((h(a)&0xff00)===0xb500||eq(a,[0x4770])||
                    eq(a,[0x0600,0x0e00,0x4901,0x1840,0x7800,0x4770])))break;
            rows.push(t);
        }
        if(rows.length!==n||new Set(rows).size<2)continue;
        let j=0;
        for(const [part,regs] of segments.entries()){
            const source=src+4*j,partRows=regs.map(reg=>({reg,t:rows[j++]}));
            sites.set(BASE+p+4*part,{source,sourceReg:0,rows:partRows});
        }
        for(const t of rows)targets.add(t);
        if(sites.size>=32)break;
    }
    return {sites,targets};
}
function forwardedActorTargets(rom){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,a)=>ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const jump=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const relays=new Set(),roots=new Set();
    for(const p of find(rom,0xffff,0x1c16,HEADER+6,rom.length-70)){
        const f=p-6;
        if(!eq(f,[0xb570,0x1c04,0x1c0d,0x1c16])||!ok(jump(f+8),2)||
            !eq(f+12,[0x1c20,0x1c29])||!ok(jump(f+16),2)||!eq(f+20,[0x1c20])||!ok(jump(f+22),2)||
            !eq(f+26,[0x0600,0x2800,0xd004,0x1c20,0x1c29])||!ok(jump(f+36),2)||
            !eq(f+40,[0xe00a,0x7860,0x07c0,0x2800,0xd106,0x1c20,0x1c29])||
            !eq(jump(f+54),[0x4730])||!eq(f+58,[0x0600,0x2800,0xd1f8,0x1c20,0x1c29]))continue;
        relays.add(f);
    }
    if(relays.size)for(const p of find(rom,0xf800,0xf000,HEADER+2,rom.length-3)){
        if(!relays.has(jump(p))||(h(p-2)&0xff00)!==0x4a00)continue;
        const pool=((p+2)&~3)+4*(h(p-2)&255);
        if(!ok(pool,4)||overlaps(pool,4,p-2,6))continue;
        const entry=w(pool),a=entry-BASE-1;
        if(!(entry&1)||!ok(a,4)||overlaps(a,4,p-2,6)||overlaps(a,4,pool,4))continue;
        const op=h(a);
        if(op===0x4770||(op&0xff00)===0xb500||(op&0xff00)===0x2000&&h(a+2)===0x4770)roots.add(entry);
        if(roots.size>128)return new Set();
    }
    return roots;
}
function boundedAllocatedStates(rom,writers){
    const out=new Map(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,a)=>ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const lit=(p,r)=>{
        if(!ok(p,2)||(h(p)&0xff00)!==(0x4800|(r<<8)))return null;
        const q=((p+4)&~3)+4*(h(p)&255);return ok(q,4)?w(q):null;
    };
    const jump=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    if(!writers.size)return out;
    const arenas=new Set(writers.values()),assigned=new Map();
    // An independent writer finds the exact task, clears its state block,
    // and normalizes the first halfword to its declared state interval.
    for(const p of find(rom,0xffff,0x29ff,HEADER+16,rom.length-54)){
        const s=p-16,findId=jump(s+8),cfg=lit(s+6,0),arena=lit(findId+6,1);
        if(cfg===null||!(cfg&1)||!arenas.has(arena)||lit(s+26,1)!==arena+8||
            !eq(s,[0xb510,0x0600,0x0e04])||
            !eq(s+12,[0x0600,0x0e01,0x29ff,0xd016,0x0088,0x1840,0x00c0])||
            !eq(s+28,[0x1841,0x2200,0x1c08,0x301e,0x8002,0x3802,0x4288,0xdafb])||
            (h(s+44)&0xff00)!==0x2c00||!eq(s+46,[0xd907,0x2000,0x8008,0xe005])||
            !eq(s+64,[0x800c,0xbc10,0xbc01,0x4700])||
            !eq(findId,[0xb500,0x1c03,0x2200])||
            !eq(findId+8,[0x7908,0x2801,0xd108,0x6808,0x4298,0xd105,0x0610,0x0e00,0xe007])||
            !eq(findId+32,[0x3128,0x3201,0x2a0f,0xddef,0x20ff,0xbc02,0x4708]))continue;
        const count=(h(s+44)&255)+1,f=cfg-BASE-1;
        if(count<2||count>32)continue;
        const old=assigned.get(f);
        assigned.set(f,old&&(old.count!==count||old.arena!==arena)?{conflict:true}:{count,arena});
    }
    for(const [f,{count,arena,conflict}] of assigned){
        if(conflict)continue;
        const p=f+26,base=lit(f+20,2),at=base-BASE;
        if(!eq(f,[0xb500,0x0600,0x0e00])||lit(f+6,2)!==arena||
            !eq(f+8,[0x0081,0x1809,0x00c9,0x1889,0x2208,0x5e89])||
            !eq(f+22,[0x0089,0x1889,0x6809])||!eq(jump(f+28),[0x4708])||
            !eq(f+32,[0xbc01,0x4700])||base===null||base&3||!ok(at,4*count)||
            overlaps(at,4*count,f,36))continue;
        const targets=Array.from({length:count},(_,i)=>w(at+4*i));
        if(new Set(targets).size<2||targets.some(t=>{
            const a=t-BASE-1;return !(t&1)||!ok(a,4)||overlaps(a,4,at,4*count)||
                h(a)!==0x4770&&(h(a)&0xff00)!==0xb500;
        }))continue;
        out.set(BASE+p,{load:BASE+p,base,targets,address:1});
    }
    return out;
}
// Interleaved predicate/action records have an executable fallback
// in the sentinel row. Prove both loops and the final action call:
// a stream of valid pointers alone is not evidence of this layout.
function pairedPredicateActions(rom){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,a)=>ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const lit=(p,r)=>{
        if(!ok(p,2)||(h(p)&0xff00)!==(0x4800|(r<<8)))return null;
        const q=((p+4)&~3)+4*(h(p)&255);return ok(q,4)?w(q):null;
    };
    const bl=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const banks=new Map(),sites=new Map(),targets=new Set();
    function record(base,rows){
        for(const [p,reg,address] of rows)sites.set(BASE+p,{base,reg,address});
    }
    for(const p of find(rom,0xffff,0x6801,HEADER+34,rom.length-130)){
        const f=p-34,area=lit(f+4,3),objects=lit(f+16,2),base=lit(p-2,0),at=base-BASE;
        const ram=n=>n!==null&&(n&3)===0&&(n>=0x02000000&&n<0x02040000||n>=0x03000000&&n<0x03008000);
        if(!ram(area)||!ram(objects)||area===objects||base===null||at&3||!ok(at,24)||
            lit(p+40,2)!==base||lit(p+62,0)!==area||lit(p+80,0)!==base||banks.size>=16||
            !eq(f,[0xb5f0,0xb081])||!eq(f+6,[0x7819,0x2020,0x4008,0x2800,0xd12f])||
            !eq(f+18,[0x7959,0x00c8,0x1840,0x0080,0x1880,0x7f87,0x2600])||
            !eq(p,[0x6801,0x1c02,0x2900,0xd02e,0x2500,0x1c2c,0x18a0,0x6801,0x1c38,0x9200])||
            !eq(bl(p+20),[0x4708])||!eq(p+24,[0x0600,0x9a00,0x2800,0xd10e,0x3508,0x3601,0x18a8,0x6800])||
            !eq(p+42,[0x2800,0xd1ed,0xe01a])||!eq(p+64,[0x8387,0x1d10,0x1828,0xe011])||
            !eq(p+78,[0x2600])||!eq(p+82,[0x6801,0x1c02,0x2900,0xd005,0x1c11,0x3108,0x3601,0x6808,0x2800,0xd1fa,
                0x00f0,0x1d11,0x1840,0x6800])||
            !eq(bl(p+110),[0x4700])||!eq(p+114,[0x0600,0x0e00,0xb001,0xbcf0,0xbc02,0x4708]))continue;
        const values=[],spans=[];
        for(let i=0;i<=48&&ok(at+8*i,8);i++){
            const pred=w(at+8*i),act=w(at+8*i+4),q=pred-BASE-1,a=act-BASE-1;
            const disjoint=(t,n)=>ok(t,n)&&Math.abs(t-f)<0x10000&&!overlaps(t,n,f,164)&&
                !overlaps(t,n,at,8*(i+1));
            if(!(act&1)||!disjoint(a,4)||(h(a)&0xff00)!==0xb500&&
                !eq(a,[0x2000,0x4770])&&!eq(a,[0x2001,0x4770]))break;
            if(!pred){
                if(i<2||overlaps(at,8*(i+1),f,164)||spans.some(([q,n])=>overlaps(q,n,at,8*(i+1))))break;
                values.push(0,act);banks.set(base,values);
                record(base,[[p,1,0],[p+14,1,0],[p+38,0,0],[p+82,1,0],[p+96,0,1],[p+108,0,0]]);
                for(const v of values)if(v)targets.add(v);
                break;
            }
            if(i===48||!(pred&1)||!disjoint(q,4)||
                !eq(q,[0x2000,0x4770])&&!eq(q,[0x2001,0x4770])&&
                !(disjoint(q,20)&&eq(q,[0xb500,0x0600,0x0e00])&&(h(q+6)&0xff00)===0x2800&&
                    eq(q+8,[0xd001,0x2000,0xe000,0x2001,0xbc02,0x4708])))break;
            values.push(pred,act);
            spans.push([q,(h(q)&0xff00)===0xb500?20:4],[a,4]);
        }
    }
    if(banks.size)for(const p of find(rom,0xffff,0x6808,HEADER+8,rom.length-50)){
        const base=lit(p-2,1);
        if(!banks.has(base)||!eq(p-8,[0xb5f0,0x0600,0x0e06])||
            !eq(p+2,[0x2800,0xd013,0x1c0c,0x1c27,0x2500,0x6821,0x1c30])||!eq(bl(p+16),[0x4708])||
            !eq(p+20,[0x0600,0x2800,0xd004,0x1d38,0x1828,0x6800])||!eq(bl(p+32),[0x4700])||
            !eq(p+36,[0x3408,0x3508,0x6820,0x2800,0xd1ee,0xbcf0,0xbc01,0x4700]))continue;
        record(base,[[p,0,1],[p+12,1,4],[p+30,0,0],[p+40,0,4]]);
    }
    return {banks,sites,targets};
}

// A pair of independent object handlers indexes a dense table of row
// references and then calls through a signed phase index. The first
// physically referenced row closes the directory. Each child is
// fenced by the next distinct row or an independent literal reference.
function nestedPhaseCallbacks(rom){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,a)=>ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const lit=(p,r)=>{
        if(!ok(p,2)||(h(p)&0xff00)!==(0x4800|(r<<8)))return null;
        const q=((p+4)&~3)+4*(h(p)&255);return ok(q,4)?w(q):null;
    };
    const bl=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const candidates=new Map(),banks=new Map(),sites=new Map(),targets=new Set(),nested=new Map();
    for(const p of find(rom,0xffff,0x6800,HEADER+18,rom.length-35)){
        if(!eq(p-10,[0x7f20,0x0080]))continue;
        let base,kind,inner,src;
        if(eq(p-16,[0xb510,0x1c04])&&eq(p-6,[0x1880])&&(h(p-4)&0xff00)===0x2300&&
            eq(p-2,[0x5eca])&&eq(p+2,[0x0092,0x1812,0x6812,0x1c20])&&eq(bl(p+10),[0x4710])&&
            eq(p+14,[0x0600,0x2800])&&(h(p+18)&0xff00)===0xd000){
            base=lit(p-12,2);kind=0;inner=p+6;src=2;
        }else if(eq(p-18,[0xb530,0x1c04,0x1c0d])&&eq(p-6,[0x1840])&&(h(p-4)&0xff00)===0x2200&&
            eq(p-2,[0x5ea9])&&eq(p+2,[0x0089,0x1809,0x680a,0x1c20,0x1c29])&&eq(bl(p+12),[0x4710])&&
            eq(p+16,[0x0600,0x2800])&&(h(p+20)&0xff00)===0xd100){
            base=lit(p-12,1);kind=1;inner=p+6;src=1;
        }else continue;
        // The register-offset load follows the immediate directly.
        const phase=h(p-4)&255;
        if(base===null||(base&3)||!ok(base-BASE,12)||phase<2||phase>62||(phase&1))continue;
        const group=candidates.get(base)||[];
        if(group.length<16)group.push({p,kind,inner,src,phase});
        candidates.set(base,group);
        if(candidates.size>32)return {banks,sites,targets,nested};
    }
    for(const [base,reads] of candidates){
        if(reads.length>=16||new Set(reads.map(x=>x.kind)).size<2||new Set(reads.map(x=>x.phase)).size!==1)continue;
        const at=base-BASE,rows=[];let first=Infinity,found=false;
        for(let q=at;q<=first&&rows.length<=256;q+=4){
            if(q===first){found=rows.length>=2;break;}
            if(!ok(q,4))break;
            const row=w(q)-BASE;
            if(row<=q||row>at+4*256+0x2000||row&3||!ok(row,8))break;
            first=Math.min(first,row);rows.push(row);
        }
        if(!found)continue;
        const unique=[...new Set(rows)].sort((a,b)=>a-b),last=unique[unique.length-1];
        const fences=new Set(unique);
        for(const p of find(rom,0xf800,0x4800,HEADER,rom.length-4)){
            const ptr=lit(p,h(p)>>>8&7),q=ptr-BASE;
            // Accept only a literal read followed by an instruction
            // which actually uses the selected address register.
            if(q<first||q>last+24||(q&3)||fences.has(q))continue;
            const op=h(p+2),reg=h(p)>>>8&7;
            if((op&0xf800)===0x6800&&(op>>>3&7)===reg)fences.add(q);
        }
        const bounds=[...fences].sort((a,b)=>a-b),pages=new Map(),fns=new Set();
        const kind=t=>{
            const q=t-BASE-1;
            if(!(t&1)||!ok(q,16)||q>=at&&q<last+24||Math.abs(q-reads[0].p)>0x20000)return 0;
            const a=h(q);
            if((a&0xff00)===0xb500&&translateThumb(a,BASE+q,h(q+2))!==null)return 1;
            if(eq(q,[0x2001,0x4770]))return 2;
            if((a&0xff00)===0x3100&&eq(q+2,[0x7808])&&(h(q+4)&0xff00)===0x2200&&
                eq(q+6,[0x4310,0x7008,0x2001,0x4770]))return 2;
            if(eq(q+2,[0x84c8,0x8e48,0x3001,0x8648,0x2000,0x4770])&&(a===0x2000||(a&0xff00)===0x4800))return 1;
            if((a&0xf800)===0x7800||(a&0xf800)===0x3000||(a&0xf800)===0x0000){
                for(let k=1;k<=7;k++){
                    const op=h(q+2*k),top=op&0xf800;
                    if(op===0x4770)return 1;
                    if(![0,0x0800,0x2000,0x4000,0x7000,0x7800,0x8000].includes(top))break;
                }
            }
            return 0;
        };
        for(const row of unique){
            const next=bounds.find(q=>q>row),limit=Math.min(next?(next-row)/4:8,8),page=[];
            let closed=next!==undefined&&next-row<=4*limit;
            for(let i=0;i<limit&&ok(row+4*i,4);i++){
                const v=w(row+4*i),tag=kind(v);
                if(!tag){closed=true;break;}
                page.push(v);
                if(tag===2&&i>=1&&(!next||next-row>16)){closed=true;break;}
            }
            if(page.length<2||!closed)break;
            pages.set(row+BASE,page);
            for(const v of page)fns.add(v);
        }
        if(pages.size!==unique.length||banks.size+pages.size>512||
            banks.has(base)||[...pages.keys()].some(q=>banks.has(q)))continue;
        banks.set(base,rows.map(v=>v+BASE));nested.set(base,[...pages.keys()]);
        for(const [q,page] of pages)banks.set(q,page);
        for(const v of fns)targets.add(v);
        for(const {p,inner,src} of reads){
            sites.set(BASE+p,{base,reg:0,address:0});
            sites.set(BASE+inner,{base,reg:2,address:src,bankReg:0});
        }
    }
    return {banks,sites,targets,nested};
}

// Some predicate walks pair each tested function with a result byte;
// a separate consumer may also carry a second copy of a proved bank.
function movementClassifiers(rom){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,a)=>ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const lit=(p,r)=>{
        if(!ok(p,2)||(h(p)&0xff00)!==(0x4800|(r<<8)))return null;
        const q=((p+4)&~3)+4*(h(p)&255);return ok(q,4)?w(q):null;
    };
    const bl=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const banks=new Map(),bytes=new Map(),sites=new Map(),targets=new Set(),proved=[];
    const add=(base,p,rows)=>{
        banks.set(base,rows);
        sites.set(BASE+p,{base,reg:1,address:0});
        for(const t of rows)targets.add(t);
    };
    const aliases=[];
    for(const p of find(rom,0xffff,0x6801,HEADER+34,rom.length-52)){
        if(eq(p-8,[0x2100,0x5e60,0x0080,0x4448])){
            const bank=inspectStackPredicateLoop(rom,p);
            if(bank&&proved.length<32)proved.push(bank);
        }
        const f=p-16,base=lit(f+10,7),column=lit(f+30,0);
        if(base!==null&&column!==null&&eq(f,[0xb5f0,0x1c1e,0x0612,0x0e15,0x2400])&&
            eq(f+12,[0x00a0,0x19c0,0x6801,0x1c28])&&eq(bl(f+20),[0x4708])&&
            eq(f+24,[0x0600,0x2800,0xd008])&&eq(f+32,[0x1820,0x7800,0x7030,0xe008])&&
            eq(f+48,[0x1c60,0x0600,0x0e04])&&(h(f+54)&0xff00)===0x2c00&&
            eq(f+56,[0xd9e8,0xbcf0,0xbc01,0x4700])){
            const n=(h(f+54)&255)+1,b=base-BASE,d=column-BASE;
            if(n>=3&&n<=16&&(b&3)===0&&d===b+4*n&&ok(b,5*n)&&!overlaps(b,5*n,f,64)&&
                !banks.has(base)&&banks.size<32){
                const a=Array.from({length:n},(_,i)=>w(b+4*i)),
                    v=Array.from({length:n},(_,i)=>rom.readUInt8(d+i));
                if(new Set(a).size===n&&new Set(v).size===n&&v.every(x=>x<32)&&a.every(t=>{
                    const q=t-BASE-1;
                    return !!(t&1)&&ok(q,4)&&!overlaps(q,4,b,5*n)&&
                        (eq(q,[0x2000,0x4770])||eq(q,[0x2001,0x4770])||(h(q)&0xff00)===0xb500);
                })){
                    add(base,p,a);bytes.set(column,v);
                    sites.set(BASE+f+34,{base:column,reg:0,address:0,byte:true});
                }
            }
        }
        const a=p-34,src=lit(p-8,1);
        if(src!==null&&(src&3)===0&&eq(a,[0xb570,0xb081,0x0600,0x0e05,0x1c2e])&&
            (h(a+10)&0xff00)===0x4a00&&(h(a+12)&0xff00)===0x4800&&
            eq(a+14,[0x7941,0x00c8,0x1840,0x0080,0x1880,0x7f84])&&
            eq(p-6,[0x1e68,0x0080,0x1840,0x6801,0x1c20])&&eq(bl(p+4),[0x4708])&&
            eq(p+8,[0x0600,0x2800,0xd13a,0x2d03,0xd10b,0x1c20])&&
            ok(bl(p+20),2)&&eq(p+24,[0x0600,0x2800,0xd132,0x1c20])&&ok(bl(p+32),2)&&
            eq(p+36,[0x0600,0x2800,0xd12c,0x2d04,0xd10b])&&aliases.length<32)
            aliases.push({p,src});
    }
    for(const {p,src} of aliases){
        const b=src-BASE;
        const known=proved.find(row=>row.targets.length>=4&&row.base!==src&&ok(b,4*row.targets.length)&&
            row.targets.every((v,i)=>w(b+4*i)===v));
        if(known&&!banks.has(src))add(src,p,known.targets);
    }
    return {banks,bytes,sites,targets};
}

// A companion timing column gives the exact phase count of each
// callback row. Verify that the rows partition the preceding allocation.
function timedPhaseCallbacks(rom){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,a)=>ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const literal=(p,r)=>{
        if(!ok(p,2)||(h(p)&0xff00)!==(0x4800|(r<<8)))return null;
        const q=((p+4)&~3)+4*(h(p)&255);return ok(q,4)?w(q):null;
    };
    const call=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const banks=new Map(),sites=new Map(),nested=new Map(),half=new Map();
    for(const p of find(rom,0xffff,0x6812,HEADER+48,rom.length-56)){
        const f=p-48;
        if(!eq(f,[0xb530,0x1c04])||!eq(f+6,[0x2036,0x5e22,0x0050,0x1940,0x2338,0x5ee1,0x2300,0x5ec0,0x4281,0xda22])||
            !eq(f+28,[0x0090,0x1840,0x2138,0x5e62,0x6800,0x0092,0x1812,0x8ea1,0x0609,0x0e09,0x6812,0x1c20])||
            !eq(call(p+4),[0x4710])||
            !eq(p+8,[0x8f20,0x3001,0x8720,0x2236,0x5ea1,0x0049,0x1949,0x0400,0x1400,0x2300,0x5ec9,0x4288,
                0xdb06,0x2001,0xe005])||!eq(f+96,[0x2000,0xbc30,0xbc02,0x4708]))continue;
        const main=literal(f+26,1),clock=literal(f+4,5),a=main-BASE,t=clock-BASE,n=(t-a)/4;
        if(main===null||clock===null||(a&3)||!Number.isInteger(n)||n<2||n>16||!ok(a,6*n)||
            overlaps(a,6*n,f,104)||banks.has(main)||half.has(clock)||nested.size>=16)continue;
        const refs=[],times=[],pages=new Map(),ranges=[];
        let valid=true;
        for(let i=0;i<n;i++){
            const base=w(a+4*i),row=base-BASE,len=h(t+2*i);
            if(row&3||len<2||len>64||!ok(row,4*len)||row+4*len>a||a-row>4096||
                pages.has(base)||banks.has(base)||overlaps(row,4*len,f,104)){
                valid=false;break;
            }
            const values=[];
            for(let j=0;j<len;j++){
                const v=w(row+4*j),q=v-BASE-1;
                if(!(v&1)||!ok(q,10)||Math.abs(q-f)>0x10000||
                    !eq(q,[0x0609])||(h(q+2)&0xff00)!==0x4a00||!eq(q+4,[0x0d89,0x1889,0x880a])){
                    valid=false;break;
                }
                const delta=literal(q+2,2);
                if(delta===null||(delta&3)||!ok(delta-BASE,36)){valid=false;break;}
                values.push(v);
            }
            if(!valid)break;
            times.push(len);refs.push(base);pages.set(base,values);ranges.push([row,row+4*len]);
        }
        ranges.sort((x,y)=>x[0]-y[0]);
        if(!valid||ranges.at(-1)[1]!==a||ranges.some((r,i)=>i&&r[0]!==ranges[i-1][1])||
            new Set([...pages.values()].flat()).size<2)continue;
        banks.set(main,refs);nested.set(main,[...pages.keys()]);half.set(clock,times);
        for(const [base,rows] of pages)banks.set(base,rows);
        sites.set(BASE+f+20,{base:main,half:clock,reg:0,address:0});
        sites.set(BASE+f+36,{base:main,reg:0,address:0});
        sites.set(BASE+p,{base:main,reg:2,address:2,bankReg:0});
        sites.set(BASE+f+76,{base:main,half:clock,reg:1,address:1});
    }
    return {banks,sites,nested,half};
}

// Directional transition records supply two separately consumed flags
// and two function slots. Require the same sentinel/stride in both
// flag getters and in the indirect dispatch, not raw nearby pointers.
function transitionPairCatalog(rom){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,a)=>ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const lit=(p,r)=>{
        if(!ok(p,2)||(h(p)&0xff00)!==(0x4800|(r<<8)))return null;
        const q=((p+4)&~3)+4*(h(p)&255);return ok(q,4)?w(q):null;
    };
    const bl=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const candidates=new Map(),banks=new Map(),bytes=new Map(),sites=new Map(),targets=new Set();
    for(const p of find(rom,0xffff,0x7808,HEADER+14,rom.length-67)){
        const q=p-2,base=lit(q,1);
        if(base===null||(base&3)||!ok(base-BASE,36)||!eq(q-12,[0xb570,0x0600,0x0609,0x0e05,0x0e0c,0x2300])||
            !eq(q+2,[0x7808,0x2800,0xd019,0x1c0e,0x0058,0x18c0,0x0080,0x1982,0x7810,0x42a8,0xd107,0x7850,0x42a0,0xd104])||
            ![0x7890,0x78d0].includes(h(q+30))||!eq(q+32,[0xe00d])||
            !eq(q+40,[0x1c58,0x0600,0x0e03,0x0058,0x18c0,0x0080,0x1840,0x7800,0x2800,0xd1e6,0x2000,0xbc70,0xbc02,0x4708]))continue;
        const group=candidates.get(base)||[];
        if(group.length<16)group.push(q);
        candidates.set(base,group);
        if(candidates.size>24)return {banks,bytes,sites,targets};
    }
    if(candidates.size)for(const p of find(rom,0xffff,0x6800,HEADER+4,rom.length-74)){
        const q=p+10,base=lit(q,5),queries=candidates.get(base);
        if(!queries||queries.length>=16||banks.has(base)||new Set(queries.map(q=>h(q+30))).size!==2||
            !eq(p-4,[0x1d18,0x1810,0x6800])||!eq(bl(p+2),[0x4700])||!eq(p+6,[0x2001,0xe01c])||
            !eq(q+2,[0x0061,0x1908,0x0080,0x1940,0x7800,0x2800,0xd013,0x1c2b,0x1908,0x0082,0x18d1,0x7808,
                0x42b8,0xd102,0x7848,0x42b0,0xd0e6,0x1c60,0x0600,0x0e04,0x0061,0x1908,0x0080,0x1940,0x7800,
                0x2800,0xd1ec,0x2000,0xbcf0,0xbc02,0x4708]))continue;
        const at=base-BASE,words=[],tags=[],paths=new Set(),funcs=new Set();
        let closed=false;
        for(let i=0;i<=64&&ok(at+12*i,12);i++){
            const a=at+12*i,head=w(a),one=w(a+4),two=w(a+8),x=head&255,y=head>>>8&255,
                f=head>>>16&255,g=head>>>24;
            if(!head&&!one&&!two){closed=i>=2;tags.push(0);break;}
            if(!x||!y||x===y||f>3||g>3||paths.has(x+256*y)||
                ![one,two].every(v=>{const t=v-BASE-1;return !!(v&1)&&ok(t,4)&&(h(t)&0xff00)===0xb500&&Math.abs(t-p)<0x8000;}))break;
            paths.add(x+256*y);
            funcs.add(one);funcs.add(two);words.push(head,one,two);
            tags.push(x,y,f,g,-1,-1,-1,-1,-1,-1,-1,-1);
        }
        if(!closed||new Set([...paths].map(v=>((v>>>8)|(v&255)<<8)).filter(k=>paths.has(k))).size!==paths.size||
            [...funcs].some(t=>overlaps(t-BASE-1,4,at,words.length*4+12)))continue;
        const add=(p,reg,ptr,delta=0)=>sites.set(BASE+p,{base,reg,address:ptr,byte:true,delta});
        banks.set(base,words);bytes.set(base,tags);
        // The same base carries disjoint, width-specific views.
        for(const t of funcs)targets.add(t);
        sites.set(BASE+p,{base,reg:0,address:0});
        for(const a of queries){
            add(a+2,0,1);add(a+18,0,2);add(a+24,0,2,1);
            add(a+30,0,2,h(a+30)===0x7890?2:3);add(a+54,0,0);
        }
        add(q+10,0,0);add(q+24,0,1);add(q+30,0,1,1);add(q+50,0,0);
    }
    return {banks,bytes,sites,targets};
}

// Conventional preinit/init constructor arrays. Each loop has explicit
// start/end symbols, exactly advances a word, and calls via its proved
// r3 veneer. Empty arrays share the same cursor and are skipped.
function initArrayCallbacks(rom){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),ok=(p,n)=>p>=HEADER&&p+n<=rom.length,
        eq=(p,a)=>ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const literal=(p,r)=>{
        if(!ok(p,2)||(h(p)&0xff00)!==(0x4800|(r<<8)))return null;
        const q=((p+4)&~3)+4*(h(p)&255);return ok(q,4)?w(q):null;
    };
    const bl=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const banks=new Map(),sites=new Map(),targets=new Set();
    for(const p of find(rom,0xffff,0xcd08,HEADER+18,rom.length-60)){
        const f=p-18,thunk=bl(f+22);
        if(!eq(f,[0xb570])||!eq(f+6,[0x1b5e,0xb082,0x10b6,0x42ab,0xd006,0x2400,0xcd08,0x3401])||
            !eq(thunk,[0x4718])||!eq(f+26,[0x42a6,0xd8f9])||
            !eq(f+34,[0x1b5e,0x10b6,0x42ab,0xd006,0x2400,0xcd08,0x3401])||bl(f+48)!==thunk||
            !eq(f+52,[0x42a6,0xd8f9,0x2208,0x2100,0x4668])||!ok(bl(f+62),2)||
            !eq(f+66,[0x2000,0x4669,0xaa01])||!ok(bl(f+72),2)||!ok(bl(f+76),2))continue;
        const first=literal(f+4,5),split=literal(f+2,3),second=literal(f+30,3),again=literal(f+32,5);
        if([first,split,again,second].some(v=>v===null||v&3)||banks.size>=15)continue;
        const ranges=[[first,split,f+18],[again,second,f+44]].filter(([a,b])=>a!==b);
        if(ranges.some(([a,b])=>a>b||b-a>256||!ok(a-BASE,b-a)||overlaps(a-BASE,b-a,f,80)||
            overlaps(a-BASE,b-a,thunk,2))||ranges.length===2&&overlaps(first,split-first,again,second-again)&&
            !(first===again&&split===second))continue;
        const parsed=[];
        for(const [a,b,site] of ranges){
            const rows=[],at=a-BASE;
            for(let j=0;j<b-a;j+=4){
                const v=w(at+j),thumb=(v&1)!==0,q=(v&~1)-BASE,n=thumb?4:8;
                if(!ok(q,n)||ranges.some(([s,e])=>overlaps(q,n,s-BASE,e-s))||overlaps(q,n,f,80))break;
                if(thumb){
                    if((h(q)&0xff00)!==0xb500&&!((h(q)&0xf800)===0x4800&&(h(q+2)&0xff00)===0xb500))break;
                }else if((q&3)||((w(q)&0xffff4000)>>>0)!==0xe92d4000&&
                    !(((w(q)&0xfff00000)>>>0)===0xe3a00000&&w(q+4)===0xe12fff1e))break;
                rows.push(v);
            }
            if(rows.length!==(b-a)/4||banks.has(a)&&banks.get(a).length!==rows.length)break;
            parsed.push({a,site,rows});
        }
        if(parsed.length!==ranges.length)continue;
        for(const {a,site,rows} of parsed){
            banks.set(a,rows);
            sites.set(BASE+site,{base:a,reg:3,address:5,writeback:5});
            for(const t of rows)targets.add(t);
        }
    }
    return {banks,sites,targets};
}

function effectCallbacks(rom){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,a)=>ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const lit=(p,r)=>{
        if(!ok(p,2)||(h(p)&0xff00)!==(0x4800|(r<<8)))return null;
        const a=((p+4)&~3)+4*(h(p)&255);return ok(a,4)?w(a):null;
    };
    const jump=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const banks=new Map(),sites=new Map(),targets=new Set(),palettes=new Set(),setup=new Map();
    function close(){
        const inputs=[pairedPredicateActions(rom),movementClassifiers(rom),transitionPairCatalog(rom),initArrayCallbacks(rom)],bytes=new Map();
        for(const group of inputs){
            const merged=new Set();
            for(const [base,rows] of group.banks)if(!banks.has(base)){
                merged.add(base);banks.set(base,rows);
                for(const t of rows)if(group.targets.has(t))targets.add(t);
            }
            for(const [base,values] of group.bytes??[])if((!banks.has(base)||merged.has(base))&&!bytes.has(base)){
                merged.add(base);bytes.set(base,values);
            }
            for(const [p,site] of group.sites)if(merged.has(site.base)&&!sites.has(p))sites.set(p,site);
        }
        return {banks,sites,targets,bytes};
    }
    for(const p of find(rom,0xffff,0x2210,HEADER+6,rom.length-20)){
        const from=lit(p-6,0),to=lit(p-4,5),slot=lit(p+12,0);
        if(!eq(p-2,[0x1c29])||!eq(jump(p+2),[0xdf0b,0x4770])||
            !eq(p+6,[0x1964,0x2000,0x7020])||!eq(p+14,[0x6005,0xbc30,0xbc01,0x4700])||
            to===null||slot!==to+32||to<0x02000000||slot>=0x02040000||from===null||!ok(from-BASE,32))continue;
        if(Array.from({length:16},(_,j)=>h(from-BASE+2*j)).some(u=>u>=0x8000))continue;
        palettes.add(from);
    }
    if(!palettes.size)return close();
    for(const p of find(rom,0xffff,0x6800,HEADER+36,rom.length-20)){
        const a=p-36;
        if(!eq(a,[0xb510,0x0600,0x0e04])||!eq(a+8,[0x21d9,0x00c9,0x1850,0x7800,0x2800,0xd011])||
            !eq(a+22,[0x23da,0x00db,0x18d0,0x7800,0x0100,0x3108,0x1840,0x6800])||
            !eq(jump(p+2),[0x4700])||!eq(p+8,[0x00a0,0x1900,0x00c0,0x1840])||
            !eq(p+18,[0x6001,0xbc10,0xbc01,0x4700]))continue;
        const base=lit(a+20,1),state=lit(a+6,2);
        if(base!==null&&state!==null&&state>=0x02000000&&state<=0x0203f900)
            setup.set(base,{p,state,next:lit(p+16,1)});
    }
    for(const [base,first] of setup){
        const end=[...palettes].filter(x=>x>base&&x<=base+32*16&&(x-base)%16===0);
        if(end.length!==1||end[0]-base<2*16||base&3||!ok(base-BASE,end[0]-base))continue;
        const f=first.next-BASE-1;
        if(!(first.next&1)||lit(f+6,5)!==first.state||lit(f+26,0)!==base||
            !eq(f,[0xb5f0,0x4647,0xb480])||!eq(f+8,[0x20da,0x00c0,0x182e])||!eq(f+16,[0x186f,0x7830,0x783a,0x4290,0xd02c])||
            !eq(f+28,[0x4680,0x7830,0x0100,0x4641,0x310c,0x1840,0x6800])||!eq(jump(f+42),[0x4700])||
            !eq(f+46,[0x0600,0x0e04,0x2c00,0xd126,0x7838,0x0100,0x4440,0x6800])||!eq(jump(f+62),[0x4700]))continue;
        const words=Array.from({length:(end[0]-base)/4},(_,i)=>w(base-BASE+4*i));
        if(new Set(words).size<3||words.some(t=>{
            const x=t-BASE-1;if(!(t&1)||!ok(x,4)||t>=base&&t<end[0])return true;
            const a=h(x);
            return !(a===0x4770||(a&0xff00)===0xb500||(a&0xf800)===0x4800||a===0x2000&&h(x+2)===0x4770)||
                translateThumb(a,t-1,h(x+2))===null;
        }))continue;
        banks.set(base,words);
        for(const p of [first.p,f+40,f+60])sites.set(BASE+p,{base,reg:0});
        for(const t of words)targets.add(t);
    }
    if(banks.size)for(const p of find(rom,0xffff,0x6808,HEADER+10,rom.length-34)){
        const baseA=lit(p-6,0),baseB=lit(p-10,0);
        if(banks.has(baseA)&&eq(p-4,[0x0121,0x1809])&&eq(jump(p+2),[0x4700])&&
            lit(p+6,1)===setup.get(baseA)?.state){
            sites.set(BASE+p,{base:baseA,reg:0,address:1});continue;
        }
        if(!banks.has(baseB)||!eq(p-8,[0x7831,0x0109,0x3004,0x1809])||!eq(jump(p+2),[0x4700])||
            lit(p+6,1)!==baseB+4*banks.get(baseB).length-16||lit(p+8,0)!==setup.get(baseB)?.state||
            lit(p+10,2)===null||!eq(p+12,[0x1880,0x7800,0x0080,0x1840,0x6800])||!eq(jump(p+22),[0x4700]))continue;
        sites.set(BASE+p,{base:baseB,reg:0,address:1});sites.set(BASE+p+20,{base:baseB,reg:0,address:0});
    }
    return close();
}
function emit(dir,plans,objectTables,actorColumns,effectBanks,nested,effectBytes,effectHalf){
    const lines=["package com.gba2apk.game;","final class NativeThumbCallbacks {"];
    for(const [i,p] of plans.entries()){
        if(p.address!==undefined){
            lines.push(`    static int flag${i}(Game g,int source){`,
                ...p.targets.map((target,j)=>`        if(source==${hex(p.base+4*j)})return ${hex(target)};`),
                "        return g.rw(source);","    }");
            continue;
        }
        lines.push(`    private static final int[] C${i}={${p.targets.map(hex).join(",")}};`,
            `    static int read${i}(Game g,int source,int remaining){`,
            `        int row=C${i}.length-remaining;`,
            `        if(row<0||row>=C${i}.length||source!=${hex(p.base)}+4*row)return g.rw(source);`,
            `        return C${i}[row];`, "    }");
    }
    if(actorColumns?.size){
        lines.push("    static int actorProperty(Game g,int p,int source){int i=p-source;switch(source){");
        for(const [base,a] of actorColumns)
            lines.push(`        case ${hex(base)}:if(i>=0&&i<${a.length})return P${base}.charAt(i)-'A';break;`);
        lines.push("        }return g.rb(p);","    }");
        for(const [base,a] of actorColumns)
            lines.push(`    private static final String P${base}="${Array.from(a,x=>String.fromCharCode(65+x)).join("")}";`);
    }
    if(effectBanks?.size){
        lines.push("    static int effect(Game g,int p,int base){int d=p-base;if(d>=0&&(d&3)==0)switch(base){");
        for(const [base,a] of effectBanks)
            lines.push(`        case ${hex(base)}:if(d<${4*a.length})return EF${base}[d>>>2];break;`);
        lines.push("        }return g.rw(p);","    }");
        for(const [base,a] of effectBanks)
            lines.push(`    private static final int[] EF${base}={${a.map(hex).join(",")}};`);
    }
    if(nested?.size){
        lines.push("    static int nested(Game g,int p,int row,int outer){switch(outer){");
        for(const [base,rows] of nested)
            lines.push(`        case ${hex(base)}:if(java.util.Arrays.binarySearch(N${base},row)>=0)return effect(g,p,row);break;`);
        lines.push("        }return g.rw(p);","    }");
        for(const [base,rows] of nested)
            lines.push(`    private static final int[] N${base}={${[...rows].sort((a,b)=>a-b).map(hex).join(",")}};`);
    }
    if(effectBytes?.size){
        lines.push("    static int effectByte(Game g,int p,int base){int d=p-base;if(d>=0)switch(base){");
        for(const [base,a] of effectBytes)
            lines.push(`        case ${hex(base)}:if(d<${a.length}&&CB${base}[d]>=0)return CB${base}[d];break;`);
        lines.push("        }return g.rb(p);","    }");
        for(const [base,a] of effectBytes)
            lines.push(`    private static final int[] CB${base}={${a.join(",")}};`);
    }
    if(effectHalf?.size){
        lines.push("    static int effectHalf(Game g,int p,int base){int d=p-base;if(d>=0&&(d&1)==0)switch(base){");
        for(const [base,a] of effectHalf)
            lines.push(`        case ${hex(base)}:if(d<${a.length*2})return HC${base}[d>>>1];break;`);
        lines.push("        }return g.ldrsh(p);","    }");
        for(const [base,a] of effectHalf)
            lines.push(`    private static final int[] HC${base}={${a.join(",")}};`);
    }
    if(objectTables&&objectTables.tables.size){
        lines.push("    static int objectMethod(Game g,int p){switch(p){");
        for(const [base,methods] of objectTables.tables)
            for(const [i,target] of methods.entries())
                lines.push(`        case ${hex(base+12+4*i)}:return ${hex(target)};`);
        lines.push("        }return g.rw(p);","    }");
    }
    if(objectTables&&objectTables.results.size){
        lines.push("    static int objectResultWord(Game g,int p){switch(p){");
        for(const [base,r] of objectTables.results)
            lines.push(`        case ${hex(base)}:return ${r.shift};case ${hex(base+4)}:return ${r.count};`);
        lines.push("        }return g.rw(p);","    }");
    }
    lines.push("}");
    fs.writeFileSync(path.join(dir,"NativeThumbCallbacks.java"),lines.join("\n")+"\n",{flag:"wx"});
}
// A published callback is an indirect entry root only when a validated
// setter and its guarded BX reader agree on the exact mutable RAM slot.
function discoverSetterTargets(rom){
    const owners=new Set(),setters=new Set(),targets=new Set(),
        h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),fits=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const isRam=a=>(a&3)===0&&(a>=0x02000000&&a<0x02040000||a>=0x03000000&&a<0x03008000);
    const lit=(p,r)=>{
        if(!fits(p,2)||(h(p)&0xff00)!==(0x4800|(r<<8)))return null;
        const q=((p+4)&~3)+4*(h(p)&255);return fits(q,4)?w(q):null;
    };
    const bl=p=>fits(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const eq=(p,a)=>fits(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    for(const p of find(rom,0xf807,0x6800,HEADER+14,rom.length-10)){
        const op=h(p),branch=h(p+4),skip=branch&255;
        if(!eq(p+2,[0x2800])||(branch&0xff00)!==0xd000||skip<1||skip>24||!fits(p+8+2*skip,2))continue;
        const dest=bl(p+6);
        if(!eq(dest,[0x4700]))continue;
        const r=op>>>3&7,disp=(op>>>6&31)*4,choices=[p-2];
        // VBlank gates an independent timer before reading its callback.
        if(r===5&&eq(p-12,[0x6a29,0x2900,0xd002,0x6808,0x3001,0x6008]))choices.push(p-14);
        if(fits(p-10,10)&&(h(p-10)&0xf83f)===(0x6800|(r<<3))&&eq(p-8,[0x2800,0xd001])&&
            bl(p-4)===dest)choices.push(p-12);
        for(const q of choices){
            const base=lit(q,r);
            if(base!==null&&isRam(base)&&isRam(base+disp))owners.add(base+disp);
        }
    }
    // Some callback methods receive the address of their own RAM
    // receiver. Prove the compare, conditional skip and call register
    // independently of register allocation.
    for(const p of find(rom,0xf800,0x6800,HEADER+2,rom.length-14)){
        const op=h(p),r=op>>>3&7,t=op&7,disp=(op>>>6&31)*4,guard=h(p+4),skip=guard&255;
        if(!t||t===r||!eq(p+2,[0x2800|t<<8])||(guard&0xff00)!==0xd000||skip<2||skip>24||
            !eq(p+6,[0x1c00|r<<3])||!eq(bl(p+8),[0x4700|t<<3]))continue;
        const base=lit(p-2,r);
        if(base!==null&&isRam(base)&&isRam(base+disp))owners.add(base+disp);
    }
    if(owners.size)for(const p of find(rom,0xff00,0x4900,HEADER,rom.length-5)){
        const store=h(p+2),base=lit(p,1);
        const slot=base+4*(store>>>6&31);
        if(base===null||(store&0xf83f)!==0x6008||!owners.has(slot))continue;
        if(eq(p+4,[0x4770])){setters.add(p);continue;}
        // A callback swap may also reset a byte of the same scheduler.
        if(!fits(p+4,14)||(h(p+4)&0xff00)!==0x2000||(h(p+6)&0xf83f)!==0||
            !eq(p+8,[0x1809,0x2000,0x7008,0x4770]))continue;
        const byte=base+((h(p+4)&255)<<((h(p+6)>>>6)&31));
        if(byte>=base&&isRam(byte&~3)&&!(byte>=slot&&byte<slot+4)&&(byte-base)<=4096)setters.add(p);
    }
    // A saved callback is executable when an independent adapter loads
    // its exact mutable slot and passes it to a proved live setter.
    // Discover those slots before validating their literal publishers.
    if(setters.size)for(const p of find(rom,0xf800,0xf000,HEADER+4,rom.length-3)){
        const op=h(p-2),r=op>>>3&7,disp=(op>>>6&31)*4,base=lit(p-4,r);
        if(setters.has(bl(p))&&(op&0xf807)===0x6800&&base!==null&&isRam(base)&&isRam(base+disp))
            owners.add(base+disp);
        if(owners.size>192)return new Set();
    }
    // A publisher may assign the proved scheduler word directly
    // instead of calling a separate setter. Both literals are explicit
    // and must reach the exact store; an arbitrary pointer scan is not
    // enough to prioritize the target over unrelated blocks.
    if(owners.size)for(const form of [0x6008,0x6001])for(const p of find(rom,0xf83f,form,HEADER+4,rom.length-2)){
        const scope=4*(h(p)>>>6&31),receiver=(form>>>3)&7,argument=form&7;
        let slot=lit(p-4,receiver),target=lit(p-2,argument);
        if(slot===null||target===null){slot=lit(p-2,receiver);target=lit(p-4,argument);}
        if(slot===null||!owners.has(slot+scope)||target===null||!(target&1))continue;
        const t=target-BASE-1;
        if(!fits(t,4)||t>=p-4&&t<p+2)continue;
        if((h(t)&0xff00)===0xb500||h(t)===0x4770)targets.add(target);
        if(targets.size>512)return new Set();
    }
    // A paired animation clock feeds a u16 timer (not the receiver
    // address) to each nullable callback. Keep a distinct owner domain:
    // only a leaf initializing the same physical clock, limit and slot
    // may nominate a target. The ordinary BX path remains unchanged.
    const clocks=new Map();
    const halfRam=a=>Number.isInteger(a)&&!(a&1)&&isRam(a&~3);
    function clockStep(p,r){
        const counter=lit(p,r),limit=lit(p+8,1);
        if(!halfRam(counter)||!halfRam(limit)||
           !eq(p+2,[0x8800|(r<<3),0x3001,0x8000|(r<<3)])||
           !eq(p+10,[0x0400,0x0c00,0x8809,0x4288,0xd301,0x2000,0x8000|(r<<3)]))return null;
        return {counter,limit};
    }
    function clockCall(p,r){
        const slot=lit(p,0),veneer=bl(p+10);
        return slot!==null&&isRam(slot)&&eq(p+2,[0x6801,0x2900,0xd002,0x8800|(r<<3)])&&
            eq(veneer,[0x4708])?{slot,veneer}:null;
    }
    const disjoint=ranges=>ranges.every(([a,n],i)=>ranges.slice(i+1).every(([b,m])=>a+n<=b||b+m<=a));
    const cleanPools=(sites,lo,hi)=>sites.every(p=>{
        const q=((p+4)&~3)+4*(h(p)&255);
        return q>=hi||q+4<=lo;
    });
    for(const p of find(rom,0xffff,0xb510,HEADER,rom.length-88)){
        if(bl(p+2)<HEADER||!fits(bl(p+2),2)||!eq(p+82,[0xbc10,0xbc01,0x4700]))continue;
        const a=clockStep(p+6,2),b=clockStep(p+30,4),c=clockCall(p+54,2),d=clockCall(p+68,4);
        if(!a||!b||!c||!d||c.veneer!==d.veneer||(c.veneer>=p&&c.veneer<p+88)||
           !cleanPools([p+6,p+14,p+30,p+38,p+54,p+68],p,p+88)||
           !disjoint([[a.counter,2],[a.limit,2],[b.counter,2],[b.limit,2],[c.slot,4],[d.slot,4]]))continue;
        for(const [step,call] of [[a,c],[b,d]])clocks.set(call.slot+':'+step.counter+':'+step.limit,true);
        if(clocks.size>192)return new Set();
    }
    if(clocks.size)for(const p of find(rom,0xff00,0x4900,HEADER,rom.length-26)){
        const counter=lit(p,1),limit=lit(p+6,1);
        if(!halfRam(counter)||!halfRam(limit)||!eq(p+2,[0x2000,0x8008])||
           (h(p+8)&0xf800)!==0x2000)continue;
        const mov=h(p+8),reg=mov>>>8&7;
        let stop=p+10,value=mov&255;
        if(reg!==0){
            if(reg===1||(h(stop)&0xf83f)!==((reg<<3)|reg)||h(stop+2)!==(0x1c00|(reg<<3)))continue;
            value*=2**(h(stop)>>>6&31);stop+=4;
        }
        if(!value||value>65535||!eq(stop,[0x8008])||!eq(stop+6,[0x6008,0x4770]))continue;
        const slot=lit(stop+2,1),target=lit(stop+4,0),entry=target===null?-1:target-BASE-1;
        if(!clocks.has(slot+':'+counter+':'+limit)||!(target&1)||!fits(entry,4)||
           (entry<stop+10&&entry+4>p)||!cleanPools([p,p+6,stop+2,stop+4],p,stop+10)||
           !cleanPools([p,p+6,stop+2,stop+4],entry,entry+4)||
           ((h(entry)&0xff00)!==0xb500&&h(entry)!==0x4770))continue;
        targets.add(target);
        if(targets.size>512)return new Set();
    }
    // Both arms of this guarded literal publisher reach one merge
    // store. The existing adjacent-literal rule handles the falling arm;
    // nominate the jumping arm only when the whole split is independently
    // anchored to a known consumer. This is a translation root, not a
    // permission to call a stale callback or bypass the original BX.
    const literalSlot=p=>((p+4)&~3)+4*(h(p)&255);
    const overlaps=(a,n,b,m)=>a<b+m&&b<a+n;
    if(owners.size)for(const form of [0x6008,0x6001])for(const p of find(rom,0xf83f,form,HEADER+26,rom.length-6)){
        const r=(form>>>3)&7,v=form&7,disp=4*(h(p)>>>6&31),
            owner=lit(p-4,r),last=lit(p-2,v),pop=h(p+2),mask=pop&255;
        if(owner===null||!isRam(owner)||!owners.has(owner+disp)||!(last&1)||
           (pop&0xff00)!==0xbc00||!mask||(mask&(mask-1))||
           h(p+4)!==(0x4700|((31-Math.clz32(mask))<<3)))continue;
        for(let q=p-12;q>=Math.max(HEADER+12,p-80);q-=2){
            const cond=h(q),cmp=h(q-2),reg=cmp>>>8&7,z=h(q-10),value=z&7,load=h(q-6),stateReg=load>>>8&7,
                write=h(q-4),offset=write>>>6&31,jump=h(q+6);
            if((cond&0xff00)!==0xd000&&(cond&0xff00)!==0xd100)continue;
            if(q+4+((cond<<24)>>23)!==p-4||(jump&0xf800)!==0xe000||q+10+((jump<<21)>>20)!==p||
               !eq(q-12,[0xb500])||z!==(0x0600|value)||reg!==value||
               !eq(q-8,[0x0e00|(value<<3)|value])||(cmp&0xf800)!==0x2800||
               stateReg===value||(write&0xf83f)!==(0x7000|(stateReg<<3)|value)||
               lit(q+2,r)!==owner)continue;
            const flag=lit(q-6,stateReg),first=lit(q+4,v);
            if(flag===null||!isRam(flag&~3)||!isRam((flag+offset)&~3)||
               overlaps(flag+offset,1,owner+disp,4)||!(first&1)||first===last)continue;
            const pools=[q-6,q+2,q+4,p-4,p-2].map(literalSlot);
            // The jumped-over gap is literal data or normal alignment
            // padding only. Validate every pool against both code arms.
            if(pools.some(a=>overlaps(a,4,q-12,20)||overlaps(a,4,p-4,10)))continue;
            let gap=true;
            for(let a=q+8;a<p-4;a+=2)if(h(a)!==0&&h(a)!==0x46c0&&
                !pools.some(s=>a>=s&&a+2<=s+4)){gap=false;break;}
            if(!gap)continue;
            const entries=[first,last].map(a=>(a&~1)-BASE);
            if(entries.some(a=>!fits(a,4)||overlaps(a,4,q-12,p+6-(q-12))||
               pools.some(s=>overlaps(a,4,s,4))||((h(a)&0xff00)!==0xb500&&h(a)!==0x4770)))continue;
            targets.add(first);
            break;
        }
        if(targets.size>512)return new Set();
    }
    // The RAM receiver can survive several ordinary calls before a
    // direct callback assignment. Only a known consumer owns the word.
    const keeps=require("./sprite-layout").preservesArgument;
    if(owners.size)for(const p of find(rom,0xf800,0x6000,HEADER+6,rom.length-2)){
        const op=h(p),r=op>>>3&7,t=op&7,disp=(op>>>6&31)*4,target=lit(p-2,t),entry=target-BASE-1;
        if(r<4||r===t||target===null||!(target&1)||!fits(entry,4)||(h(entry)&0xff00)!==0xb500)continue;
        for(let q=p-4;q>=Math.max(HEADER,p-80);q-=2){
            const base=lit(q,r);if(base===null)continue;
            if(!isRam(base)||!owners.has(base+disp))break;
            const work=[q+2],seen=new Set();let valid=true,reaches=false;
            for(let j=0;j<work.length&&valid;j++){
                const a=work[j];
                if(a===p){reaches=true;continue;}
                if(a<=q||a>p||seen.has(a))continue;
                seen.add(a);
                const ins=h(a),shape=ins&0xf800;
                if(shape===0xf000){
                    if(!fits(bl(a),2)||a+4>p){valid=false;break;}
                    work.push(a+4);continue;
                }
                if(shape===0xe000){work.push(a+4+((ins<<21)>>20));continue;}
                if((ins&0xf000)===0xd000&&(ins&0x0f00)<0x0e00){
                    work.push(a+4+((ins<<24)>>23),a+2);continue;
                }
                if((ins&0xff00)!==0xb000&&!keeps(ins,r)){valid=false;break;}
                work.push(a+2);
            }
            if(valid&&reaches)targets.add(target);
            break;
        }
        if(targets.size>512)return new Set();
    }
    // A producer may select one of two RAM record readers and only
    // publish the pointer after its branches meet. Prove the two
    // assignments, the shared consumer's indirect call, and the
    // selected targets' access to the same record receiver.
    const recordConsumers=new Set();
    for(const p of find(rom,0xf83f,0x6820,HEADER+108,rom.length-6)){
        const r=p-106,slot=h(p),disp=(slot>>>6&31)*4,base=lit(r,4);
        if(!disp||base===null||!isRam(base)||!isRam(base+disp)||!eq(r-2,[0xb510])||
            !eq(r+2,[0x7d60,0x2800,0xd037,0x2803,0xd11a])||
            !eq(p-38,[0x894a])||!eq(p-20,[0x7d20,0x0080,0x1900,0x6800,0x6008,0x68a0,0x6048,0x68e0,0x6088,0x6888])||
            !eq(bl(p+2),[0x4700])||!eq(p+6,[0x7d20,0x2101,0x4048,0x7520,0xbc10,0xbc01,0x4700]))continue;
        recordConsumers.add(base+disp);
        if(recordConsumers.size>64)break;
    }
    if(recordConsumers.size<=64&&recordConsumers.size)for(const p of find(rom,0xffc7,0x6001,HEADER+12,rom.length-18)){
        const a=p-4,j=p+12,c=a-2,cond=h(c),jump=h(j);
        if((cond&0xff00)!==0xd100||(jump&0xf800)!==0xe000||!eq(a-16,[0xb500,0xb083,0x9000,0x9101,0x9202])||
            !eq(c-2,[0x4281])||lit(c-4,0)===null)continue;
        const b=c+4+((cond<<24)>>23),merge=j+4+((jump<<21)>>20);
        if(b<=j||b>j+80||merge!==b+16||!fits(merge,32)||
            (h(merge)&0xf83f)!==0x6001||
            !eq(merge+2,[0x1c01,0x9801,0x60c8,0x9800,0x6088,0x4668,0x7a00,0x7548,0x4668,0x7a40,0x7588,0x75c8,0xb003,0xbc01,0x4700]))continue;
        const base=lit(a,0),disp=(h(merge)>>>6&31)*4;
        if(base===null||!recordConsumers.has(base+disp)||lit(b,0)!==base)continue;
        const tables=[],pair=[];let valid=true;
        for(const s of [a,b]){
            const origin=lit(s+2,1),count=h(s+6),shift=h(s+8),target=lit(s+14,1),f=target-BASE-1;
            if(origin===null||(origin&1)||!isRam(origin&~3)||(count&0xff00)!==0x2200||
                (shift&0xf83f)!==0x0012||(shift>>>6&31)>4||!eq(s+4,[0x6001])||
                !eq(s+10,[0x1889,0x6041])||target===null||!(target&1)||!fits(f,22)||lit(f,0)!==base||
                !eq(f+2,[0x6882,0x7d01,0x0108,0x1a40,0x01c0])||!eq(f+14,[0x1840])){valid=false;break;}
            const span=(count&255)<<(shift>>>6&31),table=lit(f+12,1),read=h(f+16);
            if(span===0||!isRam((origin+span-1)&~3)||table===null||table>=origin||origin-table>16||
                !isRam(table)||![[0x8800,0x8010],[0x6800,0x6010]].some(([ld,st])=>read===ld&&eq(f+18,[st,0x4770]))){
                valid=false;break;
            }
            tables.push(table);pair.push({target,read,origin});
        }
        if(valid&&tables[0]===tables[1]&&pair[0].read!==pair[1].read&&pair[0].origin!==pair[1].origin)
            for(const v of pair)targets.add(v.target);
        if(targets.size>512)return new Set();
    }
    if(!setters.size)return targets;
    // A stack-passed return callback is another producer of a verified
    // scheduler slot. Prove the callee's incoming stack displacement
    // against its actual pushes before admitting the caller's literal.
    const stackRelays=new Map();
    for(const p of find(rom,0xff00,0x9800,HEADER+36,rom.length-8)){
        const f=p-36,push=h(f),take=h(f+4);
        if((push&0xff0f)!==0xb500||(take&0xff0f)!==0xb400||
            !eq(f+2,[0x4647])||!eq(f+6,[0x4688,0x0600,0x0e07,0x0412,0x0c15,0x041b,0x0c1e])||
            !isRam(lit(f+20,4))||(h(f+22)&0xff00)!==0x2000||!eq(f+24,[0x0140])||
            !fits(bl(f+26),2)||!eq(f+30,[0x6020,0x2800,0xd105])||!setters.has(bl(p+2))||
            (h(p+6)&0xf800)!==0xe000)continue;
        if((push&0xf0)!==0xf0||(take&0xf0)!==0x80)continue;
        const count=1+[push&255,take&255].map(n=>n.toString(2).replace(/0/g,"").length).reduce((a,b)=>a+b,0);
        const slot=(h(p)&255)-count;
        if(slot>=0&&slot<=4)stackRelays.set(f,slot);
    }
    for(const p of find(rom,0xf800,0xf000,HEADER+4,rom.length-3)){
        const call=bl(p);
        let target=null;
        if(setters.has(call))target=lit(p-2,0);
        else if(stackRelays.has(call)){
            const slot=stackRelays.get(call);
            for(let q=p-2;q>=Math.max(HEADER+2,p-12);q-=2){
                const ins=h(q);
                if((ins&0xf800)===0x9000&&(ins&255)===slot){
                    target=lit(q-2,(ins>>>8)&7);break;
                }
                if((ins&0xf800)===0x9000)continue; // proven disjoint stack word
                if((ins&0xf800)!==0x2000&&!eq(q,[0x46c0])&&(ins&0xffc0)!==0x1c00)break;
            }
        }
        const t=target-BASE-1;
        if(!(target&1)||!fits(t,4)||t>=p-12&&t<=p+4)continue;
        if((h(t)&0xff00)===0xb500||h(t)===0x4770)targets.add(target);
        if(targets.size>512)return new Set();
    }
    return targets;
}
// Bounded Thumb scheduler arena: register/export only function pointers
// published to a slot consumed by its independently verified BX veneer.
function discoverTaskTargets(rom,flowTargets=null,taskWriters=null){
    const readers=new Set(),writers=new Map(),targets=new Set(),
        h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,a)=>ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const lit=(p,r)=>{
        if(!ok(p,2)||(h(p)&0xff00)!==(0x4800|(r<<8)))return null;
        const q=((p+4)&~3)+4*(h(p)&255);return ok(q,4)?w(q):null;
    };
    const bl=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    for(const p of find(rom,0xffff,0x6821,HEADER+24,rom.length-14)){
        const f=p-24,arena=lit(f+14,5);
        if(arena===null||(arena&3)||!(arena>=0x02000000&&arena+640<=0x02040000||
            arena>=0x03000000&&arena+640<=0x03008000)||
            !eq(f,[0xb530])||!eq(f+6,[0x0600,0x0e00,0x2810,0xd00a])||
            !eq(f+16,[0x0084,0x1824,0x00e4,0x1964,0x6821])||!eq(bl(p+2),[0x4708])||
            !eq(p+6,[0x79a0,0x28ff,0xd1f5,0xbc30,0xbc01,0x4700]))continue;
        const first=bl(f+2);
        if(!eq(first,[0xb500,0x2200])||lit(first+4,0)!==arena||
            !eq(first+26,[0x2a0f,0xd809,0x0090,0x1880,0x00c0,0x18c1]))continue;
        readers.add(arena);
    }
    if(!readers.size)return targets;
    for(const p of find(rom,0xffff,0x6022,HEADER+26,rom.length-56)){
        const f=p-26,arena=lit(f+10,7);
        if(!readers.has(arena)||!eq(f,[0xb5f0,0x1c02,0x0609,0x0e09,0x2600])||
            !eq(f+12,[0x00b0,0x1980,0x00c5,0x19ec,0x7920,0x2800,0xd112,0x6022,0x71e1,0x1c30])||
            !eq(f+36,[0x1c38,0x3008,0x1828,0x2100,0x2220])||
            !eq(f+50,[0x2001,0x7120,0x1c30,0xe008])||
            !eq(f+64,[0x1c70,0x0600,0x0e06,0x2e0f,0xd9e0,0x2000,0xbcf0,0xbc02,0x4708]))continue;
        writers.set(f,arena);taskWriters?.set(f,arena);
    }
    if(!writers.size)return targets;
    const taskFlow=require("./thumb-task-flow");
    for(const p of find(rom,0xffc0,0x6000,HEADER+32,rom.length-1)){
        const v=taskFlow.find(rom,p,readers,writers);
        if(v!==null){targets.add(v);flowTargets?.add(v);}
        if(targets.size>768)return new Set();
    }
    const lookup=new Set();
    for(const p of find(rom,0xffff,0x4298,HEADER+24,rom.length-28)){
        const f=p-24;
        if(!eq(f,[0xb510,0x1c03,0x2200])||!readers.has(lit(f+6,4))||
            !eq(f+8,[0x0090,0x1880,0x00c0,0x1901,0x7908,0x2801,0xd106,0x6808,0x4298,0xd103])||
            !eq(f+36,[0x1c50,0x0600,0x0e02,0x2a0f,0xd9ec,0x2000,0xbc10,0xbc02,0x4708]))continue;
        lookup.add(f);
    }
    // The row-walking Find form uses a different ABI from the
    // preexisting lookup: u8 row ID on hit, exactly 255 after all 16
    // rows miss. Record its arena independently of the zero-miss form.
    const lookupMissFF=new Map();
    for(const p of find(rom,0xffff,0x4298,HEADER+16,rom.length-28)){
        const f=p-16,arena=lit(f+6,1);
        if(!readers.has(arena)||!eq(f,[0xb500,0x1c03,0x2200])||
           !eq(f+8,[0x7908,0x2801,0xd108,0x6808,0x4298,0xd105,0x0610,0x0e00,0xe007])||
           !eq(f+32,[0x3128,0x3201,0x2a0f,0xddef,0x20ff,0xbc02,0x4708]))continue;
        lookupMissFF.set(f,arena);
    }
    const branchPublished=new Set(),preserves=require("./sprite-layout").preservesArgument;
    function selectedArguments(call,reg){
        const stop=call-4;
        for(let entry=stop-2;entry>=Math.max(HEADER,stop-256);entry-=2){
            if((h(entry)&0xff00)!==0xb500||(h(entry)&(1<<reg))===0)continue;
            const queue=[],seen=new Map(),pools=new Set(),halves=new Set(),out=new Set();
            let invalid=false;
            const put=(p,value)=>{
                if(p<entry||p>stop)return;
                if(pools.has(p)||halves.has(p)){invalid=true;return;}
                const values=seen.get(p)??new Set();
                if(values.has(value))return;
                if(values.size>=9){invalid=true;return;}
                values.add(value);seen.set(p,values);queue.push([p,value]);
            };
            put(entry+2,null);
            for(let i=0;i<queue.length&&i<2048&&!invalid;i++){
                const [p,value]=queue[i];
                if(p===stop){out.add(value);continue;}
                const op=h(p);
                if((op&0xf800)===0xf000){
                    const to=bl(p);
                    if(!ok(to,2)||to>=entry&&to<=stop||seen.has(p+2)||pools.has(p+2)){invalid=true;break;}
                    halves.add(p+2);put(p+4,value);continue;
                }
                if((op&0xf800)===0xe000){put(p+4+((op<<21)>>20),value);continue;}
                if((op&0xf000)===0xd000&&(op&0x0f00)<0x0e00){
                    put(p+4+((op<<24)>>23),value);put(p+2,value);continue;
                }
                if((op&0xff00)===0xbd00||op===0x4770)continue;
                if((op&0xff00)===0x4700||(op&0xe000)===0xe000||(op&0xf000)===0xd000){invalid=true;break;}
                if((op&0xff00)===(0x4800|reg<<8)){
                    const pool=((p+4)&~3)+4*(op&255);
                    if(!ok(pool,4)||seen.has(pool)||seen.has(pool+2)||halves.has(pool)||halves.has(pool+2)){
                        invalid=true;break;
                    }
                    pools.add(pool);pools.add(pool+2);put(p+2,w(pool));continue;
                }
                const stays=(op&0xff00)===0xb000||preserves(op,reg);
                put(p+2,stays?value:null);
            }
            if(invalid||queue.length>2048||out.size<2||out.size>8||out.has(null))continue;
            const valid=[...out].every(x=>{
                const q=x-BASE-1;
                return (x&1)&&ok(q,4)&&(h(q)&0xff00)===0xb500&&!(q>=entry&&q<=call+4);
            });
            if(valid)return out;
        }
        return [];
    }
    const objectReaders=new Set(),objectSetters=new Set();
    function isObjectTask(f){
        if(objectReaders.has(f))return true;
        if(!eq(f,[0xb510,0x0600,0x0e00,0x2100])||!ok(bl(f+8),2)||!eq(f+12,[0x1c04]))return false;
        for(let p=f+14;p<f+92&&ok(p,10);p+=2){
            if(!eq(p,[0x6821,0x1c20])||!eq(bl(p+4),[0x4708]))continue;
            if(!eq(p+8,[0xbc10,0xbc01,0x4700]))continue;
            objectReaders.add(f);return true;
        }
        return false;
    }
    for(const p of find(rom,0xf800,0xf000,HEADER+4,rom.length-3)){
        if(!writers.has(bl(p)))continue;
        const args=(h(p-2)&0xff00)===0x2100?p-4:(h(p-4)&0xff00)===0x2100?p-2:-1;
        const mov=h(p-4),reg=mov>>>3&7;
        if(args===p-4&&(mov&0xffc7)===0x1c00&&reg>=4&&branchPublished.size<96)
            for(const target of selectedArguments(p,reg))branchPublished.add(target);

        // The task writer also accepts a priority preloaded earlier in
        // the caller; a final LDR r0 still proves its callback argument.
        let v=lit(args,0)??lit(p-2,0);
        // An adjacent literal may be deliberately kept in a callee-saved
        // register for later lookup. The copy into r0 and the priority
        // write are the only intervening instructions.
        if(v===null&&args===p-4&&(mov&0xffc7)===0x1c00&&reg>=4)v=lit(p-6,reg);
        if(v===null&&args===p-4&&ok(p-20,24)&&(mov&0xffc7)===0x1c00&&reg>=4){
            // A find-or-create helper keeps the callback in a callee-saved
            // register. Follow that same argument through both calls;
            // the guard may long-skip the allocation.
            const cmp=h(p-8),guard=h(p-6),idx=cmp>>>8&7,
                hasShift=(h(p-10)&0xfff8)===0x0e00,
                check=p-(hasShift?16:14);
            if((cmp&0xf8ff)===0x2800||(cmp&0xf8ff)===0x2801){
                const g=guard&255;
                if((guard&0xfe00)===0xd000&&g>=3&&g<=32&&(hasShift?idx===(h(p-10)&7)&&idx!==reg:idx===0)&&
                    eq(check-2,[mov])&&lookup.has(bl(check))&&eq(check+4,[0x0600]))v=lit(check-4,reg);
            }
        }
        if(v===null&&args===p-4&&ok(p-54,58)&&(mov&0xffc7)===0x1c00&&reg>=4){
            // Framed mode gate, saved literal, exact lookup call and
            // miss-only fallthrough to the independently verified writer.
            // Neither the hit branch nor lookup-only users nominate a root.
            const q=p-20,f=q-34,save=h(f),norm=h(p-10),idx=norm&7,
                modeBase=lit(f+20,0);
            const dest=(at,op)=>((h(at)&0xff00)===op)?at+4+((h(at)<<24)>>23):-1;
            const first=dest(f+18,0xd000),second=dest(f+32,0xd900),hit=dest(p-6,0xd100),
                beyond=at=>at>=p+4&&at<=p+160&&ok(at,2);
            const arena=lookupMissFF.get(bl(q+4)),literal=lit(q,reg);
            const pool=((q+4)&~3)+4*(h(q)&255),target=(literal&~1)-BASE;
            if((save&0xff00)===0xb500&&idx>=4&&idx!==reg&&
               (save&((1<<reg)|(1<<idx)|0x40))===((1<<reg)|(1<<idx)|0x40)&&
               eq(f+2,[0x1c06])&&(h(f+4)&0xff00)===0x2000&&(h(f+6)&0xf83f)===0&&ok(bl(f+8),2)&&
               eq(f+12,[0x0600,0x0e00,0x2801])&&(modeBase>=0x02000000&&modeBase<0x02040000||modeBase>=0x03000000&&modeBase<0x03008000)&&
               eq(f+22,[0x7800,0x3802,0x0600,0x0e00,0x2801])&&beyond(first)&&beyond(second)&&beyond(hit)&&
               eq(q+2,[mov])&&arena!==undefined&&arena===writers.get(bl(p))&&
               eq(p-12,[0x0600,0x0e00|idx,0x28ff|idx<<8])&&
               literal!==null&&(literal&1)&&ok(target,4)&&
               (target+4<=f||target>=p+4)&&(pool+4<=f||pool>=p+4)&&
               (target+4<=pool||target>=pool+4))v=literal;
        }
        const t=v-BASE-1;
        if(!(v&1)||!ok(t,4)||t>=p-4&&t<=p+4)continue;
        if((h(t)&0xff00)===0xb500||h(t)===0x4770)targets.add(v);
        if(args===p-4&&ok(p-12,16)&&eq(p-12,[0x1c04])&&
            eq(bl(p-8),[0x6001,0x2100,0x7101,0x4770])&&isObjectTask(t)){
            const next=lit(p-10,1),f=next-BASE-1;
            if((next&1)&&ok(f,4)&&(h(f)&0xff00)===0xb500){
                targets.add(next);objectSetters.add(bl(p-8));
            }
        }
        if(targets.size>768)return new Set();
    }
    if(objectSetters.size)for(const p of find(rom,0xf800,0xf000,HEADER+4,rom.length-3)){
        if(!objectSetters.has(bl(p)))continue;
        const mov=h(p-2),r=mov>>>3&7;
        if((mov&0xffc7)!==0x1c00||r<2)continue;
        const target=lit(p-4,1),t=target-BASE-1;
        if((target&1)&&ok(t,4)&&(h(t)&0xff00)===0xb500)targets.add(target);
        if(targets.size>768)return new Set();
    }
    for(const p of find(rom,0xffff,0x6001,HEADER+16,rom.length-8)){
        const q=p-(eq(p-6,[0x2100,0x8101])?16:12);
        if(!readers.has(lit(q,1))||!ok(q+2,8))continue;
        const shift=h(q+2),index=shift>>>3&7;
        // R0 = arena + 8 * (index + 4*index), following the same 40-byte
        // row ABI as its verified dispatcher and registration routine.
        if(index<2||(shift&0xffc7)!==0x0080||!eq(q+4,[0x1800|(index<<6),0x00c0,0x1840]))continue;
        const target=lit(p-2,1),f=target-BASE-1;
        if((target&1)&&ok(f,4)&&(h(f)&0xff00)===0xb500)targets.add(target);
        if(targets.size>768)return new Set();
    }
    for(const p of find(rom,0xffff,0x6008,HEADER+60,rom.length-4)){
        const direct=readers.has(lit(p-10,0))&&eq(p-8,[0x1961,0x00c9,0x1809]);
        const preserved=readers.has(lit(p-12,0))&&eq(p-10,[0x464a,0x19d1,0x00c9,0x1809]);
        if(!direct&&!preserved)continue;
        let scaled=false;
        for(let q=p-12;q>=p-(preserved?132:60);q-=2){
            if(direct&&eq(q,[0x00ac,0x1960,0x00c0,0x1840])){scaled=true;break;}
            // r9 keeps 4*index across calls in the AAPCS variant that
            // uses r9 as a variable register. Verify the same arena.
            if(preserved&&eq(q,[0x00bb,0x19d8,0x00c0,0x1844,0x8ce0,0x8a51,0x1840,
                0x2100,0x8250,0x0400,0x0c00,0x4699])&&lit(q-2,1)===lit(p-12,0)){
                const writesR9=(at)=>{
                    const op=h(at);
                    return (op&0xfc87)===0x4481&&((op>>>8&3)===0||(op>>>8&3)===2);
                };
                scaled=true;
                for(let at=q+24;at<p-12;at+=2)if(writesR9(at)){scaled=false;break;}
                if(scaled)break;
            }
        }
        if(!scaled)continue;
        const t=lit(p-2,0),f=t-BASE-1;
        if((t&1)&&ok(f,4)&&(h(f)&0xff00)===0xb500)targets.add(t);
        if(targets.size>768)return new Set();
    }
    for(const p of find(rom,0xffff,0x6020,HEADER+124,rom.length-4)){
        const target=lit(p-2,0),f=target-BASE-1;
        if(!(target&1)||!ok(f,4)||(h(f)&0xff00)!==0xb500)continue;
        // The unsigned exit takes this branch with r4 still holding the
        // task record. Validate both its early definition and the branch.
        for(let q=p-40;q>=p-172;q-=2){
            if(!readers.has(lit(q-2,1))||!eq(q,[0x00bb,0x19d8,0x00c0,0x1844,0x8ce0,
                0x8a51,0x1840,0x2100,0x8250,0x0400,0x0c00,0x4699,0x2802]))continue;
            const br=h(q+26);
            if((br&0xff00)!==0xd800)continue;
            const entry=q+30+((br<<24)>>23);
            if(entry+18!==p||!eq(entry,[0x2001,0x4240,0x9100,0x2102,0x2200,0x2310])||
                !ok(bl(entry+12),2))continue;
            targets.add(target);break;
        }
        if(targets.size>768)return new Set();
    }
    for(const p of find(rom,0xffff,0x6020,HEADER+48,rom.length-4)){
        const target=lit(p-2,0),f=target-BASE-1;
        if(!(target&1)||!ok(f,4)||(h(f)&0xff00)!==0xb500||
            !eq(p-6,[0x2020,0x81e0]))continue;
        for(let q=p-18;q>=p-64;q-=2){
            if(!readers.has(lit(q,0))||!eq(q+2,[0x4641,0x008c,0x4444,0x00e4,0x1824,0x7ca0]))continue;
            // Retain the r4 row across calls and the field reset.
            let valid=true;
            for(let at=q+14;at<p-6;at+=2){
                const op=h(at);
                if(ok(bl(at),2)){at+=2;continue;}
                if((op&0xff00)===0x4800||(op&0xf800)===0x2000&&(op>>>8&7)<4||
                    (op&0xffc7)===0x6800||(op&0xf807)===0x8007||(op&0xff00)===0x3000)continue;
                valid=false;break;
            }
            if(valid){targets.add(target);break;}
        }
        if(targets.size>768)return new Set();
    }
    for(const target of branchPublished)if(targets.size<1024){targets.add(target);flowTargets?.add(target);}
    return targets;
}
// The record endpoint contains a base/limit pair and a callback. Both
// publication paths normalize to the same store; validate the RAM reader
// independently instead of treating every nearby literal as executable.
function discoverStateSlots(rom){
    const arenas=new Set(),targets=new Set(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,a)=>ok(p,a.length*2)&&a.every((v,i)=>h(p+2*i)===v);
    const lit=(p,r)=>{
        if(!ok(p,2)||(h(p)&0xff00)!==(0x4800|(r<<8)))return null;
        const q=((p+4)&~3)+4*(h(p)&255);return ok(q,4)?w(q):null;
    };
    const ram=(p,n)=>(p&3)===0&&(p>=0x02000000&&p+n<=0x02040000||p>=0x03000000&&p+n<=0x03008000);
    for(const p of find(rom,0xffff,0x6800,HEADER+94,rom.length-34)){
        const f=p-94,base=lit(f+2,4);
        if(!ram(base,24)||!eq(f,[0xb510])||!eq(f+4,[0x7d60,0x2800,0xd037,0x2803,0xd11a])||
            !eq(p-6,[0x7d20,0x0080,0x1900,0x6800,0x6008,0x68a0,0x6048,0x68e0,0x6088,0x6888,0x6920])||
            !eq(p+20,[0x7d20,0x2101,0x4048,0x7520,0xbc10,0xbc01,0x4700]))continue;
        arenas.add(base);
    }
    if(!arenas.size)return targets;
    for(const p of find(rom,0xff00,0x4900,HEADER+14,rom.length-4)){
        const region=lit(p-12,1);
        if(!arenas.has(lit(p-14,0))||region===null||(region&1)||!ram(region&~3,16)||
            !eq(p-10,[0x6001,0x22f0,0x00d2,0x1889,0x6041]))continue;
        const op=h(p+2),store=(op&0xf800)===0xe000?p+6+((op<<21)>>20):p+2;
        if(!eq(store,[0x6101,0x1c01,0x9801,0x60c8,0x9800,0x6088,0x4668,0x7a00,0x7548]))continue;
        const t=lit(p,1),f=t-BASE-1;
        if((t&1)&&ok(f,12)&&arenas.has(lit(f,0))&&eq(f+2,[0x6882,0x7d01,0x0108,0x1a40,0x01c0]))
            targets.add(t);
        if(targets.size>128)return new Set();
    }
    return targets;
}

// Rust-style fat object initialization followed by a typed method load.
// The table is not made generally readable; only proven call sites may
// recover a bounded method field. Keep data pointers and code roots distinct.
function objectMethods(rom){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),fit=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const sites=new Map(),tables=new Map(),roots=new Set(),results=new Map(),resultSites=new Map();
    const eq=(p,a)=>fit(p,a.length*2)&&a.every((v,i)=>h(p+2*i)===v);
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|(r<<8)))return null;
        const q=((p+4)&~3)+4*(h(p)&255);return fit(q,4)?w(q):null;
    };
    function code(t){
        const p=t-BASE-1;
        if(!(t&1)||!fit(p,4))return false;
        const x=h(p);
        return (x===0x4770||(x&0xfe00)===0xb400||(x&0xf800)===0x2000||
            (x&0xf800)===0x4800)&&translateThumb(x,BASE+p,h(p+2))!==null;
    }
    function addObject(base){
        const off=base-BASE;
        if(base===null||(base&3)||!fit(off,20))return;
        const [drop,size,align]=[off,off+4,off+8].map(w);
        if((drop!==0&&!code(drop))||!align||(align&(align-1))||align>256||size>65535||size%align)return;
        roots.add(base);
    }
    for(const p of find(rom,0xffff,0x60e8,HEADER+6,rom.length-2)){
        if((h(p-4)&0xff00)!==0x9c00||!eq(p-2,[0x60ac]))continue;
        addObject(lit(p-6,0));
        if(roots.size>64)return {sites,tables,results,resultSites};
    }
    for(const p of find(rom,0xffff,0x60e1,HEADER+14,rom.length-2)){
        // Linked interrupt nodes initialize their two link words before
        // storing a tag/receiver at +8 and the method table at +12.
        if(!eq(p-12,[0x2201])||lit(p-10,0)===null||
            !eq(p-8,[0x2500,0x6025,0x6060,0x60a2]))continue;
        addObject(lit(p-14,1));
        if(roots.size>64)return {sites,tables,results,resultSites};
    }
    // Another linked-list constructor derives the next link from a
    // per-interrupt bucket rather than loading a constant next address.
    // Require both link fields and receiver to be stored to the same node
    // as the vtable, and prove the bucket itself is in ordinary WRAM.
    for(const p of find(rom,0xffc0,0x60c0,HEADER+14,rom.length-1)){
        if(!fit(p-14,16))continue;
        const table=h(p)&7,node=(h(p)>>>3)&7,ldHead=h(p-12),head=ldHead>>>8&7,
            move=h(p-10),link=move&7,add=h(p-8),bucket=add&255,prev=h(p-6);
        if(new Set([table,node,head,link]).size!==4||(ldHead&0xff00)!==(0x4800|head<<8)||
            ![head<<3|link,0x1c00|head<<3|link].includes(move)||
            (add&0xff00)!==(0x3000|link<<8)||bucket<4||(bucket&3)||
            (prev&0xfff8)!==(0x6000|node<<3)||(prev&7)===link||
            h(p-4)!==(0x6040|node<<3|link)||(h(p-2)&0xfff8)!==(0x6080|node<<3))continue;
        const base=lit(p-12,head);
        if(base===null||(base&3)||
            !(base>=0x02000000&&base+bucket+4<=0x02040000||
              base>=0x03000000&&base+bucket+4<=0x03008000))continue;
        addObject(lit(p-14,table));
        if(roots.size>64)return {sites,tables,results,resultSites};
    }
    const ordered=Array.from(roots).sort((a,b)=>a-b);
    for(const [i,base] of ordered.entries()){
        const p=base-BASE,end=i+1<ordered.length?ordered[i+1]-BASE:rom.length,methods=[];
        for(let q=p+12;q+4<=end&&fit(q,4)&&methods.length<33;q+=4){
            const t=w(q);
            if(!code(t))break;
            methods.push(t);
        }
        if(methods.length>=2&&methods.length<=32)tables.set(base,methods);
    }
    if(!tables.size)return {sites,tables,results,resultSites};
    function methodSite(p,reg,call){
        const offset=4*(h(p)>>>6&31);
        if(offset<12||!fit(call,4)||(h(call)&0xf800)!==0xf000||(h(call+2)&0xf800)!==0xf800)return;
        const thunk=call+4+((h(call)<<21)>>9)+2*(h(call+2)&2047);
        if(!eq(thunk,[0x4700|(reg<<3)]))return;
        const targets=new Set();
        for(const methods of tables.values()){
            const t=methods[(offset-12)/4];if(t!==undefined)targets.add(t);
        }
        if(targets.size)sites.set(BASE+p,{offset,reg,baseReg:(h(p)>>>3)&7,targets});
    }
    for(const p of find(rom,0xf83f,0x6802,HEADER+2,rom.length-14)){
        if((h(p-2)&0xff00)!==0x9800||(h(p+2)&0xff00)!==0xad00||
            (h(p+4)&0xff00)!==0x3500||![0x0028,0x1c28].includes(h(p+6))||
            ![0x0021,0x1c21].includes(h(p+8)))continue;
        methodSite(p,2,p+10);
    }
    for(const p of find(rom,0xf83f,0x6805,HEADER+2,rom.length-20)){
        if((h(p-2)&0xff00)!==0x9800||(h(p+2)&0xff00)!==0x9800||(h(p+4)&0xff00)!==0xa900||
            !eq(p+6,[0x9100,0x2400,0x0021])||(h(p+12)&0xff00)!==0x9a00||!eq(p+14,[0x0033]))continue;
        methodSite(p,5,p+16);
    }
    for(const p of find(rom,0xf83f,0x6809,HEADER+4,rom.length-6)){
        const receiver=(h(p-2)>>>3)&7;
        if(!eq(p-4,[0x6880|(receiver<<3),0x68c1|(receiver<<3)]))continue;
        methodSite(p,1,p+2);
    }
    if(!sites.size)return {sites,tables,results,resultSites};
    // A vtable method builds a tagged result with a pointer to a {shift,
    // power-of-two count} descriptor. The only reads lowered are the two
    // members consumed by the masking and scaling sequence.
    for(const methods of tables.values())for(const t of methods){
        const f=t-BASE-1;
        if(!eq(f,[0x2100,0x7001])||!eq(f+6,[0x6041,0x4770]))continue;
        const data=lit(f+4,1),at=data-BASE;
        if(data===null||data&3||!fit(at,8)||results.size>=64)continue;
        const shift=w(at),count=w(at+4);
        if(shift>8||count<16||count>0x40000||(count&(count-1))||count*2**shift>0x40000)continue;
        results.set(data,{shift,count});
    }
    if(results.size)for(const p of find(rom,0xffff,0x6801,HEADER+2,rom.length-12)){
        if((h(p-2)&0xff00)!==0x9800||!eq(p,[0x6801,0x6840,0x221f,0x400a,0x4090]))continue;
        resultSites.set(BASE+p,"R[1]=NativeThumbCallbacks.objectResultWord(g,R[0]);");
        resultSites.set(BASE+p+2,"R[0]=NativeThumbCallbacks.objectResultWord(g,R[0]+4);");
    }
    return {sites,tables,results,resultSites};
}
// Counted event serializers are callbacks, not a same-mode jump table.
// Match the unsigned event window, the competing sentinel/fixed route,
// and a second exact packet reader of the same immutable pointer vector.
function serializerCallbacks(rom){
    const sites=new Map(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),
        ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,a)=>ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const lit=(p,r)=>{
        if(!ok(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const a=((p+4)&~3)+4*(h(p)&255);return ok(a,4)?w(a):null;
    };
    const call=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const branch=(p,op)=>ok(p,2)&&(h(p)&0xff00)===op?p+4+((h(p)<<24)>>23):-1;
    const ram=a=>a!==null&&!(a&3)&&(a>=0x02000000&&a<=0x0203fffc||a>=0x03000000&&a<=0x03007ffc);
    const overlaps=(a,n,b,m)=>a<b+m&&b<a+n;
    const aliases=new Map(),hex=n=>"0x"+(n>>>0).toString(16);
    for(const p of find(rom,0xffff,0x6812,HEADER+14,rom.length-9)){
        const table=lit(p-14,0),state=lit(p-6,4),veneer=call(p+2);
        if(table===null||!ram(state)||!eq(p-12,[0x882a,0x0092,0x1812])||
           !eq(p-4,[0x6820,0x1d29,0x6812])||!eq(p+6,[0x6020])||!eq(veneer,[0x4710]))continue;
        const k=table+":"+veneer,a=aliases.get(k)??[];
        a.push({at:p-14,bytes:22});aliases.set(k,a);
    }
    for(const p of find(rom,0xffff,0x680a,HEADER+86,rom.length-14)){
        const f=p-16,table=lit(f+6,0),cursor=lit(f+12,0),clear=lit(f,1),veneer=call(p+4);
        const a=aliases.get(table+":"+veneer);
        if(table===null||!ram(cursor)||!ram(clear)||clear===cursor||!a?.length||
           !eq(f+2,[0x2000,0x6008])||!eq(f+8,[0x00a1,0x1809])||
           !eq(f+14,[0x6800,0x680a,0x1c29])||!eq(veneer,[0x4710])||
           !ok(f-68,16)||(h(f-68)&0xff00)!==0x2c00||
           !eq(f-64,[0x1c20])||!ok(call(f-62),2)||
           (h(f-58)&0xff00)!==0x2c00||branch(f-56,0xd100)!==f)continue;
        const sentinel=h(f-68)&255,fixed=h(f-58)&255,skip=branch(f-66,0xd000);
        const fixedPC=f-38,fixTable=lit(fixedPC-2,1);
        if(skip<=p+8||!ok(skip,2)||fixTable!==table||!eq(fixedPC,[0x680a|(fixed<<6)]))continue;
        let start=-1,lo=-1,hi=-1;
        // Whole frame's original selector is u16 R0. Bound the first
        // checked route by subtraction before the call chain. The live
        // guard below remains authoritative if side-entry or clobber occurs.
        for(let q=f-170;q>=Math.max(HEADER,f-384);q-=2){
            if(!eq(q,[0xb530,0x1c0d,0x0400,0x0c04])||!ok(q+46,12)||
               (h(q+46)&0xfe3f)!==0x1e20||!eq(q+48,[0x0400,0x0c00])||
               (h(q+52)&0xff00)!==0x2800||!eq(q+54,[0xd900])||
               (h(q+56)&0xf800)!==0xe000)continue;
            const out=q+60+((h(q+56)<<21)>>20);
            if(out<=p+8||!ok(out,2))continue;
            start=q;lo=(h(q+46)>>>6)&7;hi=lo+(h(q+52)&255);break;
        }
        const b=table-BASE,bytes=4*(hi+1);
        if(start<0||lo<1||hi-lo<2||hi>=64||sentinel<lo||sentinel>hi||
           fixed<lo||fixed>hi||fixed>31||sentinel===fixed||(b&3)||!ok(b,bytes)||
           overlaps(b,bytes,start,p+8-start)||overlaps(b,bytes,veneer,2)||
           !a.some(x=>!overlaps(x.at,x.bytes,start,p+8-start)&&!overlaps(x.at,x.bytes,b,bytes)))continue;
        const cases=[],targets=new Set(),entries=new Map();
        let valid=true;
        for(let j=lo;j<=hi;j++){
            if(j===sentinel||j===fixed)continue;
            const v=w(b+4*j),q=(v&~1)-BASE;
            if(v!==0){
                const framed=ok(q,4)&&(h(q)&0xff00)===0xb500&&(h(q)&15)===0;
                const tiny=ok(q,14)&&(h(q)&0xff00)===0x2100&&eq(q+2,[0x8001])&&
                    lit(q+4,1)!==null&&eq(q+6,[0x8809,0x8041,0x3004,0x4770]);
                const extent=tiny?14:4;
                if(!(v&1)||(!framed&&!tiny)||overlaps(q,extent,b,bytes)||
                   overlaps(q,extent,start,p+8-start)||overlaps(q,extent,veneer,2)||
                   a.some(x=>overlaps(q,extent,x.at,x.bytes))){valid=false;break;}
                targets.add(v);entries.set(j,v);
            }
            cases.push(`case ${j}:R[2]=g.readProvedCartWord(R[1],${hex(v)});break;`);
        }
        if(!valid||targets.size<2)continue;
        sites.set(BASE+p,{targets,entries,code:`if(R[4]>=${lo}&&R[4]<=${hi}&&R[1]==${hex(table)}+4*R[4]){switch(R[4]){${cases.join("")}default:R[2]=g.rw(R[1]);break;}}else{R[2]=g.rw(R[1]);}`});
        if(sites.size>8)return new Map();
    }
    return sites;
}
// The two size reads belong to the same packet allocator. Only ordinary
// serializer entries which pass their own immutable event ordinal to that
// precise helper justify an owned byte. The cursor-only sibling is proof
// of the table identity, not another runnable byte-read replacement.
function serializerPacketLengths(rom,serializers){
    const sites=new Map(),owners=new Map(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),
        ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,a)=>ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const lit=(p,r)=>{
        if(!ok(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);return ok(at,4)?{at,value:w(at)}:null;
    };
    const call=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const ram=a=>!(a&1)&&(a>=0x02000000&&a+4<=0x02040000||a>=0x03000000&&a+4<=0x03008000);
    const overlap=(p,n,q,m)=>p<q+m&&q<p+n,hex=n=>"0x"+(n>>>0).toString(16);
    for(const {entries} of serializers.values())for(const [id,target] of entries){
        const q=(target&~1)-BASE;
        if(!eq(q,[0xb510,0x1c02,0x1c0c,0x2000|id,0x1c11]))continue;
        const a=call(q+10);
        if(!ok(a,204))continue;
        const mode=lit(a+8,0),one=lit(a+16,0),two=lit(a+32,0),state=lit(a+70,2),sibling=lit(a+172,2),alias=lit(a+176,2);
        if(!mode||!one||!two||!state||!sibling||!alias||!ram(mode.value)||
           mode.value!==state.value||state.value!==sibling.value||one.value!==two.value||two.value!==alias.value||
           !eq(a,[0xb5f0,0x1c0c,0x0400,0x0c07])||!eq(a+10,[0x7840,0x2800,0xd107])||
           !eq(a+18,[0x1838,0x7806,0xe009])||
           !eq(a+34,[0x1838,0x7800,0x3804,0x0600,0x0e06,0x1c20,0x1c31])||
           !ok(call(a+48),2)||!eq(a+52,[0x0600,0x2800,0xd104,0x2000,0xe02e])||
           !eq(a+68,[0x1c25])||!eq(a+72,[0x7851,0x2900,0xd003,0x1c08,0x4370,0x3004,0x1a2d])||
           !eq(a+132,[0x7851,0x0308,0x1838,0x8028])||
           !eq(a+144,[0x8068,0x1c08,0x4370,0x3004,0x182d,0x1c28,0xbcf0,0xbc02,0x4708])||
           !eq(a+168,[0x0400,0x0c00])||!eq(a+174,[0x8853])||
           !eq(a+178,[0x1880,0x7800,0x3804,0x4358,0x3004,0x1809,0x1c08,0x4770]))continue;
        const b=one.value-BASE,cell=b+id;
        if(!ok(b,id+1)||overlap(b,id+1,a,204)||overlap(b,id+1,q,14)||
           [mode,one,two,state,sibling,alias].some(l=>overlap(b,id+1,l.at,4)))continue;
        const bytes=rom.readUInt8(cell);
        // The compact lane subtracts the four-byte header before narrowing.
        // Do not infer metadata for an unproved event from its neighboring
        // number, even when the byte itself looks like a valid packet size.
        if(bytes<4||bytes>64)continue;
        const known=owners.get(a)??{base:one.value,values:new Map()};
        if(known.base!==one.value)continue;
        known.values.set(id,bytes);owners.set(a,known);
        if(owners.size>16)return new Map();
    }
    for(const [a,{base,values}] of owners)for(const [off,d] of [[20,6],[36,0]]){
        const cases=[...values].sort((x,y)=>x[0]-y[0]).map(([id,bytes])=>
            `case ${id}:R[${d}]=g.readProvedCartByte(R[0],${bytes});break;`).join("");
        sites.set(BASE+a+off,`if(R[7]>=0&&R[7]<64&&R[0]==${hex(base)}+R[7]){switch(R[7]){${cases}default:R[${d}]=g.rb(R[0]);break;}}else{R[${d}]=g.rb(R[0]);}`);
    }
    return sites;
}
module.exports={serializerCallbacks,serializerPacketLengths,inspect,inspectIndexedTask,inspectBoundedValueDispatch,inspectStackPredicateLoop,inspectSelectorReturnDispatch,inspectPairedDirections,inspectFoldedDirections,indexedTaskCatalog,inspectFlagDispatch,inspectSignedDispatch,inspectStateDispatch,inspectLoopedStateDispatch,inspectTaskStateDispatch,inspectCompanionTaskDispatch,discoverSetterTargets,discoverTaskTargets,discoverStateSlots,inspectActorEventDispatch,inspectGuardedCall,publishedActorCatalog,movementClassifiers,transitionPairCatalog,initArrayCallbacks,timedPhaseCallbacks,nestedPhaseCallbacks,effectCallbacks,boundedAllocatedStates,forwardedActorTargets,stackCallbackCopies,objectMethods,emit,MAX_PLANS};
