"use strict";

// Build-time source renderer only. The supplied image and site inventory
// must come from the independently proved complete rooted CFG; rendering
// checks every site's original bytes, identities and digests again. Does
// not install a Game hook, authorize dispatch, write files, or package
// donor payloads in the generated source.
const {createHash}=require("node:crypto");
const {stage:stageImage}=require("./wram-fragmented-thumb-aot");
const B=0x08000000,DMA3=0x040000d4,MAX=256,MAX_SITES=64;
const int=Number.isSafeInteger,hex=n=>"0x"+n.toString(16);
const sha=x=>createHash("sha256").update(x).digest("hex");
const CLASS="FragmentedThumbCodeRegistration",FILE=CLASS+".java";
const no=(status,reason)=>Object.freeze({status,reason,admission:false,file:null,source:null});

function physical(addr,bytes){
    if(!int(addr)||addr<0x02000000||addr>=0x04000000||addr%2||!int(bytes)||bytes<2||bytes>MAX)return null;
    const ext=addr<0x03000000,mask=ext?0x3ffff:0x7fff,base=ext?0x02000000:0x03000000;
    const low=addr&mask,limit=ext?0x40000:0x7ffc;
    return low+bytes<=limit?base+low:null;
}

function decode(rom,site){
    const fit=a=>int(a)&&a>=B+0xc0&&a%4===0&&a+4<=B+rom.length;
    const read=a=>rom.readUInt32LE(a-B),start=site-24;
    if(!fit(start)||!fit(site))return null;
    const load=a=>{
        const op=read(a), reg=(op>>>12)&15;
        if(((op&0xff7f0000)>>>0)!==0xe51f0000||reg===15)return null;
        const pool=a+8+((op&0x800000)?1:-1)*(op&0xfff);
        return fit(pool)&&(pool<start||pool>site)?{reg,value:read(pool)}:null;
    };
    const base=load(start),src=load(start+4),dest=load(start+12),cnt=load(start+20);
    if(!base||base.value!==DMA3||!src||!dest||!cnt||base.reg===src.reg||
       src.reg!==dest.reg||src.reg!==cnt.reg||(cnt.value>>>16)!==0x8000)return null;
    const store=off=>(0xe5800000|(base.reg<<16)|(src.reg<<12)|off)>>>0;
    if(read(start+8)!==store(0)||read(start+16)!==store(4)||read(site)!==store(8))return null;
    const count=cnt.value&65535,bytes=count*2,
        origin=physical(src.value,bytes),canonical=physical(dest.value,bytes);
    // The live Java hook is RAM-only. Never emit ROM donor registration.
    return origin===null||canonical===null?null:
        {site,source:src.value,destination:dest.value,origin,canonical,count,bytes};
}

function emit(rom,plan){
    if(plan==null)return no("unchanged",null);
    const deny=reason=>no("indeterminate",reason);
    if(!Buffer.isBuffer(rom)||rom.length>0x02000000||typeof plan!=="object")return deny("input");
    const {image,heads,donorProof,sites}=plan;
    if(donorProof?.status!=="proved-reset-wram-donors"||donorProof.admission!==false||
       donorProof.imageSha256!==sha(rom)||!int(donorProof.resume)||
       !Array.isArray(sites)||sites.length<2||sites.length>MAX_SITES||
       new Set(sites).size!==sites.length||sites.some(x=>!int(x))||
       image?.imageReceipts!==sites.length)return deny("rooted-donor-or-sites");
    const translated=stageImage(rom,image,heads);
    if(translated.status!=="candidate-thumb-aot")return deny(translated.reason);
    const {snapshot}=require("./arm-rooted-wram-donor");
    if(image.virtualStart!==image.launchKey-1||image.virtualEnd!==image.virtualStart+image.bytes)
        return deny("logical-window");

    // Associate every signature with exactly one complete independently
    // owned source fragment, never an arbitrary overlap or subset.
    const fragments=new Map();
    for(const r of image.intervals){
        if(r.destination!==r.writer||r.bytes!==r.writerBytes||fragments.has(r.writer)||
           !int(r.source)||r.source<B+0xc0||r.source+r.bytes>B+rom.length)
            return deny("fragment");
        fragments.set(r.writer,{bytes:r.bytes,digest:sha(rom.subarray(r.source-B,r.source-B+r.bytes))});
    }
    const signatures=[],seen=new Set();
    let last;
    for(const site of [...sites].sort((a,b)=>a-b)){
        if(site-24<donorProof.resume||(last!==undefined&&site-24<=last))return deny("site-overlap");
        last=site;
        const row=decode(rom,site);
        if(!row)return deny("dma3-ram-signature");
        const expect=fragments.get(row.canonical);
        if(!expect||expect.bytes!==row.bytes)return deny("foreign-fragment");
        // A donor may be shared across branches, but no installed image
        // lane is allowed to overlap a donor backing slice.
        if(row.origin<image.destination+image.bytes&&image.destination<row.origin+row.bytes)
            return deny("donor-overlaps-image");
        const proof=snapshot(donorProof,row.source,row.count);
        if(proof.status!=="proved-initial-donor"||proof.source!==row.source||proof.physical!==row.origin||
           proof.count!==row.count||proof.beatSha256!==expect.digest)return deny("donor-digest");
        // Java's masks cannot distinguish two otherwise identical physical
        // fragments sourced from different logical addresses.
        const same=signatures.find(x=>x.canonical===row.canonical);
        if(same&&same.source!==row.source)return deny("competing-donor");
        signatures.push({...row,digest:expect.digest});seen.add(row.canonical);
    }
    if(seen.size!==fragments.size)return deny("missing-fragment");
    const entries=[...heads].sort((a,b)=>a.address-b.address).flatMap(h=>[hex(h.address),String(h.width)]);
    const rows=signatures.map(x=>
        `            new FragmentedThumbCode.Signature(${hex(x.site)}, ${hex(x.source)}, ${hex(x.destination)}, ${x.count}, "${x.digest}")`);
    const src=`package com.gba2apk.game;

// Generated descriptor only. No copied bytes or opcodes are stored here.
final class ${CLASS} {
    private ${CLASS}() {}
    static FragmentedThumbCode create() {
        return new FragmentedThumbCode("${translated.imageId}", ${hex(image.destination)}, ${image.bytes},
            ${hex(image.virtualStart)}, new int[]{${entries.join(", ")}},
${rows.join(",\n")});
    }
}
`;
    return Object.freeze({status:"candidate-java-registration",reason:null,admission:false,
        file:FILE,source:src,imageId:translated.imageId,signatureCount:signatures.length});
}
module.exports={emit};
