"use strict";

// Diagnostic model only. The input image must come from an independent
// all-path proof, and instruction heads from an independent AOT decoder.
// This consumes provenance/geometry, never opcode values or a RAM buffer.
const ROM=0x08000000, ROM_END=0x0a000000, MAX=256;
const int=Number.isSafeInteger;
const bundles=new WeakMap();
function physical(raw,bytes){
    if(!int(raw)||raw<0x02000000||raw>=0x04000000||!int(bytes)||bytes<1)return null;
    const ext=raw<0x03000000, base=ext?0x02000000:0x03000000;
    const lane=raw&(ext?0x3ffff:0x7fff), limit=ext?0x40000:0x7ffc;
    return bytes<=limit-lane?base+lane:null;
}
const identity=(writer,writerBytes,owner,source)=>JSON.stringify([writer,writerBytes,owner,source]);
function prepare(image,heads){
    const no=reason=>Object.freeze({status:"indeterminate",reason,admission:false});
    const base=image?.destination, width=image?.bytes, launch=image?.launchKey;
    if(image?.status!=="composed-image-at-attested-launch"||image.admission!==false||
       !int(width)||width<4||width>MAX||physical(base,width)!==base||base%2||
       !int(launch)||!(launch&1)||physical(launch-1,width)!==base||
       !Array.isArray(image.intervals)||image.intervals.length<2||image.intervals.length>width||
       !Array.isArray(image.pairs)||!image.pairs.length||image.pairs.length>width/4||
       !Array.isArray(heads)||!heads.length||heads.length>width/2)return no("shape");
    const lanes=[], fragments=new Map(), pairs=new Map(), table=new Map(), used=new Set();
    for(const x of image.intervals){
        const {destination,source,bytes,owner,writer,writerBytes}=x??{};
        if(destination!==base+lanes.length||!int(bytes)||bytes<1||bytes>width-lanes.length||
           !int(writer)||writer%2||!int(writerBytes)||writerBytes%2||writerBytes>MAX||
           physical(writer,writerBytes)!==writer||writer<base||writer+writerBytes>base+width||
           !int(source)||source<ROM+0xc0||source+bytes>ROM_END||
           typeof owner!=="string"||!owner||owner.length>64||
           destination<writer||destination+bytes>writer+writerBytes)return no("interval");
        const start=source-(destination-writer);
        if(start%2||start<ROM+0xc0||start+writerBytes>ROM_END)return no("fragment-origin");
        const id=identity(writer,writerBytes,owner,start);
        if(!fragments.has(id))fragments.set(id,{destination:writer,bytes:writerBytes,owner,source:start});
        for(let i=0;i<bytes;i++)lanes.push({id,owner,source:source+i});
    }
    if(lanes.length!==width||fragments.size<2)return no("coverage");
    // Scope: complete disjoint fragments. No reinstalls of competing/partly
    // overwritten fragments, even if a later sparse subset appears valid.
    for(const [id,f] of fragments)
        if(lanes.slice(f.destination-base,f.destination-base+f.bytes).some(l=>l.id!==id))
            return no("overlapping-fragments");
    const virtualBase=launch-1;
    for(const p of image.pairs){
        if(!int(p?.address)||p.address%2||p.address<virtualBase||p.address+4>virtualBase+width||
           !int(p.target)||!(p.target&1)||p.target<launch||p.target>=launch+width||
           p.link!==(p.address+4|1)||!Array.isArray(p.sourceHalves)||p.sourceHalves.length!==2||
           pairs.has(p.address))return no("split-bl");
        const n=p.address-virtualBase;
        if(lanes[n].id!==lanes[n+1].id||lanes[n+2].id!==lanes[n+3].id||
           lanes[n].id===lanes[n+2].id||p.sourceHalves[0]!==lanes[n].source||
           p.sourceHalves[1]!==lanes[n+2].source)return no("split-bl-origins");
        pairs.set(p.address,{target:p.target,link:p.link});
    }
    for(const h of heads){
        if(!(h?.width===2||h?.width===4)||!int(h.address)||h.address%2||h.address<virtualBase||h.address+h.width>virtualBase+width||
           h.isa!=="Thumb"||
           !Array.isArray(h.origins)||h.origins.length!==h.width)return no("instruction");
        const n=h.address-virtualBase, pair=pairs.get(h.address);
        if(h.width===4?!pair||h.target!==pair.target||h.link!==pair.link:!!pair)
            return no("instruction-shape");
        for(let i=0;i<h.width;i++){
            const l=lanes[n+i],v=h.origins[i],f=fragments.get(l.id);
            if(used.has(n+i)||v?.source!==l.source||v.owner!==l.owner||
               v.writer!==f.destination||v.writerBytes!==f.bytes)return no("instruction-origin");
            used.add(n+i);
        }
        if(lanes[n].id!==lanes[n+1].id)return no("halfword-origin");
        table.set(h.address|1,{from:n,bytes:h.width});
    }
    if(!table.has(launch)||[...pairs].some(([a,p])=>table.get(a|1)?.bytes!==4||!table.has(p.target)||!table.has(p.link)))
        return no("missing-entry");
    const result=Object.freeze({status:"verified-image-receipts",admission:false,
        destination:base,bytes:width,instructions:table.size});
    bundles.set(result,{base,width,table,fragments});
    return result;
}
function createState(token){
    const proof=bundles.get(token);
    if(!proof)return null;
    const {base,width,table,fragments}=proof, installed=new Uint8Array(width);
    return Object.freeze({
        // Mark only after the corresponding exact modeled transfer completes.
        // Call invalidate for *every* other write; a failed mark is not a write.
        complete(effect){
            const {destination,bytes,owner,source}=effect??{}, at=physical(destination,bytes);
            if(at===null||!int(source)||typeof owner!=="string"||
               !fragments.has(identity(at,bytes,owner,source)))return false;
            installed.fill(1,at-base,at-base+bytes);
            return true;
        },
        invalidate(destination,bytes){
            const at=physical(destination,bytes);
            if(at===null){installed.fill(0);return false;}
            const lo=Math.max(at,base),hi=Math.min(at+bytes,base+width);
            if(lo<hi)installed.fill(0,lo-base,hi-base);
            return true;
        },
        check(image,key){
            const h=image===token&&table.get(key);
            if(!h)return false;
            for(let p=h.from;p<h.from+h.bytes;p++)if(!installed[p])return false;
            return true;
        }
    });
}
module.exports={prepare,createState};
