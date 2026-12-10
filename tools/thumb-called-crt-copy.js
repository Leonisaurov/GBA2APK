"use strict";
// Structural diagnostic. A complete rooted ingress graph and independent
// immutable ownership are inputs, not conclusions of this verifier.
const B=0x08000000, LIMIT=0x02000000;
const sign=(n,w)=>n<<(32-w)>>(32-w);
const overlap=(a,n,b,m)=>a<b+m&&b<a+n;
function inspect(rom,{loop,callers,registers,incoming,owns}={}){
    if(!Buffer.isBuffer(rom)||rom.length>LIMIT||!Array.isArray(callers)||!callers.length||
        callers.length>32||!(incoming instanceof Map)||!registers||typeof owns!=="function")return null;
    const {source,destination,end,remaining,lane}=registers,rs=[source,destination,end,remaining,lane];
    if(rs.some(r=>!Number.isInteger(r)||r<0||r>7)||new Set(rs).size!==5)return null;
    const fit=(a,n)=>Number.isSafeInteger(a)&&a>=B+0xc0&&a<=B+rom.length-n;
    if(!fit(loop,20)||loop%2)return null;
    const h=p=>rom.readUInt16LE(p-B), w=p=>rom.readUInt32LE(p-B);
    const exact=(site,from)=>{
        const p=incoming.get(site);
        return p?.complete===true&&p.from instanceof Set&&p.from.size===from.length&&from.every(x=>p.from.has(x));
    };
    const retired=loop+18, spans=[[loop,20]], boundary=[], literals=new Set(), rows=[], calls=new Set(), returns=new Set();
    for(const x of callers){
        const {call,predecessor}=x??{}, first=call-6, after=call+4;
        if(!fit(first,12)||first%2||!fit(predecessor,2)||predecessor%2||calls.has(call)||returns.has(after)||
            spans.some(([s,n])=>overlap(first,12,s,n)))return null;
        // Preserve the full first instruction after return and the supplying
        // Thumb predecessor, including the second half of a valid BL.
        const wide=p=>(h(p)&0xf800)===0xf000;
        for(const p of [predecessor,after]){
            const n=wide(p)?4:2;
            if(!fit(p,n)||n===4&&((h(p+2)&0xf800)!==0xf800||incoming.has(p+2)))return null;
            boundary.push([p,n]);
        }
        spans.push([first,10]);calls.add(call);returns.add(after);
        for(let i=0;i<4;i++){
            const p=first+2*i;
            if(!exact(p,[i?p-2:predecessor]))return null;
        }
        if(incoming.has(call+2)||!exact(after,[retired]))return null;
        const hi=h(call),lo=h(call+2);
        if((hi&0xf800)!==0xf000||(lo&0xf800)!==0xf800||
            call+4+4096*sign(hi&2047,11)+2*(lo&2047)!==loop)return null;
        const v=new Map();
        for(let p=first;p<call;p+=2){
            const op=h(p),r=(op>>>8)&7,pool=((p+4)&~3)+4*(op&255);
            if((op&0xf800)!==0x4800||![source,destination,end].includes(r)||v.has(r)||!fit(pool,4))return null;
            literals.add(pool);v.set(r,w(pool));
        }
        const src=v.get(source),dst=v.get(destination),length=v.get(end)-dst;
        if(length<0||length>0x8000||length%4||src%4||dst%4)return null;
        if(length&&(src<B+0xcc||!fit(src,length)||![[0x02000000,0x02040000],[0x03000000,0x03007ffc]]
            .some(([a,b])=>dst>=a&&dst<=b-length)))return null;
        rows.push({call,link:after|1,continuation:after,source:src,destination:dst,bytes:length,iterations:length/4,kind:length?"copy":"empty"});
    }
    const expected=[0x1a00|(destination<<6)|(end<<3)|remaining,0x2003|(lane<<8),
        0x1800|(lane<<6)|(remaining<<3)|remaining,0x4380|(lane<<3)|remaining,0xd003,
        0xc800|(source<<8)|(1<<lane),0xc000|(destination<<8)|(1<<lane),0x3804|(remaining<<8),0xd1fb,0x4770];
    for(let i=0;i<expected.length;i++){
        const p=loop+2*i;
        const preds=i===0?[...calls]:i===5?[p-2,loop+16]:i===9?[p-2,loop+8]:[p-2];
        if(h(p)!==expected[i]||!exact(p,preds))return null;
    }
    for(const [p,n] of boundary){
        if(spans.some(([a,m])=>overlap(a,m,p,n)))return null;
        spans.push([p,n]);
    }
    for(const pool of literals){
        if(spans.some(([a,n])=>overlap(a,n,pool,4))||incoming.has(pool)||incoming.has(pool+2))return null;
        spans.push([pool,4]);
    }
    for(const r of rows){
        if(r.bytes&&(spans.some(([a,n])=>overlap(a,n,r.source,r.bytes))||
            owns({start:r.source,bytes:r.bytes,kind:"initialized-data"})!==true))return null;
    }
    return Object.freeze({admission:false,loop,load:loop+10,store:loop+12,retired,
        rows:Object.freeze(rows.map(r=>Object.freeze(r)))});
}
module.exports={inspect};
