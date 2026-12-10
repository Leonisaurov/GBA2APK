"use strict";

// Diagnostic adapter only: an external rooted proof must attest all DMA
// sites and immutable owners; observers must report every actual bus effect.
// These are conditions for later runtime integration, not a Game hook, an
// emulator, or permission to dispatch WRAM code.
const {createHash}=require("node:crypto");
const {extract}=require("./arm-interleaved-dma3-halfword");
const {prepare:verifyImage,createState:imageState}=require("./wram-code-image-receipts");
const B=0x08000000,MAX_ROM=0x02000000,MAX_SITES=64;
const plans=new WeakMap();
const no=reason=>Object.freeze({status:"indeterminate",reason,admission:false});
const int=Number.isSafeInteger;
const geometry=(dest,n,id,src)=>JSON.stringify([dest,n,id,src]);
function prepare(rom,{image,heads,entries,attestPath,attestOwner}={}){
    if(!Buffer.isBuffer(rom)||rom.length>MAX_ROM||!Array.isArray(entries)||
       !entries.length||entries.length>MAX_SITES||new Set(entries).size!==entries.length||
       typeof attestPath!=="function"||typeof attestOwner!=="function")return no("inputs");
    const model=verifyImage(image,heads);
    if(model.status!=="verified-image-receipts")return no(model.reason);
    if(image.imageReceipts!==entries.length)return no("missing-receipt-sites");
    const needed=new Set();
    for(const {destination,source,owner,writer,writerBytes} of image.intervals)
        needed.add(geometry(writer,writerBytes,owner,source-(destination-writer)));
    const bySite=new Map();
    for(const entry of entries){
        const proof=extract(rom,entry,{attestPath,attestOwner});
        if(proof.status!=="proved-receipt")return no(proof.reason);
        const {site,source,destination,bytes,owner}=proof.effect,
            physicalDestination=proof.canonical,count=proof.count,
            id=geometry(physicalDestination,bytes,owner,source);
        if(bySite.has(site)||!needed.has(id))return no("foreign-fragment");
        const beats=Array.from({length:count},(_,i)=>rom.readUInt16LE(source-B+2*i));
        const last=beats.at(-1),lastLatch=(last|(last<<16))>>>0;
        const info=Object.freeze({site,entry:proof.path.entry,channel:3,width:2,control:0x8000,count,
            source,destination,physicalDestination,bytes,owner,
            nextSource:source+bytes,nextDestination:destination+bytes,lastLatch});
        bySite.set(site,{info,beats,proof,id});
    }
    if(new Set([...bySite.values()].map(x=>x.id)).size!==needed.size)return no("missing-fragment");
    const signatures=Object.freeze([...bySite.values()].map(x=>x.info).sort((x,y)=>x.site-y.site));
    const digest=createHash("sha256").update("GBA2APK WRAM DMA3 manifest v1\0")
        .update(createHash("sha256").update(rom).digest("hex"))
        .update(JSON.stringify([image.launchKey,image.intervals,heads,signatures])).digest("hex");
    const manifest=Object.freeze({status:"verified-dma3-manifest",admission:false,id:digest,signatures});
    plans.set(manifest,{model,bySite});
    return manifest;
}
function createState(token){
    const p=plans.get(token);
    if(!p)return null;
    const state=imageState(p.model);
    let active=null;
    const beatExact=(actual,s,i)=>actual?.channel===s.info.channel&&actual.width===2&&
        actual.source===s.info.source+2*i&&actual.destination===s.info.destination+2*i&&
        actual.value===s.beats[i];
    return Object.freeze({
        // Invalidating here is necessary: an incomplete replacement cannot
        // inherit an older certificate for its fragment accumulator.
        begin(r){
            const s=p.bySite.get(r?.site);
            if(active||!s)return null;
            const a=s.info;
            if(r.idle!==true||!["channel","width","control","count","source","destination"]
                .every(k=>r[k]===a[k]))return null;
            if(!state.invalidate(a.destination,a.bytes))return null;
            const ticket=Object.freeze({});
            active={s,ticket,seen:0};
            return ticket;
        },
        beat(ticket,r){
            if(!active||active.ticket!==ticket)return false;
            if(active.seen>=active.s.info.count||!beatExact(r,active.s,active.seen)){
                // An unexpected bus event cannot attest any previous lane
                // still valid here: its reported geography may be wrong.
                active=null;state.invalidate(null);return false;
            }
            active.seen++;return true;
        },
        finish(ticket,r){
            if(!active||active.ticket!==ticket)return false;
            const {s,seen}=active;active=null;
            const {info:a}=s;
            if(seen!==a.count||r?.idle!==true||r.channel!==a.channel||r.count!==a.count||
               r.control!==(a.control&0x7fff)||r.nextSource!==a.nextSource||
               r.nextDestination!==a.nextDestination||r.latchKnown!==true||!int(r.latch)||
               r.latch< -0x80000000||r.latch>0xffffffff||(r.latch>>>0)!==a.lastLatch)
                return false;
            return state.complete(s.proof.effect);
        },
        // Caller must invoke for every other touch, even an equal-byte
        // write, and use an unknown address to revoke all on reset/restore
        // unless separately attested provenance was serialized.
        invalidate(destination,bytes){
            active=null;
            return state.invalidate(destination,bytes);
        },
        check(program,key){return program===token&&state.check(p.model,key);}
    });
}
module.exports={prepare,createState};
