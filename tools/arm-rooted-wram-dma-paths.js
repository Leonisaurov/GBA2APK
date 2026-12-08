"use strict";

// Static proof of a closed ARM reset -> two selector routes -> shared BX
// corridor. The only writes after the donor initializer are exact, immediate
// DMA3 halfword transfers. This proves bytes and provenance at the cut, not
// semantics of the Thumb image or permission to start its execution.
const {inspect:initializers,snapshot}=require("./arm-rooted-wram-donor");
const B=0x08000000,IO=0x040000d4,MAX_BYTES=256,MAX_PATH_STEPS=128,MAX_FRAGMENTS=16;
const no=reason=>Object.freeze({status:"indeterminate",reason,admission:false});
const int=Number.isSafeInteger;
const overlaps=(a,n,b,m)=>a<b+m&&b<a+n;
function physical(a,n){
    if(!int(a)||!int(n)||n<2||a<0x02000000||a>=0x04000000||a%2)return null;
    const iw=a>=0x03000000,mask=iw?0x7fff:0x3ffff,off=a&mask,limit=iw?0x7ffc:0x40000;
    return off+n<=limit?(iw?0x03000000:0x02000000)+off:null;
}
function inspect(rom,{strictRoles=true}={}){
    if(typeof strictRoles!=="boolean")return no("role-option");
    const donorProof=initializers(rom);
    if(donorProof.status!=="proved-reset-wram-donors")return no("initializers-"+donorProof.reason);
    const word=a=>rom.readUInt32LE(a-B);
    const fit=(a,n)=>int(a)&&a%4===0&&a>=B+0xc0&&a+n<=B+rom.length;
    const decodeB=(a,op)=>a+8+4*((op<<8)>>8);
    function literal(a){
        if(!fit(a,4))return null;
        const op=word(a),reg=(op>>>12)&15;
        if(((op&0xff7f0000)>>>0)!==0xe51f0000||reg>=13)return null;
        const address=a+8+((op&0x800000)?1:-1)*(op&0xfff);
        return fit(address,4)?{address,reg,value:word(address)}:null;
    }
    const code=new Map(),spans=[],pools=new Set(donorProof.roles.literals),signatures=new Map();
    function mark(start,bytes){
        const end=start+bytes,existing=code.get(start);
        if(existing?.start===start&&existing.end===end)return true;
        for(let a=start;a<end;a+=4)if(code.has(a))return false;
        const span=Object.freeze({start,bytes});
        const row={start,end};
        for(let a=start;a<end;a+=4)code.set(a,row);
        spans.push(span);return true;
    }
    for(const row of donorProof.roles.code)
        if(!mark(row.start,row.bytes))return no("prefix-code-overlap");
    function decodeDMA(a,base){
        if(!fit(a,28))return no("dma-incomplete");
        const source=literal(a+4),destination=literal(a+12),control=literal(a+20);
        if(!source||!destination||!control||source.reg===base.reg||
            source.reg!==destination.reg||source.reg!==control.reg)return no("dma-producers");
        const str=(pc,offset)=>word(pc)===((0xe5800000|base.reg<<16|source.reg<<12|offset)>>>0);
        if(!str(a+8,0)||!str(a+16,4)||!str(a+24,8))return no("dma-order");
        const count=control.value&0xffff,bytes=count*2;
        if((control.value>>>16)!==0x8000||!count||bytes>MAX_BYTES)return no("dma-mode-count");
        const canonical=physical(destination.value,bytes);
        if(canonical===null)return no("dma-destination");
        const donor=snapshot(donorProof,source.value,count);
        if(donor.status!=="proved-initial-donor")return no("dma-donor-"+donor.reason);
        if(!mark(a,28))return no("dma-interior-entry");
        for(const l of [base,source,destination,control])pools.add(l.address);
        // Snapshot is still provisional: whole-route overlap validation below
        // protects the original donor on both paths, before any result escapes.
        const sig=Object.freeze({site:a+24,entry:a,channel:3,width:2,control:0x8000,
            source:source.value,destination:destination.value,
            physicalSource:donor.physical,physicalDestination:canonical,count,bytes,
            storeSites:donor.storeSites,lastLatch:donor.lastLatch,beatSha256:donor.beatSha256});
        signatures.set(sig.site,sig);
        return sig;
    }
    function follow(start){
        let pc=start;
        const visited=new Set(),path=[];
        for(let i=0;i<MAX_PATH_STEPS;i++){
            if(!fit(pc,4)||visited.has(pc)||pc<donorProof.selector.fallthrough)return no("open-arm-path");
            visited.add(pc);
            const op=word(pc),l=literal(pc);
            if((op>>>24)===0xea){
                const target=decodeB(pc,op);
                if(target<=pc||!fit(target,4)||!mark(pc,4))return no("arm-edge");
                pc=target;continue;
            }
            if(l?.value===IO){
                const sig=decodeDMA(pc,l);
                if(sig.admission===false)return sig;
                if(path.length>=MAX_FRAGMENTS)return no("too-many-fragments");
                path.push(sig);pc+=28;continue;
            }
            if(l?.reg!==6||!fit(pc,16))return no("unsupported-arm-effect");
            const target=literal(pc+4);
            if(!target||target.reg===6||!(target.value&1)||
                word(pc+8)!==((0xe12fff10|target.reg)>>>0)||l.value!==pc+12||
                word(pc+12)!==0xeafffffe||!mark(pc,12)||!mark(pc+12,4))return no("arm-launch");
            pools.add(l.address);pools.add(target.address);
            return {launchKey:target.value,launchSite:pc+8,returnAddress:l.value,path};
        }
        return no("arm-path-limit");
    }
    const left=follow(donorProof.selector.fallthrough);
    if(left.admission===false)return left;
    const right=follow(donorProof.selector.taken);
    if(right.admission===false)return right;
    if(left.launchSite!==right.launchSite||left.returnAddress!==right.returnAddress||
        left.launchKey!==right.launchKey)return no("multiple-launches");
    const sorted=(path)=>[...path].sort((a,b)=>a.physicalDestination-b.physicalDestination);
    const a=sorted(left.path),b=sorted(right.path);
    if(a.length<2||a.length!==b.length)return no("fragment-count");
    const fields=["physicalSource","physicalDestination","count","bytes","beatSha256","lastLatch"];
    let end=a[0].physicalDestination;
    for(const [i,x] of a.entries()){
        if(x.physicalDestination!==end||!fields.every(k=>x[k]===b[i][k])||
            x.storeSites.some((site,j)=>site!==b[i].storeSites[j]))return no("path-fragment-disagreement");
        end+=x.bytes;
    }
    const physicalBase=a[0].physicalDestination,bytes=end-physicalBase,virtualStart=left.launchKey-1;
    if(bytes>MAX_BYTES||physical(physicalBase,bytes)!==physicalBase||
        physical(virtualStart,bytes)!==physicalBase)return no("image-window");
    // A copy may not overwrite any lane used as a donor by another site,
    // even if an alternative path would happen to restore the same value.
    for(const x of signatures.values())
        if(overlaps(physicalBase,bytes,x.physicalSource,x.bytes))return no("image-donor-overlap");
    for(const address of pools)if(code.has(address))return no("literal-code-overlap");
    if(strictRoles)for(let i=0xc0;i<rom.length;i++){
        if(rom[i]===0xff)continue;
        const base=B+(i&~3);
        if(!code.has(base)&&!pools.has(base))return no("unclassified-byte");
    }
    const fragments=Object.freeze(a.map(x=>Object.freeze({
        physicalSource:x.physicalSource,physicalDestination:x.physicalDestination,
        bytes:x.bytes,count:x.count,lastLatch:x.lastLatch,beatSha256:x.beatSha256,storeSites:x.storeSites
    })));
    const image=Object.freeze({physicalBase,bytes,virtualStart,launchKey:left.launchKey,
        launchSite:left.launchSite,returnAddress:left.returnAddress,fragments});
    return Object.freeze({status:"proved-rooted-wram-dma-paths",admission:false,strictRoles,donorProof,image,
        roles:Object.freeze({code:Object.freeze(spans.sort((x,y)=>x.start-y.start)),
            literals:Object.freeze([...pools].sort((x,y)=>x-y))}),
        signatures:Object.freeze([...signatures.values()].sort((x,y)=>x.site-y.site)),
        paths:Object.freeze({fallthrough:Object.freeze(left.path.map(x=>x.site)),
            taken:Object.freeze(right.path.map(x=>x.site))})});
}
module.exports={inspect};
