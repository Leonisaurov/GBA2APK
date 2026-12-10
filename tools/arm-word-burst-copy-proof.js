"use strict";
const BASE=0x08000000, MIN=0xc0, MAX=0x02000000;
const overlap=(a,n,b,m)=>a<b+m&&b<a+n;
const unique=a=>new Set(a).size===a.length;
const unsigned=(word,mask)=>((word&mask)>>>0);

// Proof of one deliberately bounded publisher, not of code in the payload.
// A caller must independently own `start` as an ARM instruction start. No
// raw scans, new decoding roots, or runtime bypasses are performed here.
function inspect(rom,start,isProtected=()=>false){
    if(!Number.isInteger(start)||(start&3))return null;
    const lim=Math.min(rom.length,MAX),fit=(p,n)=>Number.isInteger(p)&&!(p&3)&&p>=MIN&&p+n<=lim;
    const a=start-BASE;
    if(!fit(a,32)||isProtected(start,32))return null;
    const w=p=>rom.readUInt32LE(p);
    const literal=(p)=>{
        const ins=w(p);
        if(unsigned(ins,0xff7f0000)!==0xe51f0000)return null;
        const pool=p+8+((ins&0x00800000)?1:-1)*(ins&4095),reg=(ins>>>12)&15;
        return fit(pool,4)&&reg<13&&!isProtected(BASE+pool,4)?{pool,reg,value:w(pool)}:null;
    };
    const btarget=(p,cond)=>{
        const ins=w(p);
        if(unsigned(ins,0xff000000)!==((cond<<28)|0x0a000000)>>>0)return null;
        const q=p+8+4*((ins<<8)>>8);
        return fit(q,4)?q:null;
    };
    const src=literal(a),dst=literal(a+4),mov=w(a+8),ldm=w(a+12),stm=w(a+16),subs=w(a+20);
    const countReg=(mov>>>12)&15,count=mov&255,registers=ldm&0xffff;
    if(!src||!dst||unsigned(mov,0xffff0f00)!==0xe3a00000||countReg>=13||!count||
        unsigned(ldm,0xfff00000)!==0xe8b00000||unsigned(stm,0xfff00000)!==0xe8a00000||
        (ldm>>>16&15)!==src.reg||(stm>>>16&15)!==dst.reg||(stm&0xffff)!==registers||
        !unique([src.reg,dst.reg,countReg])||registers&((1<<src.reg)|(1<<dst.reg)|(1<<countReg)|0xe000)||
        subs!==(0xe2500001|(countReg<<16)|(countReg<<12))>>>0||btarget(a+24,1)!==a+12)return null;
    const lanes=Array.from({length:13},(_,i)=>i).filter(i=>registers&(1<<i));
    if(lanes.length!==2)return null;
    const bytes=count*8,from=src.value-BASE,to=dst.value,limit=to>=0x02000000&&to<0x02040000?
        0x02040000:to>=0x03000000&&to<0x03007ffc?0x03007ffc:0;
    if(!fit(from,bytes)||(to&3)||!limit||to+bytes>limit||isProtected(src.value,bytes))return null;
    const call=btarget(a+28,14);
    if(call===null||!fit(call,16)||isProtected(BASE+call,16))return null;
    const launch=literal(call);
    // Exact original launcher: LDR rX,[PC,pool]; MOV LR,PC; BX rX.
    // The even target must be this publisher's first four bytes and not an
    // interior/odd alias. A read at launch+12 is not required or classified.
    if(!launch||launch.value!==to||w(call+4)!==0xe1a0e00f||
        w(call+8)!==((0xe12fff10|launch.reg)>>>0))return null;
    const spans=[[a,32],[call,12],[src.pool,4],[dst.pool,4],[launch.pool,4],[from,bytes]];
    if(spans.some(([p,n],i)=>spans.slice(0,i).some(([q,m])=>overlap(p,n,q,m))))return null;
    return Object.freeze({
        kind:"arm-word-burst-copy-proof",start,source:src.value,destination:to,bytes,iterations:count,stride:8,
        load:BASE+a+12,store:BASE+a+16,decrement:BASE+a+20,loopBranch:BASE+a+24,
        exitBranch:BASE+a+28,launcher:BASE+call,launch:BASE+call+8,returnTo:BASE+call+12,
        entry:to,sourceReg:src.reg,destinationReg:dst.reg,countReg,launchReg:launch.reg,
        lanes:Object.freeze(lanes),immutablePools:Object.freeze([src.pool,dst.pool,launch.pool].map(p=>BASE+p)),
        // Enforce the installation in the original live branch; this proof
        // neither claims every invocation runs nor changes guest flags.
        requiresExecution:true,coverage:"producer-only-no-payload-decode"
    });
}
function discover(rom,{armStarts=[]}={},isProtected=()=>false){
    if(!Array.isArray(armStarts)||armStarts.length>64||typeof isProtected!=="function")return [];
    const rows=[...new Set(armStarts)].map(a=>inspect(rom,a,isProtected)).filter(Boolean);
    // No cross-bank grants at a conflicting RAM range. Drop both claims.
    return rows.filter(p=>!rows.some(q=>p!==q&&overlap(p.destination,p.bytes,q.destination,q.bytes)));
}
module.exports={inspect,discover};
