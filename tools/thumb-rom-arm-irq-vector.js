"use strict";

// Prove one concrete vector publication from emitted boot control flow. A
// pointer stored at BIOS's IRQ slot is not a BX target: the trampoline enters
// ARM and aligns the raw word, including when that word has bit zero set.
const BASE=0x08000000,VECTOR=0x03007ffc,ACK=0x03007ff8;
const opAddress=/^\s*\/\* 0x([0-9a-f]+):/i;
const key=e=>(e.addr|Number(e.thumb))>>>0;
const fit=(rom,a,n)=>a>=BASE+0xc0&&a+n<=BASE+rom.length;
const u32=(rom,a)=>rom.readUInt32LE(a-BASE);
const u16=(rom,a)=>rom.readUInt16LE(a-BASE);
function thumbLiteral(rom,a){
    if(!fit(rom,a,2))return null;
    const word=u16(rom,a);
    if((word&0xf800)!==0x4800)return null;
    const slot=((a+4)&~3)+4*(word&255);
    return fit(rom,slot,4)?{reg:(word>>>8)&7,slot,value:u32(rom,slot)}:null;
}
function armLiteral(rom,a,op,reg){
    if(((op&0xff7ff000)>>>0)!==((0xe51f0000|reg<<12)>>>0))return null;
    const slot=a+8+((op&0x800000)?1:-1)*(op&4095);
    return !(slot&3)&&fit(rom,slot,4)?{slot,value:u32(rom,slot)}:null;
}
// Straight-line ACK leaf in ROM. Bind scratch roles by register rather than
// literal instruction identity. No calls or dynamic accesses beyond the
// proven IF / BIOS acknowledge addresses. All four registers are BIOS-saved.
function leaf(rom,start){
    if((start&3)||!fit(rom,start,36))return null;
    const [base,load,add,read,write,ack,merge,publish,end]=
        Array.from({length:9},(_,i)=>u32(rom,start+4*i));
    const io=(base>>>12)&15, ptr=(load>>>12)&15, mask=(read>>>12)&15, old=(ack>>>12)&15;
    if(new Set([io,ptr,mask,old]).size!==4||Math.max(io,ptr,mask,old)>3)return null;
    const pool=armLiteral(rom,start+4,load,ptr);
    const eq=(word,want)=>word===(want>>>0);
    const half=(kind,rn,rd,off)=>kind|(rn<<16)|(rd<<12)|((off&0xf0)<<4)|(off&15);
    // MOV #0x04000000; ADD #0x200 (rotated imm12), LDRH/STRH IF;
    // LDRH/ORR/STRH to preserve already-accumulated BIOS flags.
    if(!pool||pool.value!==ACK||pool.slot<start+36||
        !eq(base,0xe3a00301|io<<12)||!eq(add,0xe2800c02|io<<16|io<<12)||
        !eq(read,half(0xe1d000b0,io,mask,2))||!eq(write,half(0xe1c000b0,io,mask,2))||
        !eq(ack,half(0xe1d000b0,ptr,old,0))||!eq(merge,0xe1800000|old<<16|old<<12|mask)||
        !eq(publish,half(0xe1c000b0,ptr,old,0))||end!==0xe12fff1e)return null;
    return {start,end:start+36,pool:pool.slot};
}
function discover(rom,entry,blocks,protect=()=>false){
    const byKey=new Map(), rows=new Map(),owned=new Set(),thumbSites=new Set();
    for(const b of blocks){
        if(b.aliasOf!==undefined||!fit(rom,b.key&~1,2))continue;
        const sites=(b.lines??[]).map(x=>parseInt(opAddress.exec(x)?.[1],16)).filter(Number.isSafeInteger);
        if(!sites.length)continue;
        byKey.set(b.key,b);rows.set(b.key,sites);
        for(const at of sites){
            if(!fit(rom,at,(b.key&1)?2:4))return null;
            owned.add(at);
            const wide=!(b.key&1)||(u16(rom,at)&0xf800)===0xf000;
            if(wide)owned.add(at+2);
            if(b.key&1){
                thumbSites.add(at);
                if(wide)thumbSites.add(at+2);
            }
        }
    }
    const seen=new Set(),todo=[entry], receipts=[];
    for(let i=0;i<todo.length;i++){
        const k=todo[i],b=byKey.get(k),sites=rows.get(k);
        if(seen.has(k)||!b)continue;
        if(seen.size===4096||b.auditUnsupported!=null)return null;
        seen.add(k);
        const last=sites.at(-1);
        for(const e of b.succs??[]){
            const edge=e.auditDirect, target=key(e);
            // Calls / branches with exact decoded edges, not any ROM pointer
            // guessed by the translator. ARM literal + BX is checked as bytes.
            const encoded=edge?.from===k&&edge.site===last&&e.auditRoute?.kind==="encoded-target";
            const split=e.local&&b.continuation?.returns===true&&
                b.continuation.addr===e.addr&&e.addr===last+((k&1)?2:4);
            const ret=(k&1)&&e.thumb&&e.local&&e.directThumbReturn&&e.addr===last+4&&
                fit(rom,last,4)&&(u16(rom,last)&0xf800)===0xf000&&(u16(rom,last+2)&0xf800)===0xf800;
            let bx=false;
            if(!(k&1)&&e.thumb&&sites.at(-2)===last-4){
                const op=u32(rom,last);
                if((op>>>4)===0x0e12fff1)bx=armLiteral(rom,last-4,u32(rom,last-4),op&15)?.value===target;
            }
            if(encoded||split||ret||bx)todo.push(target);
        }
        if(!(k&1))continue;
        for(let j=2;j<sites.length;j++){
            const site=sites[j];
            if(sites[j-2]!==site-4||sites[j-1]!==site-2)continue;
            const store=u16(rom,site);
            if((store&0xffc0)!==0x6000)continue; // STR word, zero displacement.
            const a=thumbLiteral(rom,site-4),b=thumbLiteral(rom,site-2),rn=(store>>>3)&7,rd=store&7;
            if(!a||!b||rn===rd||a.slot===b.slot)continue;
            const vector=a.reg===rn&&b.reg===rd?a:b.reg===rn&&a.reg===rd?b:null;
            const handler=vector===a?b:a;
            if(vector?.value!==VECTOR||handler.value&2)continue;
            // Refuse a competing published literal even if it cannot yet be
            // proved as an ARM leaf. No ROM-derived rewrites are installed.
            receipts.push({site,vector:vector.slot,literal:handler.slot,raw:handler.value});
            if(receipts.length>1)return null;
        }
    }
    if(receipts.length!==1)return null;
    const r=receipts[0],p=leaf(rom,(r.raw&~3)>>>0);
    if(!p||protect(p.start,p.end-p.start))return null;
    for(let at=p.start;at<p.end;at+=2)if(thumbSites.has(at)||(!byKey.has(p.start)&&owned.has(at)))return null;
    for(const slot of [r.vector,r.literal,p.pool]){
        if(owned.has(slot)||owned.has(slot+2)||slot>=p.start&&slot<p.end)return null;
    }
    return {...r,...p};
}
exports.discover=discover;
