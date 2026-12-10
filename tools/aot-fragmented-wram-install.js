"use strict";

// Diagnostic composition over an externally proved native CFG, ordered
// transfer sites and immutable source owners. It does not discover or prove
// those inputs, authorize RAM dispatch, or classify an entire payload.
const ROM=0x08000000,MAX_SPAN=256,MAX_BLOCKS=256,MAX_OPS=256;
const integer=Number.isSafeInteger;
const intersects=(a,n,b,m)=>a<b+m&&b<a+n;
function physical(raw,n){
    if(!integer(raw)||raw<0x02000000||raw>=0x04000000||!integer(n)||n<1)return null;
    const base=raw>=0x03000000?0x03000000:0x02000000,mask=base===0x03000000?0x7fff:0x3ffff;
    const lane=raw&mask,limit=base===0x03000000?0x7ffc:0x40000;
    return lane+n<=limit?base+lane:null;
}
function prove(rom,cfg,req){
    const fail=reason=>({status:"indeterminate",reason,admission:false});
    if(!Buffer.isBuffer(rom)||cfg?.complete!==true||!Array.isArray(cfg.blocks)||
       !cfg.blocks.length||cfg.blocks.length>MAX_BLOCKS||!Array.isArray(cfg.roots)||
       !cfg.roots.length||cfg.roots.length>cfg.blocks.length)
        return fail("unattested-or-unbounded-graph");
    const romEnd=ROM+Math.min(rom.length,0x02000000);
    const fit=(a,n)=>integer(a)&&integer(n)&&n>0&&a>=ROM+0xc0&&a<=romEnd-n;
    const width=req?.bytes,dest=physical(req?.destination,width);
    if(!integer(width)||width>MAX_SPAN||dest===null||!integer(req.at)||
       !integer(req.launchKey)||!(req.launchKey&1)||physical(req.launchKey-1,2)!==dest||
       !Array.isArray(req.thumbBl)||!req.thumbBl.length||req.thumbBl.length>16||
       !Array.isArray(cfg.owners)||!cfg.owners.length||cfg.owners.length>MAX_OPS)
        return fail("image-shape");
    const owners=new Map();
    for(const o of cfg.owners){
        if(o?.provenance!=="attested-immutable-rom-owner"||typeof o.id!=="string"||
           !o.id||o.id.length>64||owners.has(o.id)||!fit(o.source,o.bytes)||
           [...owners.values()].some(p=>intersects(o.source,o.bytes,p.source,p.bytes)))
            return fail("ambiguous-source-owner");
        owners.set(o.id,o);
    }
    const blocks=new Map(),tokens=[null],tokenIds=new Map();
    let opCount=0,imageReceipts=0;
    for(const b of cfg.blocks){
        if(!b||!integer(b.end)||!fit(b.start,b.end-b.start)||(b.start&1)||(b.end&1)||blocks.has(b.start)||
           !Array.isArray(b.edges)||b.edges.length>16||new Set(b.edges).size!==b.edges.length||
           !Array.isArray(b.effects)||(opCount+=b.effects.length)>MAX_OPS)
            return fail("block-shape");
        const normalized=[];
        let last=b.start-1;
        for(const op of b.effects){
            if(!op||!integer(op.site)||(op.site&1)||op.site<=last||op.site>=b.end)
                return fail("effect-site");
            last=op.site;
            if(op.kind==="unknown-wram-write"){
                normalized.push({lo:0,hi:width,add:[]});
                continue;
            }
            if(op.kind!=="copy"&&op.kind!=="write")return fail("effect-kind");
            if(!integer(op.bytes)||op.bytes<1||op.bytes>MAX_SPAN)return fail("effect-range");
            const applied=physical(op.destination,op.bytes);
            if(applied===null)return fail("effect-range");
            const low=Math.max(dest,applied), hi=Math.min(dest+width,applied+op.bytes),add=[];
            if(op.kind==="copy"){
                const o=owners.get(op.owner);
                if(op.provenance!=="attested-rom-to-wram-transfer"||!o||!fit(op.source,op.bytes)||
                   op.source<o.source||op.source+op.bytes>o.source+o.bytes)
                    return fail("unattested-copy");
                const row={site:op.site,start:applied,bytes:op.bytes,source:op.source,owner:op.owner};
                if(low<hi)imageReceipts++;
                // Distinct transfer sites may produce the same lane with the
                // same geometry and origin on different incoming branches.
                // Keep geometry: two unrelated partial paths cannot combine.
                for(let p=low;p<hi;p++){
                    const source=op.source+(p-applied), id=JSON.stringify([applied,op.bytes,op.owner,source]);
                    if(!tokenIds.has(id)){tokenIds.set(id,tokens.length);tokens.push({...row,source});}
                    add.push(tokenIds.get(id));
                }
            }
            if(low<hi)normalized.push({lo:low-dest,hi:hi-dest,add});
        }
        blocks.set(b.start,{...b,normalized});
    }
    let lastEnd=0;
    for(const b of [...blocks.values()].sort((a,b)=>a.start-b.start)){
        if(b.start<lastEnd||b.edges.some(e=>!blocks.has(e))||
           [...owners.values()].some(o=>intersects(b.start,b.end-b.start,o.source,o.bytes)))
            return fail("overlapping-block-or-open-edge");
        lastEnd=b.end;
    }
    const launch=blocks.get(req.at);
    if(!launch||launch.edges.length||launch.effects.length||
       launch.launch?.provenance!=="attested-decoded-thumb-launch"||
       launch.launch.key!==req.launchKey||new Set(cfg.roots).size!==cfg.roots.length||
       cfg.roots.some(k=>!blocks.has(k)))return fail("unattested-launch");

    // Unvisited is top, not a proved zero image. At a reachable join a lane
    // stays valid only if every seen incoming path has exactly the same
    // authoritatively sourced byte and fragment geometry. Any ordinary or
    // unknown write kills affected lanes, including physical aliases.
    const facts=new Map(),queue=[],queued=new Set();
    function merge(k,incoming){
        const old=facts.get(k);
        if(!old)facts.set(k,incoming.slice());
        else {
            let changed=false;
            for(let i=0;i<width;i++)if(old[i]&&old[i]!==incoming[i]){old[i]=0;changed=true;}
            if(!changed)return;
        }
        if(!queued.has(k)){queued.add(k);queue.push(k);}
    }
    const empty=new Uint32Array(width);
    for(const root of cfg.roots)merge(root,empty);
    for(let i=0;i<queue.length;i++){
        const k=queue[i];queued.delete(k);
        const b=blocks.get(k),out=facts.get(k).slice();
        for(const e of b.normalized){
            if(e.add.length)out.set(e.add,e.lo);
            else out.fill(0,e.lo,e.hi);
        }
        for(const t of b.edges)merge(t,out);
    }
    const joined=facts.get(req.at);
    if(!joined||joined.some(x=>!x))return fail("incomplete-image-at-launch");
    const lanes=Array.from(joined,x=>tokens[x]), intervals=[];
    for(let i=0;i<width;i++){
        const x=lanes[i],p=intervals[intervals.length-1];
        if(p&&p.source+p.bytes===x.source&&p.writer===x.start&&p.writerBytes===x.bytes&&p.owner===x.owner)p.bytes++;
        else intervals.push({destination:dest+i,source:x.source,bytes:1,owner:x.owner,writer:x.start,writerBytes:x.bytes});
    }
    if(new Set(intervals.map(p=>p.writer+":"+p.writerBytes)).size<2)return fail("not-fragmented");
    const relative=a=>physical(a,2)-dest;
    const byte=i=>rom[lanes[i].source-ROM];
    const half=i=>byte(i)|(byte(i+1)<<8);
    const pairs=[],sites=new Set(),suffixes=new Set();
    for(const witness of req.thumbBl){
        const at=witness?.address, i=relative(at), target=witness?.target;
        if(!integer(at)||(at&1)||i<0||i+4>width||!integer(target)||!(target&1)||
           physical(target-1,2)===null||sites.has(i)||suffixes.has(i)||sites.has(i+2))
            return fail("bl-shape");
        const hi=half(i),lo=half(i+2);
        if((hi&0xf800)!==0xf000||(lo&0xf800)!==0xf800)
            return fail("bl-halfword");
        const decoded=(at+4+((hi&2047)<<21>>9)+2*(lo&2047))|1;
        const t=relative(target-1);
        if(decoded!==target||t<0||t+2>width||t===i+2||
           (half(t)&0xf800)===0xf800)return fail("bl-target");
        const first=lanes[i],mid=lanes[i+1],second=lanes[i+2],lastLane=lanes[i+3];
        if(first.start!==mid.start||first.bytes!==mid.bytes||second.start!==lastLane.start||
           second.bytes!==lastLane.bytes||first.source+1!==mid.source||second.source+1!==lastLane.source||
           first.start===second.start&&first.bytes===second.bytes)return fail("bl-not-contained-in-two-fragments");
        sites.add(i);suffixes.add(i+2);
        pairs.push({address:at,target,link:(at+4)|1,sourceHalves:[first.source,second.source]});
    }
    return {status:"composed-image-at-attested-launch",admission:false,destination:dest,bytes:width,
        launchKey:req.launchKey,intervals,pairs,reachableBlocks:facts.size,imageReceipts};
}
module.exports={prove};
